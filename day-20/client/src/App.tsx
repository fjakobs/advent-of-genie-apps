import { useEffect, useState } from 'react';
import type { Director, DirectorState } from './cinematic/director';
import { BrandWatermark } from './branding/BrandWatermark';
import { BrandHeader } from './components/BrandHeader';
import { EditorPanel } from './components/EditorPanel';
import { Experience } from './components/Experience';
import { PlaybackControls } from './components/PlaybackControls';

const IDLE_MS = 3500;

export default function App() {
  const [director, setDirector] = useState<Director | null>(null);
  const [latest, setLatest] = useState<DirectorState | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [idle, setIdle] = useState(false);
  const [logoOn, setLogoOn] = useState(() => window.localStorage.getItem('snowglobe.logo') !== 'off');
  const toggleLogo = (): void => {
    setLogoOn((on) => {
      window.localStorage.setItem('snowglobe.logo', on ? 'off' : 'on');
      return !on;
    });
  };

  const state = director ? latest : null;

  useEffect(() => {
    if (!director) return;
    return director.subscribe(setLatest);
  }, [director]);

  // Fade the chrome away while the film plays untouched.
  useEffect(() => {
    let timer = window.setTimeout(() => setIdle(true), IDLE_MS);
    const wake = (): void => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), IDLE_MS);
    };
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, []);

  // Space toggles play; Escape closes the editor.
  useEffect(() => {
    if (!director) return;
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space' && !(t instanceof HTMLButtonElement)) {
        e.preventDefault();
        director.setPlaying(!director.clock.playing);
      } else if (e.code === 'Escape') {
        setEditorOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [director]);

  useEffect(() => {
    if (director && !editorOpen) director.setMode('cinematic');
  }, [director, editorOpen]);

  const chapters = director && state ? director.chapters() : [];

  const hidden = idle && !editorOpen && (state?.playing ?? false);

  return (
    <main className={`relative h-full w-full overflow-hidden bg-background text-foreground ${hidden ? 'cursor-none' : ''}`}>
      {logoOn && <BrandWatermark />}
      <Experience onDirector={setDirector} />
      {state && <BrandHeader hidden={hidden} inset={editorOpen} />}
      {director && state && (
        <PlaybackControls
          director={director}
          state={state}
          chapters={chapters}
          hidden={hidden}
          editorOpen={editorOpen}
          onToggleEditor={() => setEditorOpen((o) => !o)}
          logoOn={logoOn}
          onToggleLogo={toggleLogo}
        />
      )}
      {director && state && editorOpen && <EditorPanel director={director} state={state} onClose={() => setEditorOpen(false)} />}
    </main>
  );
}
