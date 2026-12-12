import { useState } from 'react';
import { BrandWatermark } from './branding/BrandWatermark';
import { engine } from './fractalis/engine';
import { Chrome } from './fractalis/ui/Chrome';
import { Studio } from './fractalis/ui/Studio';
import { Titles } from './fractalis/ui/Titles';
import './fractalis/debug';

/** Attaches the engine when the canvas mounts and detaches it when it unmounts. */
function attachCanvas(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  engine.attach(canvas);
  return () => engine.detach();
}

export default function App() {
  const [studioOpen, setStudioOpen] = useState(false);
  return (
    <main className="dark relative h-full w-full overflow-hidden bg-background text-foreground">
      <canvas ref={attachCanvas} className="absolute inset-0 block h-full w-full" aria-label="Fractalbricks fractal film" />
      <Titles />
      <Chrome studioOpen={studioOpen} onToggleStudio={() => setStudioOpen((o) => !o)} />
      {studioOpen && <Studio onClose={() => setStudioOpen(false)} />}
      <BrandWatermark />
    </main>
  );
}
