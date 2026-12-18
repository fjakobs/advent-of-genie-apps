# Databricks notebook source
# MAGIC %md
# MAGIC # Match historical letters to original newspaper scans
# MAGIC
# MAGIC Twenty-letter validation pilot spanning 1909–1923. Existing letter tables are read-only. Exact publication dates and source citations (section, page, column) constrain issue/page resolution; OCR evidence must support the specific letter before scan links are published. The cache stores public archive responses and shared page images, not invented material. Unresolved links and uncertain crop boundaries remain null. No application UI is created.

# COMMAND ----------

# DBTITLE 1,Configure read-only inputs and durable caches
import re, json, hashlib, uuid, io, datetime, time
import requests
from bs4 import BeautifulSoup
from PIL import Image
from concurrent.futures import ThreadPoolExecutor

NS='main.santa_letters_history'
RUN_ID=uuid.uuid4().hex
SOURCE_TABLES=['letters_raw','letters_clean','letters_enriched','letter_provenance','quality_reviews','source_documents','archive_pages','ai_cache','enrichment_runs','pipeline_issues','extraction_validation','loc_letter_manifest']
# Only read history here; no source UPDATE, MERGE, DELETE, ALTER or refresh is issued.
source_versions={t:int(spark.sql(f'DESCRIBE HISTORY {NS}.{t} LIMIT 1').first()['version']) for t in SOURCE_TABLES}
print({'spark_version':spark.version,'read_only_source_versions':source_versions,'run_id':RUN_ID})
cache_ddl='url STRING, kind STRING, status INT, content_type STRING, payload BINARY, sha256 STRING, fetched_at TIMESTAMP'
sample_ddl='letter_id STRING, raw_id STRING, publication_date DATE, newspaper_reference STRING, author_raw STRING, original_text STRING, pdf_page INT, document_id STRING, extractor_version STRING'
scan_ddl='letter_id STRING, archive_item_id STRING, newspaper_date DATE, newspaper_page INT, newspaper_column STRING, archive_page_url STRING, iiif_manifest_url STRING, page_image_url STRING, cropped_letter_image_url STRING, match_confidence DOUBLE, rights_statement STRING, attribution STRING'
audit_ddl='letter_id STRING, run_id STRING, status STRING, detail_json STRING, checked_at TIMESTAMP'
for name,ddl in [('letter_scan_cache',cache_ddl),('letter_scan_sample',sample_ddl),('letter_scans',scan_ddl),('letter_scan_audit',audit_ddl)]:
    spark.sql(f'CREATE TABLE IF NOT EXISTS {NS}.{name} ({ddl}) USING DELTA')

def merge_rows(name, rows, ddl, key):
    if not rows: return
    # In-memory HTTP results are small external-source records, not a local copy of a distributed dataset.
    frame=spark.createDataFrame(rows,ddl)
    view='scan_stage_'+uuid.uuid4().hex
    frame.createOrReplaceTempView(view)
    try:
        assert name in {'letter_scan_cache','letter_scan_sample','letter_scans','letter_scan_audit'}
        assert all(re.fullmatch(r'[a-z_][a-z0-9_]*',c) for c in frame.columns+[key])
        # Explicit source columns preserve additive target fields such as existing volume references.
        columns=frame.columns
        assignments=','.join(f't.`{c}`=s.`{c}`' for c in columns if c!=key)
        unchanged=' AND '.join(f't.`{c}` <=> s.`{c}`' for c in columns)
        insert_columns=','.join(f'`{c}`' for c in columns)
        insert_values=','.join(f's.`{c}`' for c in columns)
        spark.sql(f'MERGE INTO {NS}.{name} t USING {view} s ON t.`{key}`=s.`{key}` WHEN MATCHED AND NOT ({unchanged}) THEN UPDATE SET {assignments} WHEN NOT MATCHED THEN INSERT ({insert_columns}) VALUES ({insert_values})')
    finally:
        spark.catalog.dropTempView(view)

http_cache={r.url:r.asDict() for r in spark.sql(f'SELECT * FROM {NS}.letter_scan_cache LIMIT 1000').collect()}
assert len(http_cache)<1000,'Pilot cache bound reached; explicitly partition cache before scaling.'
pending_cache=[]
fetch_counts={'new_requests':0,'cache_hits':0}

def get_bytes(url, kind):
    # URLs originate in official archive responses; never send workspace content in a URL.
    from urllib.parse import urlparse
    p=urlparse(url)
    assert p.scheme=='https' and p.hostname=='texashistory.unt.edu', 'Unexpected archive origin'
    if url in http_cache:
        fetch_counts['cache_hits']+=1
        return http_cache[url]['payload']
    response=requests.get(url,timeout=(15,60),headers={'User-Agent':'HistoricalSantaLettersResearch/1.0 (20-letter pilot; public IIIF API)'})
    fetch_counts['new_requests']+=1
    response.raise_for_status()
    if '/dam/' in response.url or b'Validating your request' in response.content[:10000]:
        raise RuntimeError('Archive access validation required; protection was not bypassed')
    record={'url':url,'kind':kind,'status':response.status_code,'content_type':response.headers.get('Content-Type',''),'payload':bytes(response.content),'sha256':hashlib.sha256(response.content).hexdigest(),'fetched_at':datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)}
    http_cache[url]=record; pending_cache.append(record)
    return record['payload']

def get_json(url,kind): return json.loads(get_bytes(url,kind))
def flush_cache():
    if pending_cache:
        merge_rows('letter_scan_cache',list(pending_cache),cache_ddl,'url');pending_cache.clear()
print('Only four new scan-related tables are writable; all existing letter tables stay unchanged.')

# COMMAND ----------

# DBTITLE 1,Capture immutable pilot and image baselines
from pathlib import Path
VOLUME_ROOT=Path('/Volumes/main/santa_letters_history/archives/letter_scans')
PILOT_INDEX=VOLUME_ROOT/'verified_pilot/index.json'
path_columns=['page_image_volume_path','cropped_letter_image_volume_path']
missing_paths=[c for c in path_columns if c not in spark.table(NS+'.letter_scans').columns]
if missing_paths:
    spark.sql(f"ALTER TABLE {NS}.letter_scans ADD COLUMNS ({','.join(c+' STRING' for c in missing_paths)})")
initial_scan_rows=[r.asDict() for r in spark.sql(f'SELECT * FROM {NS}.letter_scans ORDER BY letter_id LIMIT 2001').collect()]
assert 0<len(initial_scan_rows)<=2000
initial_scans={r['letter_id']:r for r in initial_scan_rows}
assert len(initial_scans)==len(initial_scan_rows)
initial_sample_rows=[r.asDict() for r in spark.sql(f'SELECT * FROM {NS}.letter_scan_sample ORDER BY letter_id LIMIT 21').collect()]
assert len(initial_sample_rows)==20
initial_audit_rows={r.letter_id:r.asDict() for r in spark.sql(f'SELECT * FROM {NS}.letter_scan_audit LIMIT 2001').collect()}
assert len(initial_audit_rows)<=2000
initial_cache_count=len(http_cache)
initial_file_checks={}
initial_page_files={}
for row in initial_scan_rows:
    for path_col,url_col in [('page_image_volume_path','page_image_url'),('cropped_letter_image_volume_path','cropped_letter_image_url')]:
        path=row[path_col]
        if not path: continue
        payload=Path(path).read_bytes()
        digest=hashlib.sha256(payload).hexdigest()
        assert row[url_col] in http_cache and digest==http_cache[row[url_col]]['sha256']
        with Image.open(io.BytesIO(payload)) as image:
            image.load();dimensions=image.size
        initial_file_checks[path]={'sha256':digest,'dimensions':dimensions,'url':row[url_col]}
        if path_col=='page_image_volume_path': initial_page_files[row[url_col]]=path
