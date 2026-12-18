---
name: databricks-logo-overlay
description: Add the animated 3D Databricks logo as a corner watermark to a React app (AppKit/Vite or any React 18+ app). Use when asked to brand an app with the Databricks logo, add a Databricks watermark or badge, or reuse the Fractalbricks logo overlay in another app.
version: 1.0.0
---

# Databricks logo overlay

A small, self-contained Three.js watermark: the Databricks stacked-layers mark built from real 3D
bars, in brand red `#FF3621`, gently tilting in a viewport corner. It has its own canvas, renderer,
camera and clock, so it never interacts with the host app's rendering, state or routing.

Behaviour you get for free:

- Fixed to a viewport corner, `pointer-events: none`, `aria-hidden` — never blocks clicks or screen readers.
- Stays visible in fullscreen: it moves itself into `document.fullscreenElement` and back.
- Respects `prefers-reduced-motion` (shows a still mark) and survives a missing WebGL (renders nothing).
- Cleans up fully on unmount (geometry, material, GL context, canvas).
- Unlit material, so the brand colour is exact whatever the app does with tone mapping or light.

## Files

Copy `template/branding/` from this skill into the target app's client source, e.g.
`client/src/branding/`:

| File | Purpose |
| --- | --- |
| `BrandWatermark.tsx` | React component that owns the overlay canvas and animation loop |
| `logo-geometry.ts` | Pure geometry: bar layout, mesh builder, tilt animation (no DOM, unit-testable) |
| `databricks-logo.json` | Logo proportions, tilt and colour (validated with zod at load) |
| `tests/logo-geometry.test.ts` | Vitest checks of the logo shape (optional; keep if the app runs Vitest) |

## Install

1. Add the dependencies with the app's own package manager (pin versions; these are the tested ones):

   ```bash
   pnpm add three@0.187.0 zod
   pnpm add -D @types/three@0.187.0
   ```

   `zod` is usually already present in AppKit apps. The client tsconfig must allow JSON imports
   (`resolveJsonModule`, on by default with Vite's `moduleResolution: "bundler"` templates).

2. Mount it **once**, at the top of the app shell, outside any router or page:

   ```tsx
   import { BrandWatermark } from './branding/BrandWatermark';

   export default function App() {
     return (
       <>
         <BrandWatermark />
         {/* …the rest of the app… */}
       </>
     );
   }
   ```

3. Check the preview: a red mark about 52 px wide in the top-right corner, tilting slowly. Make sure
   it doesn't cover a control in that corner. If it does, move it with `corner` or `inset`. Never
   give the app's own controls `pointer-events: none` to work around it.

## Options

All props are optional.

| Prop | Default | Notes |
| --- | --- | --- |
| `size` | `52` | CSS pixels, square |
| `inset` | `18` | CSS pixels from both edges of the chosen corner |
| `corner` | `'top-right'` | `'top-left'`, `'bottom-right'`, `'bottom-left'` |
| `zIndex` | `2147483000` | Above app UI; lower it if a modal should cover the mark |
| `color` | `#FF3621` | Brand red. Use `#FFFFFF` only on red or very dark-red backgrounds |
| `animate` | `true` | `false` shows the still mark at its resting tilt |

```tsx
<BrandWatermark corner="bottom-left" size={40} inset={12} />
```

## Tuning the shape

Edit `databricks-logo.json`, not the code:

- `layers`, `squareSize`, `layerSpacing`, `barThickness`, `topOpening` — the mark's proportions.
- `rotationX/Y/Z` — resting tilt in degrees; `animationAmplitude` (degrees) and `animationPeriod`
  (seconds) — the X-axis sway.
- `color` — default colour when no `color` prop is passed.

If you change the proportions, update the bar count in `tests/logo-geometry.test.ts` to match.

## Rules

- Mount exactly one instance per page. Each one owns a WebGL context.
- Don't render it inside a component that remounts often (route pages, modals). That rebuilds the
  GL context every time.
- Keep it decorative: no click handlers, links or text on the canvas.
- Lint-safe in AppKit apps: no literal palette classes, no `dangerouslySetInnerHTML`, no type
  assertions.

## Source of truth

The Fractalbricks app uses this overlay from `client/src/branding/`. The copies in this skill's
`template/` must match those files byte for byte, and `client/src/branding/tests/skill-sync.test.ts`
fails when they drift. After editing the app's copy, refresh the skill:

```bash
cp client/src/branding/{BrandWatermark.tsx,logo-geometry.ts,databricks-logo.json} skills/databricks-logo-overlay/template/branding/
cp client/src/branding/tests/logo-geometry.test.ts skills/databricks-logo-overlay/template/branding/tests/
```
