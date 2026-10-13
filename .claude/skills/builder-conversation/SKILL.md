---
name: builder-conversation
description: Export a day's Genie app builder chat history into day-NN/conversation.json and its user prompts into day-NN/prompts.md. Use when importing or re-importing a day, or when asked for a day's prompts or builder chat.
---

# Builder conversation export

Genie app builder keeps each app's chat in WSFS, not in the app source:

```
/Workspace/Users/<app creator>/.app-builder/<app id>/
  sessions/<session id>.jsonl   # one JSON record per line: a `session` header, then `turn`s
  sessions/titles.json          # session id -> title
  attachments/<session id>/…    # files attached to prompts (usually copies of shared/*)
  todos/<session id>.json
```

In a `turn`, `items` holds `message` items (`role: user|assistant`), `function_call` items, and `function_call_result` items. User message `content` is a plain string.

## Export

From the repo root, on the day's branch:

```bash
python3 .claude/skills/builder-conversation/export_conversation.py --app aogc-day-<N> --day <N> --out day-NN
```

It looks up the app's ID and creator with `databricks apps get` (profile `e2-dogfood` by default; override with `--profile`), exports the `sessions/` folder, and writes two files:

- **`day-NN/conversation.json`:** `{"app", "sessions": [{"id", "title", "createdAt", "records": [...]}]}`, with every record unchanged, sorted by session start.
- **`day-NN/prompts.md`:** only what the user typed, in order, with a timestamp per prompt. The builder's "Attached files" preamble and `[file.txt]` tags become an _Attached:_ line linking to `shared/`. `<inspect>` blocks (an element picked in the preview) become a _Selected element:_ line.

Rerun it on every re-import. It overwrites both files with the full current history.

## Privacy

Before committing, check what will become public when the day is published:

- The script replaces every email except the app creator's with `<redacted-email>`. Tool output in a transcript can list other users' resources (e.g. every Lakebase project in the workspace).
- Grep both files for tokens before committing: `grep -cE 'dapi[0-9a-f]{32}|eyJ[A-Za-z0-9_-]{20,}\.|-----BEGIN [A-Z ]+KEY-----' day-NN/conversation.json day-NN/prompts.md`. The pre-commit secret scan also runs. If anything turns up, stop and ask the user.
- Don't hand-edit `prompts.md` to fix typos. It's a record of what was actually typed.
