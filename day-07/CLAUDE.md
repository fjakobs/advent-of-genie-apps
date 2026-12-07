# Santa's Aurora Observatory: notes for coding agents

## Globe tuning flow (`/design`)

The look of the 3D globe (aurora, atmosphere, clouds, Earth, bloom, camera) is driven by one
object, `DEFAULT_TUNING` in `client/src/lib/globe/tuning.ts`. The slider ranges and labels live in
`TUNING_PARAMS` in the same file.

**Dev-only.** `/design` is served by the AppKit design plugin and returns 404 in production. The
`/api/dev/tuning` routes in `server/server.ts` are registered only when `NODE_ENV !== 'production'`.

### 1. The user tunes the scene

- Open `/design` in the preview. It shows only the 3D globe plus a panel of sliders, one per
  `TUNING_PARAMS` entry. "Preview inputs" (Kp, sun hour, auto-rotate, camera reset) are for
  previewing and are not saved.
- Every change is applied live (`GlobeScene.setTuning`) and auto-saved (debounced, about 400 ms)
  with `POST /api/dev/tuning`. The server writes the values to `.tmp/design-tuning.json`
  (gitignored, never deployed). Reloading `/design` restores the saved values.
- Values that differ from the defaults show in gold with a `•`. "Reset to defaults" restores
  `DEFAULT_TUNING`. "Copy JSON" copies the current values.

### 2. The agent reads the changed values

```bash
curl -s localhost:8000/api/dev/tuning
```

The response looks like this:

```json
{
  "savedAt": "2026-12-05T13:04:24.863Z",
  "values":   { "...all keys...": 0 },
  "changed":  { "auroraGain": { "default": 28, "value": 60 } },
  "defaults": { "...DEFAULT_TUNING...": 0 }
}
```

`changed` lists only the keys that differ from the current `DEFAULT_TUNING`. `savedAt` is `null`
if nothing has been saved yet. Values are clamped to each parameter's min and max.

### 3. The agent updates the defaults in code

1. For each key in `changed`, set `DEFAULT_TUNING[key]` in `client/src/lib/globe/tuning.ts` to
   `changed[key].value`. Edit only those keys.
2. If a value sits at a slider's `min` or `max`, the user probably wanted to go further. Mention
   it and offer to widen that range in `TUNING_PARAMS`.
3. Run the `check` script.
4. Run `curl -s localhost:8000/api/dev/tuning` again. `changed` should now be `{}`, because the
   saved values match the new defaults. The main page (`/`) and `/design` both use the new
   defaults after a reload.
5. Optionally clear the saved values:
   `curl -s -X POST localhost:8000/api/dev/tuning -H 'content-type: application/json' -d '{}'`

### Adding a new tunable parameter

1. Add the key and default to `DEFAULT_TUNING`, and an entry (label, group, min, max, step) to
   `TUNING_PARAMS`.
2. In `client/src/lib/globe/scene.ts`, wire it in `GlobeScene.setTuning`. For shader values, add
   a shared uniform object to `this.u`, pass it into the material's `uniforms`, and declare it in
   the GLSL in `client/src/lib/globe/shaders.ts`.
3. The slider appears on `/design` automatically, and the endpoint validates it automatically
   through `sanitizeTuning`.

## NASA Earth assets

- The originals live in the Unity Catalog volume `main.gaoc.earth_assets` (Blue Marble, Black Marble
  color and grayscale, `metadata.json`). Never modify them.
- `scripts/preprocess_nasa.py` runs offline, once. It writes `client/public/textures/nasa/`:
  day and night JPGs at 8k, 4k and 2k; city-light point clouds `lights_{60k,120k,250k,500k,1m}.bin`
  at 6 bytes per point (uint16 lon, uint16 lat, uint8 intensity, uint8 seed); and `manifest.json`
  with the source checksums. The outputs are committed, and re-running is a no-op while the
  checksums match. The app never preprocesses at startup.
- `pickProfile()` in `scene.ts` chooses the texture resolution and point density per device. The
  FPS governor (`adaptPerformance`) lowers the pixel ratio first, then draws a smaller prefix of the
  point cloud. Prefixes are valid random subsets.
- Credits are in `client/public/textures/ATTRIBUTION.txt` and the app's "Sources & credits" popover.

## Other notes

- The aurora is illustrative. It is driven only by Kp around an approximate magnetic pole, and
  the UI must keep saying so.
- GO, CAUTION, HOLD and UNKNOWN come from the fixed rules in `client/src/lib/readiness.ts` and are
  recomputed on the server. The AI briefing never decides them.
- The main page shows a loading overlay until the textures have loaded, the first 3D frame has
  rendered (`GlobeScene` `onReady`), and the imported observations have loaded.
