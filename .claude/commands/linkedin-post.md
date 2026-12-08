---
description: Write the LinkedIn post announcing one Advent of Genie Apps app
argument-hint: <day number or app name>
---

Write the LinkedIn post for $ARGUMENTS of Advent of Genie Apps: a published day's folder is `day-NN/` (zero-padded) on `main`; an unpublished app's is `apps/<slug>/` on the branch `app/<slug>`.

Follow the **`linkedin-post`** skill (`.claude/skills/linkedin-post/SKILL.md`): gather the facts from the app's README, `prompts.md`, and code, then write the post in the skill's format. Show the post as plain text the user can copy, and say if the app isn't published yet.
