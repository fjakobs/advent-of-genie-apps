# Day 7 — Prompts

Everything typed into Genie app builder while building `gaoc-day-14`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## Session 1 (2026-12-04): Build a Databricks App…

### 2026-12-04 17:01 UTC

_Attached: [`advent-of-genie-design-system.txt`](<../shared/advent-of-genie-design-system.txt>)_

Build a Databricks App for Advent of Genie Apps called “Santa’s Aurora Observatory — Is It Safe to Fly?” using the existing shared design system and Databricks AppKit conventions.

STORY  
Santa is preparing his sleigh for a global delivery flight. His chief space-weather elf monitors Earth’s geomagnetic activity, solar radiation storms and radio blackouts. Help Santa understand imported observed conditions and make a fictional GO / CAUTION / HOLD decision.

EXPERIENCE  
Make this a flagship WOW app, not a conventional dashboard. The main experience is a beautiful, full-screen, interactive 3D Earth viewed from space. Use Three.js and custom GPU shaders where useful. Start with a cinematic view of the Arctic, with the North Pole marked as Santa’s headquarters. Users can smoothly rotate and zoom the Earth, reset the camera and pause rotation. Include geographically aligned land/ocean textures, realistic sunlight and a day/night terminator, city lights on the night side, atmospheric glow, stars and flowing green/violet auroral curtains around both magnetic polar regions. Bundle appropriately licensed assets with attribution; avoid runtime dependencies on external asset servers. Prioritize a spectacular Earth over secondary features. No ground-level scene, separate solar system view or forecasting.

Render auroras procedurally in real time, using Kp to drive illustrative brightness, width and equatorward expansion. Use a magnetic-pole approximation rather than treating geographic poles as exact magnetic poles. Smoothly animate changes and use tasteful bloom. Clearly label the aurora as an illustrative Kp-driven visualization, not measured geographic intensity or a physical forecast. Do not imply that bright auroras themselves are a flight hazard.

FLIGHT READINESS  
Place a compact mission-control overlay on the globe with a prominent status answering “Is it safe for Santa to fly?” Show G (geomagnetic storms / navigation), S (solar radiation storms / exposure), R (radio blackouts / communications), each with its current severity and a short explanation. Display the latest imported Kp, observation times, NOAA attribution and snapshot age.

Use deterministic fictional rules: max(G,S,R) = 0 means GO; 1–2 means CAUTION; 3–5 means HOLD. If required observations are missing or invalid, show UNKNOWN. Evaluate imported observations as of their observation time, not as a current flight clearance. Clearly display snapshot age; do not imply that old data represents current conditions. Treat these rules as demo policy, not operational aviation standards. Never show missing values as zero. GO means no elevated space-weather concern under Santa’s toy rules; it is not a guarantee of flight safety. Make clear that this is an educational Christmas experience, not aviation advice. Do not calculate actual radiation dose or geographic risk from global indices.

DATA  
Use the existing Unity Catalog Delta tables in main.gaoc:  
- main.gaoc.space_weather_scales — imported observed G, S and R levels, severity descriptions and timestamps.  
- main.gaoc.planetary_kp — imported historical observed Kp measurements and timestamps.  
Inspect the actual table schemas and available observation periods before implementing queries. Use the configured SQL warehouse and app identity through the backend. Read the latest imported scales row and available Kp history. Display UTC observation timestamps and snapshot age. This is a one-time import, not a live feed. Do not create ingestion jobs, recurring pipelines, automatic polling or runtime NOAA calls. Do not consume forecast data.

MODES  
1. Observation snapshot: latest imported NOAA-derived observations and readiness status as of the snapshot. This must be the default.  
2. Replay: scrub the recent Kp timeline and watch the globe change. Show historical G/S/R and readiness only if matching historical scale snapshots are available; otherwise mark them unknown. Display the selected time and never label replay as live.  
3. Storm lab: allow independent G, S, R sliders (0–5) and a Kp slider (0–9); update readiness and visuals immediately. Provide illustrative presets for quiet conditions, geomagnetic storm, radiation storm and radio blackout. Clearly label all simulated values and avoid implying the presets are historical events. Reset to observation snapshot in one click.

