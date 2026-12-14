# Elf Winter Travel Agency — Prompts

Everything typed into Genie app builder while building `elf-winter-travel`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-12-13 17:17 UTC

_Attached: [`advent-of-genie-design-system.txt`](<../shared/advent-of-genie-design-system.txt>), [`image-generation.md`](<../shared/image-generation.md>)_

Explore the `samples.wanderbricks` dataset for a new Databricks App called "Elf Winter Travel Agency".

Inspect all tables, schemas, relationships, row counts, and representative records.

Focus on:

- Available destinations, property types, descriptions, amenities, prices and image URLs, where present.  
- Review text quality, diversity, sentiment, review counts per property and recurring themes.  
- Historical booking patterns, seasonality, occupancy proxies and pricing.  
- Page views and clickstream data that could help identify underrated properties.  
- Whether customer support logs can reliably be associated with individual properties.

Identify opportunities for natural-language property search, semantic review analysis, personalized recommendations and hidden-gem discovery.

Recommend three compelling demo scenarios grounded in actual dataset records. Include concrete example properties, supporting reviews and validated SQL queries.

Propose a minimal AI-enriched property data model using Databricks AI Functions and optionally AI Search.

Do not build the app or modify the dataset yet. Return a concise exploration report with findings, limitations and recommendations.

## 2026-12-13 19:45 UTC

preview app seems to be the default

## 2026-12-13 19:53 UTC

Prepare the data for the Databricks App "Elf Winter Travel Agency" based on the completed exploration of `samples.wanderbricks`.

Use `main.gaoc` as the target schema. Verify permissions before creating anything. Do not modify the source dataset.

Create a unified property catalogue covering all property types, joining properties, destinations, countries, amenities, property images and aggregated non-deleted reviews. Preserve destination Markdown travel guides.

Create an AI-enriched table for the 185 Ski Resort properties:

- Extract explicit accommodation features from descriptions using `ai_extract`, especially fireplaces, heated pools and ski-in/ski-out access.  
- Preserve the original description and distinguish extracted features from structured amenities.  
- Classify holiday suitability using `ai_classify`, where supported by the available text.  
- Generate a concise travel marketing description using `ai_query` without inventing property features.  
- Include price, capacity, bedrooms, location, amenities, review count and average rating.

Create a 15-row review classification lookup rather than processing every review independently.

Make the enrichment process idempotent and reusable for other property types.

Explore the destination travel guides and identify activities, attractions and seasonal information that could support personalized travel brochures. Preserve source evidence and distinguish facts from AI suggestions.

Validate several compelling natural-language search scenarios, including:

1. A cozy winter lodge with a fireplace or hot tub, under $300 per night, for four guests.  
2. An affordable winter holiday in the European Alps.  
3. A festive historic city break.  
4. A warm-weather escape after Christmas, where supported by destination information.

Return actual matching properties, validated SQL queries, final table schemas and any limitations.

Do not use clickstream, page views, customer support logs or historical booking amounts for recommendations. Do not imply live availability. Do not build the frontend yet.

## 2026-12-14 09:28 UTC

resume

## 2026-12-14 09:28 UTC

did you write any code? If yes then you have to re-create it from memory as it is gone

## 2026-12-14 11:06 UTC

\# Build Elf Winter Travel Agency

Build a complete, polished Databricks App called **Elf Winter Travel Agency**.

**Tagline:** You've made the magic. Now enjoy some.

Christmas is over, and Santa's elves deserve a holiday. Build an intelligent boutique travel agency that helps elves discover their perfect post-Christmas escape, using the Wanderbricks sample dataset, AI-enriched property information, and destination travel guides.

The app should demonstrate how Databricks combines structured data, unstructured content, AI enrichment, natural-language search and personalized experiences into a compelling consumer application.

Optimize the entire experience for a visually impressive 90-second video demonstration, while making it a genuinely functional application.

\## 1. Design direction

Create the aesthetic of a premium boutique travel agency and contemporary editorial travel magazine.

- Large, beautiful, immersive destination photography.  
- Elegant editorial typography, generous whitespace and carefully considered compositions.  
- Warm ivory, deep forest green, muted gold and natural winter tones.  
- Subtle festive details without making it look like a children's Christmas website.  
- Sophisticated transitions and polished micro-interactions.  
- Responsive desktop and mobile layouts.  
- Minimal, purposeful text.  
- Avoid excessive cards, badges, gradients, rounded containers, icons and generic AI-generated dashboard aesthetics.