pilot_index_sha256=hashlib.sha256(PILOT_INDEX.read_bytes()).hexdigest()
print({'initial_scan_rows':len(initial_scan_rows),'original_pilot_rows':len(initial_sample_rows),'initial_audits':len(initial_audit_rows),'existing_file_references_verified':len(initial_file_checks),'initial_cache_responses':initial_cache_count,'read_only_source_versions':source_versions})

# COMMAND ----------

# DBTITLE 1,Select bounded additional existing canonical letters
# Deterministic existing-ID batch: the original pilot stays untouched; no external letters are ingested.
# Candidate selection remains identical on reruns: exclusion is the fixed twenty-letter pilot, not newly published scans.
expansion_sql=f'''WITH cited_pages AS (
 SELECT s.publication_date,try_cast(split_part(replace(s.newspaper_reference,' ',''),',',2) AS INT) page,
 max(CASE WHEN p.archive_item_id IS NOT NULL THEN 1 ELSE 0 END) previously_verified
 FROM {NS}.letter_scan_sample s LEFT JOIN {NS}.letter_scans p USING(letter_id)
 WHERE s.publication_date>=DATE'1909-01-01' AND s.publication_date<DATE'1924-01-01' GROUP BY 1,2
), canonical AS (
 SELECT p.letter_id,r.raw_id,r.publication_date,r.newspaper_reference,r.author_raw,r.original_text,r.pdf_page,r.document_id,r.extractor_version,c.previously_verified,c.page,
 row_number() OVER(PARTITION BY p.letter_id ORDER BY r.raw_id) canonical_rank
 FROM {NS}.letters_raw r JOIN {NS}.letter_provenance p ON p.raw_id=r.raw_id AND p.document_id=r.document_id
 JOIN cited_pages c ON r.publication_date=c.publication_date AND try_cast(split_part(replace(r.newspaper_reference,' ',''),',',2) AS INT)=c.page
 LEFT ANTI JOIN {NS}.letter_scan_sample s ON p.letter_id=s.letter_id
 WHERE r.publication_date>=DATE'1909-01-01' AND r.publication_date<DATE'1924-01-01'
 AND r.extractor_version='denton-whole-word-v3' AND r.source_id='denton'
 AND r.source_url='https://www.dentonpl.com/public/sc/news/santa_letters_1909-1920.pdf'
 AND split_part(replace(r.newspaper_reference,' ',''),',',1)='1'
), ranked AS (
 SELECT *,row_number() OVER(PARTITION BY publication_date,page ORDER BY abs(length(original_text)-220),letter_id) page_rank
 FROM canonical WHERE canonical_rank=1
)
SELECT * EXCEPT(canonical_rank) FROM ranked WHERE page_rank<=8 ORDER BY previously_verified DESC,page_rank,publication_date,letter_id LIMIT 64'''
expansion_rows=[r.asDict() for r in spark.sql(expansion_sql).collect()]
assert 0<len(expansion_rows)<=64 and len({r['letter_id'] for r in expansion_rows})==len(expansion_rows)
assert not {r['letter_id'] for r in expansion_rows}.intersection(ids)
expansion_ids=[r['letter_id'] for r in expansion_rows]
expansion_matches={}
for row in expansion_rows:
    cp=citation_parts(row['newspaper_reference']);candidates=[]
    if cp and cp[0]==1:
        for key,p in page_data.items():
            if key[0] in issue_candidates(row) and key[1]==cp[1] and not p.get('error'):
                result=match_letter(row,p);result.update(ark=key[0],page=key[1]);candidates.append(result)
    accepted=[r for r in candidates if r.get('accepted')]
    chosen=accepted[0] if len(accepted)==1 else None
    expansion_matches[row['letter_id']]={'chosen':chosen,'candidates':candidates,'reason':'verified_unique_issue' if chosen else 'multiple_supported_editions' if len(accepted)>1 else 'issue_not_in_title_indexes' if not issue_candidates(row) else 'letter_text_not_verified'}
print({'pilot_unresolved_retested':sum(not v['chosen'] for v in match_results.values()),'additional_existing_ids_tested':len(expansion_rows),'additional_page_candidates':sum(bool(v['chosen']) for v in expansion_matches.values()),'strict_crop_candidates':sum(bool(v['chosen'] and v['chosen']['crop_safe']) for v in expansion_matches.values()),'matcher_thresholds':'unchanged: page coverage>=.85 ratio>=.78 longest>=6 endpoints+full name; crop coverage>=.92 ratio>=.84 longest>=8'})

# COMMAND ----------

# DBTITLE 1,Challenge new identity matches with neighboring bodies
# Every accepted candidate is challenged with EVERY other selected source body on its same cited page.
# Preserve each child's own name: an accepted wrong-body/name pairing makes that candidate fail closed.
expansion_negatives=[]
for row in expansion_rows:
    chosen=expansion_matches[row['letter_id']]['chosen']
    if not chosen: continue
    cp=citation_parts(row['newspaper_reference']);p=page_data[(chosen['ark'],chosen['page'])]
    neighbors=[q for q in sample_rows+expansion_rows if q['letter_id']!=row['letter_id'] and q['publication_date']==row['publication_date'] and citation_parts(q['newspaper_reference']) and citation_parts(q['newspaper_reference'])[:2]==cp[:2]]
    for neighbor in neighbors:
        result=match_letter(dict(row,original_text=neighbor['original_text']),p)
        expansion_negatives.append({'letter_id':row['letter_id'],'wrong_body_letter_id':neighbor['letter_id'],'ark':chosen['ark'],'page':chosen['page'],'accepted':bool(result.get('accepted')),'coverage':result.get('token_coverage',0),'ratio':result.get('sequence_ratio',0)})
failed_negative_ids={r['letter_id'] for r in expansion_negatives if r['accepted']}
for letter_id in failed_negative_ids:
    expansion_matches[letter_id]['chosen']=None
    expansion_matches[letter_id]['reason']='rejected_neighbor_identity_ambiguity'
assert len(expansion_negatives)>0
print({'same_page_identity_challenges':len(expansion_negatives),'false_acceptances_detected':sum(r['accepted'] for r in expansion_negatives),'candidates_excluded':len(failed_negative_ids),'remaining_page_candidates':sum(bool(v['chosen']) for v in expansion_matches.values()),'failed_challenges':[r for r in expansion_negatives if r['accepted']]})

# COMMAND ----------

