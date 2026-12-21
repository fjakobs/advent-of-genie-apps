---
name: bundle-resources
description: How to declare an Advent of Genie Apps app's resources (Lakebase, SQL warehouse, Genie space, serving endpoints, OBO scopes) in its databricks.yml so it deploys to any workspace. Use when writing or changing an app's databricks.yml (apps/<slug>/ or day-NN/), importing an app, or debugging a deployed app.
---

# Bundle resources for Advent of Genie Apps

Every app's `databricks.yml` (`apps/<slug>/` before publishing, `day-NN/` after) must deploy to **any** workspace. Before publishing, names use the app's slug (`aogc-<slug>`, schemas `aogc_<slug_>`); `scripts/assign-day.sh` turns them into `aogc-day-NN` / `aogc_day_NN`. The bundle **creates** every per-app resource it can. It never points at IDs, names, or lookups from the dogfood workspace. All per-app compute scales to zero.

## Wiring rules

- **Exclude the docs from sync.** `conversation.json`, `prompts.md`, and `attachments/` aren't app code. Uploading them slows deploys, and attached screenshots made the app's source snapshot fail (`Failed to snapshot source code. An unexpected error occurred`, Alpine Showdown). List only paths that exist: `validate --strict` fails on a pattern that matches nothing (e.g. `attachments` in a day without attachments):
  ```yaml
  sync:
    exclude:
      - conversation.json
      - prompts.md
      - attachments
  ```
- The app resource key is `app`, with `source_code_path: .`. Each app resource's `name` must match a `valueFrom:` in `app.yaml`.
- **Hardcoded IDs:** Genie app builder often puts IDs straight into `app.yaml` (e.g. `DATABRICKS_GENIE_SPACE_ID: value: "01f1…"`). Grep the source for 32-character hex IDs and warehouse IDs, and switch each one to `valueFrom: <resource name>`.
- The source app's `.resources` (from `databricks apps get`) can be `null` even when the code needs resources. Trust `app.yaml` and the code.
- **On-behalf-of-user scopes** (`user_api_scopes`): set them only when code runs as the signed-in user. `*.obo.sql` queries need `sql`. The AppKit `genie()` plugin always runs as the user and needs `dashboards.genie`. `serving()` with `.asUser(req)` needs `model-serving`.
- **Leftover scaffold resources:** the AppKit template's `app.yaml` can keep a `valueFrom:` (e.g. `DATABRICKS_WAREHOUSE_ID` → `sql-warehouse`) after the builder drops the plugin that used it. If no code reads the variable and no plugin needs it, remove the entry instead of creating the resource (Alpine Showdown).
- **pnpm apps:** if the build fails with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH … "pnpmfileChecksum" configuration doesn't match`, delete the `pnpmfileChecksum:` line from `pnpm-lock.yaml`. The builder's sandbox has an (empty) pnpmfile that the Apps build doesn't (Santa's Keynote).
- **One workspace per local checkout.** The app folder's `.databricks/` caches bundle state per *target*, not per workspace. Deploying the same folder with a different `-p` reuses the other workspace's resource IDs (day 1 on Azure dogfood looked for the E2 Lakebase project). To deploy to a second workspace, use a fresh clone, or move `.databricks/` aside and put it back afterwards.
- **Workspace support varies.** Azure dogfood (`azure-dogfood` profile) rejects Lakebase (`Lakebase is currently not supported for this workspace`), so days with Lakebase can't run there.
- **Check endpoints with `get`, not `list`:** `databricks serving-endpoints list` is paged in big workspaces and can miss endpoints. Use `databricks serving-endpoints get <name>`.
- **A failed first deploy can leave an orphan app** in `ERROR` state that the bundle doesn't track (`bundle summary` shows "not deployed"). If you just created it and it never ran, delete it with `databricks apps delete <name>`, wait until `apps get` fails, then deploy again.

## Lakebase Postgres (`postgres` app resource)

