---
description: Import an app for Advent of Genie Apps from the dogfood app space into day-NN/ and make it deployable with DABs
argument-hint: <day number> [app name, default aogc-day-<N>]
---

Import day $ARGUMENTS of Advent of Genie Apps into this repo.

Source: the `advent-of-genie-code` app space on E2 Dogfood (CLI profile `e2-dogfood`). Target: `day-NN/` (zero-padded). The result must deploy to **any** workspace with `databricks bundle deploy` followed by `databricks bundle run app`.

## 1. Find the app and its source

```bash
databricks apps list -p e2-dogfood -o json | jq -r '.[] | select(.space=="advent-of-genie-code") | .name'
databricks apps get <app> -p e2-dogfood -o json   # note .resources, .user_api_scopes, .default_source_code_path
```

The app name is usually `aogc-day-<N>` (not zero-padded). If you can't find it, ask.

Export `default_source_code_path` into a new, empty temp dir. **The real code is not on `main`.** Genie app builder commits to a `builder/*` branch inside the exported `.git`, and `main` only has the scaffold.

```bash
databricks workspace export-dir <default_source_code_path> /tmp/aogc-export/day-N -p e2-dogfood --overwrite
git -C /tmp/aogc-export/day-N log --all --oneline --decorate   # pick the branch with the newest app commits
```

## 2. Copy it into `day-NN/`

Switch to the local branch `day-NN`.

- **First import:** remove `day-NN/.gitkeep`, then run `git archive <branch> | tar -x -C day-NN`, which copies the files without the `.git` folder.
- **Re-import (update):** find the upstream commit you imported last; it's in the import commit message (`upstream commit <sha>`). Apply only what changed since then, so local edits survive:
  `git -C <export> diff --binary <last-sha> <branch> > /tmp/day-N.patch && git apply --3way --directory=day-NN /tmp/day-N.patch`
  Then `diff -rq` the exported tree against `day-NN/`. Only `databricks.yml`, `README.md`, and files you deliberately changed (e.g. `app.yaml` wiring) may differ.

Always record the upstream commit in the commit message.

## 3. Export the builder chat

Follow the **`builder-conversation`** skill (`.claude/skills/builder-conversation/SKILL.md`):

```bash
python3 .claude/skills/builder-conversation/export_conversation.py --app <app> --day <N> --out day-NN
```

This writes `day-NN/conversation.json` (the full chat) and `day-NN/prompts.md` (what the user typed). Rerun it on every re-import, and run the skill's privacy checks before committing.

## 4. Write `day-NN/databricks.yml`

Use `day-01/databricks.yml` as the template. Bundle name `aogc-day-NN`. Variable `app_name` (default `aogc-day-NN`), plus `lakebase_project_id` (default `aogc-day-NN`) if the app uses Lakebase. The app resource key is `app`, and `source_code_path: .`. Use a single `default` target with no workspace host.

Declare every resource the app needs, following the **`bundle-resources`** skill (`.claude/skills/bundle-resources/SKILL.md`). It covers Lakebase, SQL warehouses, Genie spaces, serving endpoints, replacing hardcoded IDs, and `user_api_scopes`.

## 5. Docs

- Replace the template `day-NN/README.md` with 3–6 lines: what the app does, the stack, the resources the bundle creates, the models or endpoints it needs, and a "How it was built" line linking `prompts.md` and `conversation.json`. Link to `../README.md#deploy-an-app-to-your-workspace`.
- Add the day to the table in the root `README.md`.

## 6. Verify with a real deploy

Don't deploy over the original Genie app. The bundle's default name `aogc-day-NN` is different from the source app's `aogc-day-N`.

```bash
cd day-NN
databricks bundle validate --strict -p e2-dogfood
databricks bundle deploy -p e2-dogfood
databricks bundle run app -p e2-dogfood
databricks apps logs aogc-day-NN -p e2-dogfood --tail-lines 60 | grep '\[APP\]'   # startup / schema errors
# smoke-test DB/analytics/Genie routes as described in the bundle-resources skill
```

Leave the deployment running and report its URL. If the app has Lakebase, run `/lakebase-scale-to-zero <N>` to confirm the endpoint suspends while idle.

## 7. Commit

Switch to the local branch `day-NN` and commit `day-NN/` (including `conversation.json` and `prompts.md`) and the root README row there, using the repo's commit attribution. Then run `scripts/restack-days.sh` to move the later day branches onto it. **Don't push.** Days go public only through `/publish-day <N>`.
