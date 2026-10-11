import { useEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  Button,
} from '@databricks/appkit-ui/react';
import { Camera, RefreshCw } from 'lucide-react';

export function CameraCapture({
  open,
  onOpenChange,
  onCapture,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCapture: (blob: Blob) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setError('Could not access the camera. Check permissions or upload a photo instead.');
      });

    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [open]);

  function snap() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (blob) {
          onCapture(blob);
          onOpenChange(false);
        }
      },
      'image/jpeg',
      0.92
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl border-[var(--panel-border)] bg-[var(--panel)]">
        <DialogHeader>
          <DialogTitle className="text-[var(--color-ivory)]">Take a photo</DialogTitle>
          <DialogDescription className="text-[var(--muted-foreground)]">
            Smile! Gather the group and strike a pose.
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <p className="rounded-[var(--radius)] border border-[var(--destructive)]/50 bg-[var(--destructive)]/10 p-4 text-sm text-[var(--color-ivory)]">
            {error}
          </p>
        ) : (
          <div className="relative overflow-hidden rounded-[var(--radius)] border border-[var(--panel-border)] bg-black/50">
            <video ref={videoRef} playsInline muted className="w-full aspect-square object-cover" />
            {!ready && (
              <div className="absolute inset-0 flex items-center justify-center text-sm text-[var(--color-ivory)]/70">
                <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> Warming up the camera…
              </div>
            )}
          </div>
        )}

        <div className="mt-4 flex justify-end gap-3">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={snap} disabled={!ready || !!error}>
            <Camera className="mr-2 h-4 w-4" /> Capture
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
