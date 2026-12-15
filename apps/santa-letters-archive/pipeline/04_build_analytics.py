# Databricks notebook source
# DBTITLE 1,Santa Letter Analytics Pipeline
# MAGIC %md
# MAGIC # Santa Letter Analytics Pipeline
# MAGIC
# MAGIC Builds app-facing views (fail-closed, requiring eligible letters with current complete sources, verified page integrity, and approved quality reviews) and analytics views (yearly trends, popular wishes, gift categories, unusual requests, recurring themes) over cleaned and enriched historical Santa letters. Analytics views use all machine-eligible enriched data without the quality-review gate.

# COMMAND ----------

# DBTITLE 1,Setup: Catalog, Schema & Configuration
# -- Configuration widgets --
for key,value in [('catalog','main'),('schema','santa_letters_history'),('sample_size','25')]:
    if key not in dbutils.widgets.getAll(): dbutils.widgets.text(key,value)

import re

catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
sample_size = int(dbutils.widgets.get("sample_size"))

# Validate simple SQL identifiers to prevent injection
for label, value in [("catalog", catalog), ("schema", schema)]:
    if not re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", value):
        raise ValueError(f"{label} '{value}' is not a valid simple SQL identifier")
if not (0 <= sample_size <= 10000):
    raise ValueError(f"sample_size must be 0–10000, got {sample_size}")
# Zero means no preview limit; view definitions are never sampled.
preview_limit = f' LIMIT {sample_size}' if sample_size else ''

spark.sql(f"USE CATALOG {catalog}")
spark.sql(f"USE SCHEMA {schema}")

print(f"\u2713 Target: {catalog}.{schema}")
print(f"  sample_size={sample_size} (limits display output only, not view definitions)")

# COMMAND ----------

# DBTITLE 1,App-Facing Views (Fail-Closed)
# -- App-facing views: fail-closed design --
# A letter appears ONLY when ALL gates pass:
#   1. letters_clean.eligible = true
#   2. Source document is current (latest fetched_at per source_url) and complete
#   3. The relevant Denton page exists and is OK; absent pages allowed only for LOC
#   4. At least one quality_review matching raw_id+content_hash is fully approved
# No original_text, author_raw, addresses, or raw model JSON exposed.

# ── app_letters ──
spark.sql(f"""
CREATE OR REPLACE VIEW {catalog}.{schema}.app_letters AS
WITH current_sources AS (
    -- Latest fetch per source_url that completed successfully
    SELECT * FROM (
      SELECT s.*,ROW_NUMBER() OVER(PARTITION BY source_url ORDER BY fetched_at DESC,document_id DESC) AS source_rank
      FROM {catalog}.{schema}.source_documents s WHERE status='complete'
    ) WHERE source_rank=1
)
SELECT
    lc.letter_id,
    lc.publication_date,
    lc.app_text,
    lc.source_id,
    lc.source_url,
    lc.newspaper_reference,
    lc.pdf_page,
    cs.rights_basis,
    cs.rights_url,
    cs.limitations,
    enrichment.sentiment AS ai_sentiment,
    enrichment.embedding,
    enrichment.metadata_origin,
    enrichment.enrichment_id
FROM {catalog}.{schema}.letters_clean lc
INNER JOIN {catalog}.{schema}.letters_raw lr
    ON lc.raw_id = lr.raw_id
INNER JOIN current_sources cs
    ON lr.document_id = cs.document_id
INNER JOIN (
    SELECT * FROM (
      SELECT e.*,ROW_NUMBER() OVER(PARTITION BY letter_id,content_hash ORDER BY enrichment_id DESC) AS enrichment_rank
      FROM {catalog}.{schema}.letters_enriched e
      WHERE enrichment_version='santa-enrich-v1' AND success AND size(validation_errors)=0
    ) WHERE enrichment_rank=1
) enrichment ON enrichment.letter_id=lc.letter_id AND enrichment.content_hash=lc.content_hash
WHERE lc.eligible = true
  -- Quality review gate: at least one approved review with all checks passed
  AND EXISTS (
    SELECT 1 FROM {catalog}.{schema}.quality_reviews qr
    WHERE qr.raw_id = lc.raw_id
      AND qr.content_hash = lc.content_hash
      AND qr.approved = true
      AND qr.boundary_ok = true
      AND qr.date_ok = true
      AND qr.privacy_ok = true
      AND qr.rights_ok = true
      AND length(trim(qr.reviewer)) > 0
  )
  -- Fail closed on a missing or bad Denton page, not an unrelated page.
  AND (lr.source_id='loc' OR EXISTS (
    SELECT 1 FROM {catalog}.{schema}.archive_pages ap
    WHERE ap.document_id=lr.document_id AND ap.page_number=lr.pdf_page AND ap.status='ok'
  ))
  AND EXISTS (
    SELECT 1 FROM {catalog}.{schema}.letters_enriched e
    WHERE e.letter_id=lc.letter_id AND e.content_hash=lc.content_hash
      AND e.enrichment_version='santa-enrich-v1' AND e.success AND size(e.validation_errors)=0
  )
""")
print("\u2713 app_letters (fail-closed: eligible + source + pages + quality review)")