Use the supplied design system for shared application chrome and foundational UI conventions, but allow the travel experience to have its own distinctive editorial identity.

Do not use a globe, 3D Earth, map-centric interface, conventional chatbot layout or analytics dashboard.

The photography and travel brochure should be the main visual experiences.

\## 2. Existing project and data

The data preparation has already been completed. Inspect and reuse the existing project files, particularly:

- `pipeline/run_pipeline.py`  
- `pipeline/search_scenarios.sql`  
- Existing data preparation and enrichment code.

Do not discard or unnecessarily rewrite the working pipeline.

The following tables are ready in Unity Catalog:

| Table | Rows | Purpose |  
|---|---:|---|  
| `main.gaoc.elf_property_catalogue` | 18,163 | Full property catalogue |  
| `main.gaoc.elf_property_enriched` | 185 | AI-enriched ski properties |  
| `main.gaoc.elf_destination_guides` | 42 | Original destination guides and AI suggestions |  
| `main.gaoc.elf_destination_facts` | 1,244 | Extracted destination facts with source quotes |  
| `main.gaoc.elf_review_themes` | 15 | Classified review comments |

Inspect actual schemas before implementing queries. Do not assume column names beyond those already established.

The catalogue contains property information, destinations, countries, continents, Markdown travel guides, structured amenities, ordered image URLs and aggregated non-deleted review statistics.

The enriched ski catalogue additionally contains:

- `structured_amenities`  
- `desc_has_fireplace`  
- `desc_has_heated_pool`  
- `desc_has_hot_tub`  
- `desc_has_ski_in_ski_out`  
- `desc_features`  
- `desc_features_not_in_amenities`  
- `guest_fit`  
- `holiday_suitability`  
- `marketing_description`  
- `marketing_facts`  
- `marketing_source`

Use the enriched data where available and the original catalogue elsewhere.

All property types must remain searchable.

Do not modify `samples.wanderbricks`.

\## 3. Homepage

Create an emotionally engaging homepage.

Feature a cinematic, full-width winter travel photograph with an elegant headline:

**Christmas is over. Where to?**

Place a prominent natural-language travel request input within the hero composition.

Example placeholder:

"Tell us about your dream escape..."

Primary action:

**Find my escape**

Below the hero, present three visually distinct travel collections using large editorial photographs:

\### Snow & Adventure

Mountain lodges, ski resorts, snowy landscapes and winter sports.

\### Culture & Christmas

Historic cities, festive markets, architecture and cultural experiences.

\### Escape the Cold

Warm destinations, beaches, relaxation and sunshine.

Each collection acts as a functional starting point for property discovery using actual catalogue data and destination guide evidence.

Include a curated selection of attractive accommodation options drawn from the dataset.

Do not display invented ratings, prices, amenities or property names.

\## 4. Intelligent holiday search

The core experience is natural-language search.

Example:

"We're four exhausted elves looking for a cozy winter lodge with a fireplace or hot tub, under $300 per night."

Use an LLM through Databricks AI Gateway to translate the request into a structured search specification.

Support:

- Number of guests  
- Number of nights  
- Maximum nightly price  
- Total accommodation budget  
- Destination and geographic region  
- Property type  
- Holiday style  
- Required amenities  
- Preferred amenities  
- Features extracted from property descriptions  
- Activities and attractions  
- Seasonal preferences  
- Warm or cold weather preferences  
- Logical AND/OR combinations  
- Exclusions

Distinguish hard requirements from soft preferences.

Use a validated, typed search specification and parameterized SQL queries. Do not execute arbitrary model-generated SQL.

Search and rank actual properties using the SQL Warehouse.

For destination-based requests, combine property results with relevant destination facts.

For accommodation feature requests, search both structured amenities and AI-extracted description features.

For non-enriched properties, use structured amenities and explicitly supported original description information without inventing features.

Respect all hard constraints. If there are no matching properties, explain the limiting constraint and offer meaningful alternatives that explicitly identify which requirement would need to be relaxed.

Never silently relax a budget, capacity or required amenity.

\## 5. Search results experience

Present search results as a personalized editorial travel collection rather than a generic search-results dashboard.

Include:

- A short personalized introduction.  
- An editable summary of the interpreted travel requirements.  
- Removable preference chips.  
- Result count.  
- A prominent featured recommendation.  
- Additional matching properties in a clean photographic grid.  
- Compact sorting and filtering controls.  
- A contextual natural-language refinement input.

