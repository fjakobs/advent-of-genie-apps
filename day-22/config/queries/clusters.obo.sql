-- The 14 HDBSCAN clusters discovered over the entity embeddings.
SELECT cluster_id, name, description, entity_count, centroid_x, centroid_y
FROM main.christmas_folklore.clusters
ORDER BY cluster_id
