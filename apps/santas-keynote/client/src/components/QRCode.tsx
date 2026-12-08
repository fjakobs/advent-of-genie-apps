import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** Renders a QR code (as a crisp data-URL image) for the given join URL. */
export function QRCodeImage({ value, size = 180 }: { value: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 1,
      color: { dark: '#0B2026', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (error) {
    return (
      <div
        className="flex items-center justify-center rounded-xl bg-white/10 text-center text-xs text-white/70"
        style={{ width: size, height: size }}
      >
        QR unavailable
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-white p-2 shadow-lg" style={{ width: size, height: size }}>
      {dataUrl ? (
        <img src={dataUrl} alt="Scan to join the presentation" width={size - 16} height={size - 16} />
      ) : (
        <div className="h-full w-full animate-pulse rounded-md bg-black/5" />
      )}
    </div>
  );
}
