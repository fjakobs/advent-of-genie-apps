# Day 13 — Lexi

An AI-powered vocabulary trainer that turns photographs of textbook pages into personalized learning modules. Photograph or upload vocabulary pages, crop them, and AI extracts every entry with its exact textbook wording; you review and correct the list before it becomes a module. Learning uses FSRS-based spaced repetition with typed recall, flashcards and AI-written fill-in-the-blank sentences, tracking mastery separately for each translation direction. A cheap grader model classifies every answer (correct, alternative, accent, spelling, grammar, partial, incorrect) and drives the repetition intervals, with exam dates prioritizing what's due. The UI is mobile-first and switches between English, Dutch and German.

- **Stack:** AppKit (TypeScript, Express, React), Lakebase Postgres for all data (modules, words, cards, reviews, preferences).
- **Resources the bundle creates:** a Lakebase Postgres project (`aogc-day-13`) that scales to zero. The app creates its `lexi` schema on first start.
- **Models:** `databricks-claude-opus-5-5` for reading the textbook photos and writing practice sentences, and `databricks-claude-haiku-4-5` as the answer grader (see `app.yaml`). Calls are made with the signed-in user's token, so the app has the `model-serving` user scope; the system endpoints need no app resource.
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json).

See the [main README](../README.md#deploy-an-app-to-your-workspace) for how to deploy.
