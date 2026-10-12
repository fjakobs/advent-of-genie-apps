-- @param borough STRING
-- @param hour_start INT
-- @param hour_end INT
-- Gift delivery destinations (drop-off territory) for deliveries departing the
-- selected elf territory. Used by the Delivery Map and busiest-destination charts.
WITH base AS (
  SELECT
    trip_distance,
    fare_amount,
    dropoff_zip,
    hour(tpep_pickup_datetime) AS pickup_hour,
    (unix_timestamp(tpep_dropoff_datetime) - unix_timestamp(tpep_pickup_datetime)) / 60.0 AS minutes,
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
)
SELECT
  dropoff_zip AS zip,
  COUNT(*) AS deliveries,
  ROUND(AVG(trip_distance), 2) AS avg_distance,
  ROUND(AVG(minutes), 1) AS avg_minutes,
  ROUND(SUM(fare_amount), 0) AS total_cost
FROM base
WHERE pickup_hour BETWEEN :hour_start AND :hour_end
  AND (:borough = 'All' OR borough = :borough)
GROUP BY dropoff_zip
ORDER BY deliveries DESC;
