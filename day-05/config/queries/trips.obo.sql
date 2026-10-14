-- Santa's NYC deliveries, interpreted from the samples.nyctaxi.trips dataset.
-- Each taxi trip is one delivery: pickup time, travel duration (seconds),
-- origin / destination ZIP (mapped to coordinates on the client) and distance.
-- Runs on behalf of the signed-in user (OBO).
SELECT
  CAST(unix_timestamp(tpep_pickup_datetime) AS BIGINT) AS t,
  CAST(GREATEST(unix_timestamp(tpep_dropoff_datetime) - unix_timestamp(tpep_pickup_datetime), 0) AS INT) AS dur,
  CAST(pickup_zip AS STRING) AS pz,
  CAST(dropoff_zip AS STRING) AS dz,
  CAST(ROUND(trip_distance, 2) AS DOUBLE) AS dist
FROM samples.nyctaxi.trips
WHERE tpep_pickup_datetime IS NOT NULL
  AND tpep_dropoff_datetime IS NOT NULL
ORDER BY t;
