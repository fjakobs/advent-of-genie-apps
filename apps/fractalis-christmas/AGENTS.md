# Fractalbricks — A Christmas Beyond Infinity

Real-time ray-marched fractal film (WebGL2) with a generative Web Audio score and an AI artistic director.

## Layout
- `client/src/fractalis/fractal/` — `FractalParams` (flat, interpolatable), GLSL distance estimator (`de.glsl.ts`) and its CPU mirror (`de.ts`, used to validate camera paths). Keep the two in sync.
- `render/` — WebGL2 renderer: HDR march → Karis bright pass → dual-Kawase bloom → ACES composite. Adaptive resolution (0.3–1.0).
- `camera/` — `CameraTrack` bakes the whole flight ahead of time (30 Hz, Gaussian-smoothed, guarded against the live DE). `library.ts` holds the tested paths; the Mandelbox interior route came from a BFS over free space with clearance ≥ 0.045.
- `timeline/` — `Journey` format (zod `journeySchema`), param/fx evaluation, the master `Clock` (AudioContext time when sound is on).
- `audio/` — `Soundtrack` schedules a D-minor score on a 16th grid from the same Journey; `voices.ts` holds the synths.
- `director/` + `shared/director.ts` + `server/director.ts` — `POST /api/director` calls the serving endpoint **as the signed-in user**, validates a small normalized plan (numbers clamped), and the client compiles it into a Journey via curated ranges and tested paths. The opening crystal and finale are always kept.
- `ui/` — overlay (`Chrome`), in-film `Titles`, `Studio` (timeline, per-act params, free camera with WASD, JSON export/import, render options). All journey mutation goes through `engine` methods.

## Keys
Space play/pause · H hide everything · F FPS meter · M mute · ` studio. Fullscreen is the button only.

## Checks
`/?agent` opens frozen at a fixed low render scale; `window.agentDebug.main.sheet([t…])` draws a 2×2 contact sheet of stills (DEV only).
The serving endpoint (`databricks-claude-opus-5-5`) rejects `temperature`; replies are wrapped `{ ok, data }` and may contain reasoning blocks.
