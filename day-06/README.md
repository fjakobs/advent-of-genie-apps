# Day 6 — The AI Elf Council

An animated North Pole council chamber where you play Santa and put Christmas dilemmas to five AI elves: Penny (finance), Sparky (innovation), Holly (sustainability), Dash (operations) and Jingles (Christmas spirit). Pick a dilemma such as replacing the reindeer with electric drones, or bring your own. The elves give opening statements, debate and challenge each other, and vote. You can interrupt, question one elf, add new facts, ask for another round, and make the final call. The elves can read their arguments aloud, paced so you can follow along. Past councils, with their debates, votes and decisions, are saved per user.

- **Stack:** AppKit (TypeScript, Express, React). Voice uses the browser's speech synthesis.
- **Resources the bundle creates:** a Lakebase Postgres project (`aogc-day-06`) that scales to zero. The app creates its `council` schema on first start and keeps the generated illustrations there too.
- **Models:** `databricks-gpt-5-4-mini` for the debate. The elf portraits and the chamber are drawn once on first start with its image tool (`gpt-image-2.6-sunburst`, or the default image model if that isn't available). All calls are made as the app's service principal, so no endpoint resource is needed.
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json).

See the [main README](../README.md#deploy-an-app-to-your-workspace) for how to deploy.
