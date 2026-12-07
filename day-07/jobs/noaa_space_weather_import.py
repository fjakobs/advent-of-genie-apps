# Databricks notebook source
# MAGIC %md
# MAGIC # Santa Aurora Observatory NOAA Import
# MAGIC
# MAGIC One-time import of observed NOAA SWPC scales and planetary Kp into two Delta tables. Retains observation history and supports duplicate-safe manual reruns; no schedules or pipelines.

# COMMAND ----------

# DBTITLE 1,Target catalog and schema
# Set by the bundle's import_space_weather job (catalog / schema job parameters).
dbutils.widgets.text('catalog', 'main')
dbutils.widgets.text('schema', 'aogc_day_07')
CATALOG = dbutils.widgets.get('catalog')
SCHEMA = dbutils.widgets.get('schema')
TARGET = f'{CATALOG}.{SCHEMA}'
print('Importing into', TARGET)

# COMMAND ----------

# DBTITLE 1,Fetch and inspect actual NOAA responses
import json
from urllib.request import Request, urlopen
from datetime import datetime, timezone

SCALES_URL = 'https://services.swpc.noaa.gov/products/noaa-scales.json'
KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json'
def fetch_json(url):
    with urlopen(Request(url, headers={'User-Agent': 'SantaAuroraObservatory/1.0'}), timeout=60) as response:
        return json.load(response)

scales_json = fetch_json(SCALES_URL)
kp_json = fetch_json(KP_URL)
fetched_at = datetime.now(timezone.utc)
print('Fetched UTC:', fetched_at.isoformat())
print('Spark:', spark.version)
print('Scales complete response:')
print(json.dumps(scales_json, indent=2))
print('Kp format:', type(kp_json).__name__, 'of', type(kp_json[0]).__name__)
print('Kp fields:', sorted(kp_json[0]))
print('Kp rows (no header to skip):', len(kp_json))
print('Kp first 5:', json.dumps(kp_json[:5]))
print('Kp last 5:', json.dumps(kp_json[-5:]))
print('Kp row widths:', sorted(set(len(row) for row in kp_json)))
print('Existing targets:')
display(spark.sql(f"SELECT table_name, table_type FROM {CATALOG}.information_schema.tables WHERE table_schema = '{SCHEMA}' AND table_name IN ('space_weather_scales', 'planetary_kp')"))

# COMMAND ----------

# DBTITLE 1,Source interpretation and import contract
# MAGIC %md
# MAGIC ## Source interpretation
# MAGIC
# MAGIC * Scales key `0` is `current`; key `-1` is `observed_24h_max`. Each has G/S/R levels and text. Import both. Keys `1`, `2`, `3` are forecasts, even when their timestamp equals the current observation: exclude them by product semantics, not timestamp alone. Forecast probability fields are not observations.
# MAGIC * `observed_at` retains NOAA's combined `DateStamp`/`TimeStamp`, interpreted as UTC. For `observed_24h_max` it is a **source reference timestamp for the maximum summary**, not the instant that the maximum occurred. Do not plot that summary as an instantaneous measurement or infer a precise peak time.
# MAGIC * Mapping cross-checks: [NOAA scales display](https://www.spaceweather.gov/noaa-scales-explanation), [NOAA client](https://github.com/cyanheads/noaa-spaceweather-mcp-server), [independent NOAA client](https://github.com/mark-brannan/signalk-noaa-space-weather). Inspected response also distinguishes observed levels from forecast probability fields.
# MAGIC * Kp response is a list of dictionaries, with **no header to remove**. Preserve every record from this observed (not forecast) endpoint, including null measurements. `observed_at` preserves `time_tag`; Kp values are planetary indices with approximately 3-hour cadence, not instantaneous field measurements.
# MAGIC * `a_running` is retained unchanged as NOAA's ancillary running a-index field; do not assume a particular averaging window. `station_count` is NOAA's reported contributing-station count.
# MAGIC * Null/blank numeric values become SQL NULL; zero stays zero. Malformed nonempty values and unexpected schemas fail visibly rather than silently dropping data. Raw per-record JSON is preserved.
# MAGIC * Manual reruns merge on observation keys without deleting history. Corrected values replace the same observation; unchanged rows keep their original ingestion timestamp. Each independent table is committed separately and is safe to retry if the other import fails.
# MAGIC * These endpoints expose a **limited rolling window**, not the complete NOAA archive. The initial-import cells import everything available from these two URLs at fetch time. The optional historical-backfill cells below also import archived observed SWPC planetary K reports.

# COMMAND ----------

# DBTITLE 1,Parse typed observed records
import math
from pyspark.sql import functions as F
from delta.tables import DeltaTable

spark.conf.set('spark.sql.session.timeZone', 'UTC')

def clean(value):
    if value is None:
        return None
    if isinstance(value, str):
        value = value.strip()
        if value == '':
            return None
    return value

def number(value, integer=False):
    value = clean(value)
    if isinstance(value, str) and value.lower() in ('null', 'none', 'nan', 'n/a'):
        value = None
    if value is None:
        return None
    n = float(value)
    assert math.isfinite(n), f'Nonfinite numeric value: {value}'
    if integer:
        assert n.is_integer(), f'Not an integer: {value}'
        return int(n)
    return n

def utc(value):
    value = clean(value)
    assert value is not None, 'Missing observation timestamp'
    dt = datetime.fromisoformat(value.replace('Z', '+00:00'))
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)

