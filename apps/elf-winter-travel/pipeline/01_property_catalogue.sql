-- Unified property catalogue: one row per property, all property types.
-- Deterministic (no AI). Safe to re-run: the table is fully rebuilt from read-only sources.
-- Sources: samples.wanderbricks.{properties, destinations, countries, amenities,
--          property_amenities, property_images, reviews}. Bookings, page views,
--          clickstream and support logs are intentionally NOT used.

CREATE OR REPLACE TABLE main.gaoc.elf_property_catalogue
COMMENT 'Elf Winter Travel Agency: unified property catalogue (all property types). Rebuilt by pipeline/01_property_catalogue.sql from samples.wanderbricks. Prices are list base prices, not live availability.'
AS
WITH amen AS (
  SELECT pa.property_id,
         array_sort(collect_set(a.name)) AS amenities,
         array_sort(collect_set(named_struct('category', a.category, 'name', a.name))) AS amenities_detail
  FROM samples.wanderbricks.property_amenities pa
  JOIN samples.wanderbricks.amenities a USING (amenity_id)
  GROUP BY pa.property_id
),
img AS (
  SELECT property_id,
         max(CASE WHEN is_primary THEN url END) AS primary_image_url,
         transform(array_sort(collect_list(named_struct('sequence', sequence, 'url', url))), x -> x.url) AS image_urls
  FROM samples.wanderbricks.property_images
  GROUP BY property_id
),
rev AS (
  SELECT property_id,
         count(*) AS review_count,
         round(avg(rating), 2) AS avg_rating,
         sum(CASE WHEN rating >= 4 THEN 1 ELSE 0 END) AS reviews_4plus,
         sum(CASE WHEN rating < 2.5 THEN 1 ELSE 0 END) AS reviews_below_2_5,
         max(created_at) AS last_review_at
  FROM samples.wanderbricks.reviews
  WHERE NOT is_deleted
  GROUP BY property_id
)
SELECT
  p.property_id,
  p.title,
  p.property_type,
  p.description,
  CAST(round(p.base_price, 2) AS DECIMAL(10,2)) AS base_price_per_night,
  p.max_guests,
  p.bedrooms,
  p.bathrooms,
  p.property_latitude AS latitude,
  p.property_longitude AS longitude,
  p.created_at AS listed_on,
  p.destination_id,
  d.destination,
  d.state_or_province,
  d.country,
  c.country_code,
  c.continent,
  d.description AS destination_guide_md,
  coalesce(amen.amenities, array()) AS amenities,
  coalesce(amen.amenities_detail, array()) AS amenities_detail,
  img.primary_image_url,
  coalesce(img.image_urls, array()) AS image_urls,
  coalesce(rev.review_count, 0) AS review_count,
  rev.avg_rating,
  coalesce(rev.reviews_4plus, 0) AS reviews_4plus,
  coalesce(rev.reviews_below_2_5, 0) AS reviews_below_2_5,
  rev.last_review_at,
  current_timestamp() AS built_at
FROM samples.wanderbricks.properties p
JOIN samples.wanderbricks.destinations d USING (destination_id)
LEFT JOIN samples.wanderbricks.countries c ON c.country = d.country
LEFT JOIN amen USING (property_id)
LEFT JOIN img USING (property_id)
LEFT JOIN rev USING (property_id);
