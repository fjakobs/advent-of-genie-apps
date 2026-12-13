# North Pole Digital Twin — Prompts

Everything typed into Genie app builder while building `north-pole-command`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-12-13 14:53 UTC

_Attached: [`advent-of-genie-design-system.txt`](<../shared/advent-of-genie-design-system.txt>), [`image-generation.md`](<../shared/image-generation.md>)_

Build a Databricks app called **North Pole Digital Twin** — an interactive, real-time simulation of Santa’s North Pole operations on Christmas Eve.

The app should feel like a beautifully crafted retro isometric pixel-art simulation game, not a traditional business dashboard.

\## Visual direction

- Use high-quality, isometric pixel-art rendering inspired by classic games such as RollerCoaster Tycoon, Transport Tycoon and SimCity 2000.  
- Create a detailed, snow-covered North Pole campus at night, with warm illuminated windows, Christmas decorations, pine trees, snowy rooftops and gently falling snow.  
- Use crisp pixel-perfect rendering, consistent isometric projection, depth sorting and nearest-neighbor scaling. Avoid blurry textures, generic geometric buildings, emoji-based graphics or smooth vector illustrations.  
- Add rich ambient animations: chimney smoke, rotating machinery, walking elves, moving cargo sleds, conveyor belts and blinking lights.  
- Support smooth camera panning, zooming and focusing on individual buildings while preserving the isometric perspective.

**Use the provided design system only for the application header and general color palette. Do not apply its standard component layouts, cards, spacing or dashboard patterns to the simulation. The pixel-art world should have its own distinctive visual identity.**

\## The North Pole campus

Create five interconnected, visually distinctive facilities:

- **Toy Factory:** Manufacturing machines, smokestacks, conveyor belts and toy production.  
- **Wrapping Center:** Wrapping machines, ribbons and colorful gift boxes.  
- **Distribution Warehouse:** Loading docks, gift storage and cargo vehicles.  
- **Energy Center:** Generators, wind turbines, backup batteries and power distribution infrastructure.  
- **Sleigh Launch Terminal:** Santa’s sleigh, loading ramps, runway lights and a departure countdown.

Connect the facilities with snowy roads, conveyor belts, transport routes and power lines. Animate the movement of gifts between buildings and visually represent energy distribution.

The campus should feel alive even when the user is not interacting with it. Pay particular attention to environmental details and visual storytelling.

\## Digital twin simulation

Implement a genuine, interconnected, discrete-time simulation using synthetic data.

Model each facility with:

- Processing capacity and actual throughput  
- Input and output queues  
- Inventory  
- Energy demand and available power  
- Operational health  
- Configurable resource allocation

Gifts flow from the Toy Factory through the Wrapping Center and Distribution Warehouse to the Sleigh Launch Terminal. The Energy Center supplies power to all facilities.

Model material conservation, processing delays, transport capacity, energy constraints and downstream dependencies. Operational changes must produce meaningful, emerging consequences rather than scripted KPI changes.

The objective is to manufacture, wrap and load all required gifts before Santa’s departure deadline.

**The simulation state must directly drive the visual world:**

- Production throughput controls machinery and conveyor animation speed.  
- Backlogs appear as growing piles of gifts and waiting cargo vehicles.  
- Energy shortages cause windows to darken, power lines to flicker and machinery to slow down.  
- Facility failures visibly interrupt activity.  
- Recovery gradually restores lighting, movement and production.  
- Sleigh loading progress is reflected in the actual presents loaded onto the sleigh.

\## User interface

Make the isometric world occupy almost the entire available screen.

Keep the interface minimal:

- A compact header with the app name and essential global KPIs: gifts loaded, departure countdown, energy availability and projected departure delay.  
- Small, unobtrusive status indicators anchored to buildings.  
- Clickable buildings that open a compact contextual inspection panel.  
- Simulation controls for pause, resume, speed (1×, 4×, 16×, 60×) and reset.  
- An incident injection menu.  
- A contextual AI operations panel that appears when intervention is needed.

Avoid permanent large sidebars, excessive cards, gradients, unnecessary text and decorative dashboard elements. Communicate as much information as possible through the world itself.