# DBTITLE 1,Independently verify new OCR evidence and crop pixels
expansion_crop_checks={}
expansion_rights={}
for row in expansion_rows:
    result=expansion_matches[row['letter_id']]['chosen']
    if not result: continue
    ark=result['ark'];p=page_data[(ark,result['page'])];m=p['manifest']
    rights=[str(v['value']) for v in m.get('metadata',[]) if v['label']=='rights']
    dates=[str(v['value']) for v in m.get('metadata',[]) if v['label']=='date']
    if rights!=['pd'] or dates!=[row['publication_date'].isoformat()] or not m.get('attribution') or not m.get('license'):
        expansion_matches[row['letter_id']]['chosen']=None
        expansion_matches[row['letter_id']]['reason']='item_rights_or_date_not_verified'
        continue
    expansion_rights[ark]={'manifest_rights':rights,'license':m['license'],'attribution':m['attribution'],'evidence_url':'https://texashistory.unt.edu/'+ark+'/manifest/','rights_limit':'Repository public-domain designation; not an independent CC0 or blanket redistribution license.'}
    x,y,w,h=result['bbox']
    roi=[q for q in p['words'] if x<=q['box'][0]+q['box'][2]/2<=x+w and y<=q['box'][1]+q['box'][3]/2<=y+h]
    edit_error=semiglobal_distance(tokens(row['original_text']),[q['token'] for q in reading_order(roi)])
    result['independent_crop_ocr_edit_error']=edit_error
    if edit_error>0.25:
        expansion_matches[row['letter_id']]['chosen']=None
        expansion_matches[row['letter_id']]['reason']='independent_ocr_check_failed'
        expansion_crop_checks[row['letter_id']]={'published':False,'reason':'independent_page_ocr_check_failed','edit_error':edit_error}
        continue
    # Stronger boundary check: don't publish a crop that contains another selected child's local full name.
    cp=citation_parts(row['newspaper_reference']);foreign_names=[]
    for neighbor in sample_rows+expansion_rows:
        if neighbor['letter_id']==row['letter_id'] or neighbor['publication_date']!=row['publication_date']: continue
        ncp=citation_parts(neighbor['newspaper_reference'])
        if not ncp or ncp[:2]!=cp[:2]: continue
        names=[t for t in tokens(neighbor['author_raw']) if len(t)>=3]
        if len(names)<2 or set(names)==set(result['signature_tokens']): continue
        for anchor in roi:
            if anchor['token']!=names[0]: continue
            local=[q for q in roi if abs(q['box'][1]-anchor['box'][1])<=max(14,anchor['box'][3]*2)]
            if set(names).issubset({q['token'] for q in local}):
                foreign_names.append(neighbor['letter_id']);break
    if not result.get('crop_safe') or edit_error>0.15 or foreign_names:
        expansion_crop_checks[row['letter_id']]={'published':False,'reason':'crop_boundary_or_ocr_threshold_not_met','edit_error':edit_error,'other_selected_names_in_region':foreign_names}
        continue
    try:
        assert p['canvas']['width']==p['info']['width'] and p['canvas']['height']==p['info']['height']
        assert 0<=x<x+w<=p['info']['width'] and 0<=y<y+h<=p['info']['height']
        crop_url=p['service']+'/'+','.join(map(str,result['bbox']))+'/full/0/default.jpg'
        crop_bytes=get_bytes(crop_url,'verified_letter_crop')
        crop=Image.open(io.BytesIO(crop_bytes));crop.load()
        assert crop.format=='JPEG' and crop.size==(w,h)
        parent=Image.open(io.BytesIO(get_bytes(p['image_url'],'shared_page_image'))).convert('L')
        assert parent.size==(p['info']['width'],p['info']['height'])
        local=parent.crop((x,y,x+w,y+h))
        difference=ImageStat.Stat(ImageChops.difference(local,crop.convert('L'))).mean[0]
        assert difference<=12
        result['crop_url']=crop_url
        expansion_crop_checks[row['letter_id']]={'published':True,'size':list(crop.size),'mean_pixel_difference':difference,'edit_error':edit_error,'other_selected_names_in_region':[]}
    except Exception as error:
        expansion_crop_checks[row['letter_id']]={'published':False,'reason':str(error)[:300],'edit_error':edit_error}
flush_cache()
print({'additional_pages_after_independent_checks':sum(bool(v['chosen']) for v in expansion_matches.values()),'additional_crops_after_independent_checks':sum(v.get('published',False) for v in expansion_crop_checks.values()),'crop_checks':expansion_crop_checks,'rights_evidence':expansion_rights,'fetch_counts':fetch_counts})

# COMMAND ----------

# DBTITLE 1,Save verified images and publish existing-ID references
EXPANSION_ROOT=VOLUME_ROOT/'verified_expansion_01'
scan_volume_ddl=scan_ddl+', page_image_volume_path STRING, cropped_letter_image_volume_path STRING'
expansion_published=[];expansion_audits=[];image_index=[];planned_files={}
now=datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
for row in expansion_rows:
    match=expansion_matches[row['letter_id']];chosen=match['chosen']
    status=match['reason']
    if chosen:
        assert row['letter_id'] not in failed_negative_ids
        assert chosen['accepted'] and chosen['token_coverage']>=.85 and chosen['sequence_ratio']>=.78 and chosen['longest_exact_token_run']>=6 and chosen['endpoints_supported']
        assert chosen['independent_crop_ocr_edit_error']<=.25
        cp=citation_parts(row['newspaper_reference']);ark=chosen['ark'];page=chosen['page'];p=page_data[(ark,page)]
        rights=expansion_rights[ark]
        assert cp and cp[0]==1 and cp[1]==page and ark in issue_candidates(row)
        output={'letter_id':row['letter_id'],'archive_item_id':ark,'newspaper_date':row['publication_date'],'newspaper_page':page,'newspaper_column':cp[2],'archive_page_url':'https://texashistory.unt.edu/'+ark+'/m1/'+str(page)+'/','iiif_manifest_url':rights['evidence_url'],'page_image_url':p['image_url'],'cropped_letter_image_url':chosen.get('crop_url'),'match_confidence':float(chosen['score']),'rights_statement':"Item-specific Portal IIIF manifest metadata rights='pd' (public domain). Manifest license field: "+rights['license']+" . Retain source attribution and follow applicable copyright and archive terms; this is not an independently granted Creative Commons or blanket scan-redistribution license. Automated evidence checks only; no human visual/privacy/rights approval.",'attribution':rights['attribution'],'page_image_volume_path':None,'cropped_letter_image_volume_path':None}
        for image_type,url_key,path_key in [('page','page_image_url','page_image_volume_path'),('crop','cropped_letter_image_url','cropped_letter_image_volume_path')]:
            url=output[url_key]
            if not url: continue
            payload=get_bytes(url,'shared_page_image' if image_type=='page' else 'verified_letter_crop')
            digest=hashlib.sha256(payload).hexdigest()
            assert digest==http_cache[url]['sha256']
            with Image.open(io.BytesIO(payload)) as image:
                image.load();width,height=image.size
                assert image.format=='JPEG'
            previous=initial_scans.get(row['letter_id'],{})
            if previous.get(path_key):
                assert previous[url_key]==url,'Refusing to reassign an existing volume reference to another image'
                path=Path(previous[path_key])
            elif image_type=='page' and url in initial_page_files:
                path=Path(initial_page_files[url])
            elif image_type=='page':
                path=EXPANSION_ROOT/'pages'/f"{ark.split('/')[-1]}_page-{page}.jpg"
            else:
                assert expansion_crop_checks[row['letter_id']]['published']
                path=EXPANSION_ROOT/'crops'/(row['letter_id']+'.jpg')
            assert path.is_relative_to(VOLUME_ROOT)
            if path.exists(): assert hashlib.sha256(path.read_bytes()).hexdigest()==digest, f'Conflicting image file: {path}'
            if path in planned_files: assert planned_files[path]==payload
            planned_files[path]=payload;output[path_key]=str(path)
            image_index.append({'letter_id':row['letter_id'],'raw_id':row['raw_id'],'image_type':image_type,'source_url':url,'volume_path':str(path),'sha256':digest,'bytes':len(payload),'width':width,'height':height,'rights_statement':output['rights_statement'],'attribution':output['attribution']})
        expansion_published.append(output)
        status='verified_crop' if output['cropped_letter_image_url'] else 'verified_page_only'
    detail={'batch':'database-only-expansion-01','source_raw_id':row['raw_id'],'source_document_id':row['document_id'],'source_date':row['publication_date'].isoformat(),'source_citation':row['newspaper_reference'],'citation_semantics':'section,page,column; not PDFpage','newspaper_column_status':'transcribed; physical numbering not independently verified','match':match,'crop_check':expansion_crop_checks.get(row['letter_id']),'rights':expansion_rights.get(chosen['ark']) if chosen else None,'negative_controls':[n for n in expansion_negatives if n['letter_id']==row['letter_id']],'source_table_versions_before':source_versions,'human_visual_review':'not performed; automated identity, independent OCR, boundary and pixel checks only'}
    expansion_audits.append({'letter_id':row['letter_id'],'run_id':RUN_ID,'status':status,'detail_json':json.dumps(detail,ensure_ascii=False),'checked_at':now})
