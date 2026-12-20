# Day 21 — Prompts

Everything typed into Genie app builder while building `santa-letters-archive`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-12-15 11:17 UTC

_Attached: [`advent-of-genie-design-system.txt`](<../shared/advent-of-genie-design-system.txt>), [`image-generation.md`](<../shared/image-generation.md>)_

Build **Santa's Mailroom — Christmas Wishes Through Time**, an immersive interactive application exploring authentic historical letters to Santa Claus.

\## Data

All data has already been imported and prepared using Databricks notebooks in `main.santa_letters_history.*`.

Start by inspecting the available tables, schemas, sample records, date coverage and AI-enriched fields. Adapt the application to the actual data model.

Use a SQL Warehouse to query the data. Do not implement data ingestion, synthetic data generation or batch AI enrichment.

\## Design

Create the atmosphere of a beautifully preserved historical Christmas postal archive, combined with modern interactive data exploration.

- Warm ivory paper, forest green, burgundy, dark wood and subtle brass accents.  
- Elegant editorial typography, with period-inspired serif fonts for historical letters.  
- Subtle paper textures, postal stamps and archival details.  
- Use the supplied design system only for the application header and general color palette.  
- Avoid generic dashboard aesthetics, excessive cards, gradients, badges, rounded containers and unnecessary explanatory text.  
- Make the authentic letters the visual centerpiece.

\## 1. The Mailroom

An inviting homepage that immediately communicates the historical scale of the collection.

- Prominently display the actual number of letters, historical date range and number of distinct wishes, where available.  
- Feature a curated selection of particularly interesting authentic letters.  
- Allow browsing, full-text search and filtering by year, wish, category and theme.  
- Display individual letters as beautifully typeset historical correspondence, preserving original spelling and grammar.  
- Highlight extracted wishes directly within the letter text.  
- Show original newspaper clippings alongside transcriptions where available.  
- Include publication dates and links to original archival sources.  
- Allow users to discover related letters.

\## 2. The Christmas Time Machine

An interactive exploration of how Christmas wishes changed over time.

- A prominent interactive timeline covering the actual years in the dataset.  
- Select a year to explore its most popular gifts, categories and themes.  
- Compare two years side by side.  
- Visualize changing toy popularity and emerging or disappearing wishes.  
- Discover non-material wishes, requests for other people and unusual gifts.  
- Make every chart interactive: clicking a gift, category or data point reveals the underlying authentic letters.  
- Account for differences in the number of available letters per year when comparing popularity.  
- Surface interesting historical observations grounded in the actual data.

Make this feel like travelling through Christmas history rather than using a BI dashboard.

\## 3. Dear Santa

This is the signature experience of the application.

Let visitors write their own modern Christmas letter and discover children from over a century ago who expressed similar wishes.

- Present a beautiful letter-writing interface.  
- Use Databricks AI Gateway to understand the visitor's wishes and intentions.  
- Use semantic similarity against the historical corpus, leveraging existing embeddings if available.  
- Return the three most relevant authentic historical letters.  
- Present the modern letter and historical matches side by side.  
- Highlight shared wishes and themes.  
- Generate a short, thoughtful explanation of the connection across generations.  
- Include authentic dates and source references.  
- Do not persist visitor letters by default.

Include a few thoughtfully selected example letters that produce compelling matches against the actual historical dataset.

\## Technical requirements

- Use `main.santa_letters_history.*` as the sole source of historical data.  
- Use a SQL Warehouse for data access and aggregation.  
- Use AI Gateway for live AI features.  
- Reuse existing AI-enriched data wherever possible.  
- If embeddings exist, identify and use the same embedding model for live queries. Otherwise, implement semantic matching using available AI capabilities.  
- Keep credentials and AI calls server-side.  
- Never fabricate letters, statistics, historical facts or source references.  
- Handle missing metadata gracefully.  
- Only display app-facing letter content permitted by the dataset's documented usage rights.  
- Keep navigation simple: Mailroom, Time Machine, Dear Santa.

\## Demo optimization

Optimize for a compelling 90-second video:

1. Arrive in a beautiful historical Christmas mailroom.  
2. Open an authentic letter written more than a century ago.  
3. Explore changing Christmas wishes using the interactive timeline.  
4. Discover a particularly touching or surprising historical letter.  
5. Write a modern Christmas letter and reveal its historical counterpart.

The emotional climax should be the realization that, despite a century of technological and cultural change, many children's Christmas wishes remain remarkably similar.

Prioritize visual polish, authentic historical content and the cross-generational matching experience over feature breadth.

Before finishing, test all three experiences against the real dataset, identify compelling demo examples and report any data limitations.

## 2026-12-15 12:53 UTC

Enhance the existing **Santa's Mailroom — Christmas Wishes Through Time** application with authentic historical newspaper scans.

The table `main.santa_letters_history.letter_scans` contains scan mappings for **only four letters**. It includes both external image URLs and paths to local image copies stored in a Unity Catalog Volume.

\## Image assets

- Inspect the table schema and all four records.  
- Copy the existing image files from the Volume into the application's static assets directory.  
- Serve the images directly from the application. Do not fetch them from the external archive or Volume at runtime.  
- Preserve the original image resolution and quality.  
- Create a reliable mapping between letter IDs and bundled image assets.  
- Retain the original archive URLs for source attribution.  
- Verify that all four images load correctly and correspond to the correct letters.

\## Featured historical letters

Give these four letters special prominence on the Mailroom homepage in an editorial section titled **From the Original Archives**.

Show authentic newspaper clipping previews with publication dates and short excerpts. Clicking a preview opens the corresponding letter.

Make this section visually distinctive without implying that original scans are available for the entire collection.

\## Letter detail

For the four letters with scans:

- Display the original newspaper clipping and readable transcription side by side.  
- Allow users to zoom, pan and view the scan fullscreen.  
- Preserve the original aspect ratio.  
- Include the publication date, newspaper name and original archive link.  
- Retain the existing AI-extracted wishes and text highlights.  
- On mobile, stack the scan and transcription vertically.

For all other letters, retain the existing transcription-only experience without empty image placeholders.

\## Integration

- Show a discreet scan-availability indicator wherever one of the four letters appears.  
- Add an "Original scans available" filter to the letter browser.  
- Display scans in Time Machine and Dear Santa results whenever a matching letter has one.  
- Do not artificially prioritize scanned letters in semantic search or distort analytical results.

\## Design

Treat the scans as genuine historical artifacts. Use restrained framing, generous whitespace and subtle shadows. Do not apply artificial aging, sepia filters or other effects.

Preserve the existing application design and functionality. This is a targeted enhancement, not a redesign.

Do not implement additional archive ingestion, download new images or generate substitute imagery.

Verify all four bundled images in the running application and report any missing files, access issues or incorrect mappings.

## 2026-12-15 13:48 UTC

i imported a few more newspaper scans. use them as well

## 2026-12-15 15:55 UTC

Outline the six letters that have no clipping

## 2026-12-20 15:30 UTC

what are we using the datawarehouse for? Could we use a sync Lakebase table instead?

## 2026-12-20 15:36 UTC

do it

## 2026-12-20 15:36 UTC

move the warehouse code into an helper and out of the main app server code

## 2026-12-20 16:49 UTC

Go ahead with the Lakebase switch

## 2026-12-20 19:41 UTC

resume

## 2026-12-20 20:43 UTC

_Selected element: `<p>` at `client/src/pages/MailroomPage.tsx:146:552` ("The archive totals c...")_


## 2026-12-20 20:46 UTC

done
