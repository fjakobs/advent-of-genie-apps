# Day 20 — Prompts

Everything typed into Genie app builder while building `infinite-snow-globe`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-12-18 08:34 UTC

Build **The Infinite Snow Globe**, a visually spectacular, real-time 3D Christmas experience as part of Advent of Genie Apps.

Start from the existing AppKit template with a Node.js backend and React frontend. Use Three.js with TypeScript for the 3D rendering. The experience should feel like a polished cinematic demoscene production, not a conventional business application.

\## Core concept

The camera starts outside a beautiful glass snow globe containing a miniature Christmas world. It approaches the globe, flies through its glass surface and seamlessly enters the miniature world at full scale.

During its journey through that world, the camera discovers another snow globe containing a different world. It flies into that globe and repeats the experience.

Create three distinct worlds that form a genuinely seamless, infinitely repeating 90-second loop.

\## The three worlds

\### 1. The Alpine Village

A romantic snow-covered Alpine village at blue hour.

- Majestic mountains, snow-covered pine forests and traditional wooden chalets.  
- Warm glowing windows, illuminated Christmas decorations and a festive market square.  
- Falling snow, chimney smoke and miniature animated inhabitants.  
- The camera descends from above the mountains, glides between rooftops and approaches the Christmas market.  
- On a wooden market stall sits a snow globe containing the Frozen Kingdom.

\### 2. The Frozen Kingdom

An extraordinary Arctic fantasy landscape.

- Monumental translucent ice formations, frozen waterfalls and a crystalline palace.  
- A reflective frozen lake surrounded by snowy mountains.  
- Animated green and purple auroras illuminating the landscape.  
- Volumetric light, sparkling ice particles and atmospheric mist.  
- The camera skims across the frozen lake, weaves between ice formations and approaches an illuminated pedestal.  
- On the pedestal sits a snow globe containing the Clockwork Workshop.

\### 3. The Clockwork Workshop

Santa's magical mechanical toy factory.

- An intricate wooden workshop filled with enormous brass gears, moving machinery, miniature trains and toys.  
- Warm golden lighting contrasting with the previous icy environment.  
- Animated conveyor belts, pistons, rotating gears and mechanical Christmas decorations.  
- The camera flies through the machinery, follows a moving toy train and approaches a toy maker's workbench.  
- On the workbench sits the original Alpine Village snow globe, completing the infinite loop.

\## Snow globe rendering and transitions

The globes are the signature visual feature. Invest significant effort in making them beautiful and convincing.

- Render physically inspired glass with realistic reflections, Fresnel effects, refraction and subtle imperfections.  
- Give each globe a beautifully crafted base matching its surrounding environment.  
- Render a live, animated version of the destination world inside each globe using an offscreen render target and portal camera.  
- The miniature scene must respond correctly to the viewing angle and exhibit genuine 3D parallax. Do not use static images or screen-aligned billboards.  
- As the main camera approaches the glass, progressively transition from miniature-world rendering to full-scale destination-world rendering.  
- Use corresponding portal coordinate systems to transform camera position, orientation and movement between worlds.  
- Match the framing, perspective, lighting and animation state on both sides of the transition.  
- Add a subtle refraction ripple when crossing the glass surface, but do not use a fade to black, white flash or other effect that hides an abrupt scene change.  
- The viewer should genuinely feel that they are flying through the glass and entering the world.

Implement the illusion of infinite recursion using the three reusable scenes. Only render the active world and the required nested destination world. Bound the depth of nested portal renders and reduce their resolution when sufficiently distant.

\## Cinematic camera system

Create a continuous, approximately 90-second camera journey, with around 30 seconds per world.

Use spline-based camera trajectories with independently controllable position, orientation, field of view and movement speed.

- Start outside the Alpine Village globe on the workshop's workbench.  
- Slowly approach the globe from an angle that showcases its glass, base and miniature contents.  
- Fly through its surface and continue exploring the world.  
- Reveal the next globe naturally within the environment.  
- Alternate between spectacular wide landscape views and intimate close-up flythroughs.  
- Maintain continuity of camera position, direction and perceived velocity across all transitions.  
- Avoid jerky movements, abrupt rotations, geometry intersections and excessive speed.

The last moment of the Clockwork Workshop sequence must connect perfectly to the first moment of the Alpine Village approach. The entire composition must loop without any visible reset.

\## Visual quality

Aim for premium cinematic 3D visuals with a magical, slightly stylized aesthetic. Each world should have its own distinctive color palette, lighting and atmosphere while maintaining a consistent artistic style.

Use:

- Physically based materials.  
- Environment lighting and reflection maps.  
- Directional and local lights with carefully configured shadows.  
- Atmospheric fog and volumetric light effects.  
- Bloom, tone mapping and subtle depth of field.  
- GPU-efficient instanced geometry for trees, snowflakes and repeated objects.  
- Procedurally generated terrain and animated environmental effects.  
- High-quality textures and detailed 3D geometry.

Use available image generation capabilities to create textures, environment maps and supporting visual assets when useful. Use appropriately licensed 3D assets where available.

Do not rely on simplistic primitive geometry, flat-colored objects or generic particle effects as the main visual attraction. The environments should feel rich, layered and handcrafted.

\## Project architecture

Keep the rendering engine independent from React. React should manage the application shell, presentation controls and authoring interface.

Organize the project into independent modules:

- `engine/` — renderer, lighting utilities, asset management, post-processing and performance management.  
- `engine/portals/` — reusable snow globe geometry, glass materials, portal cameras, render targets and transition logic.  
- `scenes/alpine-village/`  
- `scenes/frozen-kingdom/`  
- `scenes/clockwork-workshop/`  
- `cinematic/` — camera paths, timeline, interpolation and loop orchestration.  
- `audio/` — procedural soundtrack and environmental audio.  
- `editor/` — development and scene authoring tools.