assert expansion_published,'No additional verified images: do not publish guessed associations'
approved_ids=[r['letter_id'] for r in expansion_published]
assert len(approved_ids)==len(set(approved_ids))
manifest={'batch':'database-only-expansion-01','source_table':NS+'.letter_scans','selected_existing_letter_ids':expansion_ids,'verified_existing_letter_ids':approved_ids,'images':sorted(image_index,key=lambda e:(e['letter_id'],e['image_type'])),'limitations':'Repository pd designation, not blanket CC0; no human review. Native pixels only; no upscaling. Selected conservative batch, not a corpus accuracy estimate.'}
manifest_bytes=(json.dumps(manifest,sort_keys=True,indent=2,ensure_ascii=False)+'\n').encode()
manifest_path=EXPANSION_ROOT/'index.json'
if manifest_path.exists(): assert manifest_path.read_bytes()==manifest_bytes,'Refusing to overwrite a different batch index'
# Validate every destination first. Write-only-if-absent prevents replacing any prior archive object.
created_paths=[]
for path,payload in planned_files.items():
    path.parent.mkdir(parents=True,exist_ok=True)
    if not path.exists():
        with path.open('xb') as file: file.write(payload)
        created_paths.append(str(path))
    assert hashlib.sha256(path.read_bytes()).hexdigest()==hashlib.sha256(payload).hexdigest()
if not manifest_path.exists():
    with manifest_path.open('xb') as file:file.write(manifest_bytes)
# Files and supporting audit evidence precede the single atomic publication MERGE.
for audit in expansion_audits:
    if audit['letter_id'] in initial_audit_rows:
        assert initial_audit_rows[audit['letter_id']]['status']==audit['status'],'Existing audit outcome differs; manual reconciliation required'
merge_rows('letter_scan_audit',[a for a in expansion_audits if a['letter_id'] not in initial_audit_rows],audit_ddl,'letter_id')
merge_rows('letter_scans',expansion_published,scan_volume_ddl,'letter_id')
persisted_batch=spark.sql(f'''SELECT count(*) rows,count(DISTINCT letter_id) unique_ids,count(page_image_volume_path) page_paths,count(cropped_letter_image_volume_path) crop_paths FROM {NS}.letter_scans WHERE array_contains(:ids,letter_id)''',args={'ids':approved_ids}).first().asDict()
expected_batch={'rows':len(expansion_published),'unique_ids':len(expansion_published),'page_paths':len(expansion_published),'crop_paths':sum(bool(r['cropped_letter_image_volume_path']) for r in expansion_published)}
assert persisted_batch==expected_batch,(persisted_batch,expected_batch)
assert spark.sql(f'SELECT count(*) n FROM {NS}.letter_scan_audit WHERE array_contains(:ids,letter_id)',args={'ids':expansion_ids}).first().n==len(expansion_ids)
print({'persisted_batch':persisted_batch,'new_letter_matches_this_run':len(set(approved_ids)-set(initial_scans)),'new_image_files_this_run':len(created_paths),'new_files':created_paths,'unique_image_files_used_by_batch':len(planned_files),'index_path':str(manifest_path),'fetch_counts':fetch_counts})
display(spark.sql(f'SELECT letter_id,newspaper_date,newspaper_page,page_image_volume_path,cropped_letter_image_volume_path FROM {NS}.letter_scans WHERE array_contains(:ids,letter_id) ORDER BY newspaper_date,letter_id',args={'ids':approved_ids}))

# COMMAND ----------

# DBTITLE 1,Independently reconcile stored IDs images and source versions
final_rows=[r.asDict() for r in spark.sql(f'SELECT * FROM {NS}.letter_scans ORDER BY letter_id LIMIT 2001').collect()]
assert 0<len(final_rows)<=2000
final_by_id={r['letter_id']:r for r in final_rows}
expected_ids=set(initial_scans)|set(approved_ids)
assert len(final_rows)==len(expected_ids)==len(final_by_id) and set(final_by_id)==expected_ids
for letter_id,original in initial_scans.items():assert final_by_id[letter_id]==original,'A prior scan outcome or volume reference changed'
assert [r.asDict() for r in spark.sql(f'SELECT * FROM {NS}.letter_scan_sample ORDER BY letter_id').collect()]==initial_sample_rows
final_audits={r.letter_id:r.asDict() for r in spark.sql(f'SELECT * FROM {NS}.letter_scan_audit').collect()}
for letter_id,original in initial_audit_rows.items():assert final_audits[letter_id]==original,'Prior audit evidence changed'
# Independently use persisted audit raw IDs to join back to the database, not the in-memory selected candidate list.
source_reconciliation=spark.sql(f'''SELECT count(*) n,count(DISTINCT s.letter_id) unique_ids,
 count_if(r.raw_id IS NULL OR p.letter_id IS NULL OR r.source_id<>'denton' OR r.extractor_version<>'denton-whole-word-v3' OR NOT(s.newspaper_date <=> r.publication_date) OR NOT(s.newspaper_page <=> try_cast(split_part(replace(r.newspaper_reference,' ',''),',',2) AS INT)) OR NOT(s.newspaper_column <=> split_part(replace(r.newspaper_reference,' ',''),',',3))) invalid
 FROM {NS}.letter_scans s JOIN {NS}.letter_scan_audit a USING(letter_id)
 LEFT JOIN {NS}.letters_raw r ON r.raw_id=get_json_object(a.detail_json,'$.source_raw_id') AND r.publication_date>=DATE'1909-01-01' AND r.publication_date<DATE'1924-01-01'
 LEFT JOIN {NS}.letter_provenance p ON p.raw_id=r.raw_id AND p.letter_id=s.letter_id AND p.document_id=r.document_id
 WHERE s.newspaper_date>=DATE'1909-01-01' AND s.newspaper_date<DATE'1924-01-01' ''').first().asDict()
assert source_reconciliation=={'n':len(final_rows),'unique_ids':len(final_rows),'invalid':0},source_reconciliation
file_verification={}
for row in final_rows:
    chosen=row['archive_item_id']
    if not chosen:
        assert all(row[c] is None for c in ['archive_page_url','iiif_manifest_url','page_image_url','cropped_letter_image_url']+path_columns)
        continue
    m=manifests[chosen]
    assert [v['value'] for v in m['metadata'] if v['label']=='date']==[row['newspaper_date'].isoformat()]
    assert [v['value'] for v in m['metadata'] if v['label']=='rights']==['pd']
    assert row['attribution']==m['attribution'] and "rights='pd'" in row['rights_statement']
    for path_col,url_col in [('page_image_volume_path','page_image_url'),('cropped_letter_image_volume_path','cropped_letter_image_url')]:
        path=row[path_col];url=row[url_col]
        assert bool(path)==bool(url)
        if not path:continue
        assert Path(path).is_relative_to(VOLUME_ROOT) and url in http_cache
        payload=Path(path).read_bytes();digest=hashlib.sha256(payload).hexdigest()
        assert digest==http_cache[url]['sha256']
        with Image.open(io.BytesIO(payload)) as image:
            image.load();assert image.format=='JPEG';dimensions=image.size
        file_verification[path]={'sha256':digest,'dimensions':dimensions}
