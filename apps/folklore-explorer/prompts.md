# Christmas Folklore Explorer — Prompts

Everything typed into Genie app builder while building `christmas-folklore-explorer`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-12-20 16:50 UTC

_Attached: [`advent-of-genie-design-system.txt`](<../shared/advent-of-genie-design-system.txt>), [`image-generation.md`](<../shared/image-generation.md>)_

\# Christmas Folklore Explorer

Build an immersive Databricks App for exploring the world's Christmas traditions, folklore, mythical creatures and historical origins through semantic clustering and retrieval-augmented generation (RAG).

The central experience is an interactive **Semantic Universe** of Christmas folklore.

Use the supplied Advent of Genie Apps design system for the shared header and general branding, but give this app a distinctive, magical visual identity.

\## Available data

All data preparation has already been completed. Do not recreate the ingestion pipeline, embeddings, clusters or Vector Search indexes.

Use the existing schema `main.christmas_folklore`:

- `documents` — 145 historical books and encyclopedia articles  
- `document_chunks` — 5,696 searchable source passages  
- `entities` — 172 folklore entities with descriptions, geographic metadata and image prompts  
- `entity_sources` — 8,336 mappings between entities and supporting passages  
- `entity_layout` — precomputed UMAP coordinates, normalized to [0,1], and cluster assignments  
- `clusters` — 14 discovered thematic clusters  
- `entity_neighbors` — top 10 semantic neighbors per entity, with similarity scores

Vector Search endpoint: `christmas_folklore_vs`

Existing indexes:

- `main.christmas_folklore.document_chunks_index`  
- `main.christmas_folklore.entities_index`

Both use managed embeddings with `databricks-gte-large-en`.

Inspect the actual table schemas and existing indexes before implementing the integration.

\## 1. Semantic Universe

Make this the main, full-screen experience.

Create a beautiful interactive visualization of all 172 entities using the actual precomputed UMAP coordinates and HDBSCAN cluster assignments.

The universe should resemble a constellation of knowledge:

- Dark midnight-blue background with subtle atmospheric effects.  
- Each cluster has a distinctive, harmonious color, a softly illuminated region and a readable name.  
- Individual entities appear as stars or illustrated celestial objects.  
- Smooth pan, zoom and animated camera transitions.  
- Semantic zoom: cluster names at a distance, entity names when approaching, illustrated portraits and details at closer zoom levels.  
- Hovering reveals an entity's name and short description.  
- Clicking selects an entity and smoothly focuses the visualization.  
- Display outliers as independent stars rather than forcing them into clusters.

Use the actual computed positions. Do not replace them with a force-directed layout or invented clusters.

Use Canvas, WebGL or another performant rendering technique. Prioritize a polished visual experience over unnecessary controls. Prevent label collisions and maintain consistent, readable text sizes.

\## 2. Explore individual entities

Selecting an entity opens a beautifully designed detail panel alongside the universe.

Include:

- Illustrated portrait  
- Name and alternative names  
- Grounded description  
- Geographic associations  
- Historical period  
- Supporting source passages  
- Related entities

Highlight its nearest semantic neighbors in the universe using the `entity_neighbors` table.

Animate subtle connecting lines to those neighbors. Clicking a neighbor takes the user on a smooth journey to its location.

Clearly distinguish semantic similarity from documented historical relationships.

\## 3. Ask the Universe — RAG

Provide a prominent natural-language question input integrated directly into the visualization.

Suggested questions:

- How did Saint Nicholas become Santa Claus?  
- Why do some Christmas traditions involve frightening creatures?  
- What Christmas traditions celebrate light during winter?  
- Who brings presents to children around the world?  
- What connections exist between Yule and Christmas?

When a question is asked:

1. Search both Vector Search indexes.  
2. Retrieve relevant folklore entities and original document passages.  
3. Animate the universe to highlight genuinely retrieved entities and associated clusters.  
4. Join retrieved passages to additional entities using `entity_sources`.  
5. Generate a grounded answer using the retrieved evidence.  
6. Display the answer alongside the visualization, with clickable inline citations.

The visualization must reflect actual retrieval results, not a fictional animation.

Use structured model output that includes answer sections, cited chunk IDs and relevant entity IDs. Validate all IDs against the retrieved data.

Clicking an entity mentioned in an answer should focus it in the universe. Clicking a citation should reveal the actual source passage, publication title, author, section and link to the original source.

