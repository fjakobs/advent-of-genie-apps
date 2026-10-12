-- @param borough STRING
-- @param hour_start INT
-- @param hour_end INT
-- Mission Overview KPIs for the current filter.
-- One taxi trip = one gift delivery. Pickup zip = elf departure territory.
WITH base AS (
  SELECT
    trip_distance,
    fare_amount,
    hour(tpep_pickup_datetime) AS pickup_hour,
    (unix_timestamp(tpep_dropoff_datetime) - unix_timestamp(tpep_pickup_datetime)) / 60.0 AS minutes,
    dropoff_zip,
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
filtered AS (
  SELECT *
  FROM base
  WHERE pickup_hour BETWEEN :hour_start AND :hour_end
    AND (:borough = 'All' OR borough = :borough)
)
SELECT
  COUNT(*) AS total_deliveries,
  ROUND(SUM(trip_distance), 0) AS total_distance,
  ROUND(AVG(trip_distance), 2) AS avg_distance,
  ROUND(AVG(minutes), 1) AS avg_minutes,
  ROUND(SUM(fare_amount), 0) AS total_cost,
  ROUND(AVG(fare_amount), 2) AS avg_cost,
  COUNT(DISTINCT dropoff_zip) AS territories,
  ROUND(AVG(CASE WHEN minutes >= 1 THEN trip_distance / (minutes / 60.0) END), 1) AS avg_speed_mph
FROM filtered;