Each property result should show:

- Property title and destination.  
- Beautiful representative imagery.  
- Actual nightly price.  
- Guest capacity and bedroom count.  
- Relevant amenities and extracted features.  
- Average rating and review count, when available.  
- A concise, factual explanation of why it matches.

Visually distinguish features found in property descriptions from features listed as structured amenities.

For example, a small contextual annotation:

"Fireplace discovered in the property description."

This should be an important demonstration of AI enrichment, but avoid filling the interface with technical labels.

Do not invent percentage-based match scores. Instead, explain which requirements are satisfied and which preferences are supported.

Support conversational refinement without switching to a chatbot interface.

For example:

"Actually, somewhere in the European Alps and under $200."

Preserve existing search constraints unless the new request replaces or explicitly removes them. Show changed constraints clearly. If a refinement produces no results, offer transparent alternatives.

Animate the transition between result sets gracefully.

\## 6. Property detail experience

Selecting a property opens an immersive accommodation detail page.

Include:

- Large photographic hero.  
- Original property title and location.  
- Nightly price.  
- Capacity, bedrooms and bathrooms.  
- Relevant property features.  
- AI-generated marketing description, when available.  
- Personalized explanation of why the property matches the current request.  
- Original description accessible through an expandable details section.  
- Actual review statistics.  
- Destination highlights.  
- An interactive accommodation budget calculator.

The calculator should support changing the number of nights and guests.

Calculate:

- Nightly accommodation price.  
- Total accommodation cost.  
- Cost per traveler.

Clearly state that these are accommodation-only estimates using the catalogue's listed base price. Do not invent taxes, fees, transportation costs or live prices.

Show review information conservatively. The underlying reviews contain only 15 distinct comment texts, and many properties have few or no reviews.

Do not claim sophisticated review intelligence or strong customer sentiment conclusions from this data.

Provide a prominent primary action:

**Design my holiday**

\## 7. AI-powered personalized travel brochure

This is the signature visual feature of the application.

When the user selects a property, generate a personalized, interactive travel brochure based on:

- The original travel request.  
- The selected property.  
- Travel dates or preferred season.  
- Number of travelers.  
- Length of stay.  
- Budget.  
- Holiday preferences.  
- Original destination guide.  
- Verified destination facts.

The brochure should feel like a custom-made publication from a luxury travel agency, not an LLM response displayed inside a card.

Use an editorial, magazine-like composition with full-width photography, elegant typography, alternating image and text layouts, and visually varied sections.

Generate the following sections:

\### Cover

A personalized holiday title, destination, short subtitle and cinematic photograph.

Example:

**Seven Days in the Snow**

*A well-deserved escape to the Austrian Alps.*

\### Your home away from home

Present the selected accommodation, relevant features, property facts and personalized reasons for selecting it.

\### Your destination

Introduce the destination using source-grounded seasonal information and attractions.

\### Experiences selected for you

Choose activities based on the user's actual interests.

For example:

- Skiing and mountain adventures.  
- Relaxation and wellness.  
- Christmas markets.  
- Cultural attractions.  
- Scenic experiences.  
- Beach activities.

Use verified guide facts where possible.

\### Your stay

Create a lightweight, personalized holiday itinerary.

Present it as an interactive sequence of days or experiences, with appropriate imagery.

Keep activities realistic and distinguish proposed itinerary ideas from verified destination facts. Do not invent specific businesses, opening hours, event dates, activity prices or transportation schedules.

\### Your holiday budget

Present the calculated accommodation cost, duration and per-person cost in an elegant summary.

\### Your escape awaits

End with a polished travel voucher or simulated reservation action.

Add a presentation mode that displays the brochure as an immersive, clean experience without editing controls.

The brochure should also support printing or saving through the browser's PDF functionality, with a dedicated print layout.

\## 8. Grounding and transparency

The application must remain grounded in the actual dataset.

For `elf_destination_facts`, only use records with `fact_status = 'verified_fact'` as verified source evidence.

The original quote must support the claim being made.

Do not treat `months_stated` or `months_inferred_by_ai` as authoritative when the original quote does not support the stated season or month.

Use the original destination guides as fallback context, especially for Amalfi, Aspen and Sardinia, where extracted facts are missing.

Clearly distinguish:

- Structured property information.  
- Features extracted from descriptions.  
- Destination guide statements.  
- AI-generated travel suggestions.