# Small known-answer checks, including missing values versus meaningful zeros.
assert number('0', True) == 0 and number(0.0) == 0.0
assert number('') is None and number(None, True) is None
assert clean('none') == 'none' and clean('  ') is None
assert number('nan') is None
assert utc('2026-01-01T00:00:00Z') == utc('2026-01-01T00:00:00')

OBSERVED_PERIODS = {'0': 'current', '-1': 'observed_24h_max'}
SCALE_NAMES = {'G': 'Geomagnetic storm', 'S': 'Solar radiation storm', 'R': 'Radio blackout'}
assert set(scales_json) == {'-1', '0', '1', '2', '3'}, 'NOAA scale periods changed; inspect before importing'
scale_rows = []
for period_key, observation_type in OBSERVED_PERIODS.items():
    record = scales_json[period_key]
    ts = utc(record['DateStamp'] + 'T' + record['TimeStamp'])
    assert ts <= fetched_at, 'Observed scale has a future timestamp'
    assert set(record) == {'DateStamp', 'TimeStamp', 'G', 'S', 'R'}
    for scale_type, scale_name in SCALE_NAMES.items():
        category = record[scale_type]
        assert set(category) <= {'Scale', 'Text', 'MinorProb', 'MajorProb', 'Prob'}
        assert all(clean(category.get(k)) is None for k in ('MinorProb', 'MajorProb', 'Prob')), 'Forecast probabilities in observed block'
        level = number(category.get('Scale'), True)
        assert level is None or 0 <= level <= 5
        scale_rows.append((ts, observation_type, scale_type, scale_name, level,
                           clean(category.get('Text')), period_key, SCALES_URL, fetched_at,
                           json.dumps(record, sort_keys=True)))

assert isinstance(kp_json, list) and kp_json and all(isinstance(r, dict) for r in kp_json)
kp_rows = []
for record in kp_json:
    assert set(record) == {'time_tag', 'Kp', 'a_running', 'station_count'}, 'Kp fields changed; inspect response'
    ts = utc(record['time_tag'])
    assert ts <= fetched_at, 'Observed Kp endpoint contains a future timestamp'
    kp = number(record.get('Kp'))
    a_running = number(record.get('a_running'), True)
    station_count = number(record.get('station_count'), True)
    assert kp is None or 0 <= kp <= 9
    assert a_running is None or a_running >= 0
    assert station_count is None or station_count >= 0
    kp_rows.append((ts, kp, a_running, station_count, KP_URL, fetched_at,
                    json.dumps(record, sort_keys=True)))

scales_df = spark.createDataFrame(scale_rows, schema='observed_at TIMESTAMP, observation_type STRING, scale_type STRING, scale_name STRING, level INT, severity STRING, source_period_key STRING, source_url STRING, ingested_at TIMESTAMP, source_record_json STRING')
kp_df = spark.createDataFrame(kp_rows, schema='observed_at TIMESTAMP, kp DOUBLE, a_running INT, station_count INT, source_url STRING, ingested_at TIMESTAMP, source_record_json STRING')
batches = {
    f'{TARGET}.space_weather_scales': (scales_df, ['observed_at', 'observation_type', 'scale_type']),
    f'{TARGET}.planetary_kp': (kp_df, ['observed_at'])
}
for table, (batch, keys) in batches.items():
    assert batch.count() > 0
    assert batch.groupBy(*keys).count().filter(F.col('count') > 1).count() == 0, f'Duplicate source keys: {table}'
    print(table, 'source rows:', batch.count())
    batch.printSchema()
    display(batch.orderBy('observed_at').limit(5))
print('Excluded forecast blocks:', ['1', '2', '3'], '(9 G/S/R forecast entries)')
print('Observed rows excluded: 0; parsed scale rows:', len(scale_rows), '; parsed Kp rows:', len(kp_rows))

# COMMAND ----------

# DBTITLE 1,Upsert two Delta tables without deleting history
# Inspect existing targets before any write; refuse incompatible schemas or duplicates.
# No overwrite, deletion, staging tables, jobs, or pipelines.
before_counts = {}
for table, (batch, keys) in batches.items():
    if spark.catalog.tableExists(table):
        existing = spark.table(table)
        print('Existing target:', table)
        existing.printSchema()
        display(existing.orderBy(F.col('observed_at').desc()).limit(5))
        assert existing.schema.simpleString() == batch.schema.simpleString(), f'Incompatible target schema: {table}'
        DeltaTable.forName(spark, table)  # Refuse non-Delta targets.
        assert existing.groupBy(*keys).count().filter(F.col('count') > 1).count() == 0
        assert existing.filter(F.col('observed_at').isNull()).count() == 0
        before_counts[table] = existing.count()
    else:
        before_counts[table] = 0

for table, (batch, keys) in batches.items():
    # Only create a missing empty Delta target; never replace an existing table.
    batch.limit(0).write.format('delta').mode('ignore').saveAsTable(table)

def merge_batch(table, batch, keys):
    key_match = ' AND '.join(f't.`{key}` <=> s.`{key}`' for key in keys)
    data_columns = [c for c in batch.columns if c not in keys + ['ingested_at']]
    changed = ' OR '.join(f'NOT (t.`{c}` <=> s.`{c}`)' for c in data_columns)
    (DeltaTable.forName(spark, table).alias('t')
        .merge(batch.alias('s'), key_match)
        .whenMatchedUpdateAll(condition=changed)
        .whenNotMatchedInsertAll()
        .execute())

