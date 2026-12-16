# Day 16 — AI Christmas To-Do Manager

A festive to-do list where you describe your Christmas preparations in plain language and an AI elf turns them into tasks, with categories, priorities, deadlines and subtasks. The dashboard shows a countdown, your progress, upcoming deadlines and today's priorities. You can ask the AI to reschedule or reprioritize several tasks at once, preview its changes before applying them, and undo them.

- **Stack:** AppKit (TypeScript, Express, React)
- **Resources the bundle creates:** a Lakebase Postgres project (`aogc-day-16`). The app creates its schema on first start, and every task is private to the signed-in user.
- **Model:** `databricks-claude-sonnet-4-5` (Foundation Model pay-per-token endpoint), called as the signed-in user
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json).

See the [main README](../README.md#deploy-an-app-to-your-workspace) for how to deploy.