Each scene should expose a consistent interface for creation, initialization, animation updates, disposal, camera paths and portal entry/exit transforms.

Use a shared, deterministic cinematic clock to drive animations and camera movement. All major animations should support seeking and restarting.

Use the Node.js backend for serving assets and optionally persisting authoring settings. No database or AI inference is required during presentation playback.

\## Presentation and authoring modes

Provide two distinct modes.

**Presentation mode:**

- Full-screen cinematic rendering.  
- Use the Advent of Genie Apps design system for the shared header and general branding only.  
- Minimal, automatically hiding playback controls.  
- Play/pause, restart, fullscreen and mute.  
- Hide all development controls during playback.

**Authoring mode:**

- Preview each scene independently.  
- Switch between cinematic camera and free camera.  
- Scrub through the complete timeline.  
- Preview individual globe transitions.  
- Edit camera waypoints, orientations, field of view and timing.  
- Visualize camera splines and portal transforms.  
- Adjust lighting, atmospheric effects, particle density and post-processing.  
- Save and restore scene configurations.  
- Display FPS, frame time, draw calls and renderer statistics.

\## Sound

Create an original continuous soundtrack using Web Audio or original audio assets.

Give each location a distinct musical character:

- Alpine Village: warm, orchestral Christmas atmosphere.  
- Frozen Kingdom: ethereal ambient textures and crystalline bells.  
- Clockwork Workshop: playful rhythmic mechanical sounds.

Blend the musical themes and environmental sounds seamlessly during transitions. Audio should respect browser autoplay restrictions.

\## Performance

Target smooth 60 FPS playback on modern desktop computers.

Preload assets and compile required shaders before they become visible. Use adaptive render resolution, instancing, level-of-detail geometry and appropriately sized portal render targets.

Avoid unnecessary React rerenders, per-frame allocations and unbounded GPU resource usage. Repeated loops must not cause memory growth or performance degradation.

\## Implementation strategy

Build incrementally:

1. First establish the rendering engine, reusable snow globe portal system and seamless camera transitions using simple placeholder worlds.  
2. Verify that the three-world loop works indefinitely without discontinuities.  
3. Build and polish each world independently.  
4. Refine the camera choreography and portal transitions.  
5. Add environmental animation, post-processing and audio.  
6. Test the complete experience over multiple consecutive loops and optimize performance.

Do not compromise the core illusion by prioritizing decorative UI over rendering quality.

The final result should be an unforgettable continuous journey through three magical Christmas worlds, with each world revealing another world hidden inside itself.

## 2026-12-18 09:35 UTC

continue

## 2026-12-18 09:35 UTC

resume

## 2026-12-18 09:41 UTC

the worls are still a bit sterile and regular. add more details

## 2026-12-18 09:41 UTC

the floor of the ice world is too regular

## 2026-12-18 10:00 UTC

in the christmas village make sure to not fly through any objects

## 2026-12-18 10:16 UTC

Fix the dark cliff behind the ice palace

## 2026-12-18 10:33 UTC

Turn on the new workshop clutter

## 2026-12-18 10:46 UTC

the village is very low poly - especially from close up. also all of the wood textures look very flat. maybe use some bump mapping

## 2026-12-18 11:18 UTC

make the landscape of the village more interesting. more forest, maybe a river. be creative

## 2026-12-18 11:18 UTC

now make the big christmas tree pretty. it's roo regular and needs a lot more detail and randomness

## 2026-12-18 12:52 UTC

resume

## 2026-12-18 14:29 UTC

improve the snow on the roofs of the houses in the village and add more details to the church since we are flying by so closely

## 2026-12-18 14:29 UTC

when flying into the globe with the room we awkwardly zoom into the roof. make it so that we fly into the room without having the roof cover the top of the screen

## 2026-12-18 14:32 UTC

the workshop still looks boring, flat. not enough detail. tree i plain

## 2026-12-18 15:06 UTC

_Attached: [`databricks-logo-overlay.md`](<../shared/databricks-logo-overlay.md>)_

add the databricks logo overlay. remove the top right badge.

## 2026-12-18 15:06 UTC

I'm seeing really ugly flicker now.

## 2026-12-18 15:17 UTC

_Attached: [`Screenshot 2026-12-18 at 16.17.42.png`](<attachments/Screenshot 2026-12-18 at 16.17.42.png>)_

this is how flicker looks

## 2026-12-18 15:17 UTC

i think it came with the logo

## 2026-12-18 15:50 UTC

it's still flickering. add an option to disable the logo to check if that helps

## 2026-12-18 15:50 UTC

random black rectangles appeat on the screen

## 2026-12-18 15:51 UTC

it;s also in the village

## 2026-12-18 15:52 UTC

we could bisect to find the change that introduced it. I can tell you for each version if it flickers

## 2026-12-18 15:56 UTC

_Attached: [`Screenshot 2026-12-18 at 16.56.36.png`](<attachments/Screenshot 2026-12-18 at 16.56.36.png>)_

the lights are still square

## 2026-12-19 10:15 UTC

the flicker is still there. let's try bisecting

## 2026-12-19 10:19 UTC

flickers

## 2026-12-19 10:22 UTC

fisrt scnene flickers a bit

## 2026-12-19 10:24 UTC

no flicker

## 2026-12-19 10:24 UTC

large black rectangles flashng breifly

## 2026-12-19 10:38 UTC

i still see a little flicker. the screen turns black completeley in the first scene for a short moment. this only seems to heppen on the first run. subsequent runs don't show it

## 2026-12-19 10:38 UTC

make sure to pre-compile as much as possible

## 2026-12-19 10:54 UTC

we are good

## 2026-12-19 10:55 UTC

everthing pushed?