for path,original in initial_file_checks.items():assert file_verification[path]['sha256']==original['sha256'] and file_verification[path]['dimensions']==original['dimensions']
assert hashlib.sha256(PILOT_INDEX.read_bytes()).hexdigest()==pilot_index_sha256
saved_manifest=json.loads(manifest_path.read_text(encoding='utf-8'))
assert set(saved_manifest['verified_existing_letter_ids'])==set(approved_ids)
for entry in saved_manifest['images']:
    assert file_verification[entry['volume_path']]['sha256']==entry['sha256']
    assert file_verification[entry['volume_path']]['dimensions']==(entry['width'],entry['height'])
    row=final_by_id[entry['letter_id']]
    path_col='page_image_volume_path' if entry['image_type']=='page' else 'cropped_letter_image_volume_path'
    assert row[path_col]==entry['volume_path']
cache_validation=spark.sql(f'SELECT count(*) responses,count(DISTINCT url) unique_urls,count_if(sha2(payload,256)<>sha256 OR payload IS NULL OR sha256 IS NULL) damaged FROM {NS}.letter_scan_cache').first().asDict()
assert cache_validation['responses']==cache_validation['unique_urls']==len(http_cache) and cache_validation['damaged']==0
read_only_versions_after={t:int(spark.sql(f'DESCRIBE HISTORY {NS}.{t} LIMIT 1').first()['version']) for t in SOURCE_TABLES}
assert read_only_versions_after==source_versions
assert all(not n['accepted'] for n in expansion_negatives if n['letter_id'] in approved_ids)
total_counts=spark.sql(f'''SELECT count(*) rows,count(DISTINCT letter_id) unique_ids,count(archive_item_id) verified_page_associations,count(DISTINCT page_image_url) unique_pages,count(cropped_letter_image_url) verified_crops,count(page_image_volume_path) page_paths,count(cropped_letter_image_volume_path) crop_paths,count_if(archive_item_id IS NULL) unresolved FROM {NS}.letter_scans WHERE newspaper_date>=DATE'1909-01-01' AND newspaper_date<DATE'1924-01-01' ''').first().asDict()
assert total_counts['rows']==len(final_rows) and total_counts['unique_ids']==len(final_rows)
assert total_counts['verified_page_associations']==total_counts['page_paths'] and total_counts['verified_crops']==total_counts['crop_paths']
assert total_counts['unresolved']==16
final_scan_digest=hashlib.sha256(json.dumps(final_rows,sort_keys=True,default=str).encode()).hexdigest()
print({'final_totals':total_counts,'batch_matches':len(approved_ids),'batch_crops':expected_batch['crop_paths'],'incremental_existing_letter_matches':len(set(approved_ids)-set(initial_scans)),'distinct_saved_jpegs_verified':len(file_verification),'new_files_this_run':len(created_paths),'negative_control_cases':len(expansion_negatives),'excluded_ambiguous_ids':len(failed_negative_ids),'canonical_source_reconciliation':source_reconciliation,'source_versions_unchanged':read_only_versions_after,'cache':cache_validation,'fetch_counts':fetch_counts,'output_digest':final_scan_digest,'human_visual_privacy_rights_approval':'not performed; research output only'})

# COMMAND ----------

# DBTITLE 1,Select twenty diverse canonical letters
# Source PDF header defines DRC citations as (section, page, column), NOT PDF page numbers.
# Fifteen yearly representatives with varying text lengths + one shared-page partner for five years.
selection_sql=f'''WITH b AS (
 SELECT p.letter_id,r.raw_id,r.publication_date,r.newspaper_reference,r.author_raw,r.original_text,r.pdf_page,r.document_id,r.extractor_version
 FROM {NS}.letters_raw r JOIN {NS}.letter_provenance p ON p.raw_id=r.raw_id
 WHERE r.publication_date>=DATE'1909-01-01' AND r.publication_date<DATE'1924-01-01'
 AND r.extractor_version='denton-whole-word-v3'
), ranked AS (
 SELECT *,row_number() OVER(PARTITION BY year(publication_date) ORDER BY
 CASE WHEN publication_date=DATE'1915-12-14' AND replace(newspaper_reference,' ','') LIKE '1,3,%' THEN 0 ELSE 1 END,
 abs(length(original_text)-(80+pmod(year(publication_date),3)*180)),letter_id) rn FROM b
), main AS (SELECT * EXCEPT(rn) FROM ranked WHERE rn=1),
paired AS (
 SELECT b.*,row_number() OVER(PARTITION BY year(b.publication_date) ORDER BY b.letter_id) pair_rn
 FROM b JOIN main m ON b.publication_date=m.publication_date
 AND split_part(replace(b.newspaper_reference,' ',''),',',2)=split_part(replace(m.newspaper_reference,' ',''),',',2)
 WHERE b.letter_id<>m.letter_id
), extras AS (
 SELECT * EXCEPT(pair_rn),row_number() OVER(ORDER BY CASE WHEN year(publication_date) IN(1911,1915) THEN 0 ELSE 1 END,year(publication_date),letter_id) extra_rn FROM paired WHERE pair_rn=1
), chosen AS (SELECT * FROM main UNION ALL SELECT * EXCEPT(extra_rn) FROM extras WHERE extra_rn<=5)
SELECT * FROM chosen ORDER BY publication_date,letter_id'''
sample_frame=spark.sql(selection_sql)
sample_rows=[r.asDict() for r in sample_frame.collect()]
assert len(sample_rows)==20 and len({r['letter_id'] for r in sample_rows})==20
assert len({r['publication_date'].year for r in sample_rows})==15
merge_rows('letter_scan_sample',sample_rows,sample_ddl,'letter_id')
# Expected row count is checked, not only absence of duplicates.
ids=[r['letter_id'] for r in sample_rows]
assert spark.sql(f'SELECT count(*) n FROM {NS}.letter_scan_sample WHERE array_contains(:ids,letter_id)',args={'ids':ids}).first().n==20
display(sample_frame.select('letter_id','publication_date','newspaper_reference','author_raw','pdf_page'))
print({'selected':20,'years':15,'length_range':(min(len(r['original_text']) for r in sample_rows),max(len(r['original_text']) for r in sample_rows)),'sampling_note':'Deliberately diverse engineering pilot; not an accuracy estimate for the corpus.'})

# COMMAND ----------

# DBTITLE 1,Cache official title issue indexes
TITLE_URLS=['https://texashistory.unt.edu/explore/titles/t00150/','https://texashistory.unt.edu/explore/titles/t00009/']
# The identifiers.json endpoint is linked explicitly from each supplied title page.
issue_index={}
for title_url in TITLE_URLS:
    title_html=get_bytes(title_url,'title_metadata_html')
    parsed=BeautifulSoup(title_html,'html.parser')
    index_url=title_url+'identifiers.json'
    assert any(a.get('href','').endswith('/identifiers.json') for a in parsed.find_all('a',href=True)), 'Index endpoint not advertised by title'
    index=get_json(index_url,'title_issue_index')
    issue_index[title_url]=index
    print({'title':parsed.title.get_text(strip=True),'issues':len(index),'index_url':index_url})
# Official policies are cached separately from item-specific rights metadata.
terms_url='https://texashistory.unt.edu/terms-of-use/'
policy_url='https://texashistory.unt.edu/about/portal/policies/'
get_bytes(terms_url,'rights_terms_html');get_bytes(policy_url,'rights_policy_html')
flush_cache()
print('Indexes and rights policies cached once and reused across letters.')

# COMMAND ----------

# DBTITLE 1,Resolve issues and inspect cited pages
def citation_parts(value):
    m=re.fullmatch(r'\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+(?:[-&]\d+)?)\s*',value or '')
    return (int(m[1]),int(m[2]),m[3]) if m else None

def issue_candidates(row):
    day=row['publication_date'].isoformat()
    return sorted({ark for index in issue_index.values() for ark,meta in index.items() if meta.get('date')==day})