Support follow-up questions that retain conversational context.

If evidence is insufficient or historical sources disagree, communicate that explicitly. Never invent citations.

Avoid turning this into a traditional chatbot. The visual exploration and generated answer should complement each other.

\## 4. Search and filters

Provide lightweight controls for:

- Searching by entity name or alias.  
- Semantic discovery based on natural-language descriptions.  
- Filtering by entity type, country or region.  
- Selecting individual clusters.  
- Resetting the view.

Optionally provide an Atlas mode that displays entities with valid geographic coordinates on a world map. Entities without meaningful coordinates should not receive invented locations.

Keep the Semantic Universe as the primary experience.

\## 5. Illustrations

Generate a consistent collection of original vintage storybook illustrations for approximately 20–30 of the most prominent folklore entities.

Use the existing `image_prompt` column as guidance.

Art direction:

- Hand-painted vintage European illustrated encyclopedia.  
- Detailed ink and watercolor.  
- Restrained, harmonious colors.  
- Consistent framing and backgrounds.  
- Respectful representation of different cultures.  
- No text, captions or typography embedded in the images.

Pre-generate the illustrations and persist them as application assets. Do not regenerate them each time the app loads.

Use elegant typographic or symbolic representations for entities without illustrations.

\## 6. Design

Create a premium visual experience reminiscent of an interactive museum exhibition and a celestial atlas.

- Midnight blue and deep indigo universe.  
- Gold accents and softly glowing stars.  
- Distinct but harmonious cluster colors.  
- Warm ivory editorial detail panels.  
- Elegant typography.  
- Cinematic but responsive transitions.  
- Minimal, unobtrusive controls.  
- No generic dashboard cards, unnecessary explanatory copy or excessive badges.

The shared Advent of Genie Apps header should remain visible.

\## 7. Databricks integration

Use the existing Databricks AppKit template with React and a Node.js backend.

Access Delta tables through SQL queries and use the existing Vector Search indexes for retrieval. Use supported Foundation Model endpoints for grounded answer generation.

Keep Databricks credentials and model calls on the server.

Ensure appropriate attribution for Wikipedia, Wikidata and Project Gutenberg content. The license manifest is available at:

`/Volumes/main/christmas_folklore/raw_sources/license_manifest.json`

Preserve source metadata and applicable licensing information.

Handle loading states, missing data, unavailable indexes and failed model calls gracefully. Verify both Delta Sync indexes are fully synchronized before testing retrieval.

\## 8. Demo optimization

Optimize the app for an impressive 90-second video:

1. Open on the complete Semantic Universe.  
2. Smoothly zoom into an interesting cluster.  
3. Select an illustrated folklore character.  
4. Explore its semantic neighbors.  
5. Ask a question that spans multiple clusters.  
6. Watch the relevant parts of the universe illuminate.  
7. Reveal the grounded answer.  
8. Open an original historical source passage.

Make this entire flow work reliably using actual data and AI retrieval.

The signature feature is watching a natural-language question illuminate a universe of interconnected cultural knowledge.

Prioritize this experience before adding optional features.

## 2026-12-20 19:43 UTC

Add a tour of five iconic traditions

## 2026-12-20 20:48 UTC

make the background more interesting

## 2026-12-21 11:58 UTC

real advent number is 22

## 2026-12-21 15:50 UTC

_Attached: [`preview-drawing-1.png`](<attachments/preview-drawing-1.png>)_

<feedback>{"url":"/","viewport":{"width":1150,"height":861},"scroll":{"x":0,"y":0},"page":{"width":1150,"height":861},"image":{"x":0,"y":0,"width":1150,"height":861},"shapes":[{"type":"pen","color":"red","x":320,"y":60,"width":285,"height":208,"points":[[460,82],[457,82],[437,82],[392,82],[362,88],[331,116],[323,135],[320,153],[324,185],[351,216],[379,235],[409,251],[467,266],[518,268],[553,257],[591,217],[605,159],[597,122],[568,84],[499,60],[443,72],[413,86],[387,103],[379,109]],"elements":[{"tagName":"button","source":null,"textContent":""},{"tagName":"button","source":null,"textContent":"1"}]},{"type":"text","color":"red","x":521,"y":136,"text":"looks odd with the blue scrollbar"}]}</feedback>
