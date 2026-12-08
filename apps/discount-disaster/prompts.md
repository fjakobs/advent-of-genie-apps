# The Holiday Discount Disaster — Prompts

Everything typed into Genie app builder while building `aogc-day-10`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-10-20 11:58 UTC

_Attached: [`advent-of-genie-design-system.txt`](<../shared/advent-of-genie-design-system.txt>)_

Build "The Holiday Discount Disaster", an interactive holiday retail pricing game.

Santa's elves have been offering huge discounts, and the North Pole gift shop is losing money. The user plays Santa's pricing manager and must rescue profitability before Christmas.

Use the real TPC-DS retail dataset in `samples.tpcds_sf1` as the foundation. Explore its store_sales, item, promotion, date_dim, inventory, and store_returns tables to derive historical sales, prices, costs, promotions, product categories, and demand patterns. Use December sales as the holiday shopping baseline.

Create an engaging retail pricing simulator where users can select product categories and adjust discounts using interactive sliders. Immediately show the simulated impact on sales volume, revenue, gross profit, and profit margins, compared against actual historical performance.

Use historical TPC-DS data to establish realistic baselines and clearly distinguish simulated outcomes from historical facts. Model plausible price elasticity so discounts can increase demand but reduce profitability.

Introduce surprise challenges such as competing holiday promotions, unexpected demand surges, and inventory shortages. Let users play through three rounds: Black Friday, Christmas Rush, and Last-Minute Shopping.

Make the game visually exciting with animated charts, festive product cards, profit indicators, and immediate feedback from Santa.

The goal is to maximize total profit while maintaining customer satisfaction. At the end, present a scorecard comparing the player's strategy against the historical baseline, with a humorous verdict from Santa.

Use live Databricks SQL queries against the TPC-DS sample dataset, rather than generating a separate synthetic retail dataset.

Follow the provided Advent of Genie Apps design system, leaning toward its playful, game-oriented visual style.

## 2026-10-20 12:29 UTC

tell me more about "A couple of notes for later: I left AppKit's auto-regenerated appkit.plugins.json / pnpm-lock.yaml drift uncommitted (tooling noise, not part of this feature),". How could we update the builder to avoud this error?
