-- Homepage curation: the best-reviewed stay in each destination that the guides support for
-- each collection (snowy winters, Christmas festivities, warm December/January weather).
-- @param per_collection INT = 4
WITH facts AS (
  SELECT destination, fact_type, name, evidence_quote, climate,
         lower(concat_ws(' ', name, detail, evidence_quote)) AS txt
  FROM main.aogc_elf_winter_travel.elf_destination_facts
  WHERE fact_status = 'verified_fact'
),
collections AS (
  SELECT 'snow' AS collection, destination, max_by(evidence_quote, length(evidence_quote)) AS quote
  FROM facts WHERE fact_type = 'seasonal' AND txt RLIKE '\\bsnow' AND NOT txt RLIKE 'occasional'
  GROUP BY destination
  UNION ALL
  SELECT 'festive', destination, max_by(evidence_quote, IF(lower(name) RLIKE 'christmas', 1000, 0) + length(evidence_quote))
  FROM facts WHERE txt RLIKE '\\b(christmas|advent)\\b'
  GROUP BY destination
  UNION ALL
  SELECT 'warm', destination, max_by(evidence_quote, length(evidence_quote))
  FROM facts
  WHERE fact_type = 'seasonal' AND lower(evidence_quote) RLIKE 'dec|jan|feb|november to|cool season'
    AND (climate IN ('warm', 'dry') OR evidence_quote RLIKE '2[0-9] ?°C to 3[0-9] ?°C|coolest month, is around 2[0-9]|dry season')
  GROUP BY destination
),
best AS (
  SELECT col.collection, col.quote, c.property_id, c.title, c.property_type, c.destination, c.country,
         CAST(c.base_price_per_night AS DOUBLE) AS price, c.max_guests, c.bedrooms,
         CAST(c.review_count AS INT) AS review_count, c.avg_rating,
         row_number() OVER (PARTITION BY col.collection, c.destination
                            ORDER BY coalesce(c.avg_rating, 0) * least(c.review_count, 6) DESC, c.property_id) AS rn
  FROM collections col
  JOIN main.aogc_elf_winter_travel.elf_property_catalogue c ON c.destination = col.destination
),
ranked AS (
  SELECT *, row_number() OVER (PARTITION BY collection ORDER BY coalesce(avg_rating, 0) * least(review_count, 6) DESC, property_id) AS crank
  FROM best WHERE rn = 1
)
SELECT collection, quote, property_id, title, property_type, destination, country, price,
       max_guests, bedrooms, review_count, avg_rating
FROM ranked
WHERE crank <= :per_collection
ORDER BY collection, crank
