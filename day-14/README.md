# Day 14 — North Pole Digital Twin

An interactive, isometric simulation of Santa's production, energy and sleigh-loading operations. Inject incidents and ask an AI operations agent for a recovery plan to apply to the live simulation.
Built with React, TypeScript, Canvas 2D and Databricks AppKit. The bundle creates a scale-to-zero Lakebase project for simulation state; the agent calls the `databricks-claude-opus-5-5` Foundation Model endpoint, which must be available in the workspace.
[Deploy an app to your workspace](../README.md#deploy-an-app-to-your-workspace).

How it was built: [prompts](prompts.md) and [builder conversation](conversation.json).
