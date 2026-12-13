import { useEffect, useRef, useState } from 'react';
import { Button } from '@databricks/appkit-ui/react';
import { RefreshCw, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n';

type Facing = 'environment' | 'user';

function stopStream(s: MediaStream | null) {
  s?.getTracks().forEach((tr) => tr.stop());
}

function openCamera(facing: Facing): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: facing }, width: { ideal: 2560 }, height: { ideal: 1920 } },
  });
}

/** Grabs the current video frame as a JPEG blob URL at full camera resolution. */
function grabFrame(video: HTMLVideoElement): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('canvas unavailable'));
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(URL.createObjectURL(b)) : reject(new Error('capture failed'))), 'image/jpeg', 0.92),
  );
}

/**
 * In-app camera. Browsers on laptops ignore the file input's camera hint and just open a file
 * picker, so the camera is opened directly. `onUnavailable` hands over to the system picker.
 */
export function CameraView({ onCapture, onCancel, onUnavailable }: { onCapture: (url: string) => void; onCancel: () => void; onUnavailable: () => void }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<Facing>('environment');
  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState(() => !navigator.mediaDevices?.getUserMedia);
  const [multiple, setMultiple] = useState(false);

  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) return;
    let alive = true;
    openCamera(facing).then(
      (s) => {
        if (!alive) {
          stopStream(s);
          return;
        }
        stream.current = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play().then(() => alive && setReady(true), () => undefined);
        }
        void navigator.mediaDevices.enumerateDevices().then((d) => alive && setMultiple(d.filter((x) => x.kind === 'videoinput').length > 1));
      },
      () => alive && setBlocked(true),
    );
    return () => {
      alive = false;
      setReady(false);
      stopStream(stream.current);
      stream.current = null;
    };
  }, [facing]);

  const shoot = () => {
    const v = video.current;
    if (!v || !ready) return;
    grabFrame(v).then(
      (url) => {
        stopStream(stream.current);
        onCapture(url);
      },
      () => setBlocked(true),
    );
  };

  return (
    <div className="animate-rise">
      <div className="flex items-center gap-2 pt-4 pb-3">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label={t('cancel')}
        >
          <X className="h-6 w-6" aria-hidden />
        </button>
        <h1 className="flex-1 text-xl font-bold tracking-[-0.01em]">{t('takePhoto')}</h1>
        {multiple && !blocked && (
          <button
            type="button"
            onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={t('switchCamera')}
          >
            <RefreshCw className="h-5 w-5" aria-hidden />
          </button>
        )}
      </div>

      {blocked ? (
        <div role="alert" className="space-y-4 rounded-2xl bg-card p-6 text-center shadow-card">
          <p className="text-base text-foreground">{t('cameraBlocked')}</p>
          <Button size="lg" className="h-14 w-full rounded-xl text-base font-bold" onClick={onUnavailable}>
            {t('uploadImages')}
          </Button>
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-2xl bg-navy">
            <video ref={video} playsInline muted autoPlay className="block aspect-[3/4] w-full object-cover" />
          </div>
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={shoot}
              disabled={!ready}
              aria-label={t('takePhoto')}
              className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-lava bg-card shadow-card transition-transform duration-100 active:scale-95 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span className="h-14 w-14 rounded-full bg-lava" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
