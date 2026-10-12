-- @param borough STRING
-- @param hour_start INT
-- @param hour_end INT
-- Distribution of deliveries by sleigh distance band.
WITH base AS (
  SELECT
    trip_distance,
    hour(tpep_pickup_datetime) AS pickup_hour,
    CASE
      WHEN pickup_zip BETWEEN 10001 AND 10292 THEN 'Manhattan'
      WHEN pickup_zip BETWEEN 10451 AND 10475 THEN 'Bronx'
      WHEN pickup_zip BETWEEN 11201 AND 11256 THEN 'Brooklyn'
      WHEN pickup_zip BETWEEN 11101 AND 11120 THEN 'Queens'
      WHEN pickup_zip BETWEEN 11351 AND 11697 THEN 'Queens'
      WHEN pickup_zip BETWEEN 11004 AND 11109 THEN 'Queens'
      ELSE 'Other'
    END AS borough
  FROM samples.nyctaxi.trips
  WHERE tpep_dropoff_datetime > tpep_pickup_datetime
    AND trip_distance > 0
    AND fare_amount > 0
),
bucketed AS (
  SELECT
    CASE
      WHEN trip_distance < 1 THEN '0–1 mi'
      WHEN trip_distance < 2 THEN '1–2 mi'
      WHEN trip_distance < 3 THEN '2–3 mi'
      WHEN trip_distance < 5 THEN '3–5 mi'
      WHEN trip_distance < 10 THEN '5–10 mi'
      ELSE '10+ mi'
    END AS band,
    CASE
      WHEN trip_distance < 1 THEN 1
      WHEN trip_distance < 2 THEN 2
      WHEN trip_distance < 3 THEN 3
      WHEN trip_distance < 5 THEN 4
      WHEN trip_distance < 10 THEN 5
      ELSE 6
    END AS sort_key
  FROM base
  WHERE pickup_hour BETWEEN :hour_start AND :hour_end
    AND (:borough = 'All' OR borough = :borough)
)
SELECT band, COUNT(*) AS deliveries
FROM bucketed
GROUP BY band, sort_key
ORDER BY sort_key;
