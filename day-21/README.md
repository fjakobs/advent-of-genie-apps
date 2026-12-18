# Day 21 — Santa's Mailroom — Christmas Wishes Through Time

An immersive archive of authentic children's letters to Santa Claus printed in the Denton Record-Chronicle between 1909 and 1923. The Mailroom browses and searches the ~2,700 transcribed letters; the Time Machine charts how Christmas wishes changed over fifteen years; and the signature Dear Santa experience reads a modern child's letter with AI, then finds the three historical letters whose wishes are closest, side by side with an explanation of what children across a century share. Sixteen letters are also shown next to their original newspaper scans.

- **Stack:** AppKit (TypeScript, Express, React). The queries in `config/queries/` and the Dear Santa AI Gateway calls run as the signed-in user.
- **Resources the bundle creates:** a serverless 2X-Small SQL warehouse (auto-stops after 5 minutes), the schema `<catalog>.aogc_day_21` (catalog `main` by default), the pipeline job, and the app.
- **Data:** the pipeline job downloads the public Denton Public Library PDF (`dentonpl.com`), extracts and cleans the letters, enriches them with AI functions (`ai_extract`, `ai_embed`, `ai_query`), and builds the analytics views — all from public sources, so it works in any workspace. The notebook sources and their documentation are in [`pipeline/`](pipeline/) (Databricks SOURCE format `.py`, so Jobs can run them; Jupyter `.ipynb` exports don't survive the workspace round-trip on this platform version). The scan images the app serves are bundled static assets in `client/public/archive-scans/`.
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json). The data pipeline notebooks were written separately, before the app.

## Install

You need the [Databricks CLI](https://docs.databricks.com/dev-tools/cli/install.html), signed in to your workspace, and an existing Unity Catalog catalog you can create schemas in. The default catalog is `main`.

Deploy in this order — the app's build checks its queries against the pipeline's tables, so fill them before the app's first start:

1. **Deploy the bundle.** From this folder:

   ```bash
   databricks bundle deploy                      # uses catalog main
   databricks bundle deploy --var catalog=<cat>  # or another catalog
   ```

   This creates the SQL warehouse, the schema, the pipeline job and the app. Pass the same `--var` options to every later `deploy` and `run`.

2. **Run the letter pipeline.**

   ```bash
   databricks bundle run pipeline    # up to an hour (50 minutes on a fresh workspace)
   ```

   The job runs the notebooks from `pipeline/` in order (ingest → clean → enrich → analytics) on serverless compute, writing the letters tables into the schema. It is safe to rerun. Notebook `05_match_newspaper_scans` is a one-off research pilot that matches letters to original newspaper scans; it needs the prior run's state and isn't part of the job — its verified output is already baked into the app as static assets and `shared/scans.ts`.

3. **Let the app use the catalog.** The bundle grants the app's service principal `USE SCHEMA` and `SELECT` on the schema, but it can't grant `USE CATALOG` on the catalog. Many workspaces give that to all account users on `main`. If yours doesn't, grant it once:

   ```bash
   SP=$(databricks apps get aogc-day-21 -o json | jq -r .service_principal_client_id)
   databricks grants update catalog <cat> --json "{\"changes\":[{\"principal\":\"$SP\",\"add\":[\"USE_CATALOG\"]}]}"
   ```

   The queries also run as the signed-in user, so whoever uses the app needs `SELECT` on the schema's tables as well.

4. **Start the app:**

   ```bash
   databricks bundle run app
   ```

   It prints the app's URL. The queries read from the catalog and schema you deployed with: the bundle sets `LETTERS_SCHEMA`, and `scripts/use-letters-schema.mjs` points `config/queries/*.obo.sql` at it during the build.

To remove everything, run `databricks bundle destroy`. That also drops the schema, its tables and the source PDFs in the `archives` volume.

See the [main README](../README.md#deploy-an-app-to-your-workspace) for the general deploy steps.
