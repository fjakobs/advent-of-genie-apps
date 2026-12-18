# Day 12 — Prompts

Everything typed into Genie app builder while building `fractalis-christmas`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-12-12 17:35 UTC

Build a Databricks app called **FRACTALIS — A Christmas Beyond Infinity**.

Create a spectacular, real-time, AI-directed 3D fractal experience inspired by high-end PC demoscene productions. Optimize everything for a visually impressive 90-second video demonstration rather than feature completeness.

\### Fractal rendering

Implement two genuine mathematical 3D fractal families using GPU ray marching with custom GLSL shaders and WebGL2/Three.js:

- **Mandelbox:** Monumental recursive architecture, infinite cathedrals, crystalline corridors and intricate mechanical structures.  
- **Mandelbulb:** Organic alien landscapes, recursive mountains and surreal, living mathematical structures.

Do not approximate fractals using conventional meshes, static images or prerecorded videos.

Prioritize exceptional rendering quality:  
- Soft shadows, ambient occlusion and atmospheric depth.  
- Orbit-trap colouring, reflective materials and emissive details.  
- Cinematic lighting, atmospheric fog, restrained bloom and tone mapping.  
- Deep blacks, strong contrast and an overwhelming sense of scale.  
- Adaptive rendering resolution to maintain smooth animation.

Create three exceptionally polished presets:  
1. **Frozen Cathedral** — monumental ice-blue crystalline architecture.  
2. **Golden Clockwork** — intricate golden metallic architecture with warm illumination.  
3. **Living Universe** — organic violet and gold fractal landscapes with subtle pulsating geometry.

\### Cinematic experience

Create a continuous, approximately 90-second audiovisual journey:

- **0–8s:** A crystalline fractal resembling a snowflake rotates in darkness. The camera approaches and dives into its structure.  
- **8–25s:** Reveal the Frozen Cathedral. Fly through enormous recursive architectural structures. Briefly reveal the FRACTALIS title.  
- **25–45s:** Transform the cathedral into Golden Clockwork through continuous mathematical parameter interpolation, evolving materials and lighting.  
- **45–55s:** Dive into a tiny recursive opening. Create a spectacular dimensional transition from Mandelbox to Mandelbulb.  
- **55–80s:** Fly through the Living Universe. Geometry, lighting and camera motion build towards a dramatic crescendo.  
- **80–90s:** Create a cinematic pullback or recursive portal illusion revealing the universe contained within a single crystalline snowflake. End with the subtitle “A Christmas Beyond Infinity”.

Use carefully choreographed camera paths that travel through the fractal environments rather than merely orbiting objects. Validate paths against the fractal distance estimator to avoid geometry intersections.

Transitions must feel like reality itself is transforming. Avoid conventional crossfades, abrupt scene changes and loading screens.

\### AI artistic director

Integrate Databricks AI Gateway to let the user direct the journey using natural language.

Example:

“Melt this frozen cathedral into a golden clockwork universe. Then take me somewhere where mathematics comes alive.”

Translate the instruction into a validated structured configuration controlling:  
- Actual fractal geometry parameters.  
- Colour palettes, materials and lighting.  
- Camera choreography.  
- Transition timing.  
- Musical intensity and instrumentation.

Use curated parameter ranges and tested camera paths to ensure visually coherent results. Do not generate arbitrary executable shader code. AI must influence the mathematical geometry, not merely change colours.

Include a beautiful default journey that works without AI inference. Keep all model calls outside the rendering loop.

\### Generative soundtrack

Create an original procedural soundtrack using Web Audio, inspired by 1990s tracker music and cinematic electronic compositions.

Start with delicate crystalline bells and atmospheric pads. Introduce rhythmic mechanical percussion and arpeggios during Golden Clockwork. Build towards a powerful electronic crescendo in the Living Universe.

Use a recurring musical motif throughout.

Synchronize geometry transformations, camera movement, lighting and visual accents with musical beats using a shared timeline. Audio should start after an appropriate user interaction.