Add a discreet "About this recommendation" or "Sources" interaction that reveals the supporting property information and original destination guide excerpts.

Do not clutter the main editorial experience with citations, but make the supporting evidence easily accessible.

Do not invent missing information to make recommendations more attractive.

\## 9. Photography and visual assets

Photography is essential to the quality of this app.

First check whether the existing Wanderbricks property image URLs are usable. The data exploration could not verify them, and they may be placeholders.

If they are unavailable, use generated representative imagery following the project's image generation instructions.

Create a reusable collection of high-quality images for:

- Snowy alpine landscapes.  
- Austrian mountain villages.  
- Canadian mountain resorts.  
- Lake Tahoe.  
- Mountain chalets.  
- Cozy fireplaces.  
- Outdoor heated pools.  
- Berlin Christmas markets.  
- New York in winter.  
- Phuket and tropical beaches.  
- Dubai winter escapes.  
- Other destinations needed for the curated experiences.

Prioritize the validated demo scenarios rather than generating thousands of images.

Use a consistent premium travel photography style: photorealistic, cinematic, natural lighting, restrained color grading and no visible text or watermarks.

Generate and store assets once. Do not depend on image generation during interactive search or brochure creation.

Associate images with destination, property type and experience categories. Reuse them intelligently without repeating the same photograph excessively.

Do not present generated representative images as authentic photographs of specific listed properties.

Include a discreet illustrative imagery disclosure where appropriate.

Never show broken image placeholders.

\## 10. Persistent holiday planning

Use Lakebase for user-specific application state.

Support:

- Saved properties.  
- Saved holiday plans.  
- Travel preferences.  
- Generated brochures.  
- Simulated reservations.

Allow users to reopen a saved holiday and continue editing it.

Use the existing application authentication context to isolate user data.

Implement a simple simulated reservation flow. After confirmation, display a beautiful personalized travel voucher containing:

- Destination.  
- Accommodation.  
- Traveler count.  
- Length of stay.  
- Estimated accommodation cost.  
- Unique fictional reservation reference.

Make it clear that this is a simulated reservation and not a real booking.

The source dataset does not contain live or future accommodation availability.

Do not implement payment processing or external booking integrations.

\## 11. Validated demo scenarios

The following scenarios were already tested against the prepared data. Use the queries in `pipeline/search_scenarios.sql` as a reference and verify them in the application.

Do not hardcode these results. They must come from the actual search implementation.

\### Scenario A: Cozy winter retreat

"We're four exhausted elves looking for a cozy winter lodge with a fireplace or hot tub, under $300 per night."

Expected matching property:

- Property #7108, Lodge in Lake Tahoe.  
- $260.41 per night.  
- Sleeps five.  
- Two bedrooms.  
- Fireplace mentioned in the description.  
- Average rating 3.97 from three reviews.

Highlight the feature discovered in the unstructured description.

\### Scenario B: Affordable European Alps

"Find us a winter escape in the European Alps for under $200 per night."

The validated price and region filters return 12 ski properties, mostly in Innsbruck.

Notable results:

- #16344, Cabin in Innsbruck, $160.09 per night, average rating 3.98 from four reviews.  
- #13002, Cabin in Innsbruck, $147.50 per night, description mentions fireplace, heated pool and ski-in/ski-out, no reviews.

Use the verified destination guide evidence about cold and snowy winters.

When used as a refinement of Scenario A, retain applicable requirements, including guest capacity and required features. Validate the combined search separately.

\### Scenario C: Festive city escape

"We want a festive city break with Christmas markets and interesting cultural experiences."

Use verified destination guide evidence.

Relevant examples:

- Berlin: Christmas markets in December.  
- #9513, Serviced Residence in Berlin, $140.15 per night, sleeps four, rating 4.46 from five reviews.  
- New York: famous Christmas tree lighting ceremony.  
- #2696, Serviced Residence in New York, $202.69 per night, rating 4.54 from eight reviews.

Do not constrain this search to the Historical Place property type. The source guides do not support that restriction for Christmas experiences.

Distinguish December festivities from activities available after Christmas.

\### Scenario D: Escape the cold

"I've been freezing at the North Pole all year. Send me somewhere warm, relaxing and sunny."

Use destination guides supporting warm December or January conditions.

Relevant destinations include Phuket, Krabi, Dubai, Gold Coast and Singapore.

Notable examples:

