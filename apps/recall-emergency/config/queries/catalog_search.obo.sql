-- @param t0 STRING
-- @param t1 STRING
-- @param t2 STRING
-- @param t3 STRING
-- @param t4 STRING
-- @param t5 STRING
-- @param t6 STRING
-- @param t7 STRING
-- @param t8 STRING
-- @param t9 STRING
-- Keyword search over Santa's catalog for AI-extracted identifiers (lowercase terms; '' = unused).
-- Deliberately excludes the synthetic answer-key columns (recall_match_type, linked_recall_id).
WITH c AS (
  SELECT product_id, product_name, category, subcategory, manufacturer, brand, model_number, age_range, material, description,
         lower(concat_ws(' ', product_name, manufacturer, brand, model_number, category, subcategory, description)) AS haystack,
         lower(concat_ws(' ', brand, manufacturer)) AS brandstack
  FROM main.aogc_recall_emergency.santa_toy_catalog WHERE is_active
), s AS (
  SELECT *, (CASE WHEN :t0 <> '' AND haystack LIKE concat('%', :t0, '%') THEN 1 ELSE 0 END + CASE WHEN :t1 <> '' AND haystack LIKE concat('%', :t1, '%') THEN 1 ELSE 0 END + CASE WHEN :t2 <> '' AND haystack LIKE concat('%', :t2, '%') THEN 1 ELSE 0 END + CASE WHEN :t3 <> '' AND haystack LIKE concat('%', :t3, '%') THEN 1 ELSE 0 END + CASE WHEN :t4 <> '' AND haystack LIKE concat('%', :t4, '%') THEN 1 ELSE 0 END + CASE WHEN :t5 <> '' AND haystack LIKE concat('%', :t5, '%') THEN 1 ELSE 0 END + CASE WHEN :t6 <> '' AND haystack LIKE concat('%', :t6, '%') THEN 1 ELSE 0 END + CASE WHEN :t7 <> '' AND haystack LIKE concat('%', :t7, '%') THEN 1 ELSE 0 END + CASE WHEN :t8 <> '' AND haystack LIKE concat('%', :t8, '%') THEN 1 ELSE 0 END + CASE WHEN :t9 <> '' AND haystack LIKE concat('%', :t9, '%') THEN 1 ELSE 0 END) + (CASE WHEN :t0 <> '' AND brandstack LIKE concat('%', :t0, '%') THEN 2 ELSE 0 END + CASE WHEN :t1 <> '' AND brandstack LIKE concat('%', :t1, '%') THEN 2 ELSE 0 END + CASE WHEN :t2 <> '' AND brandstack LIKE concat('%', :t2, '%') THEN 2 ELSE 0 END + CASE WHEN :t3 <> '' AND brandstack LIKE concat('%', :t3, '%') THEN 2 ELSE 0 END + CASE WHEN :t4 <> '' AND brandstack LIKE concat('%', :t4, '%') THEN 2 ELSE 0 END + CASE WHEN :t5 <> '' AND brandstack LIKE concat('%', :t5, '%') THEN 2 ELSE 0 END + CASE WHEN :t6 <> '' AND brandstack LIKE concat('%', :t6, '%') THEN 2 ELSE 0 END + CASE WHEN :t7 <> '' AND brandstack LIKE concat('%', :t7, '%') THEN 2 ELSE 0 END + CASE WHEN :t8 <> '' AND brandstack LIKE concat('%', :t8, '%') THEN 2 ELSE 0 END + CASE WHEN :t9 <> '' AND brandstack LIKE concat('%', :t9, '%') THEN 2 ELSE 0 END) AS score FROM c
)
SELECT product_id, product_name, category, subcategory, manufacturer, brand, model_number, age_range, material, description, score
FROM s WHERE score >= 1 ORDER BY score DESC, product_id LIMIT 14
