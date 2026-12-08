---
description: Make sure an app's Lakebase project scales to zero, in the bundle and on any deployed endpoint
argument-hint: <day number, app name, or folder> [CLI profile, default e2-dogfood]
---

Make sure the Lakebase compute for $ARGUMENTS scales to zero. The app's folder is `day-NN/` (zero-padded) for a published day, or `apps/<slug>/` on the `app/<slug>` branch for an unpublished app. Use the CLI profile from the arguments, or `e2-dogfood` if none is given.

## 1. Bundle

In the app folder's `databricks.yml`, every `postgres_projects` resource must have:

```yaml
      # Scale to zero: suspend compute after 5 idle minutes; resumes on the next connection.
      default_endpoint_settings:
        autoscaling_limit_min_cu: 0.5
        autoscaling_limit_max_cu: 1
        suspend_timeout_duration: 300s
```

Don't set `no_suspension`. It can't be combined with `suspend_timeout_duration` and disables scale to zero. Run `databricks bundle validate --strict -p <profile>`.

## 2. Deployed endpoints

`default_endpoint_settings` only applies to endpoints created **after** it's set. A new project's `primary` endpoint picks it up, but redeploying the bundle doesn't change existing endpoints. If the bundle is deployed, run `databricks bundle deploy -p <profile>`, then check and fix each endpoint:

```bash
P=projects/<lakebase_project_id>
for EP in $(databricks postgres list-branches $P -p <profile> -o json | jq -r '.[].name' | while read B; do databricks postgres list-endpoints $B -p <profile> -o json | jq -r '.[].name'; done); do
  databricks postgres get-endpoint $EP -p <profile> -o json \
    | jq -c '{name, type: .status.endpoint_type, min: .status.autoscaling_limit_min_cu, max: .status.autoscaling_limit_max_cu, suspend: .status.suspend_timeout_duration}'
done
```

For any endpoint where `suspend` isn't `300s` or `min` isn't `0.5`, update it. Keep its `endpoint_type`:

```bash
databricks postgres update-endpoint $EP \
  "spec.autoscaling_limit_min_cu,spec.autoscaling_limit_max_cu,spec.suspend_timeout_duration" -p <profile> \
  --json '{"spec":{"endpoint_type":"<type>","autoscaling_limit_min_cu":0.5,"autoscaling_limit_max_cu":1,"suspend_timeout_duration":"300s"}}'
```

## 3. Verify

1. Call a DB-backed route of the app and expect HTTP 200. The update may restart the compute.
2. Leave the app idle and poll `get-endpoint … | jq -r .status.current_state` every 30s. It should go from `ACTIVE` to `IDLE` after about 5 minutes. If it stays `ACTIVE` for more than 10 minutes, something is holding a connection open (e.g. a pool with no idle timeout, or a polling client). Report it rather than raising the timeout.
3. After it suspends, call the route again. It should return 200 within a few seconds, which confirms it resumes on connect.

Report the before/after settings for each endpoint and whether it suspended.
