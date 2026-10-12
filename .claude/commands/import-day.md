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
  `git -C <export> diff <last-sha> <branch> > /tmp/day-N.patch && git apply --3way --directory=day-NN /tmp/day-N.patch`
  Then `diff -rq` the exported tree against `day-NN/`. Only `databricks.yml`, `README.md`, and files you deliberately changed (e.g. `app.yaml` wiring) may differ.

Always record the upstream commit in the commit message.

## 3. Write `day-NN/databricks.yml`

Use `day-01/databricks.yml` as the template. Bundle name `aogc-day-NN`. Variable `app_name` (default `aogc-day-NN`), plus `lakebase_project_id` (default `aogc-day-NN`) if the app uses Lakebase. The app resource key is `app`, and `source_code_path: .`. Use a single `default` target with no workspace host.

Map every entry in the app's `.resources`. Each app resource's `name` must match the `valueFrom:` names in `app.yaml`.

| Source resource | In the bundle |
|---|---|
| `postgres` | Create it: `postgres_projects.db` (`project_id: ${var.lakebase_project_id}`, `pg_version: 17`, plus the scale-to-zero `default_endpoint_settings` from `/lakebase-scale-to-zero`). App resource `branch: ${resources.postgres_projects.db.name}/branches/production`, `database: …/branches/production/databases/databricks-postgres`. A new project always gets those defaults. |
| `serving_endpoint` | Variable whose default is the `databricks-*` system endpoint name. These exist in every workspace. |
| `sql_warehouse` | Create it: `sql_warehouses.warehouse` (serverless, `warehouse_type: PRO`, `cluster_size: 2X-Small`, `max_num_clusters: 1`, `auto_stop_mins: 5`). App resource `id: ${resources.sql_warehouses.warehouse.id}`. |
| Genie space | Create it: `genie_spaces.<key>` with `title`, `description`, `warehouse_id: ${resources.sql_warehouses.warehouse.id}`, and an **inline** `serialized_space` (YAML). Get the source space with `databricks genie get-space <id> --include-serialized-space`, and check its tables exist in every workspace (e.g. `samples.*`). Never use `file_path`: a `.geniespace.json` inside the app source breaks the app snapshot (`Requested node type [UNKNOWN] is not supported`). App resource `genie_space: {name: ${resources.genie_spaces.<key>.title}, space_id: ${resources.genie_spaces.<key>.id}, permission: CAN_RUN}`. |
| `uc_securable` / volume | Create the schema and volume in the bundle under a `catalog` variable. |
| Anything you can't create or look up (job, secret, …) | Variable with no default. Document it in the day's README. Ask the user if unsure. |

**Hardcoded IDs:** Genie app builder often puts IDs straight into `app.yaml` (e.g. `DATABRICKS_GENIE_SPACE_ID: value: "01f1…"`). Grep the source for 32-character hex IDs and warehouse IDs, and switch each one to `valueFrom: <resource name>`. The app's `.resources` can be empty even when the code needs resources, so trust `app.yaml` and the code over it.

Foundation Model endpoints called directly from code (e.g. `/serving-endpoints/responses`) need no resource. Set `user_api_scopes` when the code runs as the signed-in user: `*.obo.sql` queries need `sql`, and the AppKit `genie()` plugin (always on behalf of the user) needs `dashboards.genie`.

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
# AppKit routes: POST /api/analytics/query/<query_key> {"parameters":{"p":{"__sql_type":"STRING","value":"x"}}} (typed params; raw values fail) and POST /api/genie/default/messages {"content":"…"} (both SSE).
```

A newly created warehouse can take minutes to start the first time; the first query may time out with `PENDING_WAREHOUSE`. Wait for `databricks warehouses get <id>` to show `RUNNING`, then retry.

Leave the deployment running and report its URL. If the app has Lakebase, run `/lakebase-scale-to-zero <N>` to confirm the endpoint suspends while idle.

Lakebase pitfalls:
- `bundle destroy` soft-deletes the project, and its ID stays reserved for 7 days.
- If you recreate the app but keep the old database (undelete + `bundle deployment bind db projects/<id>`), the new service principal can't access the schema the old one created. Redeploy with a fresh `--var lakebase_project_id=…` instead.
- Never drop schemas to recover. Ask the user.

## 6. Commit

Switch to the local branch `day-NN` and commit `day-NN/` and the root README row there, using the repo's commit attribution. Then run `scripts/restack-days.sh` to move the later day branches onto it. **Don't push.** Days go public only through `/publish-day <N>`.
