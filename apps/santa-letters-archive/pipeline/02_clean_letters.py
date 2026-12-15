# Databricks notebook source
# MAGIC %md
# MAGIC # Clean and validate historical letters
# MAGIC
# MAGIC Preserve authentic spelling and grammar, retain restricted original transcriptions, quarantine ambiguous dates and boundaries, deduplicate conservatively, and redact app-facing text. This notebook needs only the Delta outputs of ingestion, not another notebook's Python state.

# COMMAND ----------

# DBTITLE 1,Configuration and target contracts
import re, uuid, json
from pyspark.sql import functions as F, Window
for key,value in [('catalog','main'),('schema','santa_letters_history'),('sample_size','25')]:
    if key not in dbutils.widgets.getAll(): dbutils.widgets.text(key,value)
catalog,schema=[dbutils.widgets.get(k) for k in ('catalog','schema')]
for value in (catalog,schema):
    if not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*',value): raise ValueError('Use simple UC identifiers')
ns=f'`{catalog}`.`{schema}`'
def table(name): return f'{ns}.`{name}`'
limit=int(dbutils.widgets.get('sample_size'))
if limit<0: raise ValueError('sample_size must be 0 (all) or positive')
privacy_version='address-redaction-v1'
clean_ddl='letter_id STRING, content_hash STRING, publication_date DATE, original_text STRING, app_text STRING, author_raw STRING, source_id STRING, source_url STRING, newspaper_reference STRING, pdf_page INT, raw_id STRING, quality_issues ARRAY<STRING>, eligible BOOLEAN, privacy_version STRING'
provenance_ddl='raw_id STRING, letter_id STRING, document_id STRING'
def upsert(name,frame,ddl,key):
    spark.sql(f'CREATE TABLE IF NOT EXISTS {table(name)} ({ddl}) USING DELTA')
    view='stage_'+uuid.uuid4().hex; frame.createOrReplaceTempView(view)
    spark.sql(f'MERGE INTO {table(name)} t USING {view} s ON t.`{key}`=s.`{key}` WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *')
    spark.catalog.dropTempView(view)
spark.sql(f'''CREATE TABLE IF NOT EXISTS {table('quality_reviews')} (
 raw_id STRING, content_hash STRING, reviewer STRING, boundary_ok BOOLEAN, date_ok BOOLEAN,
 privacy_ok BOOLEAN, rights_ok BOOLEAN, approved BOOLEAN, notes STRING) USING DELTA''')
print({'namespace':catalog+'.'+schema,'sample_size':limit,'privacy_version':privacy_version})

# COMMAND ----------