# -- Shared CTE for best enrichment selection --
# One enrichment per letter: enrichment_version = 'santa-enrich-v1',
# content_hash must match, success = true, no validation errors.
# Ties broken by enrichment_id DESC for deterministic selection.
_be_cte = f"""best_enrichment AS (
    SELECT e.enrichment_id, e.letter_id, e.wishes, e.themes,
           e.historical_references, e.sentiment,
           ROW_NUMBER() OVER (PARTITION BY e.letter_id ORDER BY e.enrichment_id DESC) AS _rn
    FROM {catalog}.{schema}.letters_enriched e
    INNER JOIN {catalog}.{schema}.letters_clean c
      ON e.letter_id = c.letter_id AND e.content_hash = c.content_hash
    WHERE e.enrichment_version = 'santa-enrich-v1'
      AND e.success = true
      AND size(e.validation_errors) = 0
  )"""

# ── app_wishes ──
spark.sql(f"""
CREATE OR REPLACE VIEW {catalog}.{schema}.app_wishes AS
WITH {_be_cte}
SELECT
    be.letter_id,
    w.original_wish,
    w.normalized_gift,
    w.category,
    w.intended_recipient,
    w.quantity,
    w.evidence
FROM best_enrichment be
LATERAL VIEW EXPLODE(be.wishes) wish_view AS w
WHERE be._rn = 1
  AND be.letter_id IN (SELECT letter_id FROM {catalog}.{schema}.app_letters)
""")
print("\u2713 app_wishes")

# ── app_themes ──
spark.sql(f"""
CREATE OR REPLACE VIEW {catalog}.{schema}.app_themes AS
WITH {_be_cte}
SELECT
    be.letter_id,
    t.label,
    t.evidence
FROM best_enrichment be
LATERAL VIEW EXPLODE(be.themes) theme_view AS t
WHERE be._rn = 1
  AND be.letter_id IN (SELECT letter_id FROM {catalog}.{schema}.app_letters)
""")
print("\u2713 app_themes")

# ── app_historical_references ──
spark.sql(f"""
CREATE OR REPLACE VIEW {catalog}.{schema}.app_historical_references AS
WITH {_be_cte}
SELECT
    be.letter_id,
    hr.label,
    hr.evidence
FROM best_enrichment be
LATERAL VIEW EXPLODE(be.historical_references) href_view AS hr
WHERE be._rn = 1
  AND be.letter_id IN (SELECT letter_id FROM {catalog}.{schema}.app_letters)
""")
print("\u2713 app_historical_references")

print("\n\u2500\u2500 App views created. May be empty until quality_reviews are populated. \u2500\u2500")

# COMMAND ----------

# DBTITLE 1,Analytics Views (All Machine-Eligible Enriched)
# -- Analytics views: all machine-eligible enriched letters --
# Current-source machine-eligible letters, without the human review gate.
# Historical extraction versions are retained in Delta but excluded here.

