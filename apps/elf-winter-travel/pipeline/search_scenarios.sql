-- Validated natural-language search scenarios for the Elf Winter Travel Agency.
-- Read-only. Prices are list base prices per night; nothing here implies live availability.
-- Recommendations never use bookings amounts, page views, clickstream or support logs.

-- 1. "A cozy winter lodge with a fireplace or hot tub, under $300 per night, for four guests"
SELECT property_id, title, destination, country, base_price_per_night, max_guests, bedrooms,
       desc_has_fireplace, desc_has_hot_tub OR array_contains(structured_amenities, 'Hot Tub') AS has_hot_tub,
       review_count, avg_rating, marketing_description
FROM main.gaoc.elf_property_enriched
WHERE property_type = 'Ski Resort'
  AND base_price_per_night <= 300
  AND max_guests >= 4
  AND (desc_has_fireplace OR desc_has_hot_tub OR array_contains(structured_amenities, 'Hot Tub'))
ORDER BY (title LIKE 'Lodge%') DESC, desc_has_fireplace DESC, avg_rating DESC NULLS LAST;

-- 2. "An affordable winter holiday in the European Alps"
WITH winter AS (
  SELECT destination, first(evidence_quote) AS winter_evidence
  FROM main.gaoc.elf_destination_facts
  WHERE evidence_verified AND fact_type IN ('seasonal', 'activity') AND lower(evidence_quote) RLIKE 'ski|snow|winter'
  GROUP BY destination
)
SELECT e.property_id, e.title, e.destination, e.country, e.base_price_per_night, e.max_guests,
       e.desc_features, e.review_count, e.avg_rating, w.winter_evidence
FROM main.gaoc.elf_property_enriched e
LEFT JOIN winter w USING (destination)
WHERE e.property_type = 'Ski Resort' AND e.continent = 'Europe' AND e.base_price_per_night <= 200
ORDER BY (e.review_count >= 3) DESC, e.base_price_per_night;

-- 3. "A festive historic city break"
-- No Historical Place destination guide states Christmas or December festivities, so this
-- falls back to city properties whose guide has a verified Christmas / December festive fact.
WITH fest AS (
  SELECT destination, name AS festive_name, evidence_quote
  FROM main.gaoc.elf_destination_facts
  WHERE evidence_verified AND fact_type = 'festive'
    AND lower(concat(name, ' ', evidence_quote)) RLIKE '\\b(christmas|advent)\\b'
)
SELECT c.property_id, c.title, c.property_type, c.destination, c.base_price_per_night, c.max_guests,
       c.review_count, c.avg_rating, f.festive_name, f.evidence_quote
FROM main.gaoc.elf_property_catalogue c
JOIN fest f USING (destination)
WHERE c.property_type IN ('Historical Place', 'Urban Year-Round') AND c.review_count >= 5
ORDER BY c.avg_rating DESC
LIMIT 10;

-- 4. "A warm-weather escape after Christmas"
WITH warm AS (
  SELECT destination, max_by(evidence_quote, length(evidence_quote)) AS climate_evidence
  FROM main.gaoc.elf_destination_facts
  WHERE evidence_verified AND fact_type = 'seasonal'
    AND (array_contains(months_stated, 12) OR array_contains(months_stated, 1))
    AND (climate IN ('warm', 'dry') OR evidence_quote RLIKE '2[0-9] ?°C to 3[0-9] ?°C|coolest month, is around 2[0-9]')
  GROUP BY destination
)
SELECT c.property_id, c.title, c.property_type, c.destination, c.base_price_per_night, c.max_guests,
       c.review_count, c.avg_rating, w.climate_evidence
FROM main.gaoc.elf_property_catalogue c
JOIN warm w USING (destination)
WHERE c.review_count >= 5
ORDER BY c.avg_rating DESC
LIMIT 10;
