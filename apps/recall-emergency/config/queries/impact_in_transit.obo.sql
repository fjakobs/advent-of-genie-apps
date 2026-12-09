-- @param ids STRING
SELECT shipment_id, tracking_number, product_id, warehouse_id, quantity, destination_region, delivery_method,
       CAST(ship_date AS STRING) AS ship_date, special_handling
FROM main.aogc_recall_emergency.santa_shipments WHERE array_contains(split(:ids, ','), product_id) AND status = 'in_transit'
ORDER BY quantity DESC LIMIT 40
