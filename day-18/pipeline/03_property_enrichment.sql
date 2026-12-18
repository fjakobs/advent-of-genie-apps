-- AI enrichment for one property type at a time (run with property_type = 'Ski Resort' first).
-- Reusable: run_pipeline.py substitutes {{PROPERTY_TYPE}} from an allow-list.
-- Idempotent: AI functions run only for rows whose source_hash or prompt_version changed;
-- unchanged rows are skipped, removed properties are deleted.
-- Requires main.gaoc.elf_property_catalogue (01_property_catalogue.sql).
-- Copy uses databricks-claude-haiku-4-5: system.ai.claude-haiku-5-5 returned empty text for
-- roughly 40% of these prompts when tested (no error message), so it was not reliable here.

CREATE TABLE IF NOT EXISTS main.gaoc.elf_property_enriched (
  property_id BIGINT NOT NULL,
  property_type STRING,
  title STRING,
  destination STRING,
  state_or_province STRING,
  country STRING,
  continent STRING,
  latitude FLOAT,
  longitude FLOAT,
  base_price_per_night DECIMAL(10,2) COMMENT 'List base price; not a live quote',
  max_guests INT,
  bedrooms INT,
  bathrooms INT,
  primary_image_url STRING,
  review_count BIGINT COMMENT 'Non-deleted reviews',
  avg_rating DOUBLE,
  description STRING COMMENT 'Original source description, unchanged',
  description_has_template_gap BOOLEAN COMMENT 'Source description has a missing phrase (e.g. "offers  for")',
  structured_amenities ARRAY<STRING> COMMENT 'From property_amenities (structured source)',
  desc_has_fireplace BOOLEAN COMMENT 'ai_extract: fireplace stated in description',
  desc_has_heated_pool BOOLEAN COMMENT 'ai_extract: heated pool stated in description',
  desc_has_hot_tub BOOLEAN COMMENT 'ai_extract: hot tub stated in description',
  desc_has_ski_in_ski_out BOOLEAN COMMENT 'ai_extract: ski-in/ski-out stated in description',
  desc_other_features STRING COMMENT 'ai_extract: other accommodation features stated in description',
  desc_features ARRAY<STRING> COMMENT 'Feature names extracted from the description (AI, text-evidenced)',
  desc_features_not_in_amenities ARRAY<STRING> COMMENT 'Extracted description features absent from structured amenities',
  desc_extract_raw STRING COMMENT 'Raw ai_extract output (JSON) for audit',
  guest_fit STRING COMMENT 'Deterministic from max_guests: couple / small family / family or friends / large group',
  holiday_suitability STRING COMMENT 'ai_classify over description + capacity text',
  marketing_description STRING COMMENT 'ai_query generated copy, constrained to facts in marketing_facts',
  marketing_facts STRING COMMENT 'Exact fact sheet given to the model',
  marketing_unsupported_terms ARRAY<STRING> COMMENT 'Feature words in the copy that are not in the fact sheet (should be empty)',
  marketing_source STRING COMMENT 'ai (first pass) / ai_repaired (regenerated after the fact check) / template_fallback (deterministic copy)',
  ai_model STRING,
  prompt_version STRING,
  source_hash STRING,
  enriched_at TIMESTAMP
) COMMENT 'Elf Winter Travel Agency: AI-enriched properties. AI columns are labelled; original description and structured amenities are preserved.';

