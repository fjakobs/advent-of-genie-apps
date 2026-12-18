# Databricks notebook source
# MAGIC %md
# MAGIC # Ingest historical Santa letter archives
# MAGIC
# MAGIC Rights-scoped, provenance-preserving ingestion of the Denton transcription and explicitly approved Chronicling America OCR excerpts. Originals stay in restricted storage; no synthetic letters are generated. Run this notebook independently before cleaning.

# COMMAND ----------

# DBTITLE 1,Configuration and durable schemas
import re, json, base64, hashlib, uuid, datetime, urllib.request, urllib.parse
from pyspark.sql import functions as F

for key, value in [('catalog','main'),('schema','santa_letters_history'),('volume','archives'),('sample_size','25'),('enable_loc','false'),('refresh_sources','false')]:
    if key not in dbutils.widgets.getAll(): dbutils.widgets.text(key,value)
catalog, schema, volume = [dbutils.widgets.get(k) for k in ('catalog','schema','volume')]
for value in (catalog,schema,volume):
    if not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*',value): raise ValueError('Use simple UC identifiers')
ns = f'`{catalog}`.`{schema}`'
def table(name): return f'{ns}.`{name}`'
root = f'/Volumes/{catalog}/{schema}/{volume}'
spark.sql(f'CREATE SCHEMA IF NOT EXISTS {ns}')
spark.sql(f'CREATE VOLUME IF NOT EXISTS {table(volume)}')
run_id = str(uuid.uuid4())
extractor_version = 'denton-whole-word-v3'
def sha(s): return hashlib.sha256(s.encode('utf-8')).hexdigest()
def upsert(name, rows, ddl, key):
    spark.sql(f'CREATE TABLE IF NOT EXISTS {table(name)} ({ddl}) USING DELTA')
    if rows:
        frame=spark.createDataFrame(rows,ddl)
        view='stage_'+uuid.uuid4().hex
        frame.createOrReplaceTempView(view)
        spark.sql(f'MERGE INTO {table(name)} t USING {view} s ON t.`{key}`=s.`{key}` WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *')
        spark.catalog.dropTempView(view)

doc_ddl='document_id STRING, source_id STRING, source_url STRING, sha256 STRING, volume_path STRING, fetched_at TIMESTAMP, status STRING, rights_basis STRING, rights_url STRING, limitations STRING, extractor_version STRING'
raw_ddl='raw_id STRING, document_id STRING, source_id STRING, source_url STRING, pdf_page INT, row_number INT, publication_date_raw STRING, publication_date DATE, newspaper_reference STRING, author_raw STRING, address_raw STRING, original_text STRING, raw_record_text STRING, extraction_method STRING, extractor_version STRING, rights_basis STRING'
page_ddl='page_id STRING, document_id STRING, page_number INT, original_page_text STRING, candidate_count INT, status STRING, detail STRING'
issue_ddl='issue_id STRING, run_id STRING, source_url STRING, page_number INT, stage STRING, detail STRING, observed_at TIMESTAMP'
for name,ddl in [('source_documents',doc_ddl),('letters_raw',raw_ddl),('archive_pages',page_ddl),('pipeline_issues',issue_ddl)]: upsert(name,[],ddl,'unused')
# Review this manifest before adding OCR sources. Each excerpt must be a complete letter.
spark.sql(f'''CREATE TABLE IF NOT EXISTS {table('loc_letter_manifest')} (
 manifest_id STRING, item_url STRING, ocr_url STRING, publication_date DATE,
 newspaper_reference STRING, start_char INT, end_char INT,
 rights_url STRING, rights_basis STRING, approved_by STRING,
 boundary_reviewed BOOLEAN, rights_approved BOOLEAN) USING DELTA''')
print({'namespace':catalog+'.'+schema,'volume':root,'run_id':run_id,'spark':spark.version})

# COMMAND ----------

# DBTITLE 1,Dependencies
# MAGIC %pip install PyMuPDF==1.26.6 pypdf==6.4.2

# COMMAND ----------

