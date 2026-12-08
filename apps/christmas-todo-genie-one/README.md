# AI Christmas To-Do Manager in Genie One

The AI Christmas To-Do Manager, now also available inside Genie One. The same app serves the standalone to-do list and an MCP server at `/mcp`, so you can ask Genie One to show today's tasks, add or complete tasks, move things around on a task board, or check how ready you are for Christmas. Its interactive views (a task list, a task board and a progress overview) render right in the conversation as MCP Apps. Both interfaces work on the same tasks, so a change in one shows up in the other.

- **Stack:** AppKit (TypeScript, Express, React), with the MCP TypeScript SDK and MCP Apps views built from `client/mcp-app.html`
- **Resources the bundle creates:** a Lakebase Postgres project (`aogc-christmas-todo-genie-one`). The app creates its schema on first start, and every task is private to the signed-in user, in the app and over MCP.
- **Model:** `databricks-claude-sonnet-4-5` (Foundation Model pay-per-token endpoint), called as the signed-in user for the standalone app's AI features
- **Genie One:** the bundle also creates a Unity Catalog schema, and `databricks bundle run genie_one` adds a Unity Catalog HTTP connection to the app's `/mcp/` endpoint, with per-user OAuth, plus an MCP service on it. Genie One only lists MCP services registered in Unity Catalog, so it can't connect to the app's URL directly. See below.
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json). The builder started from a copy of the AI Christmas To-Do Manager's source.

See the [main README](../README.md#deploy-an-app-to-your-workspace) for how to deploy.

## Use it from Genie One

You need a **public** OAuth app in your account (an account admin creates it with `databricks account custom-app-integration create` and `confidential: false`). Its redirect URLs must include `https://<workspace>/login/oauth/http.html`.

```bash
databricks bundle deploy -p my-ws --var catalog=<catalog>   # also creates the schema <catalog>.aogc_christmas_todo_genie_one
databricks bundle run app -p my-ws --var catalog=<catalog>
databricks bundle run genie_one -p my-ws --var catalog=<catalog> --var oauth_client_id=<client id>
# creates the connection and MCP service <catalog>.aogc_christmas_todo_genie_one.christmas_todo
```

- `catalog` must be an existing catalog where you can create schemas (default `main`).
- Unity Gateway calls the app's public URL, so account network policies or IP access lists that restrict access to apps block it.
- Each user signs in to the service once: open the `mcp-service-login` link that `genie_one` prints and sign in.
- In Genie One, click **+** at the bottom left of the search bar, then **Connectors** > **Browse connectors**, and pick `<catalog>.aogc_christmas_todo_genie_one.christmas_todo`. Try "Show me my task board" or "How ready am I for Christmas?".
- To share it, grant other users `EXECUTE` on the service, `USE CATALOG` and `USE SCHEMA` on its parents, and `CAN_USE` on the app.
- The connection stores the app's URL. If you redeploy under a different `app_name`, delete the service and connection and run `genie_one` again.
- `bundle destroy` deletes the app and schema but not the MCP service or connection. Delete those first:
  `databricks api delete /api/2.1/unity-catalog/mcp-services/<catalog>.aogc_christmas_todo_genie_one.christmas_todo` and
  `databricks api delete /api/2.1/unity-catalog/connections/<catalog>.aogc_christmas_todo_genie_one.christmas_todo`.