MERGE INTO main.gaoc.elf_property_enriched t
USING (
  WITH src AS (
    SELECT c.*,
      sha2(concat_ws('|', c.title, c.description, CAST(c.base_price_per_night AS STRING), CAST(c.max_guests AS STRING),
                     CAST(c.bedrooms AS STRING), CAST(c.bathrooms AS STRING), array_join(c.amenities, ','),
                     CAST(c.review_count AS STRING), CAST(c.avg_rating AS STRING)), 256) AS source_hash
    FROM main.gaoc.elf_property_catalogue c
    WHERE c.property_type = '{{PROPERTY_TYPE}}'
  ),
  todo AS (
    SELECT s.* FROM src s
    LEFT ANTI JOIN main.gaoc.elf_property_enriched e
      ON e.property_id = s.property_id AND e.source_hash = s.source_hash AND e.prompt_version = 'v3'
  ),
  extracted AS (
    SELECT todo.*,
      ai_extract(description, array('fireplace', 'heated pool', 'hot tub', 'ski-in/ski-out', 'other accommodation features')) AS ex,
      concat(description, ' Sleeps up to ', max_guests, ' guests in ', bedrooms, ' bedroom(s) and ', bathrooms, ' bathroom(s).') AS suitability_text
    FROM todo
  ),
  flagged AS (
    SELECT extracted.*,
      nullif(trim(ex.`fireplace`), '') IS NOT NULL AS f_fireplace,
      nullif(trim(ex.`heated pool`), '') IS NOT NULL AS f_heated_pool,
      nullif(trim(ex.`hot tub`), '') IS NOT NULL AS f_hot_tub,
      nullif(trim(ex.`ski-in/ski-out`), '') IS NOT NULL AS f_ski,
      nullif(trim(regexp_replace(regexp_replace(coalesce(ex.`other accommodation features`, ''),
        '(?i)[0-9]+ (bedrooms?|bathrooms?)', ''), '^[\\s,;]*(and[\\s,;]*)*|[\\s,;]*(and)?[\\s,;]*$', '')), '') AS f_other
    FROM extracted
  ),
  facts AS (
    SELECT flagged.*,
      filter(array(
        CASE WHEN f_fireplace THEN 'Fireplace' END,
        CASE WHEN f_heated_pool THEN 'Heated Pool' END,
        CASE WHEN f_hot_tub THEN 'Hot Tub' END,
        CASE WHEN f_ski THEN 'Ski-in/Ski-out' END), x -> x IS NOT NULL) AS desc_features,
      concat_ws('\n',
        concat('Property: ', title),
        concat('Type: ', property_type),
        concat('Location: ', destination, ', ', coalesce(state_or_province, ''), ', ', country),
        concat('Sleeps up to ', max_guests, ' guests; ', bedrooms, ' bedroom(s); ', bathrooms, ' bathroom(s)'),
        concat('Listed amenities: ', array_join(amenities, ', ')),
        concat('Features stated in the description: ',
               coalesce(nullif(array_join(filter(array(
                 CASE WHEN f_fireplace THEN 'fireplace' END, CASE WHEN f_heated_pool THEN 'heated pool' END,
                 CASE WHEN f_hot_tub THEN 'hot tub' END, CASE WHEN f_ski THEN 'ski-in/ski-out access' END), x -> x IS NOT NULL), ', '), ''), 'none'))
      ) AS marketing_facts
    FROM flagged
  ),
  generated AS (
    SELECT facts.*,
      ai_classify(suitability_text, array('family holiday', 'romantic getaway', 'group trip with friends', 'ski and adventure trip', 'relaxing retreat')) AS holiday_suitability,
      nullif(trim(ai_query('databricks-claude-haiku-4-5',
        concat(
          'You write copy for the Elf Winter Travel Agency. Write a warm, festive marketing description of at most 2 sentences (max 45 words) for the property below. ',
          'Use ONLY the facts listed. Do not mention any feature, view, activity, distance, price, rating, date or availability that is not listed. ',
          'Do not use the words "available", "book now" or "guaranteed". Return only the description text.\n\nFACTS:\n', marketing_facts),
        modelParameters => named_struct('max_tokens', 160))), '') AS marketing_description
    FROM facts
  )
  SELECT
    property_id, property_type, title, destination, state_or_province, country, continent, latitude, longitude,
    base_price_per_night, max_guests, bedrooms, bathrooms, primary_image_url, review_count, avg_rating, description,
    description RLIKE '(with|like|offers|offering|by|and|the) +[.,]|  ' AS description_has_template_gap,
    amenities AS structured_amenities,
    f_fireplace AS desc_has_fireplace, f_heated_pool AS desc_has_heated_pool, f_hot_tub AS desc_has_hot_tub,
    f_ski AS desc_has_ski_in_ski_out, f_other AS desc_other_features, desc_features,
    filter(desc_features, x -> NOT array_contains(amenities, x)) AS desc_features_not_in_amenities,
    to_json(ex) AS desc_extract_raw,
    CASE WHEN max_guests <= 2 THEN 'couple' WHEN max_guests <= 4 THEN 'small family'
         WHEN max_guests <= 6 THEN 'family or friends' ELSE 'large group' END AS guest_fit,
    holiday_suitability,
    marketing_description,
    marketing_facts,
    coalesce(filter(array_distinct(regexp_extract_all(lower(marketing_description),
      '\\b(fireplace|hot tub|jacuzzi|heated pool|swimming pool|pool|sauna|spa|ski-in|ski in|slopes?|gondola|lifts?|gym|fitness|chef|massage|wine|balcony|terrace|garden|grill|fire pit|hammock|patio|playground|bicycle|game room|theater|theatre|parking|wi-fi|wifi|kitchen|views?)\\b', 1)),
      w -> NOT contains(lower(marketing_facts), w)), array()) AS marketing_unsupported_terms,
    'ai' AS marketing_source,
    'databricks-claude-haiku-4-5' AS ai_model,
    'v3' AS prompt_version,
    source_hash,
    current_timestamp() AS enriched_at
  FROM generated
) s
ON t.property_id = s.property_id
WHEN MATCHED THEN UPDATE SET *
WHEN NOT MATCHED THEN INSERT *;

