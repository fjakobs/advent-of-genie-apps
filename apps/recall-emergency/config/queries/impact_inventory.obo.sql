-- @param ids STRING
SELECT i.product_id, i.warehouse_id, w.warehouse_name, w.region,
       CAST(SUM(i.quantity_on_hand) AS BIGINT) AS on_hand, COUNT(*) AS batches, array_join(collect_set(i.lot_number), ', ') AS lots
FROM main.aogc_recall_emergency.santa_inventory i JOIN main.aogc_recall_emergency.santa_warehouses w ON i.warehouse_id = w.warehouse_id
WHERE array_contains(split(:ids, ','), i.product_id)
GROUP BY i.product_id, i.warehouse_id, w.warehouse_name, w.region
