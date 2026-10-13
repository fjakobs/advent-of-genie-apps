# Day 3 — Secret Santa Organizer

Organize Secret Santa gift exchanges: create an exchange, invite people with a join link, collect wishlists and exclusions, and run a randomized draw that respects every exclusion. Each person privately sees only their own recipient, can ask them questions anonymously, and tracks gift readiness. Nobody else, not even the organizer, can see the assignments.

- **Stack:** AppKit (TypeScript, Express, React)
- **Resources the bundle creates:** a Lakebase Postgres project (`aogc-day-03`) that scales to zero. The app creates its `santa` schema on first start.
- **Demo data:** a hidden button seeds a sample exchange for demos.
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json).

See the [main README](../README.md#deploy-an-app-to-your-workspace) for how to deploy.
