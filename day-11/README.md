# Day 11 — The Holiday Discount Disaster

A holiday retail pricing game. Santa's elves have been handing out huge discounts, and you play the North Pole gift shop's pricing manager who has to rescue profit before Christmas. Over three rounds (Black Friday, Christmas Rush, Last-Minute Shopping) you set discounts per product category with sliders and see the simulated effect on units, revenue and profit right away, while surprise events such as competing promotions, demand surges and stock shortages shake things up. A final scorecard compares your strategy with the historical baseline, and Santa gives his verdict.

- **Stack:** AppKit (TypeScript, Express, React). The single analytics query in `config/queries/` runs as the signed-in user.
- **Resources the bundle creates:** a serverless 2X-Small SQL warehouse (auto-stops after 5 minutes)
- **Data:** December store sales from `samples.tpcds_sf1`, which is available in every workspace. The query sets each category's baseline; the game simulates the rest.
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json).

See the [main README](../README.md#deploy-an-app-to-your-workspace) for how to deploy.