for table, (batch, keys) in batches.items():
    merge_batch(table, batch, keys)
    actual_count = spark.table(table).count()
    assert actual_count >= batch.count() and actual_count >= before_counts[table]
    print(table, 'before:', before_counts[table], 'after:', actual_count)


# COMMAND ----------

# DBTITLE 1,Validate persistence and prove duplicate-safe reruns
# Full checks are intentional: these are tiny endpoint snapshots, not sampled validation.
validation_summary = []
for table, (batch, keys) in batches.items():
    target = spark.table(table)
    source_count = batch.count()
    target_count = target.count()
    assert target.groupBy(*keys).count().filter(F.col('count') > 1).count() == 0
    for key in keys:
        assert target.filter(F.col(key).isNull()).count() == 0
    assert target.filter(F.col('observed_at') > F.lit(fetched_at)).count() == 0
    imported = target.join(batch.select(*keys), keys, 'inner').select(*batch.columns)
    # Every expected row exists exactly once and matches in both directions.
    columns = [c for c in batch.columns if c != 'ingested_at']
    assert imported.count() == source_count
    assert batch.select(*columns).exceptAll(imported.select(*columns)).count() == 0
    assert imported.select(*columns).exceptAll(batch.select(*columns)).count() == 0

    # Independent interpretation of stored raw NOAA JSON catches parser mistakes.
    if table.endswith('space_weather_scales'):
        raw = F.from_json(F.col('source_record_json'), 'DateStamp STRING, TimeStamp STRING, G STRUCT<Scale:STRING,Text:STRING>, S STRUCT<Scale:STRING,Text:STRING>, R STRUCT<Scale:STRING,Text:STRING>')
        checked = imported.withColumn('_raw', raw)
        expected_text = F.when(F.col('scale_type') == 'G', F.col('_raw.G.Text')).when(F.col('scale_type') == 'S', F.col('_raw.S.Text')).otherwise(F.col('_raw.R.Text'))
        expected_scale = F.when(F.col('scale_type') == 'G', F.col('_raw.G.Scale')).when(F.col('scale_type') == 'S', F.col('_raw.S.Scale')).otherwise(F.col('_raw.R.Scale'))
        checked = checked.withColumn('_text', expected_text).withColumn('_scale', expected_scale)
        expected_severity = F.when(F.trim(F.col('_text')) == '', F.lit(None)).otherwise(F.trim(F.col('_text')))
        assert checked.filter(~F.col('severity').eqNullSafe(expected_severity)).count() == 0
        assert checked.filter(~F.col('level').eqNullSafe(F.expr('try_cast(_scale AS INT)'))).count() == 0
        expected_ts = F.to_timestamp(F.concat_ws('T', F.col('_raw.DateStamp'), F.col('_raw.TimeStamp')))
        assert checked.filter(~F.col('observed_at').eqNullSafe(expected_ts)).count() == 0
        assert target.filter(~F.col('source_period_key').isin('0', '-1')).count() == 0
        assert target.filter(~F.col('observation_type').isin('current', 'observed_24h_max')).count() == 0
        assert target.filter(~F.col('scale_type').isin('G', 'S', 'R')).count() == 0
        assert target.filter(F.col('level').isNotNull() & ~F.col('level').between(0, 5)).count() == 0
        display(target.groupBy('observation_type', 'observed_at').agg(F.count('*').alias('rows'), F.collect_set('scale_type').alias('scales')).orderBy('observed_at'))
    else:
        raw = F.from_json(F.col('source_record_json'), 'time_tag STRING, Kp DOUBLE, a_running INT, station_count INT')
        checked = imported.withColumn('_raw', raw)
        for field, source_field in [('kp', 'Kp'), ('a_running', 'a_running'), ('station_count', 'station_count')]:
            assert checked.filter(~F.col(field).eqNullSafe(F.col('_raw.' + source_field))).count() == 0
        assert checked.filter(~F.col('observed_at').eqNullSafe(F.to_timestamp(F.col('_raw.time_tag')))).count() == 0
        assert source_count == len(kp_json), 'Lost a Kp record (including first record)'
        assert target.filter(F.col('kp').isNotNull() & ~F.col('kp').between(0, 9)).count() == 0
        from pyspark.sql.window import Window
        gaps = imported.select('observed_at').withColumn('hours_since_previous', (F.unix_timestamp('observed_at') - F.unix_timestamp(F.lag('observed_at').over(Window.orderBy('observed_at')))) / 3600)
        display(gaps.groupBy('hours_since_previous').count().orderBy('hours_since_previous'))

    # A version-pinned Delta snapshot is stable; a plain DataFrame reread is not.
    version = DeltaTable.forName(spark, table).history(1).select('version').first()['version']
    snapshot = spark.read.option('versionAsOf', version).table(table)
    snapshot_count = snapshot.count()
    merge_batch(table, batch, keys)  # SAME in-memory fetched batch; no HTTP call.
    after = spark.table(table)
    assert after.count() == snapshot_count
    assert snapshot.exceptAll(after).count() == 0 and after.exceptAll(snapshot).count() == 0
    print(table, 'source reconciliation PASSED;', 'same-batch rerun:', snapshot_count, '->', after.count(), '; all values unchanged')
    display(after.agg(F.count('*').alias('rows'), F.min('observed_at').alias('first_observed_utc'), F.max('observed_at').alias('last_observed_utc')))
    display(after.agg(*[F.count(F.when(F.col(c).isNull(), 1)).alias(c + '_nulls') for c in after.columns]))
    display(after.orderBy(F.col('observed_at').desc()).limit(5))
    validation_summary.append((table, source_count, after.count(), 'PASS'))
