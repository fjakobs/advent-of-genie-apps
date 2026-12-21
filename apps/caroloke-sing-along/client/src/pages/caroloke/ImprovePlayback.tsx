import { useEffect, useRef, useState } from 'react';
import { Check, Pause, Play, Sparkles, X } from 'lucide-react';
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@databricks/appkit-ui/react';
import { cn } from '@/lib/utils';
import { audioEval, loadBuffer, playBuffer, stopPreview } from '@/music/audioEval/api';
import { sectionsOf } from '@/music/performance/expression';
import type { LoadedSong } from '@/music/load';
import { getEngine } from './useCaroloke';

type Which = 'original' | 'suggested';
type RunResult = Awaited<ReturnType<typeof audioEval.run>>;

interface Props {
  song: LoadedSong;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ImprovePlayback({ song, open, onOpenChange }: Props) {
  const [step, setStep] = useState<string | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<Which | null>(null);
  const [kept, setKept] = useState(false);
  const clock = useRef<{ startedAt: number } | null>(null);
  const sections = sectionsOf(song.timeline);

  const suggestion = result?.winner?.renderId ?? result?.candidates[result.candidates.length - 1]?.take ?? null;
  const ids: Record<Which, string | null> = { original: result?.base ?? null, suggested: suggestion };

  useEffect(() => () => stopPreview(), []);

  // Pre-load both takes so switching is instant.
  useEffect(() => {
    if (result?.base) void loadBuffer(result.base).catch(() => undefined);
    if (suggestion) void loadBuffer(suggestion).catch(() => undefined);
  }, [result?.base, suggestion]);

  const start = () => {
    setError(null);
    setResult(null);
    setKept(false);
    setStep('Starting');
    audioEval
      .run({ song: 'practice', maxCandidates: 2, onStep: setStep })
      .then((r) => {
        setResult(r);
        setStep(null);
      })
      .catch((e: unknown) => {
        setStep(null);
        setError(e instanceof Error ? e.message : 'The playback check could not finish.');
      });
  };

  const playFrom = (which: Which, at: number) => {
    const id = ids[which];
    if (!id) return;
    void playBuffer(id, at)
      .then((c) => {
        clock.current = { startedAt: c.startedAt };
        setPlaying(which);
      })
      .catch(() => setError('That recording is no longer available. Run the check again.'));
  };

  /** Switch takes at the same musical position. */
  const choose = (which: Which) => {
    if (playing && clock.current) {
      const at = Math.max(0, getEngine().unlock().currentTime - clock.current.startedAt);
      playFrom(which, at);
    } else {
      playFrom(which, 0);
    }
  };

  const toggle = () => {
    if (playing) {
      stopPreview();
      setPlaying(null);
    } else playFrom('original', 0);
  };

  const keep = () => {
    if (!result?.winner) return;
    void audioEval.restore({ renderId: result.winner.renderId }).then(() => setKept(true));
  };

  const passed = result?.baseChecks.filter((c) => c.pass).length ?? 0;
  const total = result?.baseChecks.length ?? 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          stopPreview();
          setPlaying(null);
        }
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Improve playback</DialogTitle>
          <DialogDescription>
            Records the practice edition, lets a listening model suggest more natural phrasing, and keeps a suggestion only
            if blind listening prefers it. Notes, words and timing never change.
          </DialogDescription>
        </DialogHeader>

        {!result && !step && (
          <div className="space-y-3">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <p className="text-sm text-ink-muted">This takes about three minutes. You can keep the window open to follow along.</p>
          </div>
        )}

        {step && (
          <p className="flex items-center gap-2 text-sm text-navy" aria-live="polite">
            <Sparkles className="size-4 animate-pulse" /> {step}…
          </p>
        )}

        {result && (
          <div className="space-y-4">
            <p className="text-sm text-navy">
              {result.winner
                ? 'Blind listening preferred the suggestion in both orders, with no new problems.'
                : 'The original stays: blind listening didn’t clearly prefer a suggestion in both orders.'}
            </p>
            {suggestion && (
              <>
                <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Which version to hear">
                  {(['original', 'suggested'] as const).map((w) => (
                    <Button key={w} variant={playing === w ? 'default' : 'outline'} aria-pressed={playing === w} onClick={() => choose(w)}>
                      {w === 'original' ? 'Original' : 'Suggested'}
                    </Button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button variant="ghost" size="sm" onClick={toggle} aria-label={playing ? 'Stop' : 'Play'}>
                    {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
                  </Button>
                  <span className="text-xs text-ink-muted">Jump to</span>
                  {sections.map((s) => (
                    <Button key={s.label} variant="outline" size="sm" className="font-mono" onClick={() => playFrom(playing ?? 'original', s.start)}>
                      {s.label}
                    </Button>
                  ))}
                </div>
                {result.candidates[result.candidates.length - 1]?.explanation && (
                  <p className="text-xs text-ink-muted">{result.winner?.explanation ?? result.candidates[result.candidates.length - 1]?.explanation}</p>
                )}
              </>
            )}
            <ul className="space-y-1 text-xs text-ink-muted">
              <li className={cn('flex items-center gap-1.5', passed === total ? 'text-navy' : 'text-lava')}>
                {passed === total ? <Check className="size-3.5" /> : <X className="size-3.5" />}
                {passed} of {total} timing checks pass (46 guide notes, 46 syllables, phrase starts, no drift)
              </li>
            </ul>
          </div>
        )}

        <DialogFooter>
          {result?.winner && !kept && <Button onClick={keep}>Keep suggestion</Button>}
          {kept && <p className="text-sm text-navy">Kept on this device.</p>}
          <Button variant={result?.winner ? 'ghost' : 'default'} onClick={start} disabled={!!step}>
            {result || error ? 'Run again' : 'Start'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
