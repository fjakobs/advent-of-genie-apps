-- Imported NOAA SWPC scale observations (G, S, R), one row per scale and observation.
-- Times are returned as epoch milliseconds so they stay UTC regardless of session time zone.
SELECT
  unix_millis(observed_at) AS observed_ms,
  observation_type,
  scale_type,
  scale_name,
  level,
  severity,
  source_period_key,
  source_url,
  unix_millis(ingested_at) AS ingested_ms
FROM main.aogc_day_07.space_weather_scales
WHERE observed_at IS NOT NULL
ORDER BY observed_at DESC, scale_type
LIMIT 300