print('Validation summary:', validation_summary)
assert spark.conf.get('spark.sql.session.timeZone') == 'UTC'
print('UTC session verified. All source observations accounted for; no forecast rows imported.')

# COMMAND ----------

# DBTITLE 1,Genie App Builder data contract and SQL
# MAGIC %md
# MAGIC ## Genie App Builder handoff
# MAGIC
# MAGIC Use the two managed Delta tables below for Santa's interactive 3D Earth. All timestamps are UTC instants (`TIMESTAMP`); configure the application's SQL session and labels for UTC. This is a static import, not a live feed. Display observation timestamps and data age; never treat missing or stale data as safe.
# MAGIC
# MAGIC ### <catalog>.<schema>.space_weather_scales
# MAGIC
# MAGIC Grain/key: `(observed_at, observation_type, scale_type)`.
# MAGIC
# MAGIC | Column | Type | Meaning |
# MAGIC | --- | --- | --- |
# MAGIC | observed_at | TIMESTAMP | NOAA date/time reference; maximum-summary reference is not the peak event time |
# MAGIC | observation_type | STRING | `current` or `observed_24h_max`; never mix these into a single instantaneous time series |
# MAGIC | scale_type | STRING | `G` geomagnetic storm, `S` solar radiation storm, `R` radio blackout |
# MAGIC | scale_name | STRING | Human-readable name of that scale |
# MAGIC | level | INT | NOAA severity level 0–5; zero means no storm/blackout on the scale, NULL means unavailable |
# MAGIC | severity | STRING | NOAA's severity description, preserved including meaningful `none` |
# MAGIC | source_period_key | STRING | Original observed key `0` or `-1` |
# MAGIC | source_url | STRING | NOAA JSON endpoint |
# MAGIC | ingested_at | TIMESTAMP | UTC fetch time of the last changed version of this observation |
# MAGIC | source_record_json | STRING | Original observed block, including date/time and G/S/R fields |
# MAGIC
# MAGIC ### <catalog>.<schema>.planetary_kp
# MAGIC
# MAGIC Grain/key: `observed_at`.
# MAGIC
# MAGIC | Column | Type | Meaning |
# MAGIC | --- | --- | --- |
# MAGIC | observed_at | TIMESTAMP | UTC: original JSON `time_tag`, or start of the archive's 3-hour bin (00, 03, …, 21 UTC) |
# MAGIC | kp | DOUBLE | Observed estimated planetary K/Kp, 0–9; preserve source precision (older files report integers, newer files fractions); NULL means unavailable |
# MAGIC | a_running | INT | JSON ancillary running a-index, unchanged; NULL for historical text (daily A is a different quantity) |
# MAGIC | station_count | INT | JSON contributing-station count; NULL when not supplied by historical text |
# MAGIC | source_url | STRING | NOAA JSON endpoint or historical DGD text file |
# MAGIC | ingested_at | TIMESTAMP | UTC fetch time of the last changed version of this observation |
# MAGIC | source_record_json | STRING | Original JSON Kp record, or DGD provenance with original text line, bin index, reported token and report header |
# MAGIC
# MAGIC ### Verified initial import
# MAGIC
# MAGIC Fetched 2026-12-04 16:12:40 UTC. Scales: **6 rows**, three current readings at **2026-12-04 16:09:00 UTC** and three observed-24-hour-maximum summaries with source reference **2026-12-03 16:09:00 UTC**. Kp: **61 rows**, **2026-11-27 00:00:00 through 2026-12-04 12:00:00 UTC**, with 60 consecutive 3-hour intervals. All 67 observed rows reconciled with source values; no observed rows dropped. Three forecast blocks (nine category entries) excluded. No null table fields in this initial batch; null support remains enabled. Same-batch repeat preserved counts **6 → 6** and **61 → 61** and every stored value, including ingestion timestamps. Later manual runs can add newly available observations and extend these periods.
# MAGIC
# MAGIC ### Example SQL: latest observed G/S/R cards
# MAGIC
# MAGIC ```sql
# MAGIC SELECT observed_at, scale_type, scale_name, level, severity
# MAGIC FROM <catalog>.<schema>.space_weather_scales
# MAGIC WHERE observation_type = 'current'
# MAGIC QUALIFY ROW_NUMBER() OVER (
# MAGIC   PARTITION BY scale_type ORDER BY observed_at DESC
# MAGIC ) = 1
# MAGIC ORDER BY scale_type;
# MAGIC ```
# MAGIC
# MAGIC ### Example SQL: complete imported Kp time series
# MAGIC
# MAGIC ```sql
# MAGIC SELECT observed_at, kp, a_running, station_count
# MAGIC FROM <catalog>.<schema>.planetary_kp
# MAGIC ORDER BY observed_at;
# MAGIC ```
# MAGIC
# MAGIC ### Interpretation limits
# MAGIC
# MAGIC These are global space-weather indicators, not latitude/longitude measurements or an auroral oval. They can supply global Earth styling and contextual G/S/R cards but do not establish location-specific aurora visibility or real aviation safety. No NOAA-certified Santa flight decision is provided. If the app adds a fictional risk score, label thresholds as illustrative, retain NULL as unknown, show data age, and never conflate the current readings with 24-hour maxima. Do not join current scales to historical Kp by exact timestamp: their sampling times differ.
# MAGIC
# MAGIC To rerun manually, run all Python cells in order. Initial cells fetch the rolling JSON products; their validation cell reuses that batch to check idempotency. Optional historical cells then fetch NOAA/NCEI reports, insert only absent timestamps, and independently validate the backfill and its same-batch rerun. Existing observations always take precedence over the archive. The historical result and caveats are documented at the end of this notebook. No scheduled jobs, pipelines, or auxiliary infrastructure are created.

