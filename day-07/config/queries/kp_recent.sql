-- Imported observed planetary Kp, last 30 days before the latest imported observation.
-- Deduplicated per observation time, keeping the most recent import batch.
WITH latest AS (
  SELECT max(observed_at) AS max_obs
  FROM main.aogc_day_07.planetary_kp
  WHERE kp IS NOT NULL
)
SELECT
  unix_millis(k.observed_at) AS observed_ms,
  CAST(k.kp AS DOUBLE) AS kp,
  k.station_count,
  unix_millis(k.ingested_at) AS ingested_ms
FROM main.aogc_day_07.planetary_kp k
CROSS JOIN latest l
WHERE k.kp IS NOT NULL
  AND k.observed_at > l.max_obs - INTERVAL 30 DAYS
QUALIFY ROW_NUMBER() OVER (PARTITION BY k.observed_at ORDER BY k.ingested_at DESC) = 1
ORDER BY k.observed_at
