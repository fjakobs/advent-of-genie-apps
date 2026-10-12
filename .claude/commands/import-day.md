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

Remove `day-NN/.gitkeep`. Then run `git archive <branch> | tar -x -C day-NN`, which copies the files without the `.git` folder. If you're re-importing, keep the existing `databricks.yml` and `README.md`, and review the diff.

## 3. Write `day-NN/databricks.yml`

Use `day-01/databricks.yml` as the template. Bundle name `aogc-day-NN`. Variables `app_name` (default `aogc-day-NN`) and `lakebase_project_id` (default `aogc-day-NN`), plus one variable per shared resource. The app resource key is `app`, and `source_code_path: .`. Use a single `default` target with no workspace host.

Map every entry in the app's `.resources`. Each app resource's `name` must match the `valueFrom:` names in `app.yaml`.

| Source resource | In the bundle |
|---|---|
| `postgres` | Create it: `postgres_projects.db` (`project_id: ${var.lakebase_project_id}`, `pg_version: 17`, plus the scale-to-zero `default_endpoint_settings` from `/lakebase-scale-to-zero`). App resource `branch: ${resources.postgres_projects.db.name}/branches/production`, `database: …/branches/production/databases/databricks-postgres`. A new project always gets those defaults. |
| `serving_endpoint` | Variable whose default is the `databricks-*` system endpoint name. These exist in every workspace. |
| `sql_warehouse` | Variable `warehouse_id` with `lookup: { warehouse: … }`, or no default, so the user must pass it. |
| `uc_securable` / volume | Create the schema and volume in the bundle under a `catalog` variable. |
| Anything you can't create or look up (Genie space, job, secret, …) | Variable with no default. Document it in the day's README. Ask the user if unsure. |

Foundation Model endpoints called directly from code (e.g. `/serving-endpoints/responses`) need no resource. Copy `user_api_scopes` only if the code uses on-behalf-of-user auth.

## 4. Docs

- Replace the template `day-NN/README.md` with 3–6 lines: what the app does, the stack, the resources the bundle creates, and the models or endpoints it needs. Link to `../README.md#deploy-an-app-to-your-workspace`.
- Add the day to the table in the root `README.md`.

## 5. Verify with a real deploy

Don't deploy over the original Genie app. The bundle's default name `aogc-day-NN` is different from the source app's `aogc-day-N`.

```bash
cd day-NN
databricks bundle validate --strict -p e2-dogfood
databricks bundle deploy -p e2-dogfood
databricks bundle run app -p e2-dogfood
databricks apps logs aogc-day-NN -p e2-dogfood --tail-lines 60 | grep '\[APP\]'   # startup / schema errors
TOKEN=$(databricks auth token -p e2-dogfood | jq -r .access_token)
curl -s -H "Authorization: Bearer $TOKEN" https://<app-url>/api/<a read-only route that hits the DB>
```

Leave the deployment running and report its URL. If the app has Lakebase, run `/lakebase-scale-to-zero <N>` to confirm the endpoint suspends while idle.

Lakebase pitfalls:
- `bundle destroy` soft-deletes the project, and its ID stays reserved for 7 days.
- If you recreate the app but keep the old database (undelete + `bundle deployment bind db projects/<id>`), the new service principal can't access the schema the old one created. Redeploy with a fresh `--var lakebase_project_id=…` instead.
- Never drop schemas to recover. Ask the user.

## 6. Commit

Switch to the local branch `day-NN` and commit `day-NN/` and the root README row there, using the repo's commit attribution. Then run `scripts/restack-days.sh` to move the later day branches onto it. **Don't push.** Days go public only through `/publish-day <N>`.