candidate_arks=sorted({ark for row in sample_rows for ark in issue_candidates(row)})
def fetch_manifest(ark):
    url='https://texashistory.unt.edu/'+ark+'/manifest/'
    try: return ark,get_json(url,'iiif_manifest'),None
    except Exception as e: return ark,None,str(e)[:400]
with ThreadPoolExecutor(max_workers=3) as pool:
    manifest_results=list(pool.map(fetch_manifest,candidate_arks))
manifests={ark:m for ark,m,error in manifest_results if m is not None}
manifest_errors={ark:error for ark,m,error in manifest_results if error}
flush_cache()
page_requests={}
for row in sample_rows:
    citation=citation_parts(row['newspaper_reference'])
    if not citation: continue
    section,page,col=citation
    # Do not silently convert an unknown newspaper section into an image index.
    if section!=1: continue
    for ark in issue_candidates(row):
        m=manifests.get(ark)
        if not m: continue
        dates=[x['value'] for x in m.get('metadata',[]) if x['label']=='date']
        if dates!=[row['publication_date'].isoformat()]: continue
        canvases=m.get('sequences',[{}])[0].get('canvases',[])
        if page>len(canvases): continue
        canvas=canvases[page-1]
        ocr_urls=[x['@id'] for x in canvas.get('otherContent',[]) if '/annotations/ocr/' in x.get('@id','')]
        resource=canvas['images'][0]['resource']
        service=resource['service']['@id']
        page_requests[(ark,page)]={'manifest':m,'canvas':canvas,'ocr_url':ocr_urls[0] if ocr_urls else None,'image_url':resource['@id'],'service':service}

def fetch_page(item):
    key,p=item
    result=dict(p)
    try:
        result['info']=get_json(p['service']+'/info.json','iiif_image_info')
        result['ocr']=get_json(p['ocr_url'],'ocr_word_annotations') if p['ocr_url'] else None
        image_bytes=get_bytes(p['image_url'],'shared_page_image')
        image=Image.open(io.BytesIO(image_bytes)); image.load()
        result['actual_image_size']=image.size
        result['image_bytes']=len(image_bytes)
    except Exception as e: result['error']=str(e)[:400]
    return key,result
with ThreadPoolExecutor(max_workers=3) as pool:
    page_data=dict(pool.map(fetch_page,page_requests.items()))
flush_cache()
for row in sample_rows:
    cp=citation_parts(row['newspaper_reference'])
    keys=[k for k in page_data if k[0] in issue_candidates(row) and cp and k[1]==cp[1]]
    print({'letter':row['letter_id'][:8],'date':row['publication_date'].isoformat(),'citation':row['newspaper_reference'],'issue_candidates':len(issue_candidates(row)),'cited_page_candidates':len(keys)})
print({'unique_manifests':len(manifests),'manifest_errors':manifest_errors,'shared_pages':len(page_data),'page_errors':{str(k):p['error'] for k,p in page_data.items() if p.get('error')},'fetch_counts':fetch_counts})

# COMMAND ----------

# DBTITLE 1,Match letter text and signatures to OCR coordinates
import difflib, statistics, math

def tokens(text): return re.findall(r'[a-z0-9]+',(text or '').lower())
def ocr_words(p):
    out=[]
    seen=set()
    for a in (p.get('ocr') or {}).get('resources',[]):
        match=re.search(r'#xywh=(\d+),(\d+),(\d+),(\d+)',a.get('on',''))
        if not match: continue
        box=tuple(map(int,match.groups()))
        for token in tokens(a.get('resource',{}).get('chars','')):
            # Some Portal annotation lists repeat the same word at identical coordinates.
            key=(token,box)
            if key not in seen:
                seen.add(key)
                out.append({'token':token,'box':box})
    return out

def reading_order(words):
    if not words: return []
    tolerance=max(2,statistics.median(w['box'][3] for w in words)*0.65)
    lines=[]
    for w in sorted(words,key=lambda w:(w['box'][1]+w['box'][3]/2,w['box'][0])):
        center=w['box'][1]+w['box'][3]/2
        if lines and abs(center-lines[-1][0])<=tolerance:
            lines[-1][1].append(w)
        else: lines.append((center,[w]))
    return [w for _,line in lines for w in sorted(line,key=lambda w:w['box'][0])]

for p in page_data.values():
    p['words']=ocr_words(p) if not p.get('error') else []
    p['median_word_height']=statistics.median(w['box'][3] for w in p['words']) if p['words'] else None

def match_letter(row,p):
    source=tokens(row['original_text']); names=[n for n in tokens(row['author_raw']) if len(n)>=3]
    if len(source)<12 or len(names)<2: return {'accepted':False,'reason':'insufficient_distinctive_source_or_signature'}
    surname=names[0]
    anchors=[w for w in p['words'] if w['token']==surname]
    best=None
    for anchor in anchors[:30]:
        ax,ay,aw,ah=anchor['box']
        for width in [125,140,155,175,200,230,260,300]:
            for offset in [0,25,50,75,100,130,160,200]:
                left=max(0,ax-offset);right=min(p['info']['width'],left+width)
                if not left<=ax+aw/2<=right: continue
                nearby=[w for w in p['words'] if left<=w['box'][0]+w['box'][2]/2<=right and ay-max(100,len(source)*7)<=w['box'][1]<=ay+max(100,len(source)*7)]
                ordered=reading_order(nearby)
                if anchor not in ordered: continue
                ai=ordered.index(anchor)
                signature_near=[w for w in ordered if abs(w['box'][1]-ay)<=max(14,ah*2)]
                if not set(names).issubset({w['token'] for w in signature_near}): continue
                signature=[w for w in signature_near if w['token'] in names]
                for extra in [0,3,7,12,20]:
                    # Many old newspaper letters put the child's name BEFORE the body.
                    for length,side in [(n,side) for n in sorted({len(source)+extra,int(len(source)*1.15)+extra}) for side in ('before','after')]:
                        end=ai+1 if side=='before' else min(len(ordered),ai+length+3)
                        start=max(0,end-length) if side=='before' else max(0,ai-len(names)-2)
                        segment=ordered[start:end];target=[w['token'] for w in segment]
                        sm=difflib.SequenceMatcher(None,source,target,autojunk=False)
                        blocks=[b for b in sm.get_matching_blocks() if b.size]
                        if not blocks: continue
                        matched=sum(b.size for b in blocks);coverage=matched/len(source);ratio=sm.ratio()
                        endpoints=min(b.a for b in blocks)<=1 and max(b.a+b.size for b in blocks)>=len(source)-1
                        longest=max(b.size for b in blocks)
                        # Require the specific child's full non-initial name locally, not generic Santa wording.
                        accepted=coverage>=0.85 and ratio>=0.78 and longest>=6 and endpoints
                        score=0.65*coverage+0.35*ratio
                        if best is not None and score<=best['score']: continue
                        j0=min(b.b for b in blocks);j1=max(b.b+b.size for b in blocks)
                        body=segment[j0:j1]
                        region_words=body+signature
                        boxes=[w['box'] for w in region_words]
                        pad=3
                        x=max(0,min(b[0] for b in boxes)-pad)
                        y=max(0,min(b[1] for b in boxes)-int(p['median_word_height']*1.5)-pad)
                        x2=min(p['info']['width'],max(b[0]+b[2] for b in boxes)+pad)
                        y2=min(p['info']['height'],max(b[1]+b[3] for b in boxes)+pad)
                        bbox=[x,y,x2-x,y2-y]
                        crop_safe=accepted and coverage>=0.92 and ratio>=0.84 and longest>=8 and bbox[2]<p['info']['width']*0.35 and bbox[3]<p['info']['height']*0.45
                        best={'accepted':accepted,'score':score,'token_coverage':coverage,'sequence_ratio':ratio,'longest_exact_token_run':longest,'endpoints_supported':endpoints,'signature_tokens':names,'signature_bbox':[min(w['box'][0] for w in signature),ay,max(w['box'][0]+w['box'][2] for w in signature),ay+ah],'bbox':bbox,'crop_safe':crop_safe,'ocr_body':' '.join(w['token'] for w in body),'source_tokens':len(source),'matched_tokens':matched,'reason':'body_and_signature_verified' if accepted else 'below_strict_match_threshold'}
    return best or {'accepted':False,'reason':'signature_not_found_or_body_unmatched'}

