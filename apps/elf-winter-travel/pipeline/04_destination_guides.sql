-- Destination travel guides: preserve the Markdown guide, extract brochure facts with
-- verbatim evidence, and keep AI suggestions separate from facts.
-- Idempotent: ai_query runs only for guides whose source_hash or prompt_version changed,
-- or whose previous extraction could not be parsed.
-- Uses databricks-claude-haiku-4-5 because it supports JSON-schema responseFormat
-- (system.ai.claude-haiku-5-5 rejected responseFormat when tested).

CREATE TABLE IF NOT EXISTS main.gaoc.elf_destination_guides (
  destination_id BIGINT NOT NULL,
  destination STRING,
  state_or_province STRING,
  country STRING,
  country_code STRING,
  continent STRING,
  guide_md STRING COMMENT 'Original Markdown travel guide, unchanged',
  guide_headings ARRAY<STRING> COMMENT 'Markdown headings (deterministic)',
  extraction_json STRING COMMENT 'Raw ai_query JSON: activities, attractions, seasonal, festive, suggested_brochure_angles',
  normalized_json STRING COMMENT 'extraction_json after deterministic repair; NULL if unparseable',
  ai_suggested_brochure_angles ARRAY<STRING> COMMENT 'AI SUGGESTIONS, not facts from the guide',
  extraction_parse_ok BOOLEAN,
  ai_model STRING,
  prompt_version STRING,
  source_hash STRING,
  extracted_at TIMESTAMP
) COMMENT 'Elf Winter Travel Agency: destination guides with AI extraction. Facts live in elf_destination_facts with evidence.';

MERGE INTO main.gaoc.elf_destination_guides t
USING (
  WITH src AS (
    SELECT d.destination_id, d.destination, d.state_or_province, d.country, c.country_code, c.continent,
           d.description AS guide_md, sha2(d.description, 256) AS source_hash
    FROM samples.wanderbricks.destinations d
    LEFT JOIN samples.wanderbricks.countries c ON c.country = d.country
  ),
  todo AS (
    SELECT s.* FROM src s
    LEFT ANTI JOIN main.gaoc.elf_destination_guides g
      ON g.destination_id = s.destination_id AND g.source_hash = s.source_hash AND g.prompt_version = 'v1'
      AND g.normalized_json IS NOT NULL  -- unparseable extractions are retried on the next run
  ),
  extracted AS (
    SELECT todo.*,
      ai_query('databricks-claude-haiku-4-5',
        concat('Extract travel-brochure facts from the destination guide below. Every item MUST include "evidence": an exact, verbatim sentence fragment (10-200 characters) copied character-for-character from the guide. Only include facts stated in the guide. ',
               '"months" are integers 1-12 and ONLY when the guide explicitly names those months, otherwise []. Up to 10 activities, 10 attractions, 6 seasonal items (climate and best-time notes) and 6 festive items (festivals, holidays, markets, events). ',
               'In "suggested_brochure_angles" add up to 3 creative brochure ideas; these are suggestions, not facts.\n\nGUIDE:\n', guide_md),
        responseFormat => '{"type":"json_schema","json_schema":{"name":"guide","schema":{"type":"object","properties":{"activities":{"type":"array","items":{"type":"object","properties":{"name":{"type":"string"},"detail":{"type":"string"},"months":{"type":"array","items":{"type":"integer"}},"evidence":{"type":"string"}},"required":["name","detail","months","evidence"]}},"attractions":{"type":"array","items":{"type":"object","properties":{"name":{"type":"string"},"detail":{"type":"string"},"evidence":{"type":"string"}},"required":["name","detail","evidence"]}},"seasonal":{"type":"array","items":{"type":"object","properties":{"name":{"type":"string"},"detail":{"type":"string"},"months":{"type":"array","items":{"type":"integer"}},"climate":{"type":"string","enum":["warm","mild","cold","snowy","rainy","dry","unknown"]},"evidence":{"type":"string"}},"required":["name","detail","months","climate","evidence"]}},"festive":{"type":"array","items":{"type":"object","properties":{"name":{"type":"string"},"detail":{"type":"string"},"months":{"type":"array","items":{"type":"integer"}},"evidence":{"type":"string"}},"required":["name","detail","months","evidence"]}},"suggested_brochure_angles":{"type":"array","items":{"type":"string"}}},"required":["activities","attractions","seasonal","festive","suggested_brochure_angles"]}}}',
        modelParameters => named_struct('max_tokens', 4000, 'temperature', 0.0)) AS extraction_json
    FROM todo
  )
  SELECT destination_id, destination, state_or_province, country, country_code, continent, guide_md,
    regexp_extract_all(guide_md, '(?m)^#{1,4} +(.+)$', 1) AS guide_headings,
    extraction_json,
    CAST(NULL AS STRING) AS normalized_json,
    CAST(NULL AS ARRAY<STRING>) AS ai_suggested_brochure_angles,
    CAST(NULL AS BOOLEAN) AS extraction_parse_ok,
    'databricks-claude-haiku-4-5' AS ai_model, 'v1' AS prompt_version, source_hash, current_timestamp() AS extracted_at
  FROM extracted
) s
ON t.destination_id = s.destination_id
WHEN MATCHED THEN UPDATE SET *
WHEN NOT MATCHED THEN INSERT *;