\### User interface

Keep the interface exceptionally minimal and cinematic:  
- Fullscreen fractal canvas.  
- Elegant FRACTALIS typography.  
- A discreet natural-language prompt input.  
- Play/replay, pause, mute and fullscreen controls.  
- Hide all interface elements during presentation, with an easy way to restore them.

No dashboards, cards, explanatory paragraphs, conventional navigation or excessive UI decoration.

The Christmas theme should be subtle: crystalline snowflake structures, bells, winter lighting and a sense of wonder. Avoid cartoon Christmas decorations.

\### Developer tools

Include a hidden studio mode, accessible via a keyboard shortcut, for refining the demo:  
- Live fractal parameter controls.  
- Camera position, orientation and field of view.  
- Lighting and material controls.  
- Timeline scrubbing.  
- Scene and transition previews.  
- Export/import of complete journey configurations as JSON.

Organize the code into independent modules for fractal shaders, rendering, camera choreography, transitions, timeline, audio and AI direction. Keep scene-specific configurations separate. Document the architecture in `AGENTS.md`.

\### Scope and priorities

This is a visually ambitious but deliberately narrow app. Do not implement Lakebase, user accounts, galleries, multiplayer, external datasets or elaborate exploration features.

Prioritize in this order:  
1. Exceptional fractal rendering.  
2. Spectacular cinematic camera movement.  
3. Seamless mathematical transformations.  
4. Synchronized original soundtrack.  
5. AI artistic direction.  
6. Minimal polished UI.

First establish visually impressive, stable fractal presets and camera paths before building the complete journey. Test shader compilation, rendering performance, transitions and playback in the actual browser.

If implementation complexity or GPU performance becomes a problem, prioritize one extraordinary Mandelbox experience over two mediocre fractal implementations.

The finished result should feel like an award-winning real-time demoscene production, not a typical AI-generated web application.

## 2026-12-12 18:36 UTC

resume

## 2026-12-12 18:53 UTC

Fix the frame-rate reading in the studio

## 2026-12-12 20:21 UTC

rename to Fractalbricks

## 2026-12-12 20:21 UTC

also add the databricks logo overlay that i use in the gaoc-day24 app

## 2026-12-12 20:23 UTC

the overlay is in a session branch

## 2026-12-12 20:24 UTC

what is a good prompt?

## 2026-12-12 20:28 UTC

add buttons for different preset prompts. make sure to have christmas or winter styles

## 2026-12-12 20:32 UTC

when i click on the preset then pre-fill the prompt but don't start yet.

## 2026-12-12 20:35 UTC

polar night vaults is way too slow.

## 2026-12-12 20:35 UTC

it doesn't render inrealtime

## 2026-12-12 20:35 UTC

the frame aret is too low

## 2026-12-12 20:36 UTC

you can also pre-compute before we start

## 2026-12-12 20:37 UTC

don't pre-compute the full video

## 2026-12-12 20:38 UTC

do as much real time as possible

## 2026-12-12 20:48 UTC

show fps meter and make it toggle able by pressing f

## 2026-12-12 20:48 UTC

the framerate is stable but the animation is very janky

## 2026-12-12 20:51 UTC

let's aim for 30fps as target

## 2026-12-12 21:02 UTC

which scene is the soothest?

## 2026-12-12 21:04 UTC

don't make it jump to the beat. most people will watch with sound off

## 2026-12-12 21:04 UTC

and please revert to the initial scene and camera movement

## 2026-12-12 21:12 UTC

for the default cameraflow in liquid universe i want to have the fractal more in the center of the screen as opposed to only have it on the right bottom sid

## 2026-12-12 21:25 UTC

what contols if i can manually move the camera. most of the time the contrls are disabled

## 2026-12-18 08:30 UTC

create a re-usable skill for the databricks logo overlay so I can embed it in other apps. place the skill into the app code and commit it
