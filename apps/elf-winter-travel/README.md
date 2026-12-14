# Elf Winter Travel Agency

A boutique holiday planner for Santa's elves: search sample-derived stays in natural language, explore source-grounded travel brochures, save plans and create a simulated reservation voucher. Imagery is illustrative and reservations are not real.
Built with AppKit, React, SQL and Lakebase; AI personalization uses the `databricks-claude-haiku-4-5` endpoint on behalf of the signed-in user.
The bundle creates a serverless SQL warehouse, a Lakebase project and a Unity Catalog schema. The one-time data import adds a managed volume and four tables.
How it was built: [prompts](prompts.md) and [builder conversation](conversation.json). See the [general deployment guide](../README.md#deploy-an-app-to-your-workspace).

## Deploy

The catalog defaults to `main`; pass `--var catalog=<catalog>` to **every** bundle command if using a different existing catalog. The deployer needs privileges to create a schema, tables, and a managed volume. Run from this directory:

```sh
databricks bundle deploy
databricks bundle run import_data
databricks bundle run app
```

The extra import is required before the first start because the app's build generates query types against the tables. It is safe to rerun: it replaces the four sample-derived tables with the committed snapshot. The snapshot contains only columns used by the app, not bookings or user records. `pipeline/` preserves the builder's original enrichment work and refers to its original development schema; it is not needed for deployment.

The bundle grants the app service principal `USE_SCHEMA` and `SELECT`. If the principal lacks `USE_CATALOG` on the chosen catalog, a catalog administrator must grant it:

```sh
SP=$(databricks apps get aogc-elf-winter-travel -o json | jq -r .service_principal_client_id)
databricks grants update catalog <catalog> --json "{\"changes\":[{\"principal\":\"$SP\",\"add\":[\"USE_CATALOG\"]}]}"
```

Queries and model calls run as the signed-in user; each user also needs access to the catalog and schema tables, the warehouse, and the model endpoint. Prices are sample base prices, not live availability. The builder could not verify the full signed-in preview flow.
