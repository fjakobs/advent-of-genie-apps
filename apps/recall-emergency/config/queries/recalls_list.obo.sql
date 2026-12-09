-- Recall scenarios for the selector: recalls with North Pole catalog exposure first, then recent toy recalls.
WITH linked AS (
  SELECT DISTINCT linked_recall_id AS recall_id FROM main.aogc_recall_emergency.santa_toy_catalog WHERE linked_recall_id IS NOT NULL
)
SELECT * FROM (
  SELECT r.recall_id, r.recall_number, CAST(r.recall_date AS STRING) AS recall_date, r.title,
         CASE WHEN l.recall_id IS NOT NULL THEN 'curated' ELSE 'other' END AS scenario
  FROM main.aogc_recall_emergency.cpsc_recalls r LEFT JOIN linked l ON r.recall_id = l.recall_id
  WHERE l.recall_id IS NOT NULL
     OR (r.recall_date >= DATE'2025-01-01' AND lower(r.title) LIKE '%toy%')
) ORDER BY CASE WHEN scenario = 'curated' THEN 0 ELSE 1 END, recall_date DESC
LIMIT 25
