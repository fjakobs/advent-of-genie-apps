-- All 172 entities with their precomputed UMAP position, HDBSCAN cluster and number of supporting passages.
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
counts AS (
  SELECT m.entity_id, count(*) AS source_count
  FROM main.christmas_folklore.entity_sources s
  JOIN sid_map m ON s.entity_id = m.source_entity_id
  GROUP BY m.entity_id
)
SELECT
  e.entity_id,
  e.name,
  to_json(e.alternative_names) AS aliases_json,
  e.entity_type,
  e.short_description,
  e.detailed_description,
  to_json(e.countries) AS countries_json,
  to_json(e.regions) AS regions_json,
  e.latitude,
  e.longitude,
  e.historical_period,
  e.wikidata_id,
  l.x,
  l.y,
  l.cluster_id,
  l.is_outlier,
  CAST(coalesce(c.source_count, 0) AS INT) AS source_count
FROM main.christmas_folklore.entities e
JOIN main.christmas_folklore.entity_layout l ON l.entity_id = e.entity_id
LEFT JOIN counts c ON c.entity_id = e.entity_id