AI MISSION BRIEFING  
Use Databricks Model Serving to generate a short, friendly explanation from the selected mode’s actual inputs: what is happening, which sleigh systems might be affected, and what Santa should do in the fictional scenario. Keep the readiness decision deterministic, not LLM-generated. Never invent measurements or future conditions. Refresh the briefing on request or meaningful state changes; avoid calling the model on every slider movement. Provide a deterministic explanation if the model endpoint is unavailable. Optionally add an “Ask the chief elf” interaction if time permits.

DESIGN  
Follow the existing shared Advent header and design system. The rest of the interface should be immersive: midnight-blue space, emerald and violet auroras, subtle gold Christmas accents and restrained translucent overlays. The Earth must dominate the screen. Avoid dense cards, oversized metrics, generic dashboards and excessive holiday decorations. Make controls accessible, responsive and usable on smaller screens. Provide reduced-motion support and a lower-quality graphics mode; degrade gracefully if WebGL is unavailable.

ACCEPTANCE  
- Real interactive 3D Earth, not a static image or video.  
- Day/night illumination and smoothly animated auroras.  
- Imported observations genuinely read from the provided Delta tables, with visible source timestamps.  
- No forecast features or runtime external NOAA calls.  
- Fictional readiness rules work independently of AI; missing or invalid data shows UNKNOWN; snapshot age is explicit.  
- Replay and storm lab are explicitly separated from the observation snapshot.  
- Changing Kp visibly changes the globe; changing G/S/R changes readiness according to the rules.  
- AI briefing uses only selected inputs and does not override readiness.  
- Test quiet, severe, old snapshot, unavailable data, model failure, mode switching and WebGL fallback.

Aim for a half-day to one-day build. Prioritize excellent Earth rendering, imported data, readiness and storm lab. If necessary, defer replay and the optional conversational interaction rather than compromising the core experience. Inspect the existing project and available resources before implementing. Report any missing assets, warehouse permissions, model configuration or deviations from these requirements rather than silently replacing imported observations with mock data.

### 2026-12-04 17:06 UTC

_Clicked: Use this look: C_

### 2026-12-04 17:07 UTC

_Clicked: Connect my app's data._

### 2026-12-04 17:37 UTC

_Selected element: `<div>` at `client/src/pages/home/HomePage.tsx:548:525` ("Is it safe for Santa...")_

all these controls are obscuring the most interesting part of the animation. need to move them to the side

### 2026-12-04 17:40 UTC

_Selected element: `<div>` at `client/src/pages/home/HomePage.tsx:551:1027` ("Observation snapshot...")_

this panel is too heigh. it also obscures too much

### 2026-12-04 17:43 UTC

_Selected element: `<p>` at `client/src/pages/home/HomePage.tsx:974:9` ("Illustrative aurora ...")_

delete this

### 2026-12-04 17:50 UTC

how can we make the rendering even more impressive?

### 2026-12-04 17:51 UTC

it only needs to be fast on my machine. start with 1, 2, and 3

### 2026-12-04 21:31 UTC

/deploy

### 2026-12-05 11:43 UTC

_Attached: [`R4RTasXYHcwaCjFoV2r4m6-650-80.jpg.webp`](<attachments/R4RTasXYHcwaCjFoV2r4m6-650-80.jpg.webp>)_

I want the polar lights to have more volume and extrude into space instead of just being a flat texture. somehing like on this picture:

### 2026-12-05 12:58 UTC

add two things

1. a /design route which only shows the main 3d scene and controls to manually configure them. then add an internal endpoint you can call to read out the changed values and update the defaults in the code. capture this flow in claude.md

2. a loading indicator on the main view so i know when it's done. also remove the quality and reduced mosion toggle buttons

### 2026-12-05 13:11 UTC

apply tuned values

### 2026-12-05 13:12 UTC

take the initial rotation from where it is now

### 2026-12-05 13:15 UTC

wait for loading to complete before rendering the earch. starry background can already be rendered

### 2026-12-05 13:17 UTC

_Selected element: `<p>` at `client/src/pages/home/HomePage.tsx:588:1746` ("NOAA SWPC data, impo...")_

just list the data sources. no need to add extra explainantion

### 2026-12-05 13:18 UTC

_Selected element: `<div>` at `client/src/pages/home/HomePage.tsx:598:670` ("Is it safe for Santa...")_

center the earch horizontally between the right edge of this element and the left edge of the right info panel

### 2026-12-05 13:20 UTC

_Selected element: `<p>` at `client/src/pages/home/HomePage.tsx:484:68` ("Old snapshot: this s...")_

remove this as well

### 2026-12-05 13:20 UTC

