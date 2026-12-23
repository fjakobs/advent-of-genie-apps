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
| [08](day-08/) | Christmas Party Fitting Room |
| [09](day-09/) | Santa's Toy Recall Emergency |
| [10](day-10/) | Alpine Showdown: Human vs. AI |
| [11](day-11/) | The Holiday Discount Disaster |
| [12](day-12/) | Fractalbricks |
| [13](day-13/) | Lexi |
| [14](day-14/) | North Pole Digital Twin |
| [15](day-15/) | Santa's Keynote: Reindeer vs. Electric Drones |
| [16](day-16/) | AI Christmas To-Do Manager |
| [17](day-17/) | AI Christmas To-Do Manager in Genie One |
| [18](day-18/) | Elf Winter Travel Agency |
| [19](day-19/) | Christmas Poker Night — The LLM Family Reunion |
| [20](day-20/) | The Infinite Snow Globe |
| [21](day-21/) | Santa's Mailroom — Christmas Wishes Through Time |
| [22](day-22/) | Christmas Folklore Explorer |
| [23](day-23/) | MerryMix |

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
- `day-08-neon/`, `day-13-neon/` and `day-21-neon/` are ports of day 8 (Christmas Party Fitting Room), day 13 (Lexi) and day 21 (Santa's Mailroom) to Neon Postgres and Vercel, live at https://aogc-fitting-room-neon.vercel.app, https://aogc-lexi-neon.vercel.app and https://aogc-mailroom-neon.vercel.app. Vercel deploys each from its branch of the same name. `day-23-neon/` is MerryMix (day 23) on Neon and Vercel, at https://aogc-caroloke-neon.vercel.app, deployed the same way from `day-23-neon`.
- `shared/` holds prompts that Genie app builder gets for every app:
  - `advent-of-genie-design-system.txt` is the shared visual design system ("Lakehouse Wonderland").
  - `image-generation.md` covers generating or editing one image from a button click.
  - `databricks-logo-overlay.md` is a builder skill that adds the animated 3D Databricks logo as a corner watermark (from day 12, Fractalbricks).
- `.claude/commands/` holds Claude Code commands: `/import-app <source app>`, `/publish-app <app> <N>`, `/lakebase-scale-to-zero <day or app>`, and `/linkedin-post <day or app>`.
- `.claude/skills/builder-conversation/` is a Claude Code skill that exports an app's Genie app builder chat into `conversation.json` and its prompts into `prompts.md`.
- `.claude/skills/bundle-resources/` is a Claude Code skill describing how each app declares its resources (Lakebase, SQL warehouse, Genie space) so it deploys anywhere.
- `.claude/skills/linkedin-post/` is a Claude Code skill for writing the LinkedIn post that announces a day.
- `scripts/assign-day.sh` gives an unpublished app its day number when it's published.

## Adding and publishing an app

Each unpublished app lives on a local-only branch `app/<slug>` (e.g. `app/santas-keynote`), based on `main`, in the folder `apps/<slug>/`. Apps don't have a day number until they're published, so the order can change at any time. Only `main` is ever pushed.

1. Build the app in Genie app builder in the `advent-of-genie-code` space, giving it the app-specific prompt plus the relevant files from `shared/`.
2. In Claude Code, run `/import-app <source app>`. It creates `app/<slug>` from `main` and commits the app there.
3. On the day, run `/publish-app <slug> <N>`. It rebases the branch onto `main`, moves the app to `day-NN/`, renames its resources to `aogc-day-NN`, sets the day in the app's header, adds the README row, and pushes `main`.
