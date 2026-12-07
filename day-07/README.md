# Day 7 — Santa's Aurora Observatory: Is It Safe to Fly?

A full-screen, interactive 3D Earth seen from space, with day and night lighting, clouds and auroras drawn in real time from the planetary Kp index. A mission-control panel answers "Is it safe for Santa to fly?" from NOAA's G (geomagnetic storm), S (solar radiation storm) and R (radio blackout) levels, using fixed, fictional rules: GO, CAUTION, HOLD, or UNKNOWN when data is missing. Three modes: the latest imported observations (the default), a replay of the last 30 days of Kp, and a storm lab with sliders and presets. An AI mission briefing explains the selected conditions but never changes the decision.

- **Stack:** AppKit (TypeScript, Express, React) with Three.js and custom shaders. The two queries in `config/queries/` run as the app's service principal.
- **Resources the bundle creates:** a serverless 2X-Small SQL warehouse (auto-stops after 5 minutes), the schema `<catalog>.aogc_day_07` (catalog `main` by default), and the job `import_space_weather`, which runs the notebook in `jobs/` on serverless compute.
- **Data:** observed NOAA SWPC space-weather scales and planetary Kp from 1994 to the import date, which the job downloads from NOAA into two Delta tables. Run it once after the first deploy, and again whenever you want newer data. The app makes no NOAA calls itself.
- **Model:** `databricks-claude-opus-5-5` for the briefing (set in `databricks.yml`). If the call fails, the app shows a built-in briefing instead.
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json). The NOAA import notebook was written separately, before the app.

## Install

You need the [Databricks CLI](https://docs.databricks.com/dev-tools/cli/install.html), signed in to your workspace, and an existing Unity Catalog catalog you can create schemas in. The default catalog is `main`.

1. **Deploy the bundle.** From this folder:

   ```bash
   databricks bundle deploy                      # uses catalog main
   databricks bundle deploy --var catalog=<cat>  # or another catalog
   ```

   This creates the SQL warehouse, the schema `<catalog>.aogc_day_07`, the import job and the app. Pass the same `--var` options to every later `deploy` and `run`. `--var schema=<name>` changes the schema name.

2. **Import the NOAA data.** The app's build checks its queries against the tables, so fill them before the first start:

   ```bash
   databricks bundle run import_space_weather    # about 10 minutes
   ```

   The job downloads observed NOAA SWPC scales and planetary Kp (1994 to today) into `space_weather_scales` and `planetary_kp`. Rerun it any time for newer data; it adds new observations and never deletes history.

3. **Let the app use the catalog.** The bundle grants the app's service principal `USE SCHEMA` and `SELECT` on the schema, but it can't grant `USE CATALOG` on the catalog. Many workspaces give that to all account users on `main`. If yours doesn't, or you use another catalog, grant it once:

   ```bash
   SP=$(databricks apps get aogc-day-07 -o json | jq -r .service_principal_client_id)
   databricks grants update catalog <cat> --json "{\"changes\":[{\"principal\":\"$SP\",\"add\":[\"USE_CATALOG\"]}]}"
   ```

   Without it, the build fails with `INSUFFICIENT_PERMISSIONS` during type generation.

4. **Start the app:**

   ```bash
   databricks bundle run app
   ```

   It prints the app's URL. The queries read from the catalog and schema you deployed with: the bundle sets `SPACE_WEATHER_SCHEMA`, and `scripts/use-space-weather-schema.mjs` points `config/queries/*.sql` at it during the build.

To remove everything, run `databricks bundle destroy`. That also drops the schema and its tables.

See the [main README](../README.md#deploy-an-app-to-your-workspace) for the general deploy steps.
