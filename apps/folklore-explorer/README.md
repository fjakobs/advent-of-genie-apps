# Christmas Folklore Explorer

An immersive map of the world's Christmas traditions, folklore and mythical creatures. The Semantic Universe shows 172 folklore entities as a constellation, placed by their precomputed UMAP coordinates and grouped into 14 thematic clusters; zoom from cluster names to entity portraits, follow semantic neighbors, take a guided tour of five iconic traditions, and search by meaning. Ask the Archive answers questions with retrieval-augmented generation over 5,696 passages from Wikipedia and Project Gutenberg, citing every claim.

- **Stack:** AppKit (TypeScript, Express, React) with the `analytics` and `serving` plugins. The queries in `config/queries/` (including cosine similarity over the entity embeddings) and the embedding and answer calls run as the signed-in user.
- **Resources the bundle creates:** a serverless 2X-Small SQL warehouse (auto-stops after 5 minutes), the schema `<catalog>.aogc_folklore_explorer` (catalog `main` by default) and the app. It uses the system endpoints `databricks-gte-large-en` (query embeddings, the model behind the stored entity embeddings) and `databricks-claude-opus-5-5` (answers).
- **Data:** `data/*.jsonl.gz` (3.6 MB), a snapshot of the seven tables the builder used (`documents` without the full book texts, `document_chunks`, `entities`, `entity_sources`, `entity_neighbors`, `entity_layout`, `clusters`), exported from `main.christmas_folklore` on E2 Dogfood. The 133 Wikipedia articles are CC BY-SA 4.0 and the 12 Project Gutenberg books are public domain; each document keeps its source URL and attribution.
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json). The data was prepared separately, before the app.

## Install

You need the [Databricks CLI](https://docs.databricks.com/dev-tools/cli/install.html), signed in to your workspace, and an existing Unity Catalog catalog you can create schemas in. From this folder:

```bash
databricks bundle deploy
databricks bundle run import_data   # loads data/ into the schema, a few minutes
databricks bundle run app
```

Run `import_data` before the app's first start: the build checks its queries against the tables. Pass `--var catalog=<cat>` to every command if your workspace has no `main` catalog. The bundle grants the app's service principal `USE_SCHEMA` and `SELECT`; if it lacks `USE_CATALOG` on the catalog, grant it once:

```bash
SP=$(databricks apps get aogc-folklore-explorer -o json | jq -r .service_principal_client_id)
databricks grants update catalog <cat> --json "{\"changes\":[{\"principal\":\"$SP\",\"add\":[\"USE_CATALOG\"]}]}"
```

Everyone who uses the app needs `SELECT` on the schema's tables and access to the warehouse and the two endpoints. See the [main README](../README.md#deploy-an-app-to-your-workspace) for the general deploy steps.
