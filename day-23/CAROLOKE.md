# Caroloke — Read my sheet music

Day 3 adds photo recognition in front of the Day 2 Sing Along stage.

## Screens

| Route | What it does |
|---|---|
| `/` | Opening screen: take a photo / upload (photos, PDFs, MusicXML), try a carol (practice edition + two public scans), your saved songs |
| `/scan` | Rotate, reorder and crop pages → **Read music** → progress → review flagged passages → **Open in Sing Along** |
| `/sing` | The Day 2 stage. Adopts the song handed over by the scan/import flow |
| `/sheet`, `/selftest` | Unchanged from Day 2 |

MusicXML/MXL never goes to a model: it is compiled and opened directly.

## Recognition pipeline (`server/recognition/`)

1. **Prepare** (`images.ts`): EXIF + user rotation, then the user's crop, size and blank checks.
2. **Overview**: one call finds systems, notation (printed/handwritten), lyrics, cut-off edges and photo problems. Photo problems come back as a recapture request, not a guess.
3. **Transcribe** each system at full resolution (`scan.printed` / `scan.handwritten`).
4. **Validate** deterministically (`music.ts`): beats per measure, pitches, ties, lyric alignment.
5. **Verify** only flagged measures with an independent model (`scan.verify`). Agreement → verified; a valid fix → corrected; otherwise the passage stays **unresolved** with both versions to audition.
6. **Build MusicXML** (`toMusicXml.ts`). Tempo is *printed* only when a number is on the page; a tempo word ("Mäßig") gives an editable *suggested* tempo.

Every model answer is validated against a Zod schema (`schema.ts`) before use.

## Automatic model selection (`server/routing/`)

Callers name a task; the server picks the model. Callers can never send a model name.

| Task | Default | Effort | Notes |
|---|---|---|---|
| `scan.printed` | `system.ai.gpt-6-3-astra` | high | falls back to the verifier model if unavailable |
| `scan.handwritten` | `system.ai.gpt-6-3-astra` | xhigh | |
| `scan.verify` | `system.ai.gemini-4-carbon` | high | 420 s timeout (slow on images) |
| `band.select` | `system.ai.gpt-6-2-sol` | medium | not deployed in this workspace → deterministic band stays |
| `chat.turn`, `music.arrange` | reserved for Compose | | |

Override per deployment with `CAROLOKE_ROUTE_<TASK>=catalog.schema.model[:effort]`.
The trace (`GET /api/caroloke/diagnostics`, dev only) records task, reason, model, effort, time, tokens and outcome — never prompts, images or lyrics.

## Saved songs

Lakebase schema `caroloke`: `songs`, `revisions` (MusicXML, corrections, passages, band, tempo) and `sources` (original photos). Scoped to the signed-in user.

## Validation (dev only, `scripts/eval/`, never shipped)

```
pnpm exec tsx scripts/eval/blind-test.ts run [ids]     # transcribe private scans, freeze outputs + hashes
pnpm exec tsx scripts/eval/blind-test.ts score <dir>   # only then compare against references
pnpm exec tsx scripts/eval/compare.ts <cand> <ref>     # one comparison
pnpm exec tsx scripts/eval/probe.ts <img> [x,y,w,h]    # one live read
```

Private scans and references live in `.tmp/private/` (git-ignored). References must be placed in `.tmp/private/refs/` by hand: the sandbox can't reach their source site. `score` refuses to run if a frozen output changed, and checks each reference against its manifest hash.

Comparison aligns the melody and all pitched notes as sequences (best transposition first), and reports pitch recall/precision, rhythm and lyric agreement, and the first differences by measure.

## Compose (Checkpoints F & G)

- **Where**: the *Compose* button in the Sing Along bar opens a side panel; the stage stays visible and the current mix keeps playing while a version is prepared.
- **Routing** (`server/routing/config.ts`): `chat.turn` → `system.ai.gpt-6-2-sol` low, `band.select` → Sol medium, `music.arrange` → `system.ai.gpt-6-3-astra` high. Style buttons call `music.arrange` directly. Sol is not served in this workspace (404), so Sol tasks try `system.ai.claude-haiku-5-5` (chat API) and then Astra, at the same effort. A backup that is not served, rate-limited or off-schema hands over to the next. Haiku currently has a workspace rate limit of 0, so Astra answers until that is raised. Override the list with `CAROLOKE_FALLBACK_SOL`.
- **Plan → music** (`shared/compose/`): Astra returns an `ArrangementPlan` (meter, tempo, per-section harmony, patterns, bass, voicings, fills, articulation, dynamics, melody placement). `compilePlan` rejects impossible bars, collisions, missing syllables and unsingable placements; one repair call gets the concrete errors; on failure the current version stays and Retry is offered. The client re-runs the same compiler before preview.
- **Turns**: one request id + base revision per turn; stale or duplicate replies are dropped. Settings changes are reversible patches (Undo). Key, speed, guide, seats, *Keep my singing rhythm* and version switches never call a model.
- **Compare**: plays the current line Original → new → Original → new.
- **Saved versions** (`caroloke.arrangements`, `server/storage/arrangements.ts`): per user and song, with score revision, prompt, plan, instruments, tempo map, meter, transposition, mixer, seed and engine version. Rename, duplicate, delete; replays flag drift if the engine renders differently. The practice song is saved to the library on first save.

## Audio evaluation (`window.caroloke.audioEval`, `/api/audio-eval`)

