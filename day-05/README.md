# Day 5 — Santa's NYC Delivery Time Machine

A full-screen, animated night map of New York City. Each taxi trip is one of Santa's deliveries, drawn as a glowing light moving from pickup to drop-off. A time-machine timeline lets you play, pause, scrub, and change speed, and you can switch between live deliveries, a heatmap, and accumulated trails.

- **Stack:** AppKit (TypeScript, Express, React) with Leaflet. The single analytics query in `config/queries/` runs as the signed-in user.
- **Resources the bundle creates:** a serverless 2X-Small SQL warehouse (auto-stops after 5 minutes)
- **Data:** `samples.nyctaxi.trips`, which is available in every workspace. Map tiles load in the browser from Esri's public ArcGIS basemaps, which need no key.
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json).

See the [main README](../README.md#deploy-an-app-to-your-workspace) for how to deploy.