_analytics_cte = f"""current_sources AS (
    SELECT document_id FROM (
      SELECT document_id,ROW_NUMBER() OVER(PARTITION BY source_url ORDER BY fetched_at DESC,document_id DESC) AS rn
      FROM {catalog}.{schema}.source_documents WHERE status='complete'
    ) WHERE rn=1
  ), clean_current AS (
    SELECT c.* FROM {catalog}.{schema}.letters_clean c
    JOIN {catalog}.{schema}.letters_raw r ON c.raw_id=r.raw_id
    JOIN current_sources s ON r.document_id=s.document_id
  ), eligible_letters AS (
    SELECT lc.letter_id, lc.publication_date
    FROM clean_current lc
    WHERE lc.eligible = true
  ),
  best_enrichment AS (
    SELECT e.enrichment_id, e.letter_id, e.wishes, e.themes,
           e.historical_references, e.sentiment,
           ROW_NUMBER() OVER (PARTITION BY e.letter_id ORDER BY e.enrichment_id DESC) AS _rn
    FROM {catalog}.{schema}.letters_enriched e
    INNER JOIN clean_current c
      ON e.letter_id = c.letter_id AND e.content_hash = c.content_hash
    WHERE c.eligible = true
      AND e.enrichment_version = 'santa-enrich-v1'
      AND e.success = true
      AND size(e.validation_errors) = 0
  )"""

# \u2500\u2500 analytics_yearly_trends \u2500\u2500
# Denominator: all eligible letters. Numerator: those with valid enrichment.
spark.sql(f"""
CREATE OR REPLACE VIEW {catalog}.{schema}.analytics_yearly_trends AS
WITH {_analytics_cte}
SELECT
    YEAR(el.publication_date)                                   AS letter_year,
    COUNT(*)                                                    AS total_eligible,
    COUNT(be.letter_id)                                         AS enriched_count,
    ROUND(COUNT(be.letter_id) / CAST(COUNT(*) AS DOUBLE), 4)    AS enriched_coverage
FROM eligible_letters el
LEFT JOIN best_enrichment be
  ON el.letter_id = be.letter_id AND be._rn = 1
GROUP BY YEAR(el.publication_date)
ORDER BY letter_year
""")
print("\u2713 analytics_yearly_trends")

# \u2500\u2500 analytics_popular_wishes \u2500\u2500
# COUNT(DISTINCT letter_id) per normalized gift \u2014 NOT SUM(quantity).
# Null normalized_gift defaults to 'unknown'.
spark.sql(f"""
CREATE OR REPLACE VIEW {catalog}.{schema}.analytics_popular_wishes AS
WITH {_analytics_cte}
SELECT
    COALESCE(w.normalized_gift, 'unknown')   AS normalized_gift,
    COALESCE(w.category, 'unknown')          AS category,
    COUNT(DISTINCT be.letter_id)             AS distinct_letters
FROM best_enrichment be
LATERAL VIEW EXPLODE(be.wishes) wish_view AS w
WHERE be._rn = 1
GROUP BY COALESCE(w.normalized_gift, 'unknown'), COALESCE(w.category, 'unknown')
ORDER BY distinct_letters DESC
""")
print("\u2713 analytics_popular_wishes")

# \u2500\u2500 analytics_gift_categories \u2500\u2500
spark.sql(f"""
CREATE OR REPLACE VIEW {catalog}.{schema}.analytics_gift_categories AS
WITH {_analytics_cte}
SELECT
    COALESCE(w.category, 'unknown')     AS category,
    COUNT(DISTINCT be.letter_id)        AS distinct_letters,
    COUNT(*)                            AS total_mentions
FROM best_enrichment be
LATERAL VIEW EXPLODE(be.wishes) wish_view AS w
WHERE be._rn = 1
GROUP BY COALESCE(w.category, 'unknown')
ORDER BY distinct_letters DESC
""")
print("\u2713 analytics_gift_categories")

