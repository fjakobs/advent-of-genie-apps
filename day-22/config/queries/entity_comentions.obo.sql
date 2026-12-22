-- @param entityId STRING = entity_7ab7df3f4425
-- Entities documented in the same source passages as this one (historical co-occurrence, not semantic similarity).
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
links AS (
  SELECT DISTINCT m.entity_id, s.chunk_id
  FROM main.christmas_folklore.entity_sources s
  JOIN sid_map m ON s.entity_id = m.source_entity_id
)
SELECT b.entity_id, CAST(count(*) AS INT) AS shared_passages
FROM links a
JOIN links b ON a.chunk_id = b.chunk_id AND b.entity_id <> a.entity_id
WHERE a.entity_id = :entityId
GROUP BY b.entity_id
ORDER BY shared_passages DESC
LIMIT 8
