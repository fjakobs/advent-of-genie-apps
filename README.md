# Advent of Genie Apps

An advent calendar of 24 Databricks Apps, one per day. Each app is built with Genie app builder in the [`advent-of-genie-code` app space](https://e2-dogfood.staging.cloud.databricks.com/apps-v2/spaces/advent-of-genie-code/overview?o=6051921418418893) and then imported into this repo. Every app is a self-contained [Declarative Automation Bundle](https://docs.databricks.com/dev-tools/bundles/), so you can deploy it to your own workspace.

| Day | App |
|-----|-----|
| [01](day-01/) | Ugly-Sweater Photo Booth |
| [02](day-02/) | Santa's Delivery Command |
| [03](day-03/) | Secret Santa Organizer |
| [04](day-04/) | Who Stole Santa's Cookies? |
| [05](day-05/) | Santa's NYC Delivery Time Machine |
| [06](day-06/) | The AI Elf Council |
| [07](day-07/) | Santa's Aurora Observatory: Is It Safe to Fly? |
| [08](day-08-neon/) | Christmas Party Fitting Room |

## Deploy an app to your workspace

You need:
- A recent [Databricks CLI](https://docs.databricks.com/dev-tools/cli/install.html) (tested with v1.19.0)
- A workspace with Databricks Apps, plus whatever the app uses (listed in each day's README), e.g. Lakebase Postgres (Autoscaling), serverless SQL warehouses, Genie, or Foundation Model endpoints

```bash
git clone <this-repo> && cd advent-of-genie-apps/day-01
databricks auth login --host https://<your-workspace> --profile my-ws
databricks bundle deploy -p my-ws       # creates the app and the resources it needs
databricks bundle run app -p my-ws      # builds and starts the app, prints its URL
```

App names (and Lakebase project IDs) default to `aogc-day-NN` and must be unique in the workspace. To deploy under different names, add `--var app_name=<name>` (and `--var lakebase_project_id=<id>` for apps with Lakebase) to `deploy` and `run`.

To remove everything, run `databricks bundle destroy -p my-ws`. This deletes the app and soft-deletes the Lakebase project, which keeps its ID reserved for 7 days. To reuse the ID sooner, first delete the project permanently with `databricks postgres delete-project projects/<id> --purge -p my-ws`, or redeploy with a new `lakebase_project_id`. Don't pair the old project with a new app (for example after deleting just the app): its schema is owned by the old app's service principal, and the new app crashes with `permission denied for schema`.

## Repo layout

- `day-NN/` holds one app per published day; a new folder appears each day. Each folder has a `databricks.yml` that declares the app and the resources it needs, plus `prompts.md` and `conversation.json`, which show how the app was built in Genie app builder.
- `shared/` holds prompts that Genie app builder gets for every app:
  - `advent-of-genie-design-system.txt` is the shared visual design system ("Lakehouse Wonderland").
  - `image-generation.md` covers generating or editing one image from a button click.
- `.claude/commands/` holds Claude Code commands: `/import-day <N>`, `/lakebase-scale-to-zero <N>`, `/publish-day <N>`, and `/linkedin-post <N>`.
- `.claude/skills/builder-conversation/` is a Claude Code skill that exports a day's Genie app builder chat into `day-NN/conversation.json` and its prompts into `day-NN/prompts.md`.
- `.claude/skills/bundle-resources/` is a Claude Code skill describing how each day declares its resources (Lakebase, SQL warehouse, Genie space) so it deploys anywhere.
- `.claude/skills/linkedin-post/` is a Claude Code skill for writing the LinkedIn post that announces a day.
- `scripts/restack-days.sh` rebases the unpublished day branches into a stack.

## Adding and publishing an app

Each unpublished day lives on a local-only branch `day-NN`. The branches are stacked: `day-01` on `main`, and each later branch on the one before. Only `main` is ever pushed.

1. Build the app in Genie app builder in the `advent-of-genie-code` space, giving it the app-specific prompt plus the relevant files from `shared/`.
2. In Claude Code, run `/import-day <N>`. It commits to `day-NN` and restacks the later branches.
3. On the day, run `/publish-day <N>`. It fast-forwards `main` to `day-NN`, pushes `main`, and restacks the remaining days.