```yaml
variables:
  lakebase_project_id:
    default: aogc-<slug>   # aogc-day-NN once published
resources:
  postgres_projects:
    db:
      project_id: ${var.lakebase_project_id}
      display_name: Advent of Genie Apps · Day N <App>
      pg_version: 17
      default_endpoint_settings:          # scale to zero
        autoscaling_limit_min_cu: 0.5
        autoscaling_limit_max_cu: 1
        suspend_timeout_duration: 300s
  apps:
    app:
      resources:
        - name: postgres
          postgres:
            branch: ${resources.postgres_projects.db.name}/branches/production
            database: ${resources.postgres_projects.db.name}/branches/production/databases/databricks-postgres
            permission: CAN_CONNECT_AND_CREATE
```

- A new project always gets a `production` branch, a `primary` endpoint, and a `databricks-postgres` database, and the endpoint picks up `default_endpoint_settings`. Changing those settings later doesn't touch existing endpoints. Run `/lakebase-scale-to-zero <N>`.
- **A new app can't use the old app's schemas.** Each app gets its own service principal, and the schemas it created (the app's own and AppKit's `appkit` cache schema) belong to that principal. If the app is recreated but the project survives, the app crashes on start with `permission denied for schema <name>`. This happens when someone deletes the app outside the bundle: the next `bundle deploy` logs `Created apps.app` while the project is `unchanged` (days 1 and 3 on 2026-10-19). It also happens after an undelete + `bundle deployment bind db projects/<id>`.
- **To recover, ask the user first: it loses the database's data.** Then run `databricks postgres delete-project projects/<id> --purge` (a hard delete that frees the ID at once), `databricks bundle destroy --auto-approve`, wait until `databricks apps get <app>` fails, and run `bundle deploy` and `bundle run app`. The purge finishes in the background: for a few seconds, creating the same ID fails with `This project slug is already in use (409 ALREADY_EXISTS)`, so retry the deploy. Without `--purge`, `bundle destroy` only soft-deletes the project, which keeps its ID reserved for 7 days; the alternative is a fresh `--var lakebase_project_id=…`. Never drop schemas to recover.
- **To keep the old data, switch to a new project without deleting the old one.** First run `databricks bundle deployment unbind db`. Without that, changing `lakebase_project_id` makes the bundle *replace* the project, deleting the old one. Check with `bundle plan --var lakebase_project_id=<new>` that nothing is deleted. Then deploy with the new ID and pass the same `--var` on every later deploy and run. To copy rows across, connect with `psql` (`brew install libpq`; database `databricks_postgres`, user = your email, password from `databricks postgres generate-database-credential <endpoint>`, `sslmode=require`) and use `\copy … to/from` CSV. The project owner can read the old app's schemas (day 1, 2026-12-01).
- Reference: `day-01/databricks.yml`.

## SQL warehouse (`sql_warehouse` app resource, `analytics()` plugin, `config/queries/`)

```yaml
resources:
  sql_warehouses:
    warehouse:
      name: Advent of Genie Apps · Day N (${var.app_name})
      cluster_size: 2X-Small
      warehouse_type: PRO
      enable_serverless_compute: true
      max_num_clusters: 1
      auto_stop_mins: 5                    # scale to zero
  apps:
    app:
      resources:
        - name: sql-warehouse
          sql_warehouse:
            id: ${resources.sql_warehouses.warehouse.id}
            permission: CAN_USE
```

