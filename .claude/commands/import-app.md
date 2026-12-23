---
description: Import (or update) an Advent of Genie Apps app from the dogfood app space onto its own branch, deployable with DABs
argument-hint: <source app, e.g. gaoc-day16> [app name or slug]
---

Import $ARGUMENTS into this repo.

Source: the `advent-of-genie-code` app space on E2 Dogfood (CLI profile `e2-dogfood`). The result must deploy to **any** workspace with `databricks bundle deploy` followed by `databricks bundle run app`.

**Unpublished apps are named, not numbered.** Each one gets a *slug* from its name (lowercase, hyphens, at most 25 characters so `aogc-<slug>` fits the 30-character app name limit, e.g. `santas-keynote`), a local branch `app/<slug>` based on `main`, and a folder `apps/<slug>/`. It gets a day number only when it's published (`/publish-app`). Refer to it by name, never by a day number. A number in the source app's name (`gaoc-day16`) means nothing.

## 1. Find the app and its source

```bash
databricks apps list -p e2-dogfood -o json | jq -r '.[] | select(.space=="advent-of-genie-code") | .name'
databricks apps get <app> -p e2-dogfood -o json   # note .resources, .user_api_scopes, .default_source_code_path
```

Source app names vary (`aogc-day-5-2`, `gaoc-day16`), and their numbers don't decide the day. Only apps in the `advent-of-genie-code` space count; an app with the right name in another space is a draft. If there are several candidates or none, ask.

**The source app may have been deleted** (dogfood caps a workspace at 900 apps, so old source apps get deleted; days 1–5 are gone). Its source code and builder chat stay in the creator's WSFS home:

```bash
databricks workspace list /Workspace/Users/<creator>/databricks_apps -p e2-dogfood   # source: <app>_<YYYY_MM_DD-HH_MM>
```

Use that folder as `default_source_code_path`. For the chat's app ID, see the `builder-conversation` skill.

Export `default_source_code_path` into a new, empty temp dir. **The real code is not on `main`.** Genie app builder commits to a `builder/*` branch inside the exported `.git`, and `main` only has the scaffold.

```bash
D=$(mktemp -d /tmp/aogc-export.XXXX)
databricks workspace export-dir <default_source_code_path> $D -p e2-dogfood --overwrite
git -C $D log --all --oneline --decorate   # pick the branch with the newest app commits
```

## 2. Copy it into `apps/<slug>/`

- **First import:** `git switch -c app/<slug> main`, `mkdir -p apps/<slug>`, then `git -C $D archive <branch> | tar -x -C apps/<slug>`, which copies the files without the `.git` folder.
- **Re-import (update):** `git switch app/<slug>`. Find the upstream commit you imported last; it's in the import commit message (`upstream commit <sha>`). Apply only what changed since then, so local edits survive:
  `git -C $D diff --binary <last-sha> <branch> > /tmp/<slug>.patch && git apply --3way --directory=apps/<slug> /tmp/<slug>.patch`
  If upstream also changed a file you edited locally (e.g. `app.yaml`, `HomePage.tsx`), `git apply` rejects the whole patch (`repository lacks the necessary blob to perform 3-way merge`). Apply the rest with `--exclude=apps/<slug>/<file>` (the pattern includes the `--directory` prefix), copy upstream's version with `git -C $D show <branch>:<file> > apps/<slug>/<file>`, then redo the local edit only if it's still needed.
  Then `diff -rq` the builder branch against `apps/<slug>/`. Compare against `git archive <branch>` extracted to a temp dir, not the export's working tree, which has `main` checked out. Only `databricks.yml`, `README.md`, and files you deliberately changed (e.g. `app.yaml` wiring) may differ.
