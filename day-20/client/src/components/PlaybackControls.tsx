import { Button, Slider } from '@databricks/appkit-ui/react';
import { Eye, EyeOff, Maximize, Minimize, Pause, Play, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Director, DirectorState } from '../cinematic/director';
import { WORLD_LABELS, type WorldId } from '../engine/types';
import { formatClock } from '../lib/format';

interface PlaybackControlsProps {
  director: Director;
  state: DirectorState;
  chapters: { start: number; end: number; world: WorldId }[];
  hidden: boolean;
  editorOpen: boolean;
  onToggleEditor: () => void;
  logoOn: boolean;
  onToggleLogo: () => void;
}

const RATES = [0.5, 1, 2];
const SHORT: Record<WorldId, string> = { alpine: 'Village', frozen: 'Kingdom', workshop: 'Workshop' };

export function PlaybackControls({ director, state, chapters, hidden, editorOpen, onToggleEditor, logoOn, onToggleLogo }: PlaybackControlsProps) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = (): void => setFull(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const toggleFull = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  };

  const sound = (): void => {
    if (!state.audio) void director.enableAudio();
    else director.setMuted(!state.muted);
  };

  const soundOn = state.audio && !state.muted;
  const d = state.duration;

  return (
    <div
      className={`auto-hide absolute inset-x-0 bottom-0 z-20 flex justify-center p-3 transition-all duration-500 sm:p-5 ${editorOpen ? 'sm:pr-[25rem]' : ''} ${hidden ? 'pointer-events-none translate-y-4 opacity-0' : 'opacity-100'}`}
    >
      <div className="glass-panel w-full max-w-3xl rounded-2xl px-4 pb-3 pt-4 shadow-2xl">
        <div className="relative">
          <Slider
            aria-label="Playback position"
            min={0}
            max={d}
            step={0.05}
            value={[state.time]}
            onValueChange={(v) => director.seek(v[0] ?? 0)}
          />
          <div className="relative mt-2 h-4 text-[11px] text-muted-foreground">
            {chapters.map((c) => (
              <button
                key={`${c.world}-${c.start}`}
                type="button"
                onClick={() => director.seek(c.start + 0.01)}
                className={`absolute top-0 truncate border-l border-border pl-1 text-left transition-colors hover:text-foreground ${state.world === c.world && state.time >= c.start && state.time < c.end ? 'text-primary' : ''}`}
                style={{ left: `${(c.start / d) * 100}%`, width: `${((c.end - c.start) / d) * 100}%` }}
                title={`Jump to ${WORLD_LABELS[c.world]}`}
              >
                {SHORT[c.world]}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2 flex items-center gap-1 sm:gap-2">
          <Button size="icon" variant="ghost" aria-label={state.playing ? 'Pause' : 'Play'} onClick={() => director.setPlaying(!state.playing)}>
            {state.playing ? <Pause /> : <Play />}
          </Button>
          <span className="w-24 text-sm tabular-nums text-muted-foreground">
            {formatClock(state.time)} / {formatClock(d)}
          </span>
          <div className="ml-auto flex items-center gap-1">
            <div className="hidden items-center rounded-lg border border-border p-0.5 sm:flex" role="group" aria-label="Playback speed">
              {RATES.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={state.rate === r}
                  onClick={() => director.setRate(r)}
                  className={`rounded-md px-2 py-1 text-xs tabular-nums transition-colors ${state.rate === r ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  {r}×
                </button>
              ))}
            </div>
            <Button size="sm" variant={soundOn ? 'ghost' : 'secondary'} onClick={sound} aria-label={soundOn ? 'Mute sound' : 'Turn on sound'}>
              {soundOn ? <Volume2 /> : <VolumeX />}
              <span className="hidden sm:inline">{!state.audio ? 'Sound on' : state.muted ? 'Unmute' : 'Mute'}</span>
            </Button>
            <Button size="sm" variant="ghost" aria-pressed={logoOn} onClick={onToggleLogo} title={logoOn ? 'Hide the Databricks logo' : 'Show the Databricks logo'}>
              {logoOn ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
              <span className="hidden sm:inline">{logoOn ? 'Logo on' : 'Logo off'}</span>
            </Button>
            <Button size="icon" variant={editorOpen ? 'secondary' : 'ghost'} aria-label="Edit the flight" aria-pressed={editorOpen} onClick={onToggleEditor}>
              <SlidersHorizontal />
            </Button>
            <Button size="icon" variant="ghost" aria-label={full ? 'Exit full screen' : 'Full screen'} onClick={toggleFull}>
              {full ? <Minimize /> : <Maximize />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