# COMMAND ----------

# DBTITLE 1,Execute and verify App Builder SQL examples
latest_scales_sql = f"""
SELECT observed_at, scale_type, scale_name, level, severity
FROM {TARGET}.space_weather_scales
WHERE observation_type = 'current'
QUALIFY ROW_NUMBER() OVER (
  PARTITION BY scale_type ORDER BY observed_at DESC
) = 1
ORDER BY scale_type
"""
kp_series_sql = f"""
SELECT observed_at, kp, a_running, station_count
FROM {TARGET}.planetary_kp
ORDER BY observed_at
"""
latest_scales = spark.sql(latest_scales_sql)
kp_series = spark.sql(kp_series_sql)
assert latest_scales.count() == 3
assert kp_series.count() == spark.table(f'{TARGET}.planetary_kp').count()
display(latest_scales)
display(kp_series.limit(5))
print('Example SQL verified: 3 latest scale cards;', kp_series.count(), 'Kp time-series records (display limited to 5).')
print('Both targets resolve as Delta:')
for table in batches:
    detail = DeltaTable.forName(spark, table).detail().select('format', 'numFiles')
    assert detail.first()['format'] == 'delta'
    display(detail)
print('One-time import complete; no schedules or pipelines were created.')

# COMMAND ----------

# DBTITLE 1,Fetch and inspect NOAA historical geomagnetic reports
# Optional one-time historical backfill. Run after the original import cells.
import re
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin
from datetime import timedelta

DGD_ARCHIVE = 'https://www.ngdc.noaa.gov/stp/space-weather/swpc-products/annual_reports/daily_solar_indices_summaries/daily_geomagnetic_data/'
DGD_RECENT = 'https://services.swpc.noaa.gov/text/daily-geomagnetic-indices.txt'

def fetch_text(url):
    with urlopen(Request(url, headers={'User-Agent': 'SantaAuroraObservatory/1.0'}), timeout=45) as response:
        return response.read().decode('utf-8-sig')

archive_listing = fetch_text(DGD_ARCHIVE)
archive_names = sorted(set(re.findall(r'href="([0-9]{4}(?:Q[1-4])?_DGD\.txt)"', archive_listing)))
assert archive_names, 'No historical reports discovered'
# Prefer complete annual files over overlapping quarterly copies of the same year.
annual_years = {name[:4] for name in archive_names if re.fullmatch(r'[0-9]{4}_DGD\.txt', name)}
selected_names = [name for name in archive_names if 'Q' not in name or name[:4] not in annual_years]
historical_urls = [urljoin(DGD_ARCHIVE, name) for name in selected_names] + [DGD_RECENT]
with ThreadPoolExecutor(max_workers=4) as pool:
    historical_texts = dict(zip(historical_urls, pool.map(fetch_text, historical_urls)))
history_fetched_at = datetime.now(timezone.utc)
print('Fetched', len(historical_texts), 'files at', history_fetched_at.isoformat())
print('Selected archive files:', selected_names)
for name in [selected_names[0], '2000_DGD.txt', '2018_DGD.txt', selected_names[-1]]:
    text = historical_texts[urljoin(DGD_ARCHIVE, name)]
    data_lines = [line for line in text.splitlines() if line and line[0].isdigit()]
    print('\n', name, ':', len(data_lines), 'daily records; header:', text.splitlines()[:3])
    print('First:', data_lines[:2], '\nLast:', data_lines[-1:])
print('All numeric line lengths:', sorted({len(line) for text in historical_texts.values() for line in text.splitlines() if line and line[0].isdigit()}))
print('Distinct planetary tails of missing-value rows (up to 8):')
missing_examples = [line[57:] for text in historical_texts.values() for line in text.splitlines() if line and line[0].isdigit() and ('*' in line[57:] or '-1' in line[57:])]
print(missing_examples[:8])

# COMMAND ----------

