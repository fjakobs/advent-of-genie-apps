-- @param borough STRING
-- @param hour_start INT
-- @param hour_end INT
-- @param metric STRING
-- Christmas Chaos — flag the most extreme deliveries by a chosen metric:
--   'time'     slowest to complete (longest minutes)
--   'cost'     most expensive deliveries
--   'distance' longest sleigh hauls
--   'crawl'    lowest sleigh speed (traffic-bound crawls, >= 1 mile)
WITH base AS (
  SELECT
    tpep_pickup_datetime AS departed_at,
    trip_distance,
    fare_amount,
    pickup_zip,
    dropoff_zip,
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
scored AS (
  SELECT
    pickup_zip,
    dropoff_zip,
    borough,
    ROUND(minutes, 1) AS minutes,
    trip_distance,
    fare_amount,
    ROUND(CASE WHEN minutes >= 1 THEN trip_distance / (minutes / 60.0) END, 1) AS speed_mph
  FROM base
  WHERE pickup_hour BETWEEN :hour_start AND :hour_end
    AND (:borough = 'All' OR borough = :borough)
    AND (:metric <> 'crawl' OR (trip_distance >= 1 AND minutes >= 1))
)
SELECT
  pickup_zip,
  dropoff_zip,
  borough,
  minutes,
  trip_distance,
  fare_amount,
  speed_mph
FROM scored
ORDER BY
  CASE :metric
    WHEN 'time' THEN minutes
    WHEN 'cost' THEN fare_amount
    WHEN 'distance' THEN trip_distance
    WHEN 'crawl' THEN -speed_mph
  END DESC NULLS LAST
LIMIT 12;
