-- @param recall_id STRING
SELECT recall_id, recall_number, CAST(recall_date AS STRING) AS recall_date, title, description, url, hazards, injuries,
       remedies, manufacturers, retailers, importers, product_upcs, consumer_contact, image_urls[0] AS image_url
FROM main.aogc_recall_emergency.cpsc_recalls WHERE recall_id = CAST(:recall_id AS BIGINT)
