-- @param entityId STRING = entity_7ab7df3f4425
-- Source passages documented for one entity (via entity_sources), at most two per publication.
WITH sid_map AS (
  -- entity_sources uses slug ids (entity_wiki_<slug> / entity_gut_<slug>); map them back to entities by name.
  SELECT DISTINCT e.entity_id, s.source_entity_id
  FROM (SELECT DISTINCT entity_id AS source_entity_id FROM main.christmas_folklore.entity_sources) s
  JOIN main.christmas_folklore.entities e
    ON s.source_entity_id IN (
      'entity_wiki_' || lower(replace(e.name, ' ', '_')),
      'entity_gut_' || lower(replace(e.name, ' ', '_')),
      'entity_wiki_' || trim(BOTH '_' FROM lower(regexp_replace(e.name, '[^A-Za-z0-9]+', '_'))),
      'entity_gut_' || trim(BOTH '_' FROM lower(regexp_replace(e.name, '[^A-Za-z0-9]+', '_')))
    )
),
target AS (SELECT name FROM main.christmas_folklore.entities WHERE entity_id = :entityId),
linked AS (
  SELECT DISTINCT s.chunk_id
  FROM main.christmas_folklore.entity_sources s
  JOIN sid_map m ON s.entity_id = m.source_entity_id
  WHERE m.entity_id = :entityId
),
ranked AS (
  SELECT
    c.chunk_id, c.document_id, c.section_title, c.chunk_index, c.text, c.source_url AS chunk_url,
    d.title, d.author, d.source_type, d.source_url, d.license, d.attribution, d.publication_year,
    row_number() OVER (PARTITION BY c.document_id ORDER BY c.chunk_index) AS rn_doc,
    CASE WHEN lower(d.title) = lower((SELECT name FROM target)) THEN 0 WHEN d.source_type = 'gutenberg' THEN 1 ELSE 2 END AS pref
  FROM linked k
  JOIN main.christmas_folklore.document_chunks c ON c.chunk_id = k.chunk_id
  JOIN main.christmas_folklore.documents d ON d.document_id = c.document_id
  -- gutenberg_10606 is labelled "Old Christmas" but holds an unrelated Hamlet study.
  WHERE c.document_id <> 'gutenberg_10606' AND c.token_count >= 30
)
SELECT chunk_id, document_id, section_title, substring(text, 1, 4000) AS text, chunk_url,
  title, author, source_type, source_url, license, attribution, publication_year
FROM ranked
WHERE rn_doc <= 2
ORDER BY pref, rn_doc, document_id
LIMIT 8