# DBTITLE 1,Parse historical planetary K without inventing precision
def parse_dgd_line(line):
    # The planetary block begins at zero-based column 57 in inspected layouts.
    # Earlier blocks are station K, not planetary K: never tokenize the whole line.
    if re.match(r'^\d{4}\s+\d{2}\s+\d{2}', line):
        day = datetime.strptime(line[:10], '%Y %m %d').replace(tzinfo=timezone.utc)
    else:
        day = datetime.strptime(line[:9], '%d %b %y').replace(tzinfo=timezone.utc)
    tail = line[57:].strip()
    daily_a_token, k_text = tail.split(maxsplit=1)
    if re.fullmatch(r'[0-9*](?:-[0-9*]){7}', k_text):
        tokens = k_text.split('-')  # Legacy dash-delimited positive digits.
    else:
        assert re.fullmatch(r'(?:\s*(?:-?\d+(?:\.\d+)?|\*)){8}\s*', k_text), repr(line)
        tokens = re.findall(r'-?\d+(?:\.\d+)?|\*', k_text)
    assert len(tokens) == 8, repr(line)
    values = [None if token == '*' or float(token) == -1 else float(token) for token in tokens]
    assert all(v is None or 0 <= v <= 9 for v in values), repr(line)
    daily_a = None if daily_a_token in ('*', '-1') else int(daily_a_token)
    return day, values, daily_a, tokens

# Known-answer checks against independently inspected source rows.
legacy_line = next(l for l in historical_texts[DGD_ARCHIVE + '1994_DGD.txt'].splitlines() if l.startswith('01 Jan 94'))
assert parse_dgd_line(legacy_line)[1] == [3., 3., 4., 5., 4., 3., 2., 2.]
modern_line = next(l for l in historical_texts[DGD_ARCHIVE + '2024Q1_DGD.txt'].splitlines() if l.startswith('2024 01 01'))
assert parse_dgd_line(modern_line)[1] == [0.33, 1., 1., 1.67, 2., 2.67, 3., 4.]
missing_line = '2026 12 04' + ' ' * 47 + '    6   0.00 -1.00 -1.00 -1.00 -1.00 -1.00 -1.00 -1.00'
assert parse_dgd_line(missing_line)[1] == [0., None, None, None, None, None, None, None]

history_by_time = {}
history_file_stats = []
source_duplicate_slots = 0
source_value_conflicts = 0
excluded_unfinished_bins = 0
for url, text in historical_texts.items():
    assert 'Estimated' in text and 'Planetary' in text, 'Not an observed DGD product'
    issued_line = next(l for l in text.splitlines() if l.startswith((':Issued:', ':Created:')))
    issued_text = issued_line.split(':', 2)[2].strip().replace(' UTC ', ' UT ')
    # 1997 uses Created; 2012 uses UTC; 2016 gives only an issuance date.
    issue_format = '%H%M UT %d %b %Y' if ' UT ' in issued_text else '%b %d %Y'
    issued_at = datetime.strptime(issued_text, issue_format).replace(tzinfo=timezone.utc)
    issue_precision = 'minute' if ' UT ' in issued_text else 'date'
    seen_days = set()
    file_slots = 0
    for line in text.splitlines():
        if not line or not line[0].isdigit():
            continue
        day, values, daily_a, tokens = parse_dgd_line(line)
        assert day not in seen_days, f'Duplicate date in {url}: {day}'
        seen_days.add(day)
        for bin_index, kp in enumerate(values):
            observed_at = day + timedelta(hours=3 * bin_index)
            # Annual archive headers can retain stale issue dates (verified in 2011/2017).
            # Use the explicit observed date and completed UTC bin, not the header, as cutoff.
            if observed_at + timedelta(hours=3) > history_fetched_at:
                excluded_unfinished_bins += 1
                continue
            raw = json.dumps({'product': 'SWPC DGD estimated planetary K', 'time_tag': observed_at.isoformat(),
                              'Kp': kp, 'bin_index': bin_index, 'bin_start_utc': observed_at.isoformat(),
                              'planetary_daily_a': daily_a, 'reported_kp_token': tokens[bin_index],
                              'report_timestamp_lower_bound_utc': issued_at.isoformat(),
                              'report_timestamp_precision': issue_precision, 'report_timestamp_header': issued_line, 'raw_line': line}, sort_keys=True)
            row = (observed_at, kp, None, None, url, history_fetched_at, raw)
            previous = history_by_time.get(observed_at)
            if previous is not None:
                source_duplicate_slots += 1
                source_value_conflicts += int(previous[1] is not None and kp is not None and previous[1] != kp)
            # Recent daily report wins overlapping archives, but never replace known with missing.
            if previous is None or kp is not None:
                history_by_time[observed_at] = row
            file_slots += 1
    assert seen_days, f'No observed dates parsed: {url}'
    history_file_stats.append((url, len(seen_days), file_slots))

historical_kp_df = spark.createDataFrame(list(history_by_time.values()), schema=kp_df.schema)
assert historical_kp_df.count() == len(history_by_time) > 61
assert historical_kp_df.select('observed_at').distinct().count() == historical_kp_df.count()
calendar_first = min(history_by_time)
calendar_last = max(history_by_time)
calendar_expected_slots = int((calendar_last - calendar_first).total_seconds() / 10800) + 1
assert len(history_by_time) == calendar_expected_slots, 'Missing 3-hour source slots inside imported coverage'
print('Calendar cross-check:', calendar_expected_slots, 'consecutive 3-hour slots, including explicit source-missing values')
print('Files/days/slots parsed:', len(history_file_stats), sum(r[1] for r in history_file_stats), sum(r[2] for r in history_file_stats))
print('Source overlap slots:', source_duplicate_slots, '; differing known K values:', source_value_conflicts)
print('Excluded unfinished/future bins:', excluded_unfinished_bins)
display(historical_kp_df.agg(F.count('*').alias('unique_slots'), F.count('kp').alias('known_kp'), F.count(F.when(F.col('kp').isNull(), 1)).alias('missing_kp'), F.min('observed_at').alias('first_utc'), F.max('observed_at').alias('last_utc')))
display(historical_kp_df.orderBy('observed_at').limit(5))
# Cross-check actual source overlap to verify zero timestamp shift.
overlap_check = historical_kp_df.alias('h').join(spark.table(f'{TARGET}.planetary_kp').alias('t'), 'observed_at')
display(overlap_check.agg(F.count('*').alias('overlap_slots'), F.count(F.when(F.col('h.kp').eqNullSafe(F.col('t.kp')), 1)).alias('equal_kp'), F.count(F.when(~F.col('h.kp').eqNullSafe(F.col('t.kp')), 1)).alias('differing_kp')))