# DBTITLE 1,Download and extract approved archives
# If a package change requests a Python restart, restart and rerun configuration first.
import pymupdf
import urllib.error
DENTON='https://www.dentonpl.com/public/sc/news/santa_letters_1909-1920.pdf'
RIGHTS='https://www.dentonpl.com/public/catalog/policies/special_collections.pdf'
PD_BASIS='US-published newspaper letter, 1909-1923; maximum 95-year publication term expired. Applies only to underlying historical letter, not modern compilation.'
LIMITS='Denton modern compilation, introduction, arrangement and transcription accuracy have no verified blanket reuse license. Archive is restricted research storage, not an app asset; republish only rights-cleared underlying letter text. US assessment only; verify other jurisdictions.'
issues=[]; new_docs=[]; new_raw=[]; new_pages=[]
def issue(url,page,detail):
    issues.append((sha(run_id+url+str(page)+detail),run_id,url,page,'ingest',detail[:8000],datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)))
def fetch(url, allowed):
    if urllib.parse.urlparse(url).scheme!='https' or urllib.parse.urlparse(url).hostname not in allowed: raise ValueError('Non-allowlisted source URL')
    request=urllib.request.Request(url,headers={'User-Agent':'HistoricalLettersResearch/1.0'})
    with urllib.request.urlopen(request,timeout=60) as response:
        if urllib.parse.urlparse(response.url).hostname not in allowed: raise ValueError('Unexpected redirect host')
        data=response.read(30_000_001)
        if len(data)>30_000_000: raise ValueError('Document exceeds 30 MB bound')
        return data

def archive(url,source_id,allowed,rights_basis,rights_url,limits):
    existing=spark.table(f'{catalog}.{schema}.source_documents').where((F.col('source_url')==url)&(F.col('status')=='complete')&(F.col('extractor_version')==extractor_version)).orderBy(F.desc('fetched_at')).limit(1).collect()
    if existing and dbutils.widgets.get('refresh_sources').lower()!='true': return None
    blob=fetch(url,allowed); digest=hashlib.sha256(blob).hexdigest(); did=sha(url+'|'+digest+'|'+extractor_version)
    suffix='pdf' if blob.startswith(b'%PDF') else 'txt'
    path=f'{root}/{source_id}/{digest}.{suffix}.b64'
    dbutils.fs.mkdirs(f'{root}/{source_id}')
    # Single bounded external source document, not distributed dataset I/O.
    # Serverless compute has no local-file access to volumes, so the source is
    # stored base64-encoded and decoded again on read (see the validation cell).
    dbutils.fs.put(path,base64.b64encode(blob).decode('ascii'),overwrite=True)
    return blob,did,path,digest

try:
    result=archive(DENTON,'denton',{'www.dentonpl.com','dentonpl.com'},PD_BASIS,RIGHTS,LIMITS)
    if result:
        blob,did,path,digest=result
        if not blob.startswith(b'%PDF'): raise ValueError('Source is not PDF')
        document=pymupdf.open(stream=blob,filetype='pdf')
        for page_index,page in enumerate(document):
            try:
                words=page.get_text('words')
                # Include malformed numeric date strings so neighboring letters never merge.
                anchors=sorted([w for w in words if w[0]>680 and re.match(r'^\d',w[4])],key=lambda w:w[1])
                local=[]
                for row_index,anchor in enumerate(anchors):
                    y0=anchor[1]-2; y1=anchors[row_index+1][1]-2 if row_index+1<len(anchors) else page.rect.height-25
                    def clip(x0,x1):
                        # Whole words only: rectangle clipping can leak descenders as 'p g'.
                        chosen=sorted([w for w in words if x0<=w[0]<x1 and y0<=w[1]<y1],key=lambda w:(round(w[1]),w[0]))
                        return ' '.join(w[4] for w in chosen).strip()
                    text=clip(237,610); date_raw=anchor[4]
                    try: date_value=datetime.datetime.strptime(date_raw,'%m/%d/%Y').date()
                    except ValueError: date_value=None
                    rid=sha(did+'|'+str(page_index+1)+'|'+str(row_index+1))
                    local.append((rid,did,'denton',DENTON,page_index+1,row_index+1,date_raw,date_value,clip(610,678),clip(40,162),clip(162,236),text,clip(38,740),'PDF transcription table; coordinates, not AI',extractor_version,PD_BASIS))
                    if not text: issue(DENTON,page_index+1,'Empty letter body at row '+str(row_index+1))
                # Fail closed on layout changes: dates and surname row anchors should align.
                surname_y={round(w[1],1) for w in words if 42<w[0]<44 and w[4] not in ('Last','of') and any(abs(w[1]-a[1])<2 for a in anchors)}
                status='ok' if anchors and len(surname_y)==len(anchors) else 'review_required'
                if status!='ok': issue(DENTON,page_index+1,'Layout/anchor count needs review')
                new_pages.append((sha(did+'|'+str(page_index+1)),did,page_index+1,page.get_text(),len(local),status,''))
                new_raw.extend(local)
            except Exception as exc:
                issue(DENTON,page_index+1,repr(exc))
                new_pages.append((sha(did+'|'+str(page_index+1)),did,page_index+1,'',0,'failed',repr(exc)))
        new_docs.append((did,'denton',DENTON,digest,path,datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None),'complete',PD_BASIS,RIGHTS,LIMITS,extractor_version))
