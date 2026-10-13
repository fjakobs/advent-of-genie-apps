# Day 1 — Ugly-Sweater Photo Booth

Snap a photo with your camera, pick a festive scene, and an AI image model dresses you in an ugly Christmas sweater. Photos are saved to Lakebase, kept private by default, and can be published to a shared gallery.

- **Stack:** AppKit (TypeScript, Express, React)
- **Resources the bundle creates:** a Lakebase Postgres project (`aogc-day-01`). The app creates its `photobooth` schema on first start.
- **Models:** `databricks-gpt-5-nano`, `databricks-gpt-5-mini`, `databricks-gpt-5` (Foundation Model pay-per-token endpoints)
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json).

See the [main README](../README.md#deploy-an-app-to-your-workspace) for how to deploy.
