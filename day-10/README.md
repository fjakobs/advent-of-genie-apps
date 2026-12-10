# Day 10 — Alpine Showdown: Human vs. AI

A low-poly downhill ski race on two side-by-side slopes. You steer with the arrow keys (or A/D), and the computer racer is steered by Databricks `AI_DECIDE`: the server sends it the upcoming obstacles and asks it to choose left, right, or straight. Whoever survives longest wins. `/design` is a rendering playground with sliders for the scene.

- **Stack:** AppKit (TypeScript, Express, React) with a canvas renderer
- **Resources the bundle creates:** just the app. Games and scores live in the browser.
- **AI:** the AI Functions REST API (`POST /api/2.0/ai-functions/ai-decide`), called by the server as the app's service principal. Your workspace needs AI Functions.
- **How it was built:** the prompts typed into Genie app builder (two chats: building the game, then tuning the rendering) are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json). The reference image attached to the first prompt is in [`attachments/`](attachments/).

See the [main README](../README.md#deploy-an-app-to-your-workspace) for how to deploy.