-- Deterministic JSON repair, parse status and suggestions (no AI calls).
-- Observed model glitch: the rest of the object is emitted inside the "activities" string,
-- e.g. {"activities":"[...],\n\"attractions\": [...] ... }"}. Rebuilding '{"activities":' + that string
-- recovers the object. normalized_json is NULL when neither form parses.
MERGE INTO main.gaoc.elf_destination_guides t
USING (
  SELECT destination_id,
    CASE WHEN from_json(extraction_json, 'activities ARRAY<STRING>').activities IS NOT NULL AND from_json(extraction_json, 'attractions ARRAY<STRING>').attractions IS NOT NULL AND from_json(extraction_json, 'seasonal ARRAY<STRING>').seasonal IS NOT NULL AND from_json(extraction_json, 'festive ARRAY<STRING>').festive IS NOT NULL THEN extraction_json
         WHEN from_json(fixed, 'activities ARRAY<STRING>').activities IS NOT NULL AND from_json(fixed, 'attractions ARRAY<STRING>').attractions IS NOT NULL AND from_json(fixed, 'seasonal ARRAY<STRING>').seasonal IS NOT NULL AND from_json(fixed, 'festive ARRAY<STRING>').festive IS NOT NULL THEN fixed
    END AS normalized_json
  FROM (
    SELECT destination_id, extraction_json,
      CASE WHEN rtrim(from_json(extraction_json, 'activities STRING').activities) LIKE '%}'
           THEN concat('{"activities":', from_json(extraction_json, 'activities STRING').activities)
           ELSE concat('{"activities":', from_json(extraction_json, 'activities STRING').activities, '}') END AS fixed
    FROM main.gaoc.elf_destination_guides
  )
) s
ON t.destination_id = s.destination_id
WHEN MATCHED THEN UPDATE SET normalized_json = s.normalized_json;

UPDATE main.gaoc.elf_destination_guides
SET extraction_parse_ok = normalized_json IS NOT NULL,
    ai_suggested_brochure_angles = from_json(normalized_json, 'suggested_brochure_angles ARRAY<STRING>').suggested_brochure_angles;

-- Facts table, rebuilt deterministically from the stored extractions (no AI calls).
CREATE OR REPLACE TABLE main.gaoc.elf_destination_facts
COMMENT 'Elf Winter Travel Agency: brochure facts from destination guides. fact_status=verified_fact only when the evidence quote is found verbatim in the guide.'
AS
WITH parsed AS (
  SELECT destination_id, destination, country, continent, guide_md,
    named_struct(
      'activities', from_json(raw.activities, 'ARRAY<STRUCT<name: STRING, detail: STRING, months: ARRAY<INT>, evidence: STRING>>'),
      'attractions', from_json(raw.attractions, 'ARRAY<STRUCT<name: STRING, detail: STRING, evidence: STRING>>'),
      'seasonal', from_json(raw.seasonal, 'ARRAY<STRUCT<name: STRING, detail: STRING, months: ARRAY<INT>, climate: STRING, evidence: STRING>>'),
      'festive', from_json(raw.festive, 'ARRAY<STRUCT<name: STRING, detail: STRING, months: ARRAY<INT>, evidence: STRING>>')) AS j
  FROM (SELECT *, from_json(normalized_json, 'activities STRING, attractions STRING, seasonal STRING, festive STRING') AS raw
        FROM main.gaoc.elf_destination_guides WHERE normalized_json IS NOT NULL)
),
items AS (
  SELECT destination_id, destination, country, continent, guide_md, 'activity' AS fact_type, x.name, x.detail, x.months, CAST(NULL AS STRING) AS climate, x.evidence
    FROM parsed LATERAL VIEW explode(j.activities) e AS x
  UNION ALL
  SELECT destination_id, destination, country, continent, guide_md, 'attraction', x.name, x.detail, CAST(array() AS ARRAY<INT>), NULL, x.evidence
    FROM parsed LATERAL VIEW explode(j.attractions) e AS x
  UNION ALL
  SELECT destination_id, destination, country, continent, guide_md, 'seasonal', x.name, x.detail, x.months, x.climate, x.evidence
    FROM parsed LATERAL VIEW explode(j.seasonal) e AS x
  UNION ALL
  SELECT destination_id, destination, country, continent, guide_md, 'festive', x.name, x.detail, x.months, NULL, x.evidence
    FROM parsed LATERAL VIEW explode(j.festive) e AS x
),
checked AS (
  SELECT *,
    contains(lower(regexp_replace(regexp_replace(guide_md, '[*#_`]', ''), '\\s+', ' ')),
             lower(regexp_replace(regexp_replace(evidence, '[*#_`]', ''), '\\s+', ' '))) AS evidence_verified,
    lower(evidence) RLIKE '\\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\b' AS evidence_names_months
  FROM items
  WHERE evidence IS NOT NULL AND length(trim(evidence)) >= 10
)
SELECT
  destination_id, destination, country, continent, fact_type, name, detail,
  CASE WHEN evidence_names_months THEN months ELSE CAST(array() AS ARRAY<INT>) END AS months_stated,
  CASE WHEN evidence_names_months THEN CAST(array() AS ARRAY<INT>) ELSE months END AS months_inferred_by_ai,
  climate,
  evidence AS evidence_quote,
  evidence_verified,
  CASE WHEN evidence_verified THEN 'verified_fact' ELSE 'unverified_ai_extraction' END AS fact_status,
  current_timestamp() AS built_at
FROM checked;
