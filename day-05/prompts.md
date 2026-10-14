# Day 5 — Prompts

Everything typed into Genie app builder while building `aogc-day-5-2`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-10-14 13:28 UTC

_Attached: [`advent-of-genie-design-system.txt`](../shared/advent-of-genie-design-system.txt)_

Build Day 5: Santa's NYC Delivery Time Machine, a cinematic, full-screen animated map experience that brings Santa's historical deliveries across New York City to life.

Use the Databricks sample dataset samples.nyctaxi.trips, interpreting taxi trips as Santa's deliveries.

Core experience:

Make an immersive, full-screen NYC map the centerpiece of the entire application, with a beautiful dark nighttime aesthetic, glowing streets, and festive lighting.

Animate thousands of deliveries as glowing lights moving between pickup and drop-off locations, leaving beautiful trails across the city.

Create a mesmerizing visualization where delivery activity continuously flows across NYC, revealing patterns of movement and activity.

Include a time-machine control that lets users play, pause, rewind, fast-forward, and scrub through historical delivery activity.

Let users adjust playback speed, from watching individual deliveries unfold to seeing an entire day compressed into seconds.

Provide multiple visualization modes: animated deliveries, glowing activity heatmaps, and accumulated movement trails.

Let users freely zoom, pan, and explore NYC neighborhoods.

Visually reflect the passage of time through changes in lighting, atmosphere, and delivery intensity.

Show a small number of animated live statistics, such as deliveries completed, total distance traveled, and busiest neighborhood.

Occasionally surface playful Santa-themed observations about unusual activity or interesting patterns.

Visual experience:

The map should occupy the entire viewport, without traditional dashboard panels or sidebars.

Use minimal, elegant floating controls and a cinematic timeline along the bottom.

Make the animations fluid, visually spectacular, and satisfying to watch.

Create a magical Christmas atmosphere without obscuring the geographic visualization.

Allow users to hide all controls for a completely immersive viewing experience.

Follow the shared Advent of Genie Apps design system, emphasizing its playful, high-impact visual style.

Data integrity:

Base delivery activity and timing on the actual taxi dataset.

Animate movements between known geographic locations. Where exact routes are unavailable, use visually appealing approximations rather than implying actual GPS trajectories.

Only allow time travel across periods covered by the available data.

Ensure the experience remains smooth even when visualizing very large numbers of deliveries.

Important: This is NOT a dashboard, delivery tracker, or route planner. Avoid tables, traditional charts, large information panels, and individual delivery cards. It should feel completely different from Day 2.

The goal: Create a visually stunning, almost hypnotic NYC time machine where users can sit back and watch thousands of Santa's deliveries illuminate the city as time passes. Think cinematic animated map meets Christmas magic, not business intelligence dashboard.

## 2026-10-14 13:28 UTC

i actually want a real map of nyc in the background

## 2026-10-14 13:28 UTC

isn't there a great library for rendering beautiful maps?

## 2026-10-14 13:51 UTC

isn't there a great library for rendering beautiful maps? remember that the browser does have internet access

## 2026-10-14 15:06 UTC

where are all the controls? I only see the map
