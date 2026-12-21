-- Top 10 semantic (embedding cosine) neighbors per entity.
SELECT entity_id, neighbor_entity_id, similarity, rank
FROM main.christmas_folklore.entity_neighbors