# DBTITLE 1,Validate current source records and redact addresses
# Current successfully checkpointed source version. Old versions remain for audit only.
docs=spark.table(f'{catalog}.{schema}.source_documents').where("status='complete'")
docs=docs.withColumn('_rank',F.row_number().over(Window.partitionBy('source_url').orderBy(F.desc('fetched_at'),F.desc('document_id')))).where('_rank=1').select('document_id')
raw=spark.table(f'{catalog}.{schema}.letters_raw').join(docs,'document_id','inner')
pages=spark.table(f'{catalog}.{schema}.archive_pages').select('document_id',F.col('page_number').alias('pdf_page'),F.col('status').alias('page_status'))
raw=raw.join(pages,['document_id','pdf_page'],'left')
text=F.trim(F.regexp_replace(F.regexp_replace(F.col('original_text'),'[\u0000\u00ad]',''),r'\s+',' '))
base=raw.withColumn('_text',text)
# Redact the dedicated address field by omission, and embedded addresses by conservative patterns.
# Regex is deliberately broad; human privacy approval remains a mandatory app-release gate.
numbered=r'(?i)\b\d{1,5}\s+(?:(?:north|south|east|west|n|s|e|w)\.?\s+)?(?:[A-Za-z][A-Za-z.\x27-]*\s+){0,6}(?:street|st\.?|avenue|ave\.?|road|rd\.?|boulevard|blvd\.?|lane|ln\.?|drive|dr\.?|court|ct\.?|place|pl\.?|way)\b\.?'
rural=r'(?i)\b(?:route|r\.|rural\s+route|rr|p\.?\s*o\.?\s*box|box)\s*\d+(?:\s*[,;]?\s*box\s*\d+)?\b'
# Street names without house numbers are still identifying addresses.
named=r'\b(?:[NSEW]\.\s+)?(?:[A-Z][A-Za-z.\x27-]*\s+){1,5}(?:Street|Avenue|Road|St\.|Ave\.|Lane|Drive)\b\.?'
redacted=F.regexp_replace(F.regexp_replace(F.regexp_replace(F.col('_text'),numbered,'[ADDRESS REMOVED]'),rural,'[ADDRESS REMOVED]'),named,'[ADDRESS REMOVED]')
base=base.withColumn('app_text',redacted)
base=base.withColumn('quality_issues',F.filter(F.array(
 F.when(F.col('publication_date').isNull(),F.lit('unparseable_publication_date')),
 F.when(~F.col('publication_date').between(F.lit('1909-01-01').cast('date'),F.lit('1923-12-31').cast('date')),F.lit('date_outside_approved_1909_1923_scope')),
 F.when(F.length('_text')<15,F.lit('empty_or_too_short_text')),
 F.when((F.col('source_id')=='denton') & (~F.col('newspaper_reference').rlike(r'^\d+,\s*\d+,\s*\d+(?:[-&]\d+)?$')),F.lit('citation_needs_review')),
 F.when((F.col('source_id')=='denton') & (F.coalesce(F.col('page_status'),F.lit('missing'))!='ok'),F.lit('page_layout_needs_review')),
 F.when(F.col('rights_basis').isNull() | (F.length('rights_basis')<10),F.lit('missing_rights_evidence'))
),lambda x:x.isNotNull()))
# Conservative exact-text + date + author deduplication. No fuzzy merging of similar children/letters.
# Unknown-date candidates stay separate. Letter IDs are deterministic, not arrival-order surrogates.
base=base.withColumn('letter_id',F.sha2(F.concat_ws('|',F.coalesce(F.col('publication_date').cast('string'),F.col('raw_id')),F.lower(F.regexp_replace(F.col('author_raw'),r'\s+',' ')),F.lower('_text')),256))
base=base.withColumn('content_hash',F.sha2(F.concat_ws('|',F.col('app_text'),F.lit(privacy_version)),256))
base=base.withColumn('eligible',F.size('quality_issues')==0).withColumn('privacy_version',F.lit(privacy_version))
base.createOrReplaceTempView('santa_clean_candidates')
# Persist provenance for every observed row even when dev sampling limits cleaning.
upsert('letter_provenance',base.select('raw_id','letter_id','document_id'),provenance_ddl,'raw_id')
canonical=base.withColumn('_canonical',F.row_number().over(Window.partitionBy('letter_id').orderBy('raw_id'))).where('_canonical=1')
selected=canonical.orderBy(F.col('publication_date').asc_nulls_last(),'letter_id')
if limit: selected=selected.limit(limit)
columns=[f.name for f in spark.createDataFrame([],clean_ddl).schema]
# original_text remains untouched in the restricted clean table; app_text is a separate derivative.
upsert('letters_clean',selected.select(*columns),clean_ddl,'letter_id')
print('Cleaning has finished. Sampling never deletes previously processed records.')

# COMMAND ----------

# DBTITLE 1,Quality accounting and release review queue
# Full current raw accounting, independent of the development limit.
display(spark.sql('''SELECT count(*) AS current_raw_rows,count(DISTINCT letter_id) AS deduplicated_candidates,
 count(*)-count(DISTINCT letter_id) AS exact_duplicates,
 min(publication_date) AS unvalidated_min_date,max(publication_date) AS unvalidated_max_date,
 count_if(eligible) AS machine_eligible_rows,count_if(NOT eligible) AS quarantined_rows,
 count_if(publication_date IS NULL) AS unparseable_dates
 FROM santa_clean_candidates'''))
display(spark.sql('''SELECT issue,count(*) AS affected_rows FROM santa_clean_candidates
 LATERAL VIEW explode(quality_issues) q AS issue GROUP BY issue ORDER BY affected_rows DESC'''))
display(spark.sql(f'''SELECT count(*) AS processed_clean_rows,count_if(eligible) AS processed_eligible,
 min(CASE WHEN eligible THEN publication_date END) AS valid_min_date,
 max(CASE WHEN eligible THEN publication_date END) AS valid_max_date
 FROM {table('letters_clean')}'''))
# Automated safety smoke tests use real source excerpts; they do not approve human review.
probe=spark.createDataFrame([('68 J B. Denton St. I am a little girl 8 years old.',),('I live at 195 West Hickory St. Please bring me a doll.',),('Route 1, Box 54 Dear Santa Claus',)],'text STRING')
probe=probe.withColumn('redacted',F.regexp_replace(F.regexp_replace(F.col('text'),numbered,'[ADDRESS REMOVED]'),rural,'[ADDRESS REMOVED]'))
assert probe.where(F.col('redacted').contains('Denton St') | F.col('redacted').contains('Hickory St') | F.col('redacted').contains('Box 54')).count()==0
clean=spark.table(f'{catalog}.{schema}.letters_clean')
assert clean.count()==clean.select('letter_id').distinct().count(),'Duplicate canonical IDs'
assert clean.where('eligible AND (publication_date IS NULL OR size(quality_issues)>0)').count()==0
print('Address smoke tests and canonical-key checks passed. No human reviews have been fabricated.')
display(clean.orderBy('publication_date','letter_id').select('raw_id','content_hash','publication_date','pdf_page','app_text','quality_issues').limit(10))
print('Before app release: a human must compare source pages with letters, validate date/boundaries/rights, inspect app_text for all address forms, and record approvals in quality_reviews. Never grant the app access to raw tables or the archive Volume.')