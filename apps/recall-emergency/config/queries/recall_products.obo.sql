-- @param recall_id STRING
SELECT product_name, product_type, product_model, number_of_units, manufacturers
FROM main.aogc_recall_emergency.cpsc_recall_products WHERE recall_id = CAST(:recall_id AS BIGINT)
ORDER BY product_index LIMIT 20
