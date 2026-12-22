import { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@databricks/appkit-ui/react';
import type { LoadedSong } from '@/music/load';
import { exportFileName, renderSongFile, saveBlob, type ExportFormat, type ExportMix } from '@/music/export/download';
import { useEngine } from './useCaroloke';

interface Props {
  song: LoadedSong | null;
  /** Shown in the file name, e.g. "O Tannenbaum – Midnight jazz". */
  title: string;
  disabled?: boolean;
}

const CHOICES: { mix: ExportMix; format: ExportFormat; label: string }[] = [
  { mix: 'full', format: 'mp3', label: 'MP3' },
  { mix: 'full', format: 'wav', label: 'WAV (best quality)' },
  { mix: 'accompaniment', format: 'mp3', label: 'MP3' },
  { mix: 'accompaniment', format: 'wav', label: 'WAV (best quality)' },
];

/** Download the song as heard on the stage: same band, mix, key and speed. */
export function DownloadMenu({ song, title, disabled }: Props) {
  const engine = useEngine();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const run = async (mix: ExportMix, format: ExportFormat) => {
    if (!song) return;
    setBusy(true);
    setStatus(`Preparing your ${format.toUpperCase()}…`);
    const ok = await renderSongFile({ song, engine, format, mix }).then(
      (blob) => {
        saveBlob(blob, exportFileName(title, mix, format));
        return true;
      },
      (e: unknown) => {
        console.warn('[caroloke] export failed', e);
        return false;
      },
    );
    setStatus(ok ? 'Download ready' : 'The download couldn’t be made. Try again.');
    setBusy(false);
    setTimeout(() => setStatus(null), 4000);
  };

  const group = (mix: ExportMix, heading: string) => (
    <>
      <DropdownMenuLabel className="text-xs text-ink-muted">{heading}</DropdownMenuLabel>
      {CHOICES.filter((c) => c.mix === mix).map((c) => (
        <DropdownMenuItem key={`${c.mix}-${c.format}`} className="min-h-10" onSelect={() => void run(c.mix, c.format)}>
          {c.label}
        </DropdownMenuItem>
      ))}
    </>
  );

  return (
    <div className="flex items-center gap-2">
      <span className="sr-only sm:not-sr-only sm:text-xs sm:text-ink-muted" aria-live="polite">
        {status}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="h-11 gap-1.5 px-3" disabled={disabled || busy || !song} aria-label="Download this song">
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
            <span className="hidden sm:inline">Download</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {group('full', 'Song with melody')}
          <DropdownMenuSeparator />
          {group('accompaniment', 'Backing track, for singing over')}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
