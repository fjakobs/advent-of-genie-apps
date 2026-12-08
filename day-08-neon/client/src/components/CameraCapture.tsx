import { useEffect, useRef, useState } from 'react';
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@databricks/appkit-ui/react';
import { Camera, RefreshCcw, RotateCcw, Timer } from 'lucide-react';
import { cn } from '../lib/utils';

type Facing = 'user' | 'environment';

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}

function cameraError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera access was blocked. Allow the camera in your browser settings, or upload a photo instead.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found on this device.';
  if (name === 'NotReadableError') return 'The camera is being used by another app.';
  return 'Couldn’t start the camera. You can upload a photo instead.';
}

/** "Take photo" button: live camera preview with shutter, retake, front/back switch and a 3-second timer. */
export function CameraButton({
  onFiles,
  multiple,
  busy,
  facing: initialFacing = 'environment',
  label = 'Take photo',
  variant = 'outline',
  className,
  iconOnly,
}: {
  onFiles: (files: File[]) => void;
  multiple?: boolean;
  busy?: boolean;
  facing?: Facing;
  label?: string;
  variant?: 'default' | 'secondary' | 'outline';
  className?: string;
  iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [facing, setFacing] = useState<Facing>(initialFacing);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  const [useTimer, setUseTimer] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [taken, setTaken] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fallbackRef = useRef<HTMLInputElement>(null);

  const live = open && !shot;

  useEffect(() => {
    if (!live) return;
    let stream: MediaStream | null = null;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1920 } }, audio: false })
      .then((s) => {
        if (cancelled) {
          stopStream(s);
          return;
        }
        stream = s;
        const v = videoRef.current;
        if (v) {
          v.srcObject = s;
          void v.play();
        }
        setReady(true);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(cameraError(err));
      });
    return () => {
      cancelled = true;
      stopStream(stream);
    };
  }, [live, facing]);

  function start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      fallbackRef.current?.click();
      return;
    }
    setError(null);
    setReady(false);
    setShot(null);
    setTaken(0);
    setOpen(true);
  }

  function close() {
    if (shot) URL.revokeObjectURL(shot.url);
    setShot(null);
    setCountdown(null);
    setReady(false);
    setOpen(false);
  }

  function capture() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (facing === 'user') {
      // Save what the user saw in the mirrored preview.
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(v, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setError('Couldn’t capture the photo. Please try again.');
          return;
        }
        const file = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' });
        setReady(false);
        setShot({ file, url: URL.createObjectURL(blob) });
      },
      'image/jpeg',
      0.92,
    );
  }

  useEffect(() => {
    if (countdown === null) return;
    const t = window.setTimeout(() => {
      if (countdown <= 1) {
        setCountdown(null);
        capture();
      } else {
        setCountdown(countdown - 1);
      }
    }, 1000);
    return () => window.clearTimeout(t);
  });

  function shutter() {
    if (useTimer) setCountdown(3);
    else capture();
  }

  function retake() {
    if (shot) URL.revokeObjectURL(shot.url);
    setShot(null);
  }

  function accept(another: boolean) {
    if (!shot) return;
    onFiles([shot.file]);
    setTaken((n) => n + 1);
    if (another) retake();
    else close();
  }

  return (
    <>
      <input
        ref={fallbackRef}
        type="file"
        accept="image/*"
        capture={initialFacing}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
      <Button
        type="button"
        variant={variant}
        className={cn(iconOnly ? 'size-11 p-0' : 'h-11', className)}
        disabled={busy}
        onClick={start}
        aria-label={iconOnly ? label : undefined}
      >
        <Camera className="size-4" />
        {!iconOnly && label}
      </Button>

      <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
        <DialogContent className="max-w-xl gap-4 p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>{shot ? 'Use this photo?' : 'Take a photo'}</DialogTitle>
            <DialogDescription>
              {shot ? 'Keep it, or retake if anything is cut off.' : 'Frame the shot, then press the shutter. Use the timer to step back for a full-body photo.'}
            </DialogDescription>
          </DialogHeader>

          <div className="relative aspect-[3/4] max-h-[60vh] w-full overflow-hidden bg-foreground">
            {shot ? (
              <img src={shot.url} alt="Captured" className="h-full w-full object-contain" />
            ) : (
              <video
                ref={videoRef}
                playsInline
                muted
                className={cn('h-full w-full object-contain', facing === 'user' && '-scale-x-100')}
                aria-label="Camera preview"
              />
            )}
            {!shot && !ready && !error && (
              <p className="absolute inset-0 grid place-items-center text-sm text-background">Starting camera…</p>
            )}
            {error && <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-background">{error}</p>}
            {countdown !== null && (
              <span className="absolute inset-0 grid place-items-center text-7xl font-bold text-background" aria-live="assertive">
                {countdown}
              </span>
            )}
            {taken > 0 && !shot && (
              <span className="absolute top-3 left-3 bg-background px-2 py-0.5 text-xs font-semibold">{taken} added</span>
            )}
          </div>

          {shot ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" className="h-11" onClick={retake}>
                <RotateCcw className="size-4" /> Retake
              </Button>
              {multiple && (
                <Button variant="outline" className="h-11" onClick={() => accept(true)}>
                  Use &amp; take another
                </Button>
              )}
              <Button className="h-11" onClick={() => accept(false)}>
                Use photo
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-3 items-center">
              <Button
                variant="ghost"
                className="h-11 justify-self-start"
                aria-pressed={useTimer}
                onClick={() => setUseTimer((t) => !t)}
                disabled={countdown !== null}
              >
                <Timer className="size-4" /> {useTimer ? '3s on' : 'Timer'}
              </Button>
              <button
                type="button"
                aria-label="Take photo"
                disabled={!ready || countdown !== null}
                onClick={shutter}
                className="grid size-16 place-items-center justify-self-center rounded-full border-4 border-foreground bg-background transition-transform active:scale-95 disabled:opacity-40"
              >
                <span className="size-11 rounded-full bg-foreground" />
              </button>
              <Button
                variant="ghost"
                className="h-11 justify-self-end"
                aria-label="Switch camera"
                disabled={countdown !== null}
                onClick={() => {
                  setReady(false);
                  setError(null);
                  setFacing((f) => (f === 'user' ? 'environment' : 'user'));
                }}
              >
                <RefreshCcw className="size-4" /> Flip
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
