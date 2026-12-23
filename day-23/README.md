# Day 23 — MerryMix

MerryMix (first built as Caroloke) is a Christmas carol sing-along for people who can't read music. Sing Along plays a carol from real MusicXML, lights up each lyric syllable in time and teaches it one phrase at a time. Photograph your own sheet music and AI reads it into a playable score; in Compose, a chat assistant helps you practise or arranges the song (key, tempo, style, up to a K-pop Christmas version or a fully synthesized live band), and you can save and compare versions in a private library. An audio evaluation loop lets models listen to the playback, which the builder used to make the player sound less mechanical.

- **Stack:** AppKit (TypeScript, Express, React) with the `server` and `lakebase` plugins; the player and instruments are synthesized in the browser with Web Audio. Sample scores ship in `client/public/samples/`, so Sing Along works without AI or network access.
- **Resources the bundle creates:** a Lakebase Postgres project (scales to zero) for the private song and arrangement library, and the app.
- **Models:** `system.ai.*` models through the AI Gateway, chosen per task by `server/routing/` (for example GPT 6.3 Astra, Gemini 4 Carbon and Claude Haiku 5.5), called as the signed-in user with the `ai-gateway` scope. No endpoint resources are needed.
- **Neon + Vercel version:** [`../day-23-neon/`](../day-23-neon/), live at https://aogc-caroloke-neon.vercel.app, with sign-in and admin approval.
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), the phase prompts it was given are in [`attachments/`](attachments/), and the full builder chat is in [`conversation.json`](conversation.json). `CAROLOKE.md` is the builder's own design notes.

See the [main README](../README.md#deploy-an-app-to-your-workspace) to deploy it: `databricks bundle deploy`, then `databricks bundle run app`.
