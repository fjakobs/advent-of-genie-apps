# Day 4 — Who Stole Santa's Cookies?

A Christmas detective game. Every new game, an LLM invents a fresh mystery with a random culprit. You search Santa's workshop for clues, question five quirky suspects in natural language, pin evidence to a board, and make your accusation. The game judges your reasoning against the evidence and ends with a dramatic reveal.

- **Stack:** AppKit (TypeScript, Express, React) with the `serving()` plugin
- **Resources the bundle creates:** just the app. No database: each game lives in the server's memory.
- **Model:** `databricks-claude-sonnet-4-5` (Foundation Model pay-per-token endpoint), called on behalf of the signed-in user (`model-serving` scope)
- **Artwork:** the suspect portraits and crime scene in `client/public/art/` were generated once with `databricks-gpt-5` image generation (`scripts/genart.mjs`). They ship as static files, so deploying needs no image model.
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json).

See the [main README](../README.md#deploy-an-app-to-your-workspace) for how to deploy.