# COMMAND ----------

# DBTITLE 1,Backfill history and verify preservation and reruns
# Independent Spark interpretation of ORIGINAL text (not Python's parsed Kp token).
def check_dgd_raw(frame):
    raw = F.from_json('source_record_json', 'raw_line STRING, bin_index INT, time_tag STRING')
    check = frame.withColumn('_r', raw).filter(F.col('_r.raw_line').isNotNull())
    is_modern = F.substring(F.col('_r.raw_line'), 5, 1) == F.lit(' ')
    k_text = F.regexp_replace(F.trim(F.substring(F.col('_r.raw_line'), 58, 1000)), r'^\S+\s+', '')
    tokens = F.when(is_modern, F.split(F.trim(F.regexp_replace(k_text, '-', ' -')), r'\s+')).otherwise(F.split(k_text, '-'))
    check = check.withColumn('_tokens', tokens).withColumn('_token', F.element_at(F.col('_tokens'), F.col('_r.bin_index') + F.lit(1)))
    expected_kp = F.when(F.col('_token').isin('*', '-1', '-1.00'), F.lit(None).cast('double')).otherwise(F.col('_token').cast('double'))
    expected_day = F.when(is_modern, F.date_format('observed_at', 'yyyy MM dd')).otherwise(F.date_format('observed_at', 'dd MMM yy'))
    raw_day = F.when(is_modern, F.substring(F.col('_r.raw_line'), 1, 10)).otherwise(F.substring(F.col('_r.raw_line'), 1, 9))
    bad = (~F.col('kp').eqNullSafe(expected_kp) | (F.size('_tokens') != 8)
           | ~expected_day.eqNullSafe(raw_day)
           | (F.hour('observed_at') != F.col('_r.bin_index') * 3)
           | (F.minute('observed_at') != 0) | (F.second('observed_at') != 0)
           | ~F.col('observed_at').eqNullSafe(F.to_timestamp('_r.time_tag')))
    assert check.filter(bad).count() == 0, 'Stored Kp/date/bin differs from raw NOAA text'
    return check.count()

assert check_dgd_raw(historical_kp_df) == len(history_by_time)
TARGET_KP = f'{TARGET}.planetary_kp'
TARGET_SCALES = f'{TARGET}.space_weather_scales'
assert spark.table(TARGET_KP).schema.simpleString() == historical_kp_df.schema.simpleString()
# Version-pinned snapshots remain stable through writes; plain DataFrames do not.
history_before_version = DeltaTable.forName(spark, TARGET_KP).history(1).select('version').first()['version']
history_before = spark.read.option('versionAsOf', history_before_version).table(TARGET_KP)
scales_before_version = DeltaTable.forName(spark, TARGET_SCALES).history(1).select('version').first()['version']
scales_before = spark.read.option('versionAsOf', scales_before_version).table(TARGET_SCALES)
assert history_before.select('observed_at').distinct().count() == history_before.count()
assert history_before.filter(F.col('observed_at').isNull()).count() == 0
new_history = historical_kp_df.join(history_before.select('observed_at'), 'observed_at', 'left_anti').select(*historical_kp_df.columns)
planned_new_rows = new_history.count()
history_before_count = history_before.count()

def backfill_kp_once():
    # Insert ONLY: archive cannot replace richer current-feed rows or rewrite their timestamps.
    (DeltaTable.forName(spark, TARGET_KP).alias('t')
     .merge(historical_kp_df.alias('s'), 't.observed_at = s.observed_at')
     .whenNotMatchedInsertAll().execute())

backfill_kp_once()
history_after = spark.table(TARGET_KP)
assert history_after.count() == history_before_count + planned_new_rows
assert history_after.select('observed_at').distinct().count() == history_after.count()
assert historical_kp_df.select('observed_at').join(history_after.select('observed_at'), 'observed_at', 'left_anti').count() == 0
actual_new = history_after.join(history_before.select('observed_at'), 'observed_at', 'left_anti').select(*historical_kp_df.columns)
assert actual_new.count() == planned_new_rows
assert new_history.exceptAll(actual_new).count() == 0 and actual_new.exceptAll(new_history).count() == 0
preserved = history_after.join(history_before.select('observed_at'), 'observed_at', 'inner').select(*history_before.columns)
assert preserved.count() == history_before_count
assert history_before.exceptAll(preserved).count() == 0 and preserved.exceptAll(history_before).count() == 0
assert check_dgd_raw(actual_new) == planned_new_rows
assert actual_new.filter(F.col('a_running').isNotNull() | F.col('station_count').isNotNull()).count() == 0
assert history_after.filter(F.col('kp').isNotNull() & ~F.col('kp').between(0, 9)).count() == 0
assert history_after.filter(F.col('observed_at') > F.lit(history_fetched_at)).count() == 0

