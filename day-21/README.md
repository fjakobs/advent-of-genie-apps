# Day 21 — Santa's Mailroom — Christmas Wishes Through Time

An immersive archive of authentic children's letters to Santa Claus printed in the Denton Record-Chronicle between 1909 and 1923. The Mailroom browses and searches the 2,676 transcribed letters; the Time Machine charts how Christmas wishes changed over fifteen years; and the signature Dear Santa experience reads a modern child's letter with AI, then finds the three historical letters whose wishes are closest, side by side with an explanation of what children across a century share. Sixteen letters are also shown next to their original newspaper scans.

- **Stack:** AppKit (TypeScript, Express, React) with the `lakebase` plugin. The Dear Santa AI Gateway calls run as the signed-in user.
- **Resources the bundle creates:** a Lakebase Postgres project (scales to zero), the app, and, for the optional pipeline, the schema `<catalog>.aogc_day_21` (catalog `main` by default) and the pipeline job.
- **Data:** the archive ships with the app as `data/archive-snapshot.json.gz`: the two views in `data/mailroom_views.sql` (one row per letter, and one per wish or theme a letter mentions), exported from the builder's workspace. On first start, and whenever the snapshot changes, the app loads it into `santa_letters_history.mailroom_letters_synced` and `mailroom_mentions_synced` in its Lakebase database (`server/archiveSeed.ts`). The letters come from the public Denton Public Library PDF (`dentonpl.com`), cleaned and enriched with AI functions (`ai_extract`, `ai_embed`, `ai_query`) by the notebooks in [`pipeline/`](pipeline/). The scan images are bundled static assets in `client/public/archive-scans/`.
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json). The data pipeline notebooks were written separately, before the app.

## Install

You need the [Databricks CLI](https://docs.databricks.com/dev-tools/cli/install.html), signed in to your workspace. From this folder:

```bash
databricks bundle deploy
databricks bundle run app
```

The app loads the archive on its first start, which takes a few seconds. Pass `--var catalog=<cat>` to both commands if your workspace has no `main` catalog (it's only used by the optional pipeline).

### Optional: rebuild the data from its sources

```bash
databricks bundle run pipeline    # up to an hour
```

The job runs the notebooks from `pipeline/` in order (ingest → clean → enrich → analytics) on serverless compute and writes the letters tables into the bundle's schema. With its default sample sizes it processes about 30 letters, not the full archive. The app keeps reading the snapshot; to use rebuilt data, create the views in `data/mailroom_views.sql` on your schema and export them into a new snapshot. Notebook `05_match_newspaper_scans` is a one-off research pilot whose verified output is already baked into the app (`shared/scans.ts`).

To remove everything, run `databricks bundle destroy`. That also deletes the Lakebase project, the schema, its tables and the source PDFs in the `archives` volume.

See the [main README](../README.md#deploy-an-app-to-your-workspace) for the general deploy steps.