always start at this time of day. the view is dramatic

### 2026-12-05 13:22 UTC

i mean when it is mostly night with the sun glow n the back

## Session 2 (2026-12-05): Enhance the existing 3D Earth rendering in Santa's Aurora…

### 2026-12-05 13:23 UTC

Enhance the existing 3D Earth rendering in Santa's Aurora Observatory. Focus exclusively on making the globe more visually spectacular, immersive and realistic. Preserve all existing functionality, UI layout, space weather visualizations and flight-readiness logic.

**NASA imagery**

The following NASA imagery has already been downloaded to the Unity Catalog volume `main.gaoc.earth_assets`:

- `/Volumes/main/gaoc/earth_assets/black_marble_color.jpg`  
- `/Volumes/main/gaoc/earth_assets/black_marble_grayscale.jpg`  
- `/Volumes/main/gaoc/earth_assets/blue_marble.jpg`  
- `/Volumes/main/gaoc/earth_assets/metadata.json`

Inspect the available assets and their metadata. Do not download them again.

**Hybrid Earth rendering**

Combine photorealistic textures with GPU-rendered light particles:

- Use Blue Marble for the daytime Earth surface.  
- Use Black Marble as an emissive nighttime city-light texture.  
- Derive a geographically accurate, weighted point cloud from illuminated pixels in the high-resolution Black Marble grayscale image.  
- Use the point cloud to add subtle three-dimensional depth, parallax and luminosity to cities at night.  
- Vary particle brightness and size according to the source pixel intensity.  
- Keep the underlying Earth surface visible and photorealistic.  
- Ensure all textures, particles and existing space weather visualizations are geographically aligned.

**Lighting and atmosphere**

- Create a smooth, physically plausible day/night terminator.  
- Gradually illuminate city lights as locations enter darkness.  
- Render city lights in warm white and subtle golden tones.  
- Add atmospheric scattering, a thin blue atmospheric halo and a subtle twilight glow.  
- Add selective bloom to bright city lights and auroras without washing out the Earth surface.  
- Preserve dark oceans and sparsely populated regions.  
- Keep the aurora visually distinct from artificial lights and ensure it remains the primary visual highlight.

**Cinematic experience**

Create a premium, cinematic experience inspired by real orbital footage rather than a conventional data visualization.

- Smooth camera movement and transitions.  
- Subtle depth and parallax when orbiting the globe.  
- Rich geographical detail when zooming in.  
- Experiment with an elegant introductory animation in which luminous city-light particles assemble into Earth before the photorealistic surface emerges.  
- Avoid excessive bloom, artificial flickering, exaggerated vertical spikes and distracting effects.

**Performance**

- Preprocess the original NASA imagery into optimized rendering assets where necessary.  
- Generate multiple texture resolutions and point-cloud densities.  
- Start with an 8K texture and approximately 250,000 light points. Experiment with higher densities if performance permits.  
- Render particles efficiently using GPU shaders and buffer geometry rather than individual meshes.  
- Correctly occlude particles on the far side of Earth and suppress their visibility on the illuminated side.  
- Adapt rendering quality to device capabilities.  
- Target smooth 60 FPS on capable desktop devices.  
- Cache preprocessed assets. Do not repeat expensive preprocessing on application startup.  
- Serve all assets through the application without external runtime dependencies.

**Visual quality**

The desired result is a beautiful, photorealistic planet with millions of city lights appearing to glow organically across its surface, a delicate atmosphere and spectacular animated auroras.

The point cloud should enhance the realism and depth of the globe rather than turn it into an abstract hologram.

Use visual judgment to balance texture brightness, particle density, atmospheric effects and aurora intensity. Prioritize a coherent, cinematic result over maximizing the number of effects.

**Scope and constraints**

- Do not redesign the existing application.  
- Do not introduce additional UI controls or panels.  
- Do not change the existing data model or business logic.  
- Do not import additional scientific datasets.  
- Do not create scheduled jobs or recurring ingestion pipelines.  
- Preserve the original NASA assets.  
- Include appropriate NASA imagery attribution.

Inspect the existing rendering implementation first, then incrementally enhance it. Validate the visual quality and performance of the result, including texture alignment, particle occlusion, day/night transitions and interaction with the existing aurora shaders.

### 2026-12-05 13:23 UTC

add a section to the /design view to tweak the rendering of the lights

### 2026-12-05 13:32 UTC

also blend over the lighs in the early/late daytime

