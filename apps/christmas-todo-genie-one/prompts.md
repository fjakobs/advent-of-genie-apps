# AI Christmas To-Do Manager in Genie One — Prompts

Everything typed into Genie app builder while building `aogc-day6-mcp`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## Session 1 (2026-12-04): copy source code from aogc-day-6 app. (folder…

### 2026-12-04 12:25 UTC

copy source code from aogc-day-6 app. (folder /Workspace/Users/fabian.jakobs@databricks.com/databricks_apps/aogc-day-6_2026_12_02-13_56 on workspace file system)

### 2026-12-04 12:32 UTC

Extend the existing AI Christmas To-Do Manager Databricks App to make it available as an interactive extension inside Genie One using MCP and MCP Apps.

Santa should be able to manage his existing to-do list directly within Genie One, using both natural language and interactive UI components, without having to open the standalone app.

### MCP interface

Expose the existing application's capabilities through an MCP server, including:

- Retrieve, search and filter tasks.  
- Create individual or multiple tasks.  
- Update tasks, including priorities, deadlines and categories.  
- Complete, reopen and delete tasks.  
- Retrieve task statistics and progress.

Provide clear tool descriptions so Genie One can discover and use these capabilities appropriately.

### MCP Apps UI

Expose interactive UI experiences through the MCP Apps standard:

- **Task list:** An interactive, filterable list with checkboxes, priorities, deadlines and quick editing.  
- **Task board:** A visual overview that allows Santa to organize and update tasks.  
- **Progress overview:** A visual summary of Christmas preparation progress, upcoming deadlines and outstanding tasks.

Reuse existing UI components and the application's Christmas design language wherever possible. Adapt the layout to work well inside a conversational interface rather than embedding the entire standalone application.

All interactive controls must be functional and persist changes. Where supported, relevant UI interactions should also update the conversational context.

### Shared application

Extend the existing Databricks App rather than creating a separate application. Reuse its existing business logic, data model, authentication and persistent storage.

Both the standalone app and Genie One must operate on the same user-specific tasks. Changes made through either interface must be reflected in the other.

Preserve all existing standalone application functionality.

### Example interactions

Santa should be able to ask Genie One:

- "Show me what I need to do today."  
- "Add these five Christmas preparations to my to-do list."  
- "I've finished organizing the reindeer training."  
- "Show me my task board."  
- "Move all non-urgent tasks to next week."  
- "How ready am I for Christmas?"  
- "Analyze the Christmas delivery data, identify the biggest risks and add tasks to address them."

Genie One should be able to combine its own analytical and reasoning capabilities with the application's tools and render interactive MCP Apps when appropriate.

### Success criteria

Demonstrate the complete round trip:

1. Open the existing standalone to-do app.  
2. Ask Genie One to display the same tasks interactively.  
3. Complete and edit tasks directly within the embedded MCP App.  
4. Create additional tasks through natural language.  
5. Return to the standalone app and verify that all changes have been persisted.

The goal is to demonstrate that a single Databricks App can simultaneously serve as a standalone application, an agent-accessible tool and an interactive extension inside Genie One.

Build once. Use everywhere.

### 2026-12-04 12:53 UTC

/deploy

### 2026-12-04 13:26 UTC

Genie one doesn't support sending prompts to the chat. Also please remove the add task UI from MCP

## Session 2 (2026-12-04): add a link to open the full app

### 2026-12-04 13:33 UTC

add a link to open the full app
