-- @param vec STRING = [0.0]
-- Semantic discovery: entities whose descriptions are closest in meaning to a free-text description.
-- :vec is the text embedded by the server with the model behind entities.embedding (databricks-gte-large-en); ranked by cosine similarity.
WITH q0 AS (SELECT from_json(:vec, 'array<double>') AS v),
q AS (SELECT v, sqrt(aggregate(v, 0D, (acc, x) -> acc + x * x)) AS norm FROM q0)
SELECT e.entity_id, aggregate(zip_with(e.embedding, q.v, (a, b) -> a * b), 0D, (acc, x) -> acc + x) / (sqrt(aggregate(e.embedding, 0D, (acc, x) -> acc + x * x)) * q.norm) AS search_score
FROM main.christmas_folklore.entities e CROSS JOIN q
ORDER BY search_score DESC
LIMIT 16
