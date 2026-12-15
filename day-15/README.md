# Day 15 — Santa's Keynote: Reindeer vs. Electric Drones

A live, interactive Christmas keynote. The presenter runs a seven-slide deck full screen and starts a session with a short code and QR code. The audience joins from their phones with just a username and votes in polls on four slides. Results animate onto the presenter's slides as votes arrive over WebSockets, a telemetry slide charts the NYC taxi sample data as reindeer deliveries, and the final slide reveals the audience's chosen delivery strategy.

- **Stack:** AppKit (TypeScript, Express, React) with WebSockets. Sessions and votes live in the app's memory, so they reset when the app restarts.
- **Resources the bundle creates:** a serverless 2X-Small SQL warehouse (auto-stops after 5 minutes) for the telemetry query in `config/queries/`, which runs as the signed-in user
- **Data:** `samples.nyctaxi.trips`, which is available in every workspace
- **Artwork:** the slide backdrops in `client/public/slides/` were generated with `databricks-gpt-5` and ship as static files, so deploying needs no image model
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json).

See the [main README](../README.md#deploy-an-app-to-your-workspace) for how to deploy.