- **Re-importing a published app** works the same way on a branch from `main`, with `day-NN/` instead of `apps/<slug>/`. Merge it into `main` and push it as an update.
- **Apps with a Neon + Vercel version:** apply every builder update to both versions. The Neon version of an unpublished app lives next to it on the same branch, in `apps/<slug>-neon/` (MerryMix: `apps/caroloke-sing-along-neon/`); a published day's is `day-NN-neon/` on its branch. Apply the same patch with `--directory=apps/<slug>-neon`, excluding files the port doesn't have (`app.yaml`, `appkit.plugins.json`, `config/`, `shared/appkit-types/`) and handling files the port changed (server entry, routes' identity and gateway code, AppKit UI imports) the same way as above: take upstream's version and redo the port's edits. Typecheck, test and build the port, then redeploy both versions (the Neon one with `vercel deploy --prod` from its folder while the app is unpublished).

Always record the source app and upstream commit in the commit message.

## 3. Export the builder chat

Follow the **`builder-conversation`** skill (`.claude/skills/builder-conversation/SKILL.md`):

```bash
python3 .claude/skills/builder-conversation/export_conversation.py --app <app> --title "<App name>" --out apps/<slug>
# deleted source app: add --app-id <id> --creator <email>
```

This writes `apps/<slug>/conversation.json` (the full chat, all sessions), `apps/<slug>/prompts.md` (what the user typed, grouped by session if there are several), and `apps/<slug>/attachments/` (attached files that aren't in `shared/`). Rerun it on every re-import, and run the skill's privacy checks before committing.

Check whether the builder finished: read its last assistant message (it can stop mid-task, e.g. "Now JoinEntry handlers:"), and check `databricks apps get <app>`. If `active_deployment` is empty, the code never ran on Databricks, so expect deploy problems. Report unfinished work (e.g. missing generated images) to the user; fix it in the builder, not by hand.

Skim the chat for problems that cost the builder iterations (a wrong API, a resource it later dropped). Capture anything reusable in the matching skill, command, or `shared/` prompt (on `main`).

## 4. Write `apps/<slug>/databricks.yml`

Use `day-01/databricks.yml` as the template. Bundle name `aogc-<slug>`. Variable `app_name` (default `aogc-<slug>`), plus `lakebase_project_id` (default `aogc-<slug>`) if the app uses Lakebase; UC schemas default to `aogc_<slug with underscores>`. Publishing turns these into `aogc-day-NN` and `aogc_day_NN` (`scripts/assign-day.sh`), so use exactly these forms. Leave the day out of descriptions and display names (`Advent of Genie Apps · <App name>`). The app resource key is `app`, and `source_code_path: .`. Use a single `default` target with no workspace host. Add the `sync: exclude:` block for the chat files and attachments from the `bundle-resources` skill.

Declare every resource the app needs, following the **`bundle-resources`** skill (`.claude/skills/bundle-resources/SKILL.md`). It covers Lakebase, SQL warehouses, Genie spaces, serving endpoints, AI Functions, data the app needs that isn't in `samples`, replacing hardcoded IDs, dropping leftover scaffold resources, and `user_api_scopes`.

Grep the app for text people see that shortens the project name (`Advent of Genie` not followed by `Apps`, e.g. in `client/index.html`'s `<title>`) and fix it.

## 5. Docs

- Replace the template `apps/<slug>/README.md`. Its first line is `# <App name>`; publishing makes it `# Day N — <App name>`. Then 3–6 lines: what the app does, the stack, the resources the bundle creates, the models or endpoints it needs, and a "How it was built" line linking `prompts.md` and `conversation.json`. Link to `../README.md#deploy-an-app-to-your-workspace` (correct once the folder is `day-NN/`).
- Refer to other unpublished apps by name, never by day.
- Don't touch the root `README.md`. Its table only lists published days, and publishing adds the row, which keeps app branches free of conflicts.
- Leave the in-app header day as the builder made it; publishing sets it.

## 6. Deploy it

Don't deploy over the original Genie app. The bundle's default name `aogc-<slug>` is different from the source app's name.

If app creation fails with `has reached the maximum limit of 900 apps`, the workspace is full. Ask the user which app to delete; never delete one yourself. The bundle may already have created other resources (e.g. a warehouse); the next deploy reuses them.

```bash
cd apps/<slug>
databricks bundle validate --strict -p e2-dogfood
databricks bundle deploy -p e2-dogfood
databricks bundle run app -p e2-dogfood
```

Check that the deployment succeeded and the app is running (`databricks apps get aogc-<slug> -p e2-dogfood`), then leave it running and report its URL. Don't smoke-test the deployed app or review its logs; the user checks it themselves. Only look at the `[APP]` logs if the deploy or start fails.

## 7. Commit

Commit `apps/<slug>/` (including `conversation.json`, `prompts.md` and `attachments/`) on `app/<slug>`, using the repo's commit attribution. Changes to shared files (skills, commands, `shared/`, `scripts/`, `CLAUDE.md`) go on `main` in their own commits, not on the app branch. **Don't push.** Apps go public only through `/publish-app`.
