-- @param ids STRING
SELECT product_id, warehouse_id, status, COUNT(*) AS shipments, CAST(SUM(quantity) AS BIGINT) AS units
FROM main.aogc_recall_emergency.santa_shipments WHERE array_contains(split(:ids, ','), product_id)
GROUP BY product_id, warehouse_id, status