# \u2500\u2500 analytics_unusual_requests \u2500\u2500
# Rare gifts: observed in <= 2 distinct letters.
# Strictly frequency-based, not subjective weirdness.
spark.sql(f"""
CREATE OR REPLACE VIEW {catalog}.{schema}.analytics_unusual_requests AS
WITH {_analytics_cte},
gift_freq AS (
    SELECT
        COALESCE(w.normalized_gift, 'unknown')   AS normalized_gift,
        COALESCE(w.category, 'unknown')          AS category,
        COUNT(DISTINCT be.letter_id)             AS observed_frequency
    FROM best_enrichment be
    LATERAL VIEW EXPLODE(be.wishes) wish_view AS w
    WHERE be._rn = 1 AND w.normalized_gift IS NOT NULL AND trim(w.normalized_gift) <> ''
    GROUP BY COALESCE(w.normalized_gift, 'unknown'), COALESCE(w.category, 'unknown')
)
SELECT normalized_gift, category, observed_frequency
FROM gift_freq
WHERE observed_frequency <= 2
ORDER BY observed_frequency, normalized_gift
""")
print("\u2713 analytics_unusual_requests")

# \u2500\u2500 analytics_recurring_themes \u2500\u2500
spark.sql(f"""
CREATE OR REPLACE VIEW {catalog}.{schema}.analytics_recurring_themes AS
WITH {_analytics_cte}
SELECT
    COALESCE(t.label, 'unknown')        AS theme,
    COUNT(DISTINCT be.letter_id)        AS distinct_letters
FROM best_enrichment be
LATERAL VIEW EXPLODE(be.themes) theme_view AS t
WHERE be._rn = 1
GROUP BY COALESCE(t.label, 'unknown')
ORDER BY distinct_letters DESC
""")
print("\u2713 analytics_recurring_themes")

print("\n\u2500\u2500 Analytics views created (all machine-eligible enriched data). \u2500\u2500")

# COMMAND ----------

# DBTITLE 1,Validation: Row Counts & Sample Data
# -- Validation: row counts and sample preview --
# sample_size limits display output ONLY; it does NOT filter view definitions.
# These counts reflect whatever data exists in the underlying Delta tables.

print("=" * 72)
print("VIEW ROW COUNTS")
print("=" * 72)

views = [
    "app_letters", "app_wishes", "app_themes", "app_historical_references",
    "analytics_yearly_trends", "analytics_popular_wishes",
    "analytics_gift_categories", "analytics_unusual_requests",
    "analytics_recurring_themes",
]

counts = {}
for v in views:
    n = spark.sql(f"SELECT COUNT(*) AS n FROM {catalog}.{schema}.{v}").collect()[0]["n"]
    counts[v] = n
    marker = "\u26a0 EMPTY" if n == 0 else ""
    print(f"  {v:40s} {n:>8,} rows  {marker}")

app_empty = all(counts[v] == 0 for v in views if v.startswith("app_"))
if app_empty:
    print("\n\u26a0 All app_* views are empty. This is expected until quality_reviews")
    print("  are populated \u2014 no letters pass the fail-closed gate without human approval.")

print(f"\n{'=' * 72}")
print(f"SAMPLE DATA (limit {sample_size} rows per view)")
print(f"{'=' * 72}")
for v in views:
    if counts[v] > 0:
        print(f"\n\u25b8 {v}")
        display(spark.sql(f"SELECT * FROM {catalog}.{schema}.{v} {preview_limit}"))
    else:
        print(f"\n\u25b8 {v} \u2014 empty, no sample to display")

# COMMAND ----------

# DBTITLE 1,Verify release gates and analytical denominators
# Run after upstream notebooks finish. No fixtures or synthetic letter records are inserted.
source_cte=f'''WITH d AS (
 SELECT document_id,row_number() OVER(PARTITION BY source_url ORDER BY fetched_at DESC,document_id DESC) AS rn
 FROM {catalog}.{schema}.source_documents WHERE status='complete'
), current_raw AS (
 SELECT r.* FROM {catalog}.{schema}.letters_raw r JOIN d ON r.document_id=d.document_id AND d.rn=1
), current_clean AS (
 SELECT c.* FROM {catalog}.{schema}.letters_clean c JOIN current_raw r ON c.raw_id=r.raw_id
)'''
account=spark.sql(source_cte+''' SELECT
 (SELECT count(*) FROM current_raw) AS raw_rows,
 (SELECT count(DISTINCT raw_id) FROM current_raw) AS distinct_raw_ids,
 (SELECT count(*) FROM current_clean) AS processed_current_rows,
 (SELECT count_if(eligible) FROM current_clean) AS eligible_processed,
 (SELECT count_if(NOT eligible) FROM current_clean) AS quarantined_processed''').first()