match_results={}
for row in sample_rows:
    cp=citation_parts(row['newspaper_reference'])
    candidates=[]
    if cp:
        for key,p in page_data.items():
            if key[0] in issue_candidates(row) and key[1]==cp[1] and not p.get('error'):
                result=match_letter(row,p);result['ark']=key[0];result['page']=key[1]
                candidates.append(result)
    accepted=sorted([r for r in candidates if r.get('accepted')],key=lambda r:r['score'],reverse=True)
    # Same-day duplicates are disambiguated by actual letter text, not by first search hit.
    chosen=accepted[0] if len(accepted)==1 else None
    match_results[row['letter_id']]={'chosen':chosen,'candidates':candidates,'reason':('verified_unique_issue' if chosen else 'multiple_supported_editions' if len(accepted)>1 else 'issue_not_in_title_indexes' if not issue_candidates(row) else 'letter_text_not_verified')}
    print({'letter':row['letter_id'][:8],'year':row['publication_date'].year,'chosen':chosen['ark'] if chosen else None,'scores':[(r['ark'],round(r.get('token_coverage',0),3),round(r.get('sequence_ratio',0),3),r.get('crop_safe',False),r.get('reason')) for r in candidates]})
print({'verified_letters':sum(bool(r['chosen']) for r in match_results.values()),'crop_candidates':sum(bool(r['chosen'] and r['chosen'].get('crop_safe')) for r in match_results.values())})

# COMMAND ----------

# DBTITLE 1,Challenge matches with same-page negative controls
# Keep each child's name fixed, but substitute its paired neighbor's letter body.
# These are deliberately difficult negatives: same issue/page and similar Santa language.
negative_controls=[]
for row in sample_rows:
    partners=[q for q in sample_rows if q['letter_id']!=row['letter_id'] and q['publication_date']==row['publication_date'] and q['newspaper_reference']==row['newspaper_reference']]
    for q in partners:
        cp=citation_parts(row['newspaper_reference'])
        for key,p in page_data.items():
            if cp and key[0] in issue_candidates(row) and key[1]==cp[1]:
                wrong=dict(row,original_text=q['original_text'])
                check=match_letter(wrong,p)
                negative_controls.append({'letter':row['letter_id'][:8],'wrong_body':q['letter_id'][:8],'ark':key[0],'accepted':check.get('accepted',False),'coverage':check.get('token_coverage',0),'ratio':check.get('sequence_ratio',0),'bbox':check.get('bbox')})
print({'negative_controls':len(negative_controls),'false_acceptances':sum(x['accepted'] for x in negative_controls),'details':negative_controls})
assert not any(x['accepted'] for x in negative_controls),'A neighboring letter body was incorrectly assigned to this author; do not publish.'

# COMMAND ----------

# DBTITLE 1,Verify crop pixels and item-specific rights before publishing
from PIL import ImageChops, ImageStat
import xml.etree.ElementTree as ET

def semiglobal_distance(source,target):
    # Independent edit-distance check; unlike the matcher, permits free OCR prefix/suffix.
    previous=[0]*(len(target)+1)
    for i,a in enumerate(source,1):
        current=[i]
        for j,b in enumerate(target,1):
            current.append(min(previous[j]+1,current[-1]+1,previous[j-1]+(a!=b)))
        previous=current
    return min(previous)/max(1,len(source))

rights_evidence={}
for ark in sorted({r['chosen']['ark'] for r in match_results.values() if r['chosen']}):
    m=manifests[ark]
    rights=[str(x['value']) for x in m.get('metadata',[]) if x['label']=='rights']
    xml_url='https://texashistory.unt.edu/'+ark+'/metadata.untl.xml'
    # The first UNTL XML request triggered archive access validation. Do not retry or bypass it.
    # Rights below are verified directly from the publicly accessible item-specific IIIF manifest.
    rights_evidence[ark]={'manifest_rights':rights,'license':m.get('license'),'attribution':m.get('attribution'),'untl_metadata_url':xml_url,'untl_xml_status':'Not retrieved: metadata XML endpoint requires archive access validation; manifest is the verified source.'}
    print({'ark':ark,'rights_evidence':rights_evidence[ark]})

crop_checks={}
for row in sample_rows:
    result=match_results[row['letter_id']]['chosen']
    if not result: continue
    p=page_data[(result['ark'],result['page'])]
    x,y,w,h=result['bbox']
    roi=[q for q in p['words'] if x<=q['box'][0]+q['box'][2]/2<=x+w and y<=q['box'][1]+q['box'][3]/2<=y+h]
    edit_error=semiglobal_distance(tokens(row['original_text']),[q['token'] for q in reading_order(roi)])
    result['independent_crop_ocr_edit_error']=edit_error
    assert edit_error<=0.25,'Independent source-text check failed; do not publish this association'
    if not result.get('crop_safe') or edit_error>0.15:
        crop_checks[row['letter_id']]={'published':False,'reason':'crop_boundary_or_ocr_threshold_not_met','edit_error':edit_error}
        continue
    try:
        assert p['canvas']['width']==p['info']['width'] and p['canvas']['height']==p['info']['height'],'OCR/native pixel scales differ'
        crop_url=p['service']+'/'+','.join(map(str,result['bbox']))+'/full/0/default.jpg'
        crop=Image.open(io.BytesIO(get_bytes(crop_url,'verified_letter_crop')));crop.load()
        assert crop.size==(w,h),'Returned crop pixel dimensions differ from requested rectangle'
        parent=Image.open(io.BytesIO(get_bytes(p['image_url'],'shared_page_image'))).convert('L')
        local=parent.crop((x,y,x+w,y+h))
        difference=ImageStat.Stat(ImageChops.difference(local,crop.convert('L'))).mean[0]
        assert difference<=12,'Remote crop does not reproduce the cached parent page region'
        result['crop_url']=crop_url
        crop_checks[row['letter_id']]={'published':True,'size':crop.size,'mean_pixel_difference':difference,'edit_error':edit_error}
    except Exception as e:
        crop_checks[row['letter_id']]={'published':False,'reason':str(e)[:300],'edit_error':edit_error}
flush_cache()
print({'crop_checks':crop_checks,'page_pixel_dimensions':sorted({p['actual_image_size'] for p in page_data.values()}),'median_ocr_word_height_range':(min(p['median_word_height'] for p in page_data.values()),max(p['median_word_height'] for p in page_data.values()))})

# COMMAND ----------