- Queries must only use data that exists in every workspace (e.g. `samples.*`). If they don't, ask the user.
- **Data the app needs that isn't in `samples`:** create the schema in the bundle under `catalog` and `schema` variables, and fill it with a bundle job (a notebook in `jobs/`, serverless, run once with `databricks bundle run <job>` before the app's first start). Grant the app `USE_SCHEMA` and `SELECT` with `grants` on the schema (`principal: ${resources.apps.app.service_principal_client_id}`). The bundle can't grant `USE CATALOG`; document the one-time `databricks grants update catalog` in the day's README. Without it the build fails with `INSUFFICIENT_PERMISSIONS` in typegen. Reference: `day-07/`.
- **Snapshotting the builder's tables:** export them with the SQL Statement API (`format: JSON_ARRAY`, `disposition: INLINE`; fetch every chunk listed in `manifest.total_chunk_count`) into `data/<table>.jsonl.gz`, and load them with `read_files(..., schema => '<col> <type_text>, …')` (day 18, Christmas Folklore Explorer). JSON_ARRAY returns every value as a string, including array elements: convert scalars and numeric arrays (`ARRAY<DOUBLE>` embeddings) to numbers first, or `read_files` silently loads them as NULL. Check with `size(<array col>)` after the import.
- **Table names in `config/queries/` can't use a variable.** AppKit has no default catalog or schema for analytics queries, and the build runs typegen (`DESCRIBE QUERY`) against the real tables. Pass `<catalog>.<schema>` to the app as an env var from the bundle's `apps.app.config.env` (`value: ${var.catalog}.${resources.schemas.<key>.name}`), and rewrite the qualified names in a `prebuild` script before `appkit generate-types`. App env vars are available during the build. `config.env` *replaces* the `env` list in `app.yaml`, so repeat every entry there (`value_from:` for resources). Reference: `day-07/scripts/use-space-weather-schema.mjs`.
- A new serverless warehouse in E2 Dogfood can be stuck in `STARTING` ("Cluster Start-up Delayed") for about 30 minutes. That's dogfood capacity, not the config. Wait for `databricks warehouses get <id>` to show `RUNNING` before deciding queries are broken.
- Reference: `day-02/databricks.yml`.

## Genie space (`genie()` plugin, `DATABRICKS_GENIE_SPACE_ID`)

```yaml
resources:
  genie_spaces:
    analyst:
      title: <source title>
      description: <source description>
      warehouse_id: ${resources.sql_warehouses.warehouse.id}
      serialized_space:                    # inline YAML; never file_path
        version: 2
        data_sources:
          tables:
            - identifier: samples.nyctaxi.trips
  apps:
    app:
      resources:
        - name: genie-space
          genie_space:
            name: ${resources.genie_spaces.analyst.title}
            space_id: ${resources.genie_spaces.analyst.id}
            permission: CAN_RUN
```

- Copy the definition from the source space: `databricks genie get-space <id> --include-serialized-space -p e2-dogfood`. Use its `title`, `description`, and `serialized_space`, and check its tables exist in every workspace.
- **Never use `file_path`** with a `.geniespace.json`. Inside the app source it breaks the app snapshot with `Requested node type [UNKNOWN] is not supported`.
- In `app.yaml`, use `DATABRICKS_GENIE_SPACE_ID` with `valueFrom: genie-space`. Add `dashboards.genie` to `user_api_scopes`.
- Reference: `day-02/databricks.yml`.

## Genie One (MCP service on an HTTP connection)

Genie One can't connect to an app's `/mcp` URL. It only lists MCP services registered in Unity Catalog, which it reaches through Unity Gateway. Register the app with a per-user OAuth HTTP connection plus an MCP service on that connection. Reference: `apps/christmas-todo-genie-one/databricks.yml` (branch `app/christmas-todo-genie-one`).

