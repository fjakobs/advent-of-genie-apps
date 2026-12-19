# Day 20 — The Infinite Snow Globe

A real-time 3D Christmas demoscene piece: the camera flies through the glass of a snow globe into the world inside it (an Alpine village, a frozen kingdom, Santa's clockwork workshop), finds the next globe there, and flies on, in a seamless 90-second loop. Each globe renders its destination world live through a portal camera, and a Web Audio soundtrack gives each world its own theme. An editor panel lets you adjust the camera path and each world's look, and save them for everyone who opens the app.

Stack: Three.js and React (Vite, TypeScript) on Databricks AppKit's `server` plugin. The bundle creates only the app: everything renders in the browser, and the server keeps the saved camera path in a local file (`.scene-data/`), so a redeploy or restart can reset it to the built-in path. No model endpoints or other resources are needed.

How it was built: [prompts](prompts.md) and [builder conversation](conversation.json). To deploy it, see [Deploy an app to your workspace](../README.md#deploy-an-app-to-your-workspace).