A callable loop that renders what the singer hears, lets a model listen, proposes a bounded
performance change and keeps it only if blind listening prefers it.

- **Render**: `client/src/music/audio/render.ts` drives the live synth, mixer, reverb and master
  through an `OfflineAudioContext` (same `playVoice`/`buildMaster`, no substitute synth), no
  count-in, 1.5 s tail, 48 kHz stereo. WAV PCM16 is uploaded; the browser keeps only handles.
- **Performance layer**: `shared/audio/performance.ts` (zod-bounded patch: dynamics, guide
  legato/breath/attack, piano/bass release, balance, room) → `client/src/music/performance/expression.ts`.
  Guide onsets never move; piano roll ≤ 12 ms. `EXACT` = identity. The practice default is
  `PRACTICE_DEFAULT` in `client/src/music/performance/defaults.ts`.
- **Hard checks** (every capture): 46 guide attacks, 46 syllables, 36 quarter notes, 22.500 s
  (30.000 s at 75 %), phrase starts 0 / 7.5 / 15 s, guide onsets ≤ 20 ms (scheduled and detected in
  a guide-only render), lyric sync ≤ 50 ms, 20-loop drift, same notes as written; plus clipping,
  clicks, dropouts, true peak, BS.1770 loudness per section.
- **Listener**: `ev.probe()` tests, in order, GPT-6.3 Astra with audio returned by a
  `listen_to_render` tool call, Astra with direct `input_audio`, and Gemini via Chat Completions
  `audio_url`, using a strike-count clip in both orders. Results are cached per workspace/model/API
  version (`.tmp`-style private storage, 12 h TTL for renders).
- **Compare**: unmodified loudness measured, then matched within 0.5 LU; two fresh blind
  contexts in swapped order. Adopt only if both orders prefer the candidate, no medium/high
  regression, all hard checks pass at 100 % and 75 %. Ties keep the previous default.
- **UI**: Practice options → *Improve playback* (Original / Suggested, instant phrase-aligned A/B).

```js
const ev = window.caroloke.audioEval
const routes = await ev.probe()
const base = await ev.capture({ song: "practice", range: "full", mix: "full", seed: 42, countIn: false })
const critique = await ev.listen({ renderId: base.id })
const take = await ev.improve({ baseId: base.id, reviewId: critique.id })
const test = await ev.compare({ a: base.id, b: take.id, blind: true, swapOrder: true })
const evidence = await ev.report({ runId: test.runId })
// also ev.play({ renderId }), ev.restore({ renderId }), ev.run({ song: "practice", maxCandidates: 2 })
```

**First evaluation (this build)**: baseline passed all hard checks (−11.4 LUFS, −4.8 dBTP, no
clips/clicks/dropouts). Critique: guide stops and restarts on each syllable in the opening; flat
intensity through the high middle line. Candidate 1 was preferred in both orders but lost 3 guide
attacks (an expression bug that shortened breaths, since fixed). After the fix, two candidates
(legato 0.55 / 0.32, small phrase arcs) were judged "virtually identical" in both orders → the
original stays the default (`PRACTICE_DEFAULT = EXACT`). Two renders of the same revision differ
by ≤ 1 LSB in ~0.02 % of samples (browser convolver float order); use `revision` as identity.
Next session: allow larger, still bounded, shaping (the proposer chose very small values).

## Known limits

- Choir scores: the guide voice is chosen automatically; picking a different guide part by ear isn't built yet.
- Raw image request bodies stall in the preview proxy chain (cause not diagnosed), so photos upload as base64 JSON (≤ 8 MB per page).

## Style arranger and live bands (checkpoint G)

- **Style buttons no longer call a model.** `POST /compose/arrange` runs `arrangeStyle()` (`shared/compose/arranger.ts`, `style-arranger/1`): the style's patterns, voicings and fills applied to this song's melody, phrases and chords, then checked by `compilePlan`. The same song and style always give the same plan. Chat requests still go through `music.arrange`.
- **Styles:** K-Pop · First Snow (4/4, 120, break before the chorus, side-chain duck), Reggae One-Drop (82), Calypso (106, steelpan, congas, cowbell), Samba (2/4, 104, surdos, pandeiro, ganzá, agogô, cavaquinho), Waltz (3/4, 144, pizzicato cello, spiccato violas, arco violins).
- **New seats:** Lead (glass pluck, steelpan, violins), Rhythm (muted/clean guitar, cavaquinho, violas), Hand drums. Plans may leave them empty.
- **Plan schema additions** (`compose-engine/2`): per-hit `tech` (up, down, mute, arco, spicc, pizz, roll, damp, ghost, echo, open…) and `oct`; section `hook/rhythm/hand` and `shape`; `breaks` (backing silence windows); `feel` (seed, humanize, duck).
- **Sound** (`caroloke-synth/2`, `client/src/music/audio/voices.ts`): Karplus-Strong plucks, FM glass, detuned saw pad, resonant dance bass, modal steelpan, 3-player string sections, band percussion; ping-pong echo bus and kick ducking of bass, pad and guitar. Older plans render as before.
- **Stage:** K-Pop lights the stage icy blue in verses and pink-gold in the chorus.
- Tests: `client/src/music/__tests__/checkpointG.kpop.test.ts` (timings, break, four-on-the-floor, one-drop, surdo, waltz articulations, keep-rhythm, determinism).