assert account.raw_rows==account.distinct_raw_ids,'Duplicate current raw keys'
assert account.processed_current_rows==account.eligible_processed+account.quarantined_processed,'Incomplete eligibility accounting'
trends=spark.sql(f'SELECT coalesce(sum(total_eligible),0) AS n,count_if(enriched_count>total_eligible OR enriched_count<0) AS bad FROM {catalog}.{schema}.analytics_yearly_trends').first()
assert trends.n==account.eligible_processed and trends.bad==0,'Analytics denominator includes obsolete or duplicate rows'
assert spark.sql(f"SELECT count(*) AS n FROM {catalog}.{schema}.analytics_unusual_requests WHERE observed_frequency>2 OR normalized_gift='unknown' OR trim(normalized_gift)=''").first().n==0,'Invalid rare-gift bucket'
for name in ('app_letters','app_wishes','app_themes','app_historical_references'):
    columns=set(spark.table(f'{catalog}.{schema}.{name}').columns)
    assert not columns.intersection({'original_text','author_raw','address_raw','raw_record_text','volume_path','result_json'}),'Restricted column exposed in '+name
unreviewed=spark.sql(f'''SELECT count(*) AS n FROM {catalog}.{schema}.app_letters a
 JOIN {catalog}.{schema}.letters_clean c ON a.letter_id=c.letter_id
 WHERE NOT EXISTS (SELECT 1 FROM {catalog}.{schema}.quality_reviews q
 WHERE q.raw_id=c.raw_id AND q.content_hash=c.content_hash AND q.approved AND q.boundary_ok
 AND q.date_ok AND q.privacy_ok AND q.rights_ok AND length(trim(q.reviewer))>0)''').first().n
assert unreviewed==0,'An app letter lacks a named approved human review'
display(spark.createDataFrame([account.asDict()]))
print('Verified: current-source uniqueness, processing accounting, trend denominator, rare-gift threshold, restricted-column exclusions and human review gate.')
print('These automated checks do not constitute a human visual audit or rights clearance.')

# COMMAND ----------

# DBTITLE 1,Documentation & Limitations
# MAGIC %md
# MAGIC ## Notes & Limitations
# MAGIC
# MAGIC **App-facing views** (`app_letters`, `app_wishes`, `app_themes`, `app_historical_references`):
# MAGIC * Fail-closed design \u2014 a letter appears only when ALL gates pass: `eligible = true`, current complete source document (latest `fetched_at` per `source_url`), the relevant Denton page exists and is OK (OCR-only LOC rows have no PDF page), a successful content-matched enrichment, and at least one named, fully approved quality review (`approved`, `boundary_ok`, `date_ok`, `privacy_ok`, `rights_ok` all true).
# MAGIC * No human quality reviews are populated automatically, so app views will be **empty until reviews are entered**.
# MAGIC * These views never expose `original_text`, `author_raw`, personal addresses, or raw model JSON.
# MAGIC
# MAGIC **Analytics views** (`analytics_*`):
# MAGIC * Use all machine-eligible enriched letters (`eligible = true` + valid enrichment) with current complete source documents but without requiring human quality reviews.
# MAGIC * `analytics_popular_wishes` counts **distinct letters** per gift \u2014 not `SUM(quantity)`.
# MAGIC * `analytics_unusual_requests` uses a strict frequency threshold (observed in \u2264 2 letters), not subjective weirdness.
# MAGIC * Null `normalized_gift`, `category`, and theme `label` are displayed as `'unknown'` \u2014 no values are invented.
# MAGIC
# MAGIC **Enrichment selection**: One enrichment per letter, chosen deterministically \u2014 `enrichment_version = 'santa-enrich-v1'`, `content_hash` must match between `letters_enriched` and `letters_clean`, `success = true`, `size(validation_errors) = 0`, ties broken by `enrichment_id DESC`.
# MAGIC
# MAGIC **`sample_size` widget**: Controls the number of rows displayed in the validation cell only. It does **not** filter any view definition.