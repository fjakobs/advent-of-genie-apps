import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle, Badge, Button, Skeleton } from '@databricks/appkit-ui/react';
import { AdventHeader } from '@/components/AdventHeader';
import { loadPracticeSong, type LoadedSong } from '@/music/load';
import { getCurrentSong } from '../caroloke/songStore';

/** Notation renderer, loaded only when the sheet is opened. */
const loadOsmd = () => import('opensheetmusicdisplay');

export function SheetPage() {
  const [song, setSong] = useState<LoadedSong | null>(() => getCurrentSong());
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!song) void loadPracticeSong().then(setSong);
  }, [song]);

  useEffect(() => {
    if (!song || !host.current) return;
    let alive = true;
    const el = host.current;
    loadOsmd()
      .then(async ({ OpenSheetMusicDisplay }) => {
        el.innerHTML = '';
        const osmd = new OpenSheetMusicDisplay(el, {
          backend: 'svg',
          autoResize: true,
          drawTitle: true,
          drawComposer: true,
          drawPartNames: false,
        });
        await osmd.load(song.score.source.xml);
        if (!alive) return;
        osmd.render();
        setState('ready');
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setError(e instanceof Error ? e.message : 'The sheet could not be drawn.');
        setState('error');
      });
    return () => {
      alive = false;
    };
  }, [song]);

  const download = () => {
    if (!song) return;
    const blob = new Blob([song.score.source.xml], { type: 'application/vnd.recordare.musicxml+xml' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = song.score.source.fileName.replace(/\.(mxl|xml)$/i, '.musicxml');
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="min-h-screen bg-oat">
      <AdventHeader />
      <main className="mx-auto flex max-w-[1200px] flex-col gap-5 px-4 py-6 sm:px-6 lg:px-8">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <Button variant="ghost" asChild>
            <Link to="/sing">
              <ArrowLeft className="size-4" /> Back to the stage
            </Link>
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={download} disabled={!song}>
              <Download className="size-4" /> Download MusicXML
            </Button>
            <Button
              onClick={() => window.print()}
              disabled={state !== 'ready'}
              className="bg-cta text-snow hover:bg-cta-hover"
            >
              <Printer className="size-4" /> Print
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-3xl font-extrabold tracking-tight text-navy">{song?.score.title ?? 'Song sheet'}</h1>
          {song?.score.edition && (
            <Badge variant="outline" className="border-gold bg-gold-soft text-gold-dark">
              {song.score.edition}
            </Badge>
          )}
        </div>
        {song?.isPractice && (
          <p className="max-w-2xl text-sm text-ink-muted">
            A practice edition written for this app: the traditional melody with simplified lyrics and chords, so you
            can rehearse before bringing your own score.
          </p>
        )}
        {state === 'error' && (
          <Alert variant="destructive" className="bg-snow">
            <AlertTitle>The sheet couldn’t be drawn</AlertTitle>
            <AlertDescription>{error} You can still download the MusicXML file.</AlertDescription>
          </Alert>
        )}
        <div className="rounded-2xl border border-line bg-snow p-4 sm:p-8">
          {state === 'loading' && <Skeleton className="h-72 w-full" />}
          <div ref={host} aria-label="Sheet music" />
        </div>
      </main>
    </div>
  );
}
