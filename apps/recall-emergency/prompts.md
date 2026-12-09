# Santa's Toy Recall Emergency — Prompts

Everything typed into Genie app builder while building `gaoc-day13`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-12-07 10:20 UTC

Build a Databricks App called **Santa's Toy Recall Emergency**.

Santa has discovered that potentially dangerous toys may have entered his Christmas inventory. He must investigate the recall, identify affected products and shipments, and coordinate an emergency response before Christmas.

Use the real CPSC recall data and synthetic North Pole operational datasets in `main.gaoc`:

- `cpsc_recalls`  
- `cpsc_recall_products`  
- `santa_toy_catalog`  
- `santa_warehouses`  
- `santa_inventory`  
- `santa_shipments`

**Core experience**

Start with a prominent product recall alert based on a real historical CPSC recall. Display the product, hazard, official remedy and original source.

Provide an "Investigate recall" action. Use AI to extract relevant product identifiers and match the recalled products against Santa's toy catalog, including imperfect and incomplete descriptions.

Distinguish confirmed matches, potential matches requiring review and unaffected products. Show the evidence supporting each match.

Progressively reveal the operational impact:

- Affected products and quantities  
- Affected distribution centers  
- Inventory still in warehouses  
- Shipments already dispatched

Generate a prioritized emergency response plan to quarantine affected inventory, intercept shipments and notify responsible warehouse managers.

Allow Santa to review and approve the proposed actions. Persist incident state, approvals and completed actions. Operational actions affect fictional North Pole data only.

Integrate with Slack through MCP to publish a real incident notification to a configured test channel after explicit approval. Include the recall source, affected quantities and required actions. Display actual execution results.

**Design**

Follow the shared Advent of Genie Apps design system. Create a polished, focused incident response center with a strong visual hierarchy, generous whitespace and restrained use of emergency colors.

Avoid a generic dashboard, excessive cards, decorative gradients and a chat-centric interface.

The primary screen should tell a clear story: what happened, what is affected and what needs to happen next.

Use progressive animations to reveal investigation results and show the transition from emergency to containment.

**Demo experience**

Optimize the entire experience for a 60–120 second screen recording.

Start with a fully populated, curated emergency scenario. Make the investigation and approval workflow achievable in a few clicks.

Perform real AI inference, SQL queries and Slack integration. Do not simulate successful external actions.

Provide a recall selector to explore additional scenarios and a reset action to restore fictional incident state.

Clearly label the application as a fictional simulation using real historical product safety data. Never present synthetic inventory or AI-generated conclusions as official recall information.

## 2026-12-07 10:45 UTC

_Attached: [`advent-of-genie-design-system.txt`](<../shared/advent-of-genie-design-system.txt>)_

design system:

## 2026-12-07 11:50 UTC

Set the Slack test channel

## 2026-12-07 11:50 UTC

I have connected system.ai.slack

## 2026-12-07 11:56 UTC

cna't you use the user's identity for posting?

## 2026-12-07 11:59 UTC

i granted access to the group. BTW for this app would it be better to use OBO or is group fine?

## 2026-12-07 12:02 UTC

note that the preview should behave exactly like the deployed app. what makes you think otherwiser?

## 2026-12-07 12:03 UTC

/deploy

## 2026-12-07 12:22 UTC

Polish the design

## 2026-12-07 12:48 UTC

_Selected element: `<div>` at `client/src/components/RecallAlert.tsx:266:10` ("Official CPSC recall...")_

this style of card looks a bit too ai-sloppy. come up with something more original

## 2026-12-07 13:18 UTC

Restyle the response plan cards to match

## 2026-12-07 13:22 UTC

Restyle the match evidence cards to match

## 2026-12-07 13:24 UTC

Fold the identifiers panel into the sheet

## 2026-12-07 15:32 UTC

which data are you using?
