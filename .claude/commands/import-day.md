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

The app name is usually `aogc-day-<N>` (not zero-padded), but it can vary: retries get a suffix (`aogc-day-5-2`) and names can have typos (`gaoc-day-11`). Only apps in the `advent-of-genie-code` space count; an app with the right name in another space is a draft. If there are several candidates or none, ask.

**The source app may have been deleted** (dogfood caps a workspace at 900 apps, so old source apps get deleted; days 1–5 are gone). Its source code and builder chat stay in the creator's WSFS home:

```bash
databricks workspace list /Workspace/Users/<creator>/databricks_apps -p e2-dogfood   # source: <app>_<YYYY_MM_DD-HH_MM>
```

Use that folder as `default_source_code_path`. For the chat's app ID, see the `builder-conversation` skill.

Export `default_source_code_path` into a new, empty temp dir. **The real code is not on `main`.** Genie app builder commits to a `builder/*` branch inside the exported `.git`, and `main` only has the scaffold.

```bash
databricks workspace export-dir <default_source_code_path> /tmp/aogc-export/day-N -p e2-dogfood --overwrite
git -C /tmp/aogc-export/day-N log --all --oneline --decorate   # pick the branch with the newest app commits
```

## 2. Copy it into `day-NN/`

Switch to the local branch `day-NN`.

- **First import:** `mkdir day-NN` (a day's folder only exists once it's imported, so `main` only shows published days), then run `git archive <branch> | tar -x -C day-NN`, which copies the files without the `.git` folder.
- **Re-import (update):** find the upstream commit you imported last; it's in the import commit message (`upstream commit <sha>`). Apply only what changed since then, so local edits survive:
  `git -C <export> diff --binary <last-sha> <branch> > /tmp/day-N.patch && git apply --3way --directory=day-NN /tmp/day-N.patch`
  If upstream also changed a file you edited locally (e.g. `app.yaml`, `pnpm-lock.yaml`), `git apply` rejects the whole patch (`repository lacks the necessary blob to perform 3-way merge`). Apply the rest with `--exclude=day-NN/<file>` (the pattern includes the `--directory` prefix), copy upstream's version with `git -C <export> show <branch>:<file> > day-NN/<file>`, then redo the local edit only if it's still needed.
  Then `diff -rq` the builder branch against `day-NN/`. Compare against `git archive <branch>` extracted to a temp dir, not the export's working tree, which has `main` checked out. Only `databricks.yml`, `README.md`, and files you deliberately changed (e.g. `app.yaml` wiring) may differ.

Always record the upstream commit in the commit message.

## 3. Export the builder chat

Follow the **`builder-conversation`** skill (`.claude/skills/builder-conversation/SKILL.md`):

```bash
python3 .claude/skills/builder-conversation/export_conversation.py --app <app> --day <N> --out day-NN
# deleted source app: add --app-id <id> --creator <email>
```

This writes `day-NN/conversation.json` (the full chat, all sessions), `day-NN/prompts.md` (what the user typed, grouped by session if there are several), and `day-NN/attachments/` (attached files that aren't in `shared/`). Rerun it on every re-import, and run the skill's privacy checks before committing.

Check whether the builder finished: read its last assistant message (it can stop mid-task, e.g. "Now JoinEntry handlers:"), and check `databricks apps get <app>`. If `active_deployment` is empty, the code never ran on Databricks, so expect deploy problems. Report unfinished work (e.g. missing generated images) to the user; fix it in the builder, not by hand.

Skim the chat for problems that cost the builder iterations (a wrong API, a resource it later dropped). Capture anything reusable in the matching skill, command, or `shared/` prompt.

## 4. Write `day-NN/databricks.yml`

Use `day-01/databricks.yml` as the template. Bundle name `aogc-day-NN`. Variable `app_name` (default `aogc-day-NN`), plus `lakebase_project_id` (default `aogc-day-NN`) if the app uses Lakebase. The app resource key is `app`, and `source_code_path: .`. Use a single `default` target with no workspace host. Add the `sync: exclude:` block for the chat files and attachments from the `bundle-resources` skill.

Declare every resource the app needs, following the **`bundle-resources`** skill (`.claude/skills/bundle-resources/SKILL.md`). It covers Lakebase, SQL warehouses, Genie spaces, serving endpoints, AI Functions, replacing hardcoded IDs, dropping leftover scaffold resources, and `user_api_scopes`.

Grep the app for text people see that shortens the project name (`Advent of Genie` not followed by `Apps`, e.g. in `client/index.html`'s `<title>`) and fix it.

## 5. Docs

- Replace the template `day-NN/README.md` with 3–6 lines: what the app does, the stack, the resources the bundle creates, the models or endpoints it needs, and a "How it was built" line linking `prompts.md` and `conversation.json`. Link to `../README.md#deploy-an-app-to-your-workspace`.
- Add the day to the table in the root `README.md`.

## 6. Verify with a real deploy

Don't deploy over the original Genie app. The bundle's default name `aogc-day-NN` is different from the source app's `aogc-day-N`.

If app creation fails with `has reached the maximum limit of 900 apps`, the workspace is full. Ask the user which app to delete; never delete one yourself. The bundle may already have created other resources (e.g. a warehouse); the next deploy reuses them.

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

Switch to the local branch `day-NN` and commit `day-NN/` (including `conversation.json` and `prompts.md`) and the root README row there, using the repo's commit attribution. Then run `scripts/restack-days.sh` to move the later day branches onto it.

Importing out of order makes the restack conflict on the root README table when a later day already added its row. Before resolving, save the tip of the conflicting branch (`git rev-parse day-MM`, still the old tip mid-rebase). Keep both rows in day order, then `git add README.md && GIT_EDITOR=true git rebase --continue`. The script stops at the conflict, so move each remaining branch yourself, in order: `git rebase --onto <new parent> <parent's old tip> day-KK`. **Don't push.** Days go public only through `/publish-day <N>`.