- **In the bundle:** a `schemas` resource for the connection and service, under a `catalog` variable (default `main`). On `dbc-b699`, which has no `main`, use `--var catalog=gaoc` (the project's catalog there, on Default Storage).
- **In a bundle `scripts:` entry** (`databricks bundle run genie_one`), because bundles have no `connections` resource and the connection needs the app's URL from the first deploy. Bundle `mcp_services` would need the connection to exist at deploy time. The script:
  - creates the connection with `databricks api post /api/2.1/unity-catalog/connections`, using `connection_type: HTTP` and `parent: schemas/<cat>.<schema>`. Its options are `host` (the app URL), `port: "443"`, `base_path: "/mcp/"`, `client_id`, `authorization_endpoint` and `token_endpoint` (the workspace's `/oidc/v1/authorize` and `/oidc/v1/token`), `oauth_scope: "all-apis offline_access"`, and `oauth_credential_exchange_method: header_and_body`.
  - creates the service with `databricks api post "/api/2.1/unity-catalog/mcp-services?parent=schemas/<cat>.<schema>&mcp_service_id=<id>"` and the body `{"config": {"source_connection": {"name": "connections/<cat>.<schema>.<id>"}, "include_tool_selectors": ["*"]}}`.
  - checks each one first with `databricks api get …/connections/<full name>` and `…/mcp-services/<full name>`, so it's safe to rerun.
- **OAuth client:** a public account OAuth app (custom app integration, `confidential: false`) whose redirect URLs include `<workspace>/login/oauth/http.html`. An account admin creates it. Pass its ID as a variable with an empty default, so `bundle deploy` doesn't need it. On `dbc-b699` it's `cbfa6a4c-3b0c-4cc7-beaf-52155e4577d4`.
- **Script environment:** scripts get `DATABRICKS_HOST` and the CLI auth. `${workspace.host}` is empty when the host comes from a profile.
- **Per-user sign-in:** the first gateway call fails with `-32006 You're not signed in`. Each user opens `<host>/mcp-service-login?name=<cat>.<schema>.<id>` once.
- **The app sees the real user:** the Apps proxy sets `x-forwarded-user` from the user's token, so per-user data works as in the standalone app.
- **Network:** Unity Gateway calls the app's public URL. An account network policy that restricts `apps_runtime` (as on e2-dogfood) makes every call fail with `-32007 App access denied`. Use a workspace without it (e.g. `dbc-b699`, `4168069192326300`).
- **Smoke test:** `POST <host>/ai-gateway/mcp-services/<cat>.<schema>.<id>` with `initialize`, `tools/list` and `tools/call` JSON-RPC bodies, `Authorization: Bearer <token>` and `accept: application/json, text/event-stream`.

## Other resources

| Source resource | In the bundle |
|---|---|
| `serving_endpoint` / AppKit `serving()` plugin with a `databricks-*` system endpoint | **No `serving_endpoint` app resource.** App creation rejects system Foundation Model endpoints with `RESOURCE_DOES_NOT_EXIST: Endpoint with name '…' does not exist` and leaves the app in `ERROR`, even though the endpoint exists. Keep Genie's static `DATABRICKS_SERVING_ENDPOINT_NAME: value: 'databricks-…'` in `app.yaml` (system endpoint names are the same in every workspace). If the plugin calls `.asUser(req)`, add `user_api_scopes: [model-serving]`. Reference: `day-04/databricks.yml`. |
| Foundation Model calls from code (e.g. `/serving-endpoints/responses`) | No resource. The app service principal can call `system.ai.*` pay-per-token endpoints. `databricks-claude-opus-5-5` rejects the `temperature` parameter (400, "does not support the temperature parameter"); haiku accepts it. Only send `temperature` to models that take it. |
| AI Functions REST API (`POST /api/2.0/ai-functions/ai-decide` etc.) | No resource and no user scope when the server calls it as the app service principal (`getExecutionContext().client.config.authenticate(headers)`). Verified on Alpine Showdown, ~1 s per call. Prefer it to SQL `ai_decide()`: that needs a warehouse, cold-starts, and stalls under parallel calls. Reference: `apps/alpine-showdown/server/aiDecide.ts` (branch `app/alpine-showdown`). |
| `uc_securable` / volume | Create the schema and volume in the bundle under a `catalog` variable. |
| Anything you can't create (job, secret, …) | Variable with no default. Document it in the day's README. Ask the user if unsure. |

## Smoke-testing a deployed day

```bash
TOKEN=$(databricks auth token -p e2-dogfood | jq -r .access_token)
# Analytics: params must be typed; raw values fail with "Invalid value … expected SQL type"
curl -s -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"parameters":{"borough":{"__sql_type":"STRING","value":"All"},"hour_start":{"__sql_type":"INT","value":"0"}}}' \
  https://<app-url>/api/analytics/query/<query_key>
# Genie (SSE): look for "status":"COMPLETED"
curl -s -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"content":"How many … in total?"}' https://<app-url>/api/genie/default/messages
```

```bash
# AI Functions via the app (Alpine Showdown)
curl -s -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"state":"Obstacle ahead at x=0.15, open space to the left."}' https://<app-url>/api/ai-decide
```

WebSockets work through the Apps proxy with the same bearer token. Use Node's built-in `WebSocket` (`new WebSocket(url, { headers: { Authorization: `Bearer ${token}` } })`, Node 22+) with `wss://<app-url>/<path>`; no package install is needed (Santa's Keynote).

Check `databricks apps logs <app> -p e2-dogfood --tail-lines 60 | grep '\[APP\]'` for startup errors.
