import type { FractalisDebug } from '../AgentDebug';
import { engine } from './engine';

export const uiDebugState = { studioOpen: false, uiHidden: false };

function debugApi(): FractalisDebug {
  return {
    state: () => {
      const s = engine.getSnapshot();
      const cam = engine.lastFrame?.camera ?? null;
      return {
        time: s.time,
        state: s.state,
        actIndex: s.actIndex,
        actName: s.actName,
        fps: s.fps,
        renderScale: s.renderScale,
        camera: cam ? { pos: [...cam.pos], target: [...cam.target], fov: cam.fov } : null,
        bakedSeconds: engine.track.bakedSeconds,
        studioOpen: uiDebugState.studioOpen,
        uiHidden: uiDebugState.uiHidden,
      };
    },
    still: (t) => {
      engine.frozen = true;
      const t0 = performance.now();
      engine.renderStill(t);
      return `${(performance.now() - t0).toFixed(0)}ms`;
    },
    sheet: (times) => {
      const r = engine.renderer;
      if (!r) return 'no renderer';
      engine.frozen = true;
      const canvas = r.gl.canvas;
      if (!(canvas instanceof HTMLCanvasElement)) return 'no canvas';
      const out = document.createElement('canvas');
      out.width = canvas.width;
      out.height = canvas.height;
      const ctx = out.getContext('2d');
      if (!ctx) return 'no 2d';
      ctx.font = '28px sans-serif';
      times.slice(0, 4).forEach((t, i) => {
        engine.renderStill(t);
        // Reading a pixel forces the GPU to finish before the canvas is copied.
        r.gl.readPixels(0, 0, 1, 1, r.gl.RGBA, r.gl.UNSIGNED_BYTE, new Uint8Array(4));
        const x = (i % 2) * (out.width / 2);
        const y = Math.floor(i / 2) * (out.height / 2);
        ctx.drawImage(canvas, x, y, out.width / 2, out.height / 2);
        ctx.fillStyle = 'white';
        ctx.fillText(`${t.toFixed(1)}s`, x + 12, y + 34);
      });
      let img = document.getElementById('agent-sheet');
      if (!img) {
        img = document.createElement('img');
        img.id = 'agent-sheet';
        img.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:100';
        document.body.appendChild(img);
      }
      img.setAttribute('src', out.toDataURL());
      return 'ok';
    },
    clearSheet: () => document.getElementById('agent-sheet')?.remove(),
    unfreeze: () => {
      engine.frozen = false;
    },
    validate: () => engine.track.report(),
  };
}

if (import.meta.env.DEV) {
  window.agentDebug = { main: debugApi() };
  // `?agent` opens the app frozen at a small render scale so software-GPU checks stay responsive.
  if (new URLSearchParams(window.location.search).has('agent')) {
    engine.frozen = true;
    engine.agentMode = true;
  }
}
