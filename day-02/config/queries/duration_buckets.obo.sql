-- @param borough STRING
-- @param hour_start INT
-- @param hour_end INT
-- Distribution of deliveries by delivery-time band (minutes).
WITH base AS (
  SELECT
    (unix_timestamp(tpep_dropoff_datetime) - unix_timestamp(tpep_pickup_datetime)) / 60.0 AS minutes,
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
      WHEN minutes < 5 THEN '0–5 min'
      WHEN minutes < 10 THEN '5–10 min'
      WHEN minutes < 20 THEN '10–20 min'
      WHEN minutes < 30 THEN '20–30 min'
      WHEN minutes < 45 THEN '30–45 min'
      ELSE '45+ min'
    END AS band,
    CASE
      WHEN minutes < 5 THEN 1
      WHEN minutes < 10 THEN 2
      WHEN minutes < 20 THEN 3
      WHEN minutes < 30 THEN 4
      WHEN minutes < 45 THEN 5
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
