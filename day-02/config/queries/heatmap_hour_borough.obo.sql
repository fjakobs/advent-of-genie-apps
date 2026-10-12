-- @param hour_start INT
-- @param hour_end INT
-- Heatmap: deliveries by hour (x) and departure borough (y).
WITH base AS (
  SELECT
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
)
SELECT
  lpad(CAST(pickup_hour AS STRING), 2, '0') || ':00' AS hour_label,
  borough,
  COUNT(*) AS deliveries
FROM base
WHERE pickup_hour BETWEEN :hour_start AND :hour_end
  AND borough <> 'Other'
GROUP BY pickup_hour, borough
ORDER BY pickup_hour, borough;