# DBTITLE 1,Publish only verified scan links and retain unresolved outcomes
assert len(negative_controls)==12 and not any(x['accepted'] for x in negative_controls)
published_rows=[];audit_rows=[]
now=datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
for row in sample_rows:
    cp=citation_parts(row['newspaper_reference']); match=match_results[row['letter_id']]; chosen=match['chosen']
    output={k:None for k in ['letter_id','archive_item_id','newspaper_date','newspaper_page','newspaper_column','archive_page_url','iiif_manifest_url','page_image_url','cropped_letter_image_url','match_confidence','rights_statement','attribution']}
    output.update(letter_id=row['letter_id'],newspaper_date=row['publication_date'],newspaper_page=cp[1] if cp else None,newspaper_column=cp[2] if cp else None,match_confidence=0.0,rights_statement='No verified letter-level scan association; image reuse rights not established for this letter. Candidate metadata are retained only in the separate audit table.')
    if chosen:
        p=page_data[(chosen['ark'],chosen['page'])];rights=rights_evidence[chosen['ark']]
        assert rights['manifest_rights']==['pd'],'Do not publish a scan without reviewed item-specific rights metadata'
        assert chosen['independent_crop_ocr_edit_error']<=0.25
        output.update(archive_item_id=chosen['ark'],archive_page_url='https://texashistory.unt.edu/'+chosen['ark']+'/m1/'+str(chosen['page'])+'/',iiif_manifest_url='https://texashistory.unt.edu/'+chosen['ark']+'/manifest/',page_image_url=p['image_url'],cropped_letter_image_url=chosen.get('crop_url'),match_confidence=float(chosen['score']),attribution=rights['attribution'],rights_statement="Item-specific Portal IIIF manifest metadata rights='pd' (public domain). Manifest license field: "+rights['license']+" ; archive policy: https://texashistory.unt.edu/about/portal/policies/ . Retain source attribution and follow applicable copyright and archive terms; this is not an independently granted Creative Commons or blanket scan-redistribution license. UNTL XML was not retrieved because the endpoint requires access validation.")
    status='verified_crop' if output['cropped_letter_image_url'] else 'verified_page_only' if chosen else match['reason']
    detail={'source_raw_id':row['raw_id'],'source_date':row['publication_date'].isoformat(),'source_citation':row['newspaper_reference'],'citation_semantics':'source PDF: section,page,column; pdf_page is NOT newspaper page','newspaper_column_status':'transcribed citation value; physical column number not independently inferred from scan','issue_candidates':issue_candidates(row),'match':match,'crop_check':crop_checks.get(row['letter_id']),'rights':rights_evidence.get(chosen['ark']) if chosen else None,'source_table_versions_before':source_versions,'negative_controls':{'tested':len(negative_controls),'false_acceptances':0},'sample_design':'20 letters, all15years1909-1923, paired shared pages; not a statistical accuracy estimate','human_visual_review':'not performed; automated OCR identity and pixel-region checks only'}
    published_rows.append(output)
    audit_rows.append({'letter_id':row['letter_id'],'run_id':RUN_ID,'status':status,'detail_json':json.dumps(detail,ensure_ascii=False),'checked_at':now})
assert len(published_rows)==20 and len({r['letter_id'] for r in published_rows})==20
# Publication is one atomic Delta MERGE. Audit is written first, so partial progress cannot expose unsupported links.
# Preserve the original pilot audit evidence on rerun; later batches have separate IDs.
existing_audit_ids={r.letter_id for r in spark.sql(f'SELECT letter_id FROM {NS}.letter_scan_audit').collect()}
merge_rows('letter_scan_audit',[r for r in audit_rows if r['letter_id'] not in existing_audit_ids],audit_ddl,'letter_id')
assert spark.sql(f'SELECT count(*) n FROM {NS}.letter_scan_audit WHERE array_contains(:ids,letter_id)',args={'ids':ids}).first().n==20
merge_rows('letter_scans',published_rows,scan_ddl,'letter_id')
counts=spark.sql(f'''SELECT count(*) rows,count(DISTINCT letter_id) unique_letters,count(archive_item_id) verified_pages,count(cropped_letter_image_url) verified_crops,count_if(archive_item_id IS NULL) unresolved FROM {NS}.letter_scans WHERE array_contains(:ids,letter_id)''',args={'ids':ids}).first().asDict()
assert counts=={'rows':20,'unique_letters':20,'verified_pages':4,'verified_crops':3,'unresolved':16},counts
print({'persisted_counts':counts,'confidence_semantics':'Heuristic OCR agreement score, not a calibrated probability;0meansnoverifiedassociation.'})
display(spark.sql(f'SELECT newspaper_date,newspaper_page,newspaper_column,archive_item_id,match_confidence,cropped_letter_image_url FROM {NS}.letter_scans WHERE array_contains(:ids,letter_id) ORDER BY newspaper_date,letter_id',args={'ids':ids}))

# COMMAND ----------

# DBTITLE 1,Validate persisted coverage, cache integrity and unchanged sources
expected_columns=['letter_id','archive_item_id','newspaper_date','newspaper_page','newspaper_column','archive_page_url','iiif_manifest_url','page_image_url','cropped_letter_image_url','match_confidence','rights_statement','attribution']
actual_columns=spark.table(NS+'.letter_scans').columns
assert actual_columns[:12]==expected_columns
assert set(actual_columns) in (set(expected_columns),set(expected_columns+['page_image_volume_path','cropped_letter_image_volume_path']))
# The pilot remains twenty rows; additional verified existing IDs are validated separately below.
stored=[r.asDict() for r in spark.sql(f'SELECT * FROM {NS}.letter_scans WHERE array_contains(:ids,letter_id) ORDER BY letter_id',args={'ids':ids}).collect()]
assert len(stored)==20 and {r['letter_id'] for r in stored}==set(ids)
assert sum(r['archive_item_id'] is not None for r in stored)==4
assert sum(r['cropped_letter_image_url'] is not None for r in stored)==3
for r in stored:
    if r['archive_item_id'] is None:
        assert all(r[k] is None for k in ['archive_page_url','iiif_manifest_url','page_image_url','cropped_letter_image_url','attribution'])
        assert r['match_confidence']==0
    else:
        assert r['archive_item_id'] in r['iiif_manifest_url'] and r['archive_item_id'] in r['page_image_url']
        assert r['newspaper_date'].isoformat() in [x['value'] for x in manifests[r['archive_item_id']]['metadata'] if x['label']=='date']
        assert "rights='pd'" in r['rights_statement'] and r['attribution']=='Denton Public Library - The Portal to Texas History'
missing_ids=spark.sql(f'''SELECT count(*) n FROM {NS}.letter_scans s LEFT ANTI JOIN {NS}.letter_provenance p ON p.letter_id=s.letter_id''').first().n
assert missing_ids==0
cache_stats=spark.sql(f'''SELECT count(*) responses,count(DISTINCT url) unique_urls,count_if(sha2(payload,256)<>sha256) damaged_payloads,count_if(kind='shared_page_image') shared_page_images,count_if(kind='verified_letter_crop') cached_crops FROM {NS}.letter_scan_cache''').first().asDict()
assert cache_stats['responses']==cache_stats['unique_urls'] and cache_stats['responses']>=69 and cache_stats['damaged_payloads']==0
assert cache_stats['shared_page_images']>=15 and cache_stats['cached_crops']>=3
versions_after={t:int(spark.sql(f'DESCRIBE HISTORY {NS}.{t} LIMIT 1').first()['version']) for t in SOURCE_TABLES}
assert versions_after==source_versions,{'before':source_versions,'after':versions_after}
# Independent persisted-audit reconciliation, rather than trusting only the in-memory matcher.
status_counts=spark.sql(f'SELECT status,count(*) letters FROM {NS}.letter_scan_audit WHERE array_contains(:ids,letter_id) GROUP BY status ORDER BY status',args={'ids':ids}).collect()
assert sum(r.letters for r in status_counts)==20
output_digest=hashlib.sha256(json.dumps(stored,sort_keys=True,default=str).encode()).hexdigest()
print({'final_output_digest':output_digest,'existing_tables_unchanged':versions_after,'cache':cache_stats,'fetch_counts':fetch_counts,'statuses':[r.asDict() for r in status_counts],'manual_audit':'Not performed; do not infer human visual/rights approval from automated tests.'})
display(spark.sql(f'''SELECT a.status,count(*) letters FROM {NS}.letter_scans s JOIN {NS}.letter_scan_audit a USING(letter_id) GROUP BY a.status ORDER BY a.status'''))