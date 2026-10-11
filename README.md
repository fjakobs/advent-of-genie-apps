# Advent of Genie Apps

An advent calendar of 24 Databricks Apps, one per day. Each app is built with Genie app builder in the [`advent-of-genie-code` app space](https://e2-dogfood.staging.cloud.databricks.com/apps-v2/spaces/advent-of-genie-code/overview?o=6051921418418893) and then imported into this repo. Every app is a self-contained [Declarative Automation Bundle](https://docs.databricks.com/dev-tools/bundles/), so you can deploy it to your own workspace.

| Day | App |
|-----|-----|
| [01](day-01/) | Ugly-Sweater Photo Booth |

## Deploy an app to your workspace

You need:
- A recent [Databricks CLI](https://docs.databricks.com/dev-tools/cli/install.html) (tested with v1.19.0)
- A workspace with Databricks Apps, Lakebase Postgres (Autoscaling), and the Foundation Model endpoints the app uses (listed in each day's README)

```bash
git clone <this-repo> && cd advent-of-genie-apps/day-01
databricks auth login --host https://<your-workspace> --profile my-ws
databricks bundle deploy -p my-ws       # creates the app and its Lakebase project
databricks bundle run app -p my-ws      # builds and starts the app, prints its URL
```

App and Lakebase project names default to `aogc-day-NN` and must be unique in the workspace. To deploy under different names, add `--var app_name=<name> --var lakebase_project_id=<id>` to `deploy` and `run`.

To remove everything, run `databricks bundle destroy -p my-ws`. This deletes the app and soft-deletes the Lakebase project, which keeps its ID reserved for 7 days. To redeploy within those 7 days, use a new `lakebase_project_id`. Don't undelete and reuse the old project with a new app: its schema is owned by the old app's service principal, and the new app can't access it.

## Repo layout

- `day-01/` … `day-24/` hold one app each. Each folder has a `databricks.yml` that declares the app and the resources it needs.
- `shared/` holds prompts that Genie app builder gets for every app:
  - `advent-of-genie-design-system.txt` is the shared visual design system ("Lakehouse Wonderland").
  - `image-generation.md` covers generating or editing one image from a button click.
- `.claude/commands/import-day.md` is a Claude Code command (`/import-day <N>`) that imports an app from the app space and makes it deployable.

## Adding an app

1. Build the app in Genie app builder in the `advent-of-genie-code` space, giving it the app-specific prompt plus the relevant files from `shared/`.
2. In Claude Code, run `/import-day <N>` (e.g. `/import-day 2`).
3. Review the result and commit.
