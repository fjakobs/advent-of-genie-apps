-- One property with its catalogue facts and, for enriched properties, the AI enrichment.
-- @param property_id BIGINT = 7108
SELECT
  c.property_id, c.title, c.property_type, c.description,
  CAST(c.base_price_per_night AS DOUBLE) AS price,
  c.max_guests, c.bedrooms, c.bathrooms,
  c.destination, c.state_or_province, c.country, c.continent,
  CAST(c.review_count AS INT) AS review_count, c.avg_rating,
  CAST(c.reviews_4plus AS INT) AS reviews_4plus,
  CAST(c.reviews_below_2_5 AS INT) AS reviews_below_2_5,
  to_json(c.amenities_detail) AS amenities_json,
  e.property_id IS NOT NULL AS enriched,
  to_json(e.desc_features) AS described_json,
  to_json(e.desc_features_not_in_amenities) AS described_only_json,
  e.marketing_description, e.marketing_source, e.holiday_suitability, e.guest_fit,
  e.description_has_template_gap
FROM main.aogc_elf_winter_travel.elf_property_catalogue c
LEFT JOIN main.aogc_elf_winter_travel.elf_property_enriched e ON e.property_id = c.property_id
WHERE c.property_id = :property_id