except Exception as exc: issue(DENTON,None,repr(exc))

# Optional LOC expansion is deliberately manifest-led: search/OCR hits are not letters.
if dbutils.widgets.get('enable_loc').lower()=='true':
    for row in spark.table(f'{catalog}.{schema}.loc_letter_manifest').where('rights_approved AND boundary_reviewed AND approved_by IS NOT NULL').toLocalIterator():
        try:
            if not row.publication_date or not datetime.date(1800,1,1)<=row.publication_date<=datetime.date(1923,12,31): raise ValueError('LOC date outside approved historical range')
            if not row.rights_url or not row.rights_basis: raise ValueError('Missing item-specific rights evidence')
            blob=fetch(row.ocr_url,{'www.loc.gov','loc.gov','tile.loc.gov','chroniclingamerica.loc.gov'})
            text=blob.decode('utf-8-sig'); start,end=row.start_char,row.end_char
            if start is None or end is None or not 0<=start<end<=len(text): raise ValueError('Invalid reviewed offsets')
            digest=hashlib.sha256(blob).hexdigest(); did=sha(row.ocr_url+'|'+digest+'|'+extractor_version)
            path=f'{root}/loc/{digest}.txt.b64'; dbutils.fs.mkdirs(f'{root}/loc')
            dbutils.fs.put(path,base64.b64encode(blob).decode('ascii'),overwrite=True)
            rid=sha(did+'|'+row.manifest_id)
            upsert('letters_raw',[(rid,did,'loc',row.item_url,None,0,str(row.publication_date),row.publication_date,row.newspaper_reference,'','',text[start:end],text[start:end],'Human-reviewed OCR offsets '+str(start)+':'+str(end),extractor_version,row.rights_basis)],raw_ddl,'raw_id')
            upsert('source_documents',[(did,'loc',row.ocr_url,digest,path,datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None),'complete',row.rights_basis,row.rights_url,'OCR is imperfect; underlying US newspaper only; retain item rights statement.',extractor_version)],doc_ddl,'document_id')
        except Exception as exc: issue(row.ocr_url,None,repr(exc))

# Independent checkpoints: repeat safely after partial failure; publish document only last.
upsert('archive_pages',new_pages,page_ddl,'page_id')
upsert('letters_raw',new_raw,raw_ddl,'raw_id')
upsert('source_documents',new_docs,doc_ddl,'document_id')
upsert('pipeline_issues',issues,issue_ddl,'issue_id')
# The source-specific policy is not a blanket reuse license. Date anomalies carry no PD assertion.
spark.sql(f"UPDATE {table('source_documents')} SET rights_url=:policy WHERE source_url=:url",args={'policy':RIGHTS,'url':DENTON})
spark.sql(f"""UPDATE {table('letters_raw')} SET rights_basis='UNVERIFIED: malformed or out-of-scope source date; quarantined pending human verification'
 WHERE source_id='denton' AND (publication_date IS NULL OR publication_date<DATE'1909-01-01' OR publication_date>DATE'1923-12-31')""")