\## Incident simulation

Support at least three interactive incidents:

- **Energy crisis:** A generator fails, reducing available power across the campus.  
- **Factory breakdown:** Manufacturing capacity drops, starving downstream facilities.  
- **Wrapping bottleneck:** Gift wrapping slows down, causing upstream inventory accumulation.

Incidents should propagate naturally through the simulation. Allow users to accelerate time and observe their consequences.

Make the energy crisis particularly dramatic: sections of the campus progressively go dark, machinery stops and the normally bustling North Pole becomes visibly quiet.

\## AI operations agent

Use Databricks AI Gateway to implement an AI-powered operations agent.

The agent receives structured simulation telemetry, facility dependencies, resource constraints and the departure deadline. It should diagnose root causes, identify bottlenecks and propose concrete recovery actions.

Supported actions should include:

- Activating backup energy reserves  
- Reallocating power between facilities  
- Shutting down nonessential consumers  
- Reallocating available workers  
- Adjusting processing and transport priorities  
- Activating available reserve production capacity

Return a concise diagnosis and a structured, machine-readable recovery plan. Validate proposed actions against simulation constraints before execution.

Provide an **Apply recovery plan** button. Executing the plan must modify the actual simulation state. The user should then watch the consequences unfold naturally in the pixel-art world.

Do not fake AI responses or guarantee that every recovery plan succeeds.

\## Databricks integration

- Host the application on Databricks Apps.  
- Use Lakebase for persistent simulation state, facility configuration, incidents, telemetry and intervention history.  
- Use AI Gateway for AI diagnosis and recovery planning.  
- Implement the authoritative simulation engine on the backend, with efficient live state updates to the frontend.  
- Keep high-frequency visual animation independent of backend update frequency.  
- Generate all required synthetic data automatically during initialization.

Use a performant Canvas 2D or PixiJS rendering engine with layered pixel-art sprites, tile-based terrain, consistent depth sorting and independently animated entities.

Organize visual assets and rendering logic separately from the simulation engine so that the artwork can be improved without changing business logic.

\## Demo experience

Optimize the application for a spectacular 90-second video demonstration.

Provide a reproducible initial scenario that starts with a bustling, fully illuminated North Pole and enough remaining production to demonstrate a meaningful crisis and recovery.

The intended demonstration is:

1. Reveal the beautiful, animated North Pole campus.  
2. Zoom into the facilities and observe gifts moving through the production chain.  
3. Inject an energy crisis.  
4. Watch the campus progressively go dark and supply-chain bottlenecks develop.  
5. Ask the AI operations agent to diagnose and resolve the crisis.  
6. Apply its recovery plan.  
7. Watch lights return, machinery restart, backlogs clear and gifts reach the sleigh.  
8. Complete the loading process and trigger a spectacular animated sleigh departure into the snowy night, leaving a sparkling trail behind.

Include a one-click reset to make the demonstration repeatable.

\## Implementation priorities

Prioritize visual quality, atmosphere and simulation-driven animations above feature breadth.

Build the application in this order:

1. A beautiful, detailed isometric pixel-art campus with convincing ambient animations.  
2. The interconnected production, logistics and energy simulation.  
3. Simulation-driven visual state changes.  
4. Incident injection and AI-powered recovery.  
5. The final sleigh launch sequence.

Do not spend time on historical dashboards, authentication screens, configuration editors or other secondary features.

The finished application should be delightful to watch, intuitive to interact with and technically credible as a digital twin. It should feel like a small, lovingly crafted simulation game powered by Databricks.

**The world is the interface.**

## 2026-12-13 14:53 UTC

looking great but the UI is a bit grainy

## 2026-12-13 15:51 UTC

i want smoother zoom

## 2026-12-13 15:59 UTC

_Attached: [`Screenshot 2026-12-13 at 16.59.40.png`](<attachments/Screenshot 2026-12-13 at 16.59.40.png>)_

fix

## 2026-12-13 15:59 UTC

add some elevation to make the map more interesting. do keep the isometric pixel art style
