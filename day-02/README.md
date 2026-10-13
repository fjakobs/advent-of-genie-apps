# Day 2 — Santa's Delivery Command

Christmas Eve delivery analytics over the NYC taxi sample data: each trip is one gift delivery. The app has a mission overview, a delivery map, an elf leaderboard, delivery analytics, a "Christmas chaos" view, and "Ask Santa's Analyst", a Genie chat over the same data.

- **Stack:** AppKit (TypeScript, Express, React), with analytics queries in `config/queries/` that run as the signed-in user
- **Resources the bundle creates:** a serverless 2X-Small SQL warehouse (auto-stops after 5 minutes) and a Genie space over `samples.nyctaxi.trips`
- **Data:** `samples.nyctaxi.trips`, which is available in every workspace
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json).

See the [main README](../README.md#deploy-an-app-to-your-workspace) for how to deploy.