-- Repair pass: regenerate copy that failed the fact check, naming the unsupported words.
MERGE INTO main.gaoc.elf_property_enriched t
USING (
  SELECT property_id, marketing_facts,
    nullif(trim(ai_query('databricks-claude-haiku-4-5',
      concat(
        'You write copy for the Elf Winter Travel Agency. Write a warm, festive marketing description of at most 2 sentences (max 45 words). ',
        'Use ONLY the facts listed. Do not mention any feature, view, activity, distance, price, rating, date or availability that is not listed. ',
        'Never use these words: ', array_join(marketing_unsupported_terms, ', '), ', slopes, skiing, views. Return only the description text.\n\nFACTS:\n', marketing_facts),
      modelParameters => named_struct('max_tokens', 160))), '') AS copy2
  FROM main.gaoc.elf_property_enriched
  WHERE property_type = '{{PROPERTY_TYPE}}' AND (size(marketing_unsupported_terms) > 0 OR marketing_description IS NULL) AND marketing_source = 'ai'
) s
ON t.property_id = s.property_id
WHEN MATCHED THEN UPDATE SET
  marketing_description = s.copy2,
  marketing_unsupported_terms = coalesce(filter(array_distinct(regexp_extract_all(lower(s.copy2),
      '\\b(fireplace|hot tub|jacuzzi|heated pool|swimming pool|pool|sauna|spa|ski-in|ski in|slopes?|gondola|lifts?|gym|fitness|chef|massage|wine|balcony|terrace|garden|grill|fire pit|hammock|patio|playground|bicycle|game room|theater|theatre|parking|wi-fi|wifi|kitchen|views?)\\b', 1)),
      w -> NOT contains(lower(s.marketing_facts), w)), array()),
  marketing_source = 'ai_repaired';

-- Last resort: deterministic copy built only from facts, for anything still failing the check.
UPDATE main.gaoc.elf_property_enriched
SET marketing_description = concat('A festive ', lower(regexp_extract(title, '^(\\S+)', 1)), ' in ', destination, ', ', country,
      ' for up to ', max_guests, CASE WHEN max_guests = 1 THEN ' guest' ELSE ' guests' END,
      CASE WHEN size(desc_features) > 0 THEN concat(', with ', lower(array_join(desc_features, ', '))) ELSE '' END, '.'),
    marketing_unsupported_terms = array(),
    marketing_source = 'template_fallback'
WHERE property_type = '{{PROPERTY_TYPE}}' AND (size(marketing_unsupported_terms) > 0 OR marketing_description IS NULL);

DELETE FROM main.gaoc.elf_property_enriched
WHERE property_type = '{{PROPERTY_TYPE}}'
  AND property_id NOT IN (SELECT property_id FROM main.gaoc.elf_property_catalogue WHERE property_type = '{{PROPERTY_TYPE}}');