print({'new_documents':len(new_docs),'extracted_candidates':len(new_raw),'page_failures_or_warnings':len(issues),'source_refresh':dbutils.widgets.get('refresh_sources')})
display(spark.sql(f'''WITH current_documents AS (
 SELECT document_id,row_number() OVER(PARTITION BY source_url ORDER BY fetched_at DESC,document_id DESC) AS rn
 FROM {table('source_documents')} WHERE status='complete')
 SELECT r.source_id,count(*) AS current_candidate_rows,count(DISTINCT r.pdf_page) AS pdf_pages,
 min(r.publication_date) AS unvalidated_min_date,max(r.publication_date) AS unvalidated_max_date,
 count_if(r.publication_date IS NULL) AS unparseable_dates
 FROM {table('letters_raw')} r JOIN current_documents d ON r.document_id=d.document_id AND d.rn=1
 GROUP BY r.source_id'''))
if not spark.table(f'{catalog}.{schema}.letters_raw').limit(1).count(): raise RuntimeError('No actual letters ingested; inspect pipeline_issues')

# COMMAND ----------

# DBTITLE 1,Extraction validation against independently read source text
from pypdf import PdfReader
import io
# Source-derived, manually selected reference spans; never synthetic letters.
fixtures=[(1,1,'12/7/1909','I want some books and some bananas and some oranges and apples and a cap that has fur inside to keep ears warm. Good-bye. Your loving friend'),(1,2,'12/9/1909','Please bring me a whistle, "sure enough" gun and some fireworks and some nuts and candy.'),(1,3,'12/16/1910',"Please bring me a doll, a doll buggy, a rocking chair, and a rocky-horse and nuts, fruit and candy. Don't forget my brother"),(1,4,'12/8/1919','68 J B. Denton St. I am a little girl 8 years old. I want a doll and some candy, apples, oranges, nuts and a pair of overshoes and a raincoat. With much love to Santa Claus.'),(3,1,'12/22/1917',"Dear Santa Claus--I am a little girl 8 years old. Please bring me a nice cap and manicure set and don't forget the boys in France and the poor children. And that is all I want this year.")]
validation_ddl='validation_id STRING, document_id STRING, raw_id STRING, pdf_page INT, row_number INT, expected_text STRING, exact_text_match BOOLEAN, independent_parser_match BOOLEAN, date_match BOOLEAN, reviewer STRING, validation_scope STRING'
upsert('extraction_validation',[],validation_ddl,'validation_id')
latest=spark.table(f'{catalog}.{schema}.source_documents').where("source_id='denton' AND status='complete'").orderBy(F.desc('fetched_at')).limit(1).collect()
if latest:
    current=latest[0]
    reader=PdfReader(io.BytesIO(base64.b64decode(spark.read.format('text').load(current.volume_path).first()['value'])))
    def norm(text): return re.sub(r'\s+',' ',text).strip()
    checks=[]
    for pg,rn,date_ref,expected in fixtures:
        matches=spark.table(f'{catalog}.{schema}.letters_raw').where((F.col('document_id')==current.document_id)&(F.col('pdf_page')==pg)&(F.col('row_number')==rn)).collect()
        actual=matches[0] if len(matches)==1 else None
        independent=norm(reader.pages[pg-1].extract_text() or '')
        checks.append((sha(current.document_id+'|'+str(pg)+'|'+str(rn)),current.document_id,actual.raw_id if actual else None,pg,rn,expected,bool(actual and norm(actual.original_text)==norm(expected)),norm(expected) in independent,bool(actual and actual.publication_date_raw==date_ref),'Genie Code source-text inspection','Five selected source spans + independent parser; NOT a human visual audit or representative accuracy estimate'))
    upsert('extraction_validation',checks,validation_ddl,'validation_id')
    display(spark.table(f'{catalog}.{schema}.extraction_validation').where(F.col('document_id')==current.document_id).select('pdf_page','row_number','exact_text_match','independent_parser_match','date_match','validation_scope'))
    assert all(c[6] and c[7] and c[8] for c in checks),'Reference extraction check failed'
print('Human visual boundary/date/privacy review is still required before app publication; see README.')