### 2026-12-05 14:45 UTC

apply values from designer

### 2026-12-05 14:47 UTC

the initial timing is off don't start the intro animation until 1second AFTER the loading screen has closed

### 2026-12-05 14:47 UTC

add a deisgn control to adjust the flicker of the city lights

### 2026-12-05 14:52 UTC

_Selected element: `<li>` at `client/src/pages/home/HomePage.tsx:674:1839` ("Planetary Kp index")_

add the nasa night light sources and remove the sources and credits icon

### 2026-12-05 14:53 UTC

_Attached: [`Screenshot 2026-12-05 at 15.51.25.png`](<attachments/Screenshot 2026-12-05 at 15.51.25.png>)_

fix this rendering glitch

### 2026-12-05 14:59 UTC

Apply values from designer

### 2026-12-05 15:04 UTC

Add NASA Blue Marble to the sources

### 2026-12-05 15:08 UTC

Enhance the existing aurora rendering with dynamic, expanding auroral ovals driven by the existing Kp value.

As geomagnetic activity increases:

- Expand both northern and southern auroral ovals toward lower magnetic latitudes.  
- Increase the width, height, brightness and complexity of the auroral curtains.  
- Introduce more pronounced folds, flowing ribbons and turbulence.  
- Transition from predominantly emerald-green emissions to richer green, violet and subtle red tones during extreme storms.  
- Create subtle atmospheric illumination around the auroras.

At Kp 0–4, keep the auroras relatively narrow and concentrated around the magnetic poles. At Kp 5–9, progressively expand them toward lower latitudes, culminating in a spectacular G5 storm.

**Rendering requirements**

- Render auroras as flowing, three-dimensional atmospheric curtains, not flat glowing rings.  
- Center the ovals around the magnetic poles rather than the geographic poles.  
- Smoothly interpolate all visual properties when Kp changes.  
- Make the expansion and contraction gradual, organic and fully reversible.  
- Use GPU shaders and procedural animation.  
- Maintain visual coherence with the NASA Black Marble city lights and existing atmospheric rendering.  
- Keep the Earth geographically recognizable, even during extreme storms.  
- Avoid excessive bloom, oversaturation and abrupt transitions.

Use the existing simulation controls. Do not introduce additional UI controls, magnetic field lines, charged particle streams or city-light excitation effects.

Preserve all existing functionality, layout, data sources and flight-readiness logic.

The auroral expansion should be scientifically inspired but does not need to be a physically accurate simulation.

Test the rendering across the entire Kp range and from multiple camera angles, particularly from directly above the poles and from a low-angle orbital perspective.

### 2026-12-05 15:18 UTC

this looks terrible. revert to the previous version

## Session 3 (2026-12-05): Enhance the existing Earth rendering with **geographically…

### 2026-12-05 15:27 UTC

Enhance the existing Earth rendering with **geographically anchored energy waves** driven by the existing geomagnetic activity / Kp value.

The effect should feel like large-scale electromagnetic disturbances traveling across the planet during stronger geomagnetic storms. It must remain visually elegant, geographically coherent and secondary to the auroras.

**Concept**

Use the existing NASA Black Marble–based nighttime rendering and GPU-rendered city-light particle layer to create luminous disturbance waves that sweep across the globe during elevated storm conditions.

These waves should appear anchored to the Earth’s surface and follow the curvature of the globe. They should not behave like screen-space overlays or random abstract effects.

**Behavior by storm intensity**

- **Kp 0–4:** no visible energy waves, or only extremely subtle dormant motion.  
- **Kp 5–6:** faint, slow-moving waves appear at high latitudes, primarily near the auroral regions.  
- **Kp 7:** waves become clearly visible and travel farther from the poles.  
- **Kp 8–9:** dramatic but still tasteful planetary-scale waves propagate across large portions of the night side of Earth.

**Rendering requirements**

- Anchor the waves geographically to the globe so they move over real surface locations.  
- Make the waves travel across the Earth’s surface curvature rather than through flat 2D space.  
- Prefer waves that originate in or near the auroral regions and propagate outward toward lower latitudes during stronger storms.  
- Keep the effect strongest on the night side of the planet and visually coherent with the Black Marble city lights.  
- Use luminous, semi-transparent color treatment inspired by geomagnetic energy: subtle emerald, cyan, blue and occasional violet accents.  
- Keep the effect clearly distinct from the auroras. Auroras remain atmospheric curtains above the planet; energy waves are surface-anchored or near-surface disturbances.  
- Modulate nearby city-light particles and/or emissive nighttime lights as waves pass:  
  - slight temporary increase in glow  
  - subtle change in brightness  
  - optional tiny radial displacement or shimmer  
