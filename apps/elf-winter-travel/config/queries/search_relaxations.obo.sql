-- Counts how many properties would match if each hard constraint were relaxed on its own.
-- Same parameters and destination evidence as search_properties.
-- Every filter is a bound parameter; empty string / 0 / false means "not constrained".
-- List parameters use '|' between values; required_groups uses ';' between AND-groups
-- and '|' between the OR-alternatives inside a group.
-- @param min_guests INT = 0
-- @param max_price DOUBLE = 0
-- @param min_bedrooms INT = 0
-- @param destinations STRING
-- @param exclude_destinations STRING
-- @param countries STRING
-- @param continents STRING
-- @param property_types STRING
-- @param exclude_types STRING
-- @param required_groups STRING
-- @param excluded_features STRING
-- @param preferred_features STRING
-- @param climate STRING
-- @param climate_required BOOLEAN = false
-- @param festive_required BOOLEAN = false
-- @param festive_preferred BOOLEAN = false
-- @param interest_terms STRING
-- @param interests_required BOOLEAN = false
-- @param suitability STRING
-- @param min_rating DOUBLE = 0
WITH facts AS (
  SELECT destination, fact_type, name, evidence_quote,
         lower(concat_ws(' ', name, detail, evidence_quote)) AS txt
  FROM main.aogc_elf_winter_travel.elf_destination_facts
  WHERE fact_status = 'verified_fact'
),
fact_dest AS (SELECT DISTINCT destination FROM facts),
guides AS (
  SELECT g.destination, g.guide_md, lower(g.guide_md) AS g
  FROM main.aogc_elf_winter_travel.elf_destination_guides g
  LEFT ANTI JOIN fact_dest f ON f.destination = g.destination
),
warm AS (
  SELECT destination, max_by(evidence_quote, length(evidence_quote)) AS warm_quote
  FROM main.aogc_elf_winter_travel.elf_destination_facts
  WHERE fact_status = 'verified_fact' AND fact_type = 'seasonal'
    AND lower(evidence_quote) RLIKE 'dec|jan|feb|november to|cool season'
    AND (climate IN ('warm', 'dry') OR evidence_quote RLIKE '2[0-9] ?°C to 3[0-9] ?°C|coolest month, is around 2[0-9]|dry season')
  GROUP BY destination
),
snow AS (
  SELECT destination, max_by(evidence_quote, length(evidence_quote)) AS snow_quote
  FROM facts
  WHERE fact_type = 'seasonal' AND txt RLIKE '\\bsnow' AND NOT txt RLIKE 'occasional'
  GROUP BY destination
  UNION ALL
  SELECT destination, regexp_extract(guide_md, '([^.\\n]*(?i)(skiing|snow)[^.\\n]*)', 1)
  FROM guides WHERE g RLIKE 'skiing|snow'
),
festive AS (
  SELECT destination, max_by(name, IF(lower(name) RLIKE 'christmas', 1000, 0) + length(evidence_quote)) AS festive_name,
         max_by(evidence_quote, IF(lower(name) RLIKE 'christmas', 1000, 0) + length(evidence_quote)) AS festive_quote
  FROM facts
  WHERE txt RLIKE '\\b(christmas|advent)\\b'
  GROUP BY destination
  UNION ALL
  SELECT destination, 'Christmas (destination guide)', regexp_extract(guide_md, '([^.\\n]*(?i)christmas[^.\\n]*)', 1)
  FROM guides WHERE g RLIKE 'christmas'
),
interest AS (
  SELECT destination, count(*) AS interest_hits,
         max_by(name, length(evidence_quote)) AS interest_name,
         max_by(evidence_quote, length(evidence_quote)) AS interest_quote
  FROM facts
  WHERE :interest_terms <> ''
    AND exists(split(:interest_terms, '\\|'), t -> instr(txt, t) > 0)
    AND NOT (:climate = 'snow' AND txt RLIKE 'summer')
  GROUP BY destination
  UNION ALL
  SELECT destination, size(filter(split(:interest_terms, '\\|'), t -> instr(g, t) > 0)), NULL, NULL
  FROM guides
  WHERE :interest_terms <> '' AND exists(split(:interest_terms, '\\|'), t -> instr(g, t) > 0)
),
props AS (
  SELECT
    c.property_id, c.title, c.property_type, c.destination, c.country, c.continent,
    CAST(c.base_price_per_night AS DOUBLE) AS price,
    c.max_guests, c.bedrooms, c.bathrooms,
    CAST(c.review_count AS INT) AS review_count, c.avg_rating,
    c.amenities AS listed,
    CASE WHEN e.property_id IS NOT NULL THEN e.desc_features ELSE filter(array(
      IF(lower(c.description) RLIKE 'fireplace', 'Fireplace', NULL),
      IF(lower(c.description) RLIKE 'hot tub|jacuzzi', 'Hot Tub', NULL),
      IF(lower(c.description) RLIKE 'heated pool', 'Heated Pool', NULL),
      IF(lower(c.description) RLIKE 'ski-in', 'Ski-in/Ski-out', NULL),
      IF(lower(c.description) RLIKE 'private beach', 'Private Beach', NULL),
      IF(lower(c.description) RLIKE 'infinity pool', 'Infinity Pool', NULL),
      IF(lower(c.description) RLIKE 'hammock', 'Hammock', NULL),
      IF(lower(c.description) RLIKE 'barbecue', 'Outdoor Barbecue', NULL),
      IF(lower(c.description) RLIKE 'garden', 'Garden', NULL),
      IF(lower(c.description) RLIKE 'guided tour', 'Guided Tours', NULL),
      IF(lower(c.description) RLIKE 'concierge', 'Concierge', NULL),
      IF(lower(c.description) RLIKE 'business cent', 'Business Center', NULL),
      IF(lower(c.description) RLIKE '\\bgym\\b', 'Gym', NULL),
      IF(lower(c.description) RLIKE 'wi-fi', 'High-Speed Wi-Fi', NULL)
    ), x -> x IS NOT NULL) END AS described,
    e.property_id IS NOT NULL AS enriched,
    e.marketing_description, e.holiday_suitability, e.guest_fit
  FROM main.aogc_elf_winter_travel.elf_property_catalogue c
  LEFT JOIN main.aogc_elf_winter_travel.elf_property_enriched e ON e.property_id = c.property_id
),
joined AS (
  SELECT p.*,
    array_union(p.listed, p.described) AS all_features,
    w.destination IS NOT NULL AS is_warm, w.warm_quote,
    s.destination IS NOT NULL AS is_snow, s.snow_quote,
    f.destination IS NOT NULL AS is_festive, f.festive_name, f.festive_quote,
    coalesce(i.interest_hits, 0) AS interest_hits, i.interest_name, i.interest_quote
  FROM props p
  LEFT JOIN warm w ON w.destination = p.destination
  LEFT JOIN (SELECT destination, first(snow_quote) AS snow_quote FROM snow GROUP BY destination) s ON s.destination = p.destination
  LEFT JOIN (SELECT destination, first(festive_name) AS festive_name, first(festive_quote) AS festive_quote FROM festive GROUP BY destination) f ON f.destination = p.destination
  LEFT JOIN (SELECT destination, sum(interest_hits) AS interest_hits, first(interest_name, true) AS interest_name, first(interest_quote, true) AS interest_quote FROM interest GROUP BY destination) i ON i.destination = p.destination
),
flags AS (
  SELECT j.price, j.max_guests,
    (:min_guests = 0 OR j.max_guests >= :min_guests) AS c_guests,
    (:max_price = 0 OR j.price <= :max_price) AS c_price,
    (:min_bedrooms = 0 OR j.bedrooms >= :min_bedrooms) AS c_bedrooms,
    ((:destinations = '' OR array_contains(split(:destinations, '\\|'), j.destination))
      AND (:exclude_destinations = '' OR NOT array_contains(split(:exclude_destinations, '\\|'), j.destination))
      AND (:countries = '' OR array_contains(split(:countries, '\\|'), j.country))
      AND (:continents = '' OR array_contains(split(:continents, '\\|'), j.continent))) AS c_place,
    ((:property_types = '' OR array_contains(split(:property_types, '\\|'), j.property_type))
      AND (:exclude_types = '' OR NOT array_contains(split(:exclude_types, '\\|'), j.property_type))) AS c_type,
    (:required_groups = '' OR forall(split(:required_groups, ';'), grp -> exists(split(grp, '\\|'), x -> array_contains(j.all_features, x)))) AS c_features,
    (:excluded_features = '' OR NOT exists(split(:excluded_features, '\\|'), x -> array_contains(j.all_features, x))) AS c_exclusions,
    (NOT :climate_required OR (:climate = 'warm' AND j.is_warm) OR (:climate = 'snow' AND j.is_snow)) AS c_climate,
    (NOT :festive_required OR j.is_festive) AS c_festive,
    (NOT :interests_required OR j.interest_hits > 0) AS c_interests,
    (:min_rating = 0 OR j.avg_rating >= :min_rating) AS c_rating
  FROM joined j
),
f AS (
  SELECT *, (c_guests AND c_price AND c_bedrooms AND c_place AND c_type AND c_features AND c_exclusions AND c_climate AND c_festive AND c_interests AND c_rating) AS c_all
  FROM flags
)
SELECT
  CAST(count_if(c_all) AS INT) AS n_all,
  CAST(count_if(c_price AND c_bedrooms AND c_place AND c_type AND c_features AND c_exclusions AND c_climate AND c_festive AND c_interests AND c_rating) AS INT) AS n_without_guests,
  max(max_guests) FILTER (WHERE c_price AND c_bedrooms AND c_place AND c_type AND c_features AND c_exclusions AND c_climate AND c_festive AND c_interests AND c_rating) AS max_guests_available,
  CAST(count_if(c_guests AND c_bedrooms AND c_place AND c_type AND c_features AND c_exclusions AND c_climate AND c_festive AND c_interests AND c_rating) AS INT) AS n_without_price,
  min(price) FILTER (WHERE c_guests AND c_bedrooms AND c_place AND c_type AND c_features AND c_exclusions AND c_climate AND c_festive AND c_interests AND c_rating) AS min_price_available,
  CAST(count_if(c_guests AND c_price AND c_place AND c_type AND c_features AND c_exclusions AND c_climate AND c_festive AND c_interests AND c_rating) AS INT) AS n_without_bedrooms,
  CAST(count_if(c_guests AND c_price AND c_bedrooms AND c_type AND c_features AND c_exclusions AND c_climate AND c_festive AND c_interests AND c_rating) AS INT) AS n_without_place,
  CAST(count_if(c_guests AND c_price AND c_bedrooms AND c_place AND c_features AND c_exclusions AND c_climate AND c_festive AND c_interests AND c_rating) AS INT) AS n_without_type,
  CAST(count_if(c_guests AND c_price AND c_bedrooms AND c_place AND c_type AND c_exclusions AND c_climate AND c_festive AND c_interests AND c_rating) AS INT) AS n_without_features,
  CAST(count_if(c_guests AND c_price AND c_bedrooms AND c_place AND c_type AND c_features AND c_climate AND c_festive AND c_interests AND c_rating) AS INT) AS n_without_exclusions,
  CAST(count_if(c_guests AND c_price AND c_bedrooms AND c_place AND c_type AND c_features AND c_exclusions AND c_festive AND c_interests AND c_rating) AS INT) AS n_without_climate,
  CAST(count_if(c_guests AND c_price AND c_bedrooms AND c_place AND c_type AND c_features AND c_exclusions AND c_climate AND c_interests AND c_rating) AS INT) AS n_without_festive,
  CAST(count_if(c_guests AND c_price AND c_bedrooms AND c_place AND c_type AND c_features AND c_exclusions AND c_climate AND c_festive AND c_rating) AS INT) AS n_without_interests,
  CAST(count_if(c_guests AND c_price AND c_bedrooms AND c_place AND c_type AND c_features AND c_exclusions AND c_climate AND c_festive AND c_interests) AS INT) AS n_without_rating
FROM f
