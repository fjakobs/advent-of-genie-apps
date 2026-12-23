---
name: builder-conversation
description: Export an app's Genie app builder chat history into conversation.json and its user prompts into prompts.md in the app's folder. Use when importing or re-importing an app, or when asked for an app's prompts or builder chat.
---

# Builder conversation export

Genie app builder keeps each app's chat in WSFS, not in the app source:

```
/Workspace/Users/<app creator>/.app-builder/<app id>/
  sessions/<session id>.jsonl   # one JSON record per line: a `session` header, then `turn`s
  sessions/titles.json          # session id -> title
  attachments/<session id>/<uuid>__<name>   # files attached to prompts (often copies of shared/*)
  todos/<session id>.json
```

In a `turn`, `items` holds `message` items (`role: user|assistant`), `function_call` items, and `function_call_result` items (matched by `callId`). User message `content` is a plain string. A result can keep a second copy of its output in `clientData.toolOutputInfo`.

**One app can have several sessions.** Each "new chat" in the builder is its own session, e.g. Alpine Showdown has one for building the game and a second for a `/design` rendering playground. Sessions share the app and its git branch, so a later session continues the earlier one's code.

**This folder outlives the app.** Deleting the app leaves `.app-builder/<app id>/` in place (days 1–5 were deleted). Find the ID by session title, then pass `--app-id <id> --creator <email>`:

```bash
for p in $(databricks workspace list /Workspace/Users/<creator>/.app-builder -p e2-dogfood -o json | jq -r '.[].path'); do
  echo "$p | $(databricks workspace export "$p/sessions/titles.json" -p e2-dogfood 2>/dev/null | jq -r 'to_entries[0].value' 2>/dev/null)"
done   # titles start with the first prompt, e.g. "Build Day 3 — Secret…"
```

## Export

From the repo root, on the app's branch (`app/<slug>`, folder `apps/<slug>/`; for a published day, `day-NN/`):

```bash
python3 .claude/skills/builder-conversation/export_conversation.py --app <source app> --title "<App name>" --out apps/<slug>   # published day: --title "Day N" --out day-NN
# app deleted: add --app-id <id> --creator <email>
```

It looks up the app's ID and creator with `databricks apps get` (profile `e2-dogfood` by default; override with `--profile`), exports the `sessions/` and `attachments/` folders, and writes:

- **`conversation.json`:** `{"app", "sessions": [{"id", "title", "createdAt", "records": [...]}]}`, sorted by session start. Records are kept as they are, apart from the scrubbing under Privacy.
- **`prompts.md`:** only what the user typed, in order, with a timestamp per prompt (prompts queued while the builder was busy share one timestamp). With several sessions, prompts are grouped under a `## Session N (date): title` heading. The builder's "Attached files" preamble and `[file.txt]` tags become an _Attached:_ line. `<inspect>` blocks (an element picked in the preview) become a _Selected element:_ line. Messages the builder injects as user turns are left out (`<context-state>`, `<task-result>`, `<task-event>`, "App Builder note, not from the user"), and a `<builder-instructions>` message becomes a _Clicked:_ line with the button label the user clicked (e.g. "Use this look: A"). A later session can start by replaying an earlier one's messages; those are listed only once.
- **`attachments/`:** attached files that aren't a tracked, byte-identical file in `shared/` (e.g. a reference image for one app). Shared files are linked to `../shared/` instead. App-specific attachments belong in the app's folder, not in `shared/`.

Rerun it on every re-import. It overwrites all three with the full current history.

## Privacy

Before committing, check what will become public when the app is published:

- Redact the app-space resource listings (warehouse IDs, volumes, attached endpoints) with `python3 .claude/skills/builder-conversation/redact_listing.py <folder>/conversation.json`. It blanks the results of `mcp__list_databricks_resources` and `ab list_databricks_resources` calls; run it after every export.
- The script replaces every email except the app creator's with `<redacted-email>`. Tool output in a transcript can list other users' resources (e.g. every Lakebase project in the workspace).
- It drops the output of every `databricks … list` command, because names of other people's resources (e.g. serving endpoints named after their owners) don't contain an email. If the builder listed resources some other way (`databricks api get …`, a `curl`), check that output and ask the user.
- It replaces base64 runs of 1000+ characters with `<omitted: base64>`. These are images the builder looked at (screenshots, attachments), up to ~3 MB each.
- Grep both files for tokens before committing: `grep -cE 'dapi[0-9a-f]{32}|eyJ[A-Za-z0-9_-]{20,}\.|-----BEGIN [A-Z ]+KEY-----' <folder>/conversation.json <folder>/prompts.md`. The pre-commit secret scan also runs. If anything turns up, stop and ask the user.
- Don't hand-edit `prompts.md` to fix typos. It's a record of what was actually typed.