- Ensure the modulation is localized and temporary, not a permanent global brightness shift.  
- Preserve dark oceans, landmasses and geographical readability.  
- Correctly occlude the waves on the far side of Earth.  
- Fade or suppress the effect on the daylight side.  
- Use smooth, organic animation with no abrupt popping, flashing or hard edges.

**Implementation guidance**

- Implement the waves primarily in GPU shaders.  
- Use world-space or globe-space coordinates so the effect remains locked to the Earth as the camera moves.  
- Drive the effect with a small number of coordinated parameters such as:  
  - storm intensity  
  - wave origin latitude/longitude or polar source region  
  - propagation speed  
  - wave width  
  - falloff  
  - brightness multiplier  
- Use one or more traveling bands, ripples or pulse fronts that can wrap naturally around the spherical surface.  
- Allow multiple overlapping waves at high Kp, but keep the result clean and cinematic.  
- Consider subtle noise or distortion so the wavefronts feel energetic rather than perfectly mechanical.

**Visual style**

- The result should look like elegant electromagnetic disturbance pulses moving across a real Earth at night.  
- Avoid turning the globe into a sci-fi hologram.  
- Avoid exaggerated vertical spikes, random lightning, screen-space lens effects, heavy flicker or visual clutter.  
- Keep the globe beautiful and recognizable at all times.

**Scope constraints**

- Do not add new UI controls.  
- Do not add magnetic field lines, charged particle streams or other new storm effects in this change.  
- Do not change the existing application layout, data model or flight-readiness logic.  
- Reuse the existing Kp-driven simulation or observation state.  
- Preserve all existing aurora rendering and ensure auroras remain the main visual highlight.

**Validation**

Inspect the result across the full Kp range and from multiple camera angles.

Specifically verify:  
- the waves stay locked to geographic locations on the globe  
- the waves follow Earth’s curvature convincingly  
- the effect is strongest at higher storm levels  
- the effect complements rather than overwhelms the auroras  
- city-light modulation is subtle and attractive  
- the rendering remains smooth and interactive

Treat this as an artistic, scientifically inspired effect rather than a literal physical simulation.

### 2026-12-05 15:49 UTC

_Selected element: `<p>` at `client/src/pages/home/HomePage.tsx:674:1218` ("Written by AI (Datab...")_

remove

### 2026-12-05 15:50 UTC

_Selected element: `<p>` at `client/src/pages/home/HomePage.tsx:668:2739` ("Only 2 imported G/S/...")_

remove

### 2026-12-05 15:55 UTC

_Selected element: `<span>` at `client/src/components/AdventHeader.tsx:43:9` ("DAY 01 / 24")_

this is day 14

### 2026-12-05 16:01 UTC

_Attached: [`dgfiLUPHSnFZ5mqHc0q3EGq0b7OHlCX5fKDHxMIKHgyaSNV32da_K4f_zj-0o0J_R5rd9E9i9GHAp27nGvf87JG4mfoPFvvn2a0rf3FOd8ozVMyhpPhD3ZKCO4rEZnn2Mke8dX9AJXoBnu10g0UIlDJzMfxDq8oeG2TWJuJmki3gej4JP5txguIdBskO0ZWq.jpeg`](<attachments/dgfiLUPHSnFZ5mqHc0q3EGq0b7OHlCX5fKDHxMIKHgyaSNV32da_K4f_zj-0o0J_R5rd9E9i9GHAp27nGvf87JG4mfoPFvvn2a0rf3FOd8ozVMyhpPhD3ZKCO4rEZnn2Mke8dX9AJXoBnu10g0UIlDJzMfxDq8oeG2TWJuJmki3gej4JP5txguIdBskO0ZWq.jpeg>)_

flares should look more like this

### 2026-12-05 16:22 UTC

make the loops look more like on the screenshot. a bit thicker with a glow

### 2026-12-05 16:25 UTC

this looks better but we need to tone it down a bit and the have to move slowly

### 2026-12-05 16:28 UTC

make them fade out as they get farther away from earch. also reduce the number.

### 2026-12-05 16:31 UTC

remove the polar lights from the south pole. those are distracting
