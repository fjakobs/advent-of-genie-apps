-- Reindeer delivery telemetry, reframed from the classic NYC taxi sample.
-- Each historical trip is treated as one reindeer gift-delivery run: when it
-- flew (pickup hour), how far the hop was, and the "sleigh fuel" cost (fare).
-- Runs on behalf of the signed-in viewer (.obo.sql).
SELECT
  hour(tpep_pickup_datetime)      AS delivery_hour,
  count(*)                        AS deliveries,
  round(avg(trip_distance), 2)    AS avg_distance,
  round(avg(fare_amount), 2)      AS avg_fare
FROM samples.nyctaxi.trips
GROUP BY 1
ORDER BY 1
