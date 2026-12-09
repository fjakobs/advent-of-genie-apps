# Santa's Toy Recall Emergency

An incident-response center for a fictional North Pole emergency: a real historical CPSC toy
recall hits Santa's inventory. AI extracts product identifiers from the official recall text and
matches them against the synthetic toy catalog (confirmed / potential / unaffected, with
evidence), SQL traces the operational impact (stock in the eight distribution centers,
shipments in transit), and AI drafts a prioritized response plan. Santa approves the actions,
executes them, and — only after explicit approval — publishes a real incident notice to a
Slack channel through the built-in Slack MCP service. Everything is clearly labeled a
fictional simulation on real historical product-safety data.

- **Stack:** AppKit (TypeScript, Express, React) with Lakebase Postgres for incident state.
  The queries in `config/queries/` run as the signed-in user on the app's SQL warehouse;
  the model calls (`databricks-claude-opus-5-5`) and the Slack MCP calls do too.
- **Resources the bundle creates:** a serverless 2X-Small SQL warehouse (auto-stops after 5
  minutes), the schema `<catalog>.aogc_recall_emergency` (catalog `main` by default) with the
  six recall-data tables, a `data_files` managed volume for the import, and a Lakebase
  Postgres project (suspends after 5 idle minutes).
- **Data:** real CPSC recalls (10,111) from SaferProducts.gov plus synthetic North Pole
  operations data (toy catalog, inventory, shipments, warehouses), committed as JSONL in
  `data/` and loaded by `databricks bundle run import_data` (run once after the first deploy;
  safe to rerun).
- **Slack:** publishing goes through the built-in Unity Catalog MCP service `system.ai.slack`,
  as the signed-in user. Each user signs in once at
  `<host>/mcp-service-login?name=system.ai.slack`. The channel defaults to the builder's test
  channel; point it at your own with `--var slack_channel=<channel ID>` and
  `--var slack_channel_name=<#name>`. Until the Slack sign-in is done, publishing fails with a
  "not signed in" message and the other steps keep working.
- **How it was built:** the prompts typed into Genie app builder are in
  [`prompts.md`](prompts.md), and the full builder chat is in
  [`conversation.json`](conversation.json).

## Install

You need the [Databricks CLI](https://docs.databricks.com/dev-tools/cli/install.html), signed
in to your workspace, an existing Unity Catalog catalog you can create schemas in (default
`main`), and a Slack channel whose members the incident notices should reach.

1. **Deploy the bundle.** From this folder:

   ```bash
   databricks bundle deploy                                  # uses catalog main
   databricks bundle deploy --var catalog=<cat>              # a workspace without main
   ```

   This creates the SQL warehouse, the schema, the Lakebase project and the app. Pass the
   same `--var` options to every later `deploy` and `run` (including `bundle run app`,
   which re-applies the app's configuration). The Slack channel variables have defaults
   (`--var slack_channel=C0123ABCDEF --var slack_channel_name='#my-channel'` overrides
   them); they must not be empty, or the app rejects its configuration.

2. **Import the recall data.** The app's build checks its queries against the tables, so
   fill them before the first start:

   ```bash
   databricks bundle run import_data    # about a minute
   ```

3. **Let the app use the catalog.** The bundle grants the app's service principal
   `USE SCHEMA` and `SELECT` on the schema, but it can't grant `USE CATALOG` on the catalog.
   Many workspaces give that to all account users on `main`. If yours doesn't, grant it once:

   ```bash
   SP=$(databricks apps get aogc-recall-emergency -o json | jq -r .service_principal_client_id)
   databricks grants update catalog <cat> --json "{\"changes\":[{\"principal\":\"$SP\",\"add\":[\"USE_CATALOG\"]}]}"
   ```

   The queries also run as the signed-in user, so whoever uses the app needs `SELECT` on the
   schema's tables as well.

4. **Sign in to Slack (per user).** Each user who publishes notices signs in once at
   `<host>/mcp-service-login?name=system.ai.slack`.

5. **Start the app:**

   ```bash
   databricks bundle run app
   ```

   It prints the app's URL. The queries read from the catalog and schema you deployed with:
   the bundle sets `RECALL_DATA_SCHEMA`, and `scripts/use-recall-schema.mjs` points
   `config/queries/*.sql` at it during the build.

To remove everything, run `databricks bundle destroy`. That also drops the schema, its tables
and the Lakebase project's data.

See the [main README](../README.md#deploy-an-app-to-your-workspace) for the general deploy steps.
