-- @param hour_start INT
-- @param hour_end INT
-- Borough-level elf company standings (departure borough).
WITH base AS (
  SELECT
    trip_distance,
    fare_amount,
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
  borough,
  COUNT(*) AS deliveries,
  ROUND(SUM(trip_distance), 0) AS total_distance,
  ROUND(AVG(minutes), 1) AS avg_minutes,
  ROUND(AVG(CASE WHEN minutes >= 1 THEN trip_distance / (minutes / 60.0) END), 1) AS avg_speed_mph,
  ROUND(SUM(fare_amount), 0) AS total_cost
FROM base
WHERE pickup_hour BETWEEN :hour_start AND :hour_end
GROUP BY borough
ORDER BY deliveries DESC;
