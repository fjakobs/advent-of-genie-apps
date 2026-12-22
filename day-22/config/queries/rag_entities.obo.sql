-- @param vec STRING = [0.0]
-- RAG retrieval: folklore entities closest in meaning to the question (cosine over entities.embedding).
WITH q0 AS (SELECT from_json(:vec, 'array<double>') AS v),
q AS (SELECT v, sqrt(aggregate(v, 0D, (acc, x) -> acc + x * x)) AS norm FROM q0)
SELECT e.entity_id, e.name, e.short_description, substring(e.detailed_description, 1, 700) AS detailed_description,
  aggregate(zip_with(e.embedding, q.v, (a, b) -> a * b), 0D, (acc, x) -> acc + x) / (sqrt(aggregate(e.embedding, 0D, (acc, x) -> acc + x * x)) * q.norm) AS search_score
FROM main.christmas_folklore.entities e CROSS JOIN q
ORDER BY search_score DESC
LIMIT 10
