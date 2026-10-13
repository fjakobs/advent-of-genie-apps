# Day 2 — Prompts

Everything typed into Genie app builder while building `aogc-day-2`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-10-12 08:06 UTC

_Attached: [`advent-of-genie-design-system.txt`](../shared/advent-of-genie-design-system.txt)_

anta has outsourced his Christmas deliveries to NYC taxi drivers. Turn the Databricks NYC taxi sample dataset into Santa's Christmas Eve delivery operations. Users take the role of Head Elf, monitoring delivery performance across New York City.

TAXI-TO-DELIVERY MAPPING

Taxi trip → Gift delivery

Taxi driver → Delivery elf

Pickup location → Elf departure location

Drop-off location → Gift delivery destination

Pickup timestamp → Delivery start time

Drop-off timestamp → Delivery completion time

Trip distance → Sleigh distance

Trip duration → Delivery time

Passenger count → Number of presents

Fare amount → Delivery cost

Tip amount → Christmas bonus

Tolls → Reindeer tolls

Vendor → Elf delivery company

Taxi zone → Elf delivery territory

Each taxi trip represents one delivery. Use actual data for all metrics. Since driver IDs are unavailable, use vendors and taxi zones as elf teams rather than inventing individual drivers.

FEATURES

Mission Overview: Total deliveries, presents delivered, total sleigh distance, average delivery time, total delivery costs, and other KPIs.

Delivery Map: Interactive NYC map showing delivery activity, busiest destinations, and delivery patterns by neighborhood.

Elf Team Leaderboard: Rank delivery territories and companies by deliveries completed, distance traveled, efficiency, and cost.

Delivery Analytics: Explore delivery patterns by hour, location, distance, and delivery duration, with interactive filters and drill-downs.

Christmas Chaos: Highlight unusually long, slow, or expensive deliveries and other anomalies with humorous Christmas-themed descriptions.

Ask Santa's Analyst: Natural-language exploration of delivery data. Users can ask questions such as "Which neighborhood has the slowest deliveries?" or "Where are we spending the most reindeer fuel?" and receive data-grounded answers and visualizations.

EXPERIENCE & REQUIREMENTS

Make it feel like Santa's Christmas Eve mission control, combining playful storytelling with meaningful business analytics.

Translate taxi terminology consistently into Christmas delivery terminology throughout the app.

Make charts, maps, KPIs, and leaderboards interactive and connected through filters.

Use the Databricks NYC taxi sample dataset.

Present historical data as a simulated Christmas Eve operation, not live activity.

Do not invent driver identities, actual routes, delivery deadlines, or unsupported metrics.

Treat missing passenger counts as unknown.

Use the provided shared design system, including the consistent Advent calendar header with Day 2 branding.

The result should be an engaging, polished analytics application that demonstrates how Genie App Builder can turn existing enterprise data into an interactive business application.

## 2026-10-12 08:56 UTC

make sure all the queries use OBO  
the project is called "Advent of Genie Apps" make sure it's used consistently

## 2026-10-12 09:53 UTC

_Selected element: `<a>` at `client/src/App.tsx:73:10` ("Mission Overview")_

the bottom rounded border doesn't look great on top of the rectangular bar

## 2026-10-12 14:00 UTC

_Selected element: `<div>` at `client/src/components/DeliveryMap.tsx:67:6` ("")_

this should be a real map. Note that the browser is able to fetch from the internet

## 2026-10-12 14:08 UTC

_Selected element: `<li>` at `client/src/pages/AnalystPage.tsx:85:18` ("“What hour of the ni...")_

clicking these sample queries should copy them into the text inout for the prompt

## 2026-10-12 14:16 UTC

/deploy
