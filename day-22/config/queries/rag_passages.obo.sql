-- @param question STRING = How did Saint Nicholas become Santa Claus?
-- @param vec STRING = [0.0]
-- RAG retrieval: source passages ranked by the meaning of the entities they document (cosine over entity
-- embeddings) plus how many of the question's words they contain, with their publication
-- and the entities each passage documents (via entity_sources).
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
q0 AS (SELECT from_json(:vec, 'array<double>') AS v),
q AS (
  SELECT v, sqrt(aggregate(v, 0D, (acc, x) -> acc + x * x)) AS norm,
    array_distinct(filter(split(lower(regexp_replace(:question, '[^A-Za-z ]', ' ')), ' +'),
      w -> length(w) > 3 AND NOT array_contains(array('what','which','when','where','does','with','from','that','this','have','were','their','about','into','some','come','became','become','there','they','them','make','made','many','much','also','than','then','most','more'), w))) AS terms
  FROM q0
),
top_entities AS (
  SELECT e.entity_id, aggregate(zip_with(e.embedding, q.v, (a, b) -> a * b), 0D, (acc, x) -> acc + x) / (sqrt(aggregate(e.embedding, 0D, (acc, x) -> acc + x * x)) * q.norm) AS sim
  FROM main.christmas_folklore.entities e CROSS JOIN q
  ORDER BY sim DESC
  LIMIT 8
),
entity_chunks AS (
  SELECT s.chunk_id, max(t.sim) AS sim
  FROM top_entities t
  JOIN sid_map m ON m.entity_id = t.entity_id
  JOIN main.christmas_folklore.entity_sources s ON s.entity_id = m.source_entity_id
  GROUP BY s.chunk_id
),
scored AS (
  SELECT c.chunk_id, c.document_id, c.section_title, c.text, c.source_url AS chunk_url,
    coalesce(ec.sim, 0) AS entity_sim,
    size(filter(q.terms, w -> instr(lower(c.text), w) > 0)) / greatest(size(q.terms), 1) AS term_cover,
    -- term occurrences per 100 tokens, capped: favours passages that are about the question, not passing mentions
    least(1.0, aggregate(q.terms, 0D, (acc, w) -> acc + (length(c.text) - length(replace(lower(c.text), w, ''))) / length(w))
      / greatest(c.token_count, 1) * 100 / 8) AS term_density,
    CASE WHEN exists(q.terms, w -> instr(lower(d.title), w) > 0) THEN 1 ELSE 0 END AS title_hit
  FROM main.christmas_folklore.document_chunks c
  JOIN main.christmas_folklore.documents d ON d.document_id = c.document_id
  CROSS JOIN q
  LEFT JOIN entity_chunks ec ON ec.chunk_id = c.chunk_id
  WHERE c.document_id <> 'gutenberg_10606' AND c.token_count >= 40
),
ranked AS (
  SELECT *, 0.45 * entity_sim + 0.3 * term_cover + 0.15 * term_density + 0.1 * title_hit AS search_score,
    row_number() OVER (PARTITION BY document_id ORDER BY 0.45 * entity_sim + 0.3 * term_cover + 0.15 * term_density + 0.1 * title_hit DESC) AS doc_rank
  FROM scored
  WHERE entity_sim > 0 OR term_cover >= 0.5
),
hits AS (
  SELECT chunk_id, document_id, section_title, text, chunk_url, search_score
  FROM ranked
  WHERE doc_rank <= 3
  ORDER BY search_score DESC
  LIMIT 12
),
linked AS (
  SELECT h.chunk_id, collect_set(named_struct('id', e.entity_id, 'name', e.name)) AS entities
  FROM hits h
  JOIN main.christmas_folklore.entity_sources s ON s.chunk_id = h.chunk_id
  JOIN sid_map m ON m.source_entity_id = s.entity_id
  JOIN main.christmas_folklore.entities e ON e.entity_id = m.entity_id
  GROUP BY h.chunk_id
)
SELECT h.chunk_id, h.document_id, h.section_title, substring(h.text, 1, 4000) AS text, h.chunk_url, h.search_score,
  d.title, d.author, d.source_type, d.source_url, d.license, d.attribution, d.publication_year,
  coalesce(to_json(l.entities), '[]') AS entities_json
FROM hits h
JOIN main.christmas_folklore.documents d ON d.document_id = h.document_id
LEFT JOIN linked l ON l.chunk_id = h.chunk_id
ORDER BY h.search_score DESC
LIMIT 12