# Reapply the SAME fetched historical batch and prove every value stays identical.
history_rerun_version = DeltaTable.forName(spark, TARGET_KP).history(1).select('version').first()['version']
history_rerun_snapshot = spark.read.option('versionAsOf', history_rerun_version).table(TARGET_KP)
backfill_kp_once()
history_final = spark.table(TARGET_KP)
assert history_final.count() == history_rerun_snapshot.count()
assert history_rerun_snapshot.exceptAll(history_final).count() == 0 and history_final.exceptAll(history_rerun_snapshot).count() == 0
scales_final = spark.table(TARGET_SCALES)
assert scales_final.count() == scales_before.count()
assert scales_before.exceptAll(scales_final).count() == 0 and scales_final.exceptAll(scales_before).count() == 0
print('Historical backfill:', history_before_count, '+', planned_new_rows, '=', history_final.count(), 'rows')
print('Existing Kp rows unchanged:', preserved.count(), '; scales unchanged:', scales_final.count())
print('Raw source reconciliation, unique keys, domains, UTC, same-batch rerun: PASS')
display(history_final.agg(F.count('*').alias('rows'), F.count('kp').alias('known_kp'), F.count(F.when(F.col('kp').isNull(), 1)).alias('missing_kp'), F.min('observed_at').alias('first_utc'), F.max('observed_at').alias('last_utc')))
display(history_final.groupBy(F.year('observed_at').alias('year')).agg(F.count('*').alias('slots'), F.count('kp').alias('known_kp'), F.count('a_running').alias('with_running_a'), F.count('station_count').alias('with_station_count')).orderBy('year'))
display(history_final.filter(F.col('kp').isNull()).select('observed_at', 'source_url').orderBy('observed_at'))
print('No jobs, pipelines, refresh schedules, staging tables, or other infrastructure created.')

# COMMAND ----------

# DBTITLE 1,Historical backfill results and App Builder caveats
# MAGIC %md
# MAGIC ## Historical backfill — verified 2026-12-04
# MAGIC
# MAGIC The optional historical cells fetched **57 NOAA/NCEI SWPC DGD annual/quarterly files plus the rolling 30-day DGD report**, at **2026-12-04 16:26:41 UTC**. Sources: [NOAA/NCEI DGD archive](https://www.ngdc.noaa.gov/stp/space-weather/swpc-products/annual_reports/daily_solar_indices_summaries/daily_geomagnetic_data/) and [SWPC rolling observed DGD](https://services.swpc.noaa.gov/text/daily-geomagnetic-indices.txt).
# MAGIC
# MAGIC * **96,144 rows added** to `<catalog>.<schema>.planetary_kp`, increasing it from **61 to 96,205** rows.
# MAGIC * Coverage: **1994-01-01 00:00:00 through 2026-12-04 12:00:00 UTC**. Every 3-hour slot in this range has a source-backed row; **96,176 have Kp measurements** and **29 contain explicit source-missing Kp values (NULL)**. Missing data is not zero and is not interpolated.
# MAGIC * Archived **estimated planetary K** is imported, not the Fredericksburg/College station K columns and not a forecast. Older files have integer precision; later files include decimal thirds. Keep those source differences visible when comparing long periods; this is not a uniform-precision definitive Kp research series.
# MAGIC * Archive `a_running` and `station_count` are **NULL**, because the reports do not supply those fields. Their daily planetary A is retained inside `source_record_json.planetary_daily_a`, never substituted for running a-index. Preserve these NULLs in the app.
# MAGIC * Each historical row retains its source URL, complete original daily text line, bin index, reported K token and issuance header in `source_record_json`. Historical `observed_at` means the **start** of that reported UTC 3-hour bin. All 61 overlapping current-feed Kp values agreed with the archive, with no time shift.
# MAGIC * **Insert-only historical merge:** all 61 existing Kp rows remain byte-for-value unchanged, including provenance, ancillary fields and ingestion timestamps. Subsequent archive reruns skip existing timestamps rather than applying later archive corrections. The original JSON import still supports corrections from that JSON product.
# MAGIC * Full new-row reconciliation, an independent Spark interpretation of the original raw text, calendar continuity, unique timestamps, numeric-domain checks and a same-batch rerun all passed. The rerun retained **96,205 → 96,205** rows and every stored value. Six unfinished/future source slots were excluded across overlapping files; no forecasts were used.
# MAGIC * Archive metadata can be stale: annual 2011 and 2017 files contain observations after their printed issue dates. Cutoff validation therefore uses explicit observed dates and completed 3-hour bins at fetch time, not those metadata headers. Original headers and their precision are preserved.
# MAGIC * `<catalog>.<schema>.space_weather_scales` remains **6 unchanged rows**. A sampled archived `dayobs` report contained solar-region data rather than compatible historical G/S/R snapshots. No equivalent historical scale feed was verified for import; G/S/R history has **not** been fabricated from Kp.
# MAGIC
# MAGIC The existing App Builder SQL remains valid without a schema change. For an interactive view, filter to the selected UTC interval rather than fetching all 33 calendar years; render NULL Kp as a gap. G/S/R cards still reflect the imported current/24-hour-summary products, not historical scales aligned with the Kp archive. No schedules, jobs, pipelines, staging tables or other infrastructure were created.