- #17780, Bungalow in Phuket, $125.37 per night, rating 4.62 from five reviews.  
- Phuket guide: November to February is the driest and coolest period, with average temperatures of 23–30°C.  
- #8880, Serviced Residence in Dubai, $165.68 per night.  
- Dubai guide: January temperatures average around 24°C.

These are guide-based climate descriptions, not live weather forecasts.

The interface should transition naturally from snowy mountain imagery to warm tropical photography when the search changes.

\## 12. Databricks implementation

Use the existing Databricks App infrastructure and project conventions.

\### Unity Catalog and SQL Warehouse

Use the prepared tables for catalogue discovery, property filtering, ranking, destination evidence and accommodation pricing.

Use efficient parameterized queries, caching and pagination where appropriate.

Avoid unnecessary AI calls during search.

\### AI Gateway

Use AI for:

- Natural-language search interpretation.  
- Conversational search refinement.  
- Personalized recommendation explanations.  
- Destination experience selection.  
- Structured brochure generation.

The data preparation report established that `databricks-claude-haiku-4-5` worked successfully, while `system.ai.claude-haiku-5-5` frequently returned empty responses and did not support structured JSON output.

Prefer the previously working endpoint if accessible to the application. Keep the model endpoint configurable.

Validate model outputs, handle empty or malformed responses, and provide sensible retry and fallback behavior.

Generate structured brochure content and render it through purpose-built UI components. Do not render arbitrary model-generated HTML or executable code.

\### Databricks AI Functions

Reuse the existing precomputed enrichment generated through:

- `ai_extract`  
- `ai_classify`  
- `ai_query`

Expose the value of the enrichment through the user experience rather than through a technical dashboard.

\### Lakebase

Use persistent storage for favorites, holiday plans, brochures and simulated reservations.

\### Unity Catalog Volumes

Use the project's existing asset-storage conventions or an appropriately configured volume for generated visual assets.

\### Scope

Do not add AI Search or Vector Search unless there is a concrete functional need. SQL and the existing enrichment are sufficient for the initial application.

Do not use page views, clickstream, historical booking amounts or customer support logs for recommendations.

\## 13. Performance and polish

Make the app feel responsive and reliable.

- Display visually appropriate loading states.  
- Show search results as soon as the catalogue query completes.  
- Generate additional personalized explanations progressively where useful.  
- Cache destination data and generated assets.  
- Preserve search state when navigating between results and properties.  
- Avoid layout shifts.  
- Provide useful empty and error states.  
- Support keyboard navigation and accessible controls.  
- Respect reduced-motion preferences.  
- Ensure all visible buttons and interactions work.

Avoid fake progress indicators and simulated AI responses.

\## 14. Optimize for the 90-second demo

The ideal demonstration is:

**0–10 seconds:** Open the beautiful homepage and introduce the travel agency for exhausted elves.

**10–25 seconds:** Enter the cozy winter lodge request. Show the actual Lake Tahoe result and the fireplace discovered through AI enrichment.

**25–40 seconds:** Explore the accommodation, personalized recommendation and calculated budget.

**40–55 seconds:** Refine the request to an affordable European Alps holiday. Show the new recommendations and select a cabin in Innsbruck.

**55–75 seconds:** Generate and explore the personalized editorial travel brochure, including destination experiences and accommodation budget.

**75–90 seconds:** Confirm the simulated reservation and reveal the personalized travel voucher.

Also make the warm-weather escape scenario visually compelling as an alternative demonstration.

Prioritize the reliability, speed and visual polish of this complete flow.

\## 15. Completion criteria

Deliver a working application, not just a frontend prototype.

- Connect to the actual prepared Unity Catalog tables.  
- Implement real natural-language search and refinement.  
- Implement functional property details and budget calculations.  
- Generate source-grounded personalized travel brochures.  
- Implement persistence and simulated reservations.  
- Prepare the required photographic assets.  
- Verify all four validated search scenarios.  
- Test the main 90-second demonstration end to end.  
- Test empty results, missing images, missing reviews and AI endpoint failures.  
- Verify application identity permissions for SQL, AI Gateway, Lakebase and asset storage.  
- Check responsive desktop and mobile rendering.  
- Preserve the existing working data preparation pipeline.  
- Document architecture, configuration, setup and known limitations in the project README.

Inspect the finished application visually and refine it until it feels like a premium travel product.

The guiding principle is:

**Wanderbricks provides the facts. Databricks AI provides the personalization. The travel brochure provides the magic.**
