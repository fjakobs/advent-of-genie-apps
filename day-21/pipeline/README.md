# Santa Letter Pipeline

Four core independent Databricks notebooks ingest, clean, enrich, and analyze historical children's letters to Santa Claus from US newspapers (1909–1923). A fifth, standalone research pilot links a twenty-letter sample to original newspaper scans. Every letter originates from a real archival source; no synthetic letters are generated at any stage.

---

## Notebooks

Each notebook is self-contained and reads persisted inputs, not another notebook's Python state. Run 01–04 in numeric order on the first pass; afterwards each can be rerun independently. Notebook 05 requires existing `letters_raw` and `letter_provenance` but does not require successful AI enrichment.

| # | Notebook | Purpose |
|---|----------|---------|
| 01 | `01_ingest_archives` | Download the Denton PDF, extract letter candidates with the whole-word coordinate extractor (v3), write `source_documents`, `archive_pages`, `letters_raw`, validate five source-text fixtures against an independent parser (pypdf). Optionally ingest LOC OCR excerpts via a human-approved manifest. |
| 02 | `02_clean_letters` | Deduplicate, quarantine quality issues, preserve authentic spelling, redact addresses for `app_text`, write `letters_clean` and `letter_provenance`. Record quality accounting. |
| 03 | `03_enrich_letters` | Extract wishes, themes, historical references, and sentiment with `ai_extract` 2.1; embed redacted text with `ai_embed`; run semantic validation of AI metadata with an independent model (`ai_query`); write `letters_enriched` and `ai_cache`. |
| 04 | `04_build_analytics` | Create fail-closed `app_*` views (gated on human quality reviews) and ungated `analytics_*` views (yearly trends, popular wishes, gift categories, unusual requests, recurring themes). |
| 05 | `05_match_newspaper_scans` | Independent, conservative twenty-letter scan pilot. Cache official issue indexes, IIIF metadata, OCR and shared page images; publish only text-verified scan links; retain unresolved outcomes separately from guessed links. |

---

## Widgets (notebook parameters)

All four notebooks accept `catalog` and `schema`. Defaults and additional widgets:

| Widget | Default | Scope | Notes |
|--------|---------|-------|-------|
| `catalog` | `main` | all | Unity Catalog catalog. |
| `schema` | `santa_letters_history` | all | Target schema; created if absent. |
| `sample_size` | `25` | 01–04 | `0` = all. Notebook 01: reserved but full PDF is always processed. Notebook 02: limits how many current candidates are cleaned. Notebook 03: limits how many eligible letters are enriched. Notebook 04: limits display output only, not view definitions. |
| `volume` | `archives` | 01 | UC Volume for restricted source PDFs. |
| `refresh_sources` | `false` | 01 | `true` re-downloads even when a current-version document exists. |
| `enable_loc` | `false` | 01 | `true` processes approved LOC manifest entries. |
| `embedding_endpoint` | `system.ai.gte-large-en` | 03 | Foundation model serving endpoint (verified available as a listed system endpoint). |
| `retry_failed` | `false` | 03 | `true` retries previously failed inference; successful cached responses are never re-sent. |
| `validation_endpoint` | `system.ai.claude-sonnet-4-6` | 03 | Independent model for semantic validation of AI-extracted metadata. |

---

## Delta table model

### Ingestion layer

* **`source_documents`** — One row per fetched archive file + extractor version. Tracks SHA-256 digest, volume path, fetch timestamp, rights basis, and limitations.
* **`archive_pages`** — Per-page extraction status and full page text for the source PDF.
* **`letters_raw`** — Every extracted letter candidate. The current v3 whole-word extractor produces one set of rows; earlier v2 rows are retained for audit. The raw table therefore holds rows from both versions (see "Raw data quality" below).
* **`pipeline_issues`** — Logged warnings and errors from each ingestion run.
* **`loc_letter_manifest`** — Optional manifest for LOC Chronicling America OCR excerpts. Fields include `item_url`, `ocr_url`, `publication_date`, `newspaper_reference`, character offsets (`start_char`, `end_char`), `rights_url`, `rights_basis`, `approved_by`, `boundary_reviewed`, and `rights_approved`. No automatic search-result ingestion: every row requires a human reviewer to verify boundaries, dates, privacy, and rights, and to record the reviewer identity in `approved_by`, before the entry is processed.
* **`extraction_validation`** — Five source-selected reference spans checked against an independent parser (pypdf). Tests verify exact text match, independent parser match, and date match. This is NOT a human visual audit or a representative accuracy estimate.

### Cleaning layer

* **`letters_clean`** — Deduplicated canonical letters. Contains both `original_text` (restricted; authentic transcription) and `app_text` (address-redacted derivative). The `eligible` flag is `true` only when `quality_issues` is empty.
* **`letter_provenance`** — Maps every `raw_id` (including duplicates from both extractor versions) to its `letter_id` and `document_id`.
* **`quality_reviews`** — Manual human review records. Each review is keyed on `raw_id` + `content_hash` and carries boolean flags: `boundary_ok`, `date_ok`, `privacy_ok`, `rights_ok`, `approved`. This table is the app-release gate: app views return zero rows until reviews are populated.

### Enrichment layer

* **`ai_cache`** — Content-addressed inference cache keyed on task (`extract`, `embed`, or `semantic_check`), content hash, and a contract hash derived from the extraction schema, instructions, function version, enrichment version, and (for semantic checks) the validator model and contract. Prevents redundant remote calls; a committed successful entry is never inferred again.
* **`letters_enriched`** — Nested wishes (original_wish, normalized_gift, category, intended_recipient, quantity, evidence), themes, historical references, sentiment, and embedding vector (1,024 dimensions from `gte-large-en`). All metadata fields are AI-generated interpretations, not ground truth. Evidence spans must be verbatim substrings of the input; rows with ungrounded evidence, invalid recipients, or other validation failures are correctly quarantined (`success = false`, errors in `validation_errors`). After initial extraction/embedding, rows are written with `success = false` and `semantic_validation_pending` until the semantic validation stage independently confirms or rejects the metadata. Exact quote checks (structural) are necessary but not sufficient — an independent semantic check is intended to reject unsupported normalized types and themes even when evidence quotes match. It is another fallible AI check, not proof of factual correctness. The validator never rewrites or fills missing facts; it rejects uncertain metadata by appending to `validation_errors`.
* **`enrichment_runs`** — Run-level statistics: selected letters, extraction/embedding calls, cache hits, failures.

### Analytics / app layer (views)

* **`app_letters`**, **`app_wishes`**, **`app_themes`**, **`app_historical_references`** — Fail-closed views. A letter appears only when: `eligible = true`, source document is deterministically selected as the current version (latest `fetched_at` per `source_url`, complete), the relevant Denton archive page exists and has `status = 'ok'`, a successful matching enrichment exists (same `content_hash`, `success = true`, no validation errors), and at least one `quality_reviews` row keyed on `raw_id` + `content_hash` has all flags approved by a named reviewer. `app_letters` exposes `ai_sentiment`, `embedding`, `metadata_origin`, and `enrichment_id` alongside redacted text and provenance. No `original_text`, `author_raw`, addresses, or raw model JSON is exposed. The intended app access boundary is `app_*` views only. No UC grants or revokes have been applied; operators must configure and audit that boundary before deployment. App views currently return 0 rows as expected — no human reviews have been populated.
* **`analytics_yearly_trends`**, **`analytics_popular_wishes`**, **`analytics_gift_categories`**, **`analytics_unusual_requests`**, **`analytics_recurring_themes`** — Ungated views over all machine-eligible enriched data, without the quality-review requirement. Analytics views use deterministic current-source selection and the machine-eligibility flags recorded by cleaning; unlike the app-letter view, they do not independently re-check page status at query time.

---

## Raw data quality (current v3 extraction)

The Denton PDF contains 249 pages yielding 2,688 letter candidates from the current v3 whole-word coordinate extractor. Earlier v2 rows are retained for audit, so `letters_raw` holds a total of 5,376 rows across both versions — this is not the unique letter count.

Full current-version raw DQ breakdown:

| Metric | Count |
|--------|-------|
| Machine-eligible rows | 2,654 |
| Quarantined rows | 34 |
| — Malformed (unparseable) dates | 6 |
| — Out-of-scope dates (outside 1909–1923) | 6 |
| — Citation format issues | 12 |
| — Page layout review needed | 10 |

Some rows carry multiple issues; the breakdown lists each issue type independently.

Verified scoped date coverage of current eligible rows: 1909-12-07 through 1923-12-24.

### Extraction validation

Five source-derived, manually selected reference spans are checked against:
1. **Exact text match** — extracted `original_text` matches the expected reference.
2. **Independent parser match** — the expected text appears in pypdf's independent extraction of the same page.
3. **Date match** — the extracted `publication_date_raw` matches the reference date string.

All five fixtures pass all three checks. This validates the extractor on selected spans only; it is not a human visual audit and does not constitute a representative accuracy estimate for the full corpus.

---

## Cleaning summary (development sample)

With the default `sample_size=25`, notebook 02 processes the 25 earliest-dated current-version candidates. The earliest raw dates in this sample include quarantined values such as 1900 and 1901 (out-of-scope); the earliest in-scope eligible date is 1909-12-07. Of the 25 processed rows, 23 are machine-eligible and 2 are quarantined. Previously processed canonical rows from earlier runs are retained via MERGE, so the `letters_clean` table may contain 28 total rows across v2/v3 — this count reflects retained history, not the corpus size.

Reducing `sample_size` never deletes previously written rows. Only increasing the sample or setting `0` (all) expands the processed set.

No final full-corpus statistics should be drawn from development-sample counts. Do not gap-fill or extrapolate.

---

## Verified development run and remaining validation

Notebook 03 now executes end to end. The initial run timed out after 1,800 seconds without command progress; recovery reused 20 committed extraction responses and 20 embeddings, then processed the remaining three letters. The semantic validator's unsupported multi-field top-level DDL response format was replaced with an explicit strict JSON schema. Evidence and semantic acceptance checks were not weakened.

An independent table query verified **23 persisted enrichment rows with 23 unique IDs; 0 accepted and 23 quarantined**: 15 have structural/evidence errors and 8 were rejected by the semantic validator. All 23 embeddings have 1,024 dimensions; no null vectors or null/NaN elements were observed. No `semantic_validation_pending` markers remain. These are successful executions with rejected metadata, not a successful metadata-quality evaluation.

The independent validator (`system.ai.claude-sonnet-4-6` via `ai_query`) makes acceptance-only decisions in batches of eight across at most two partitions, never rewriting missing facts. Source-text-versus-output inspection of three quarantined letters independently confirmed examples of unsupported categories and themes: a pet's requested 'something' became category 'food', a story book became evidence for 'family', and personal requests became 'generosity'. This is a selected text review, not a human visual audit or representative accuracy study; the validator itself can also make mistakes.

A full notebook 03 rerun completed with **0 new extraction calls, 0 new embedding calls, 46 extraction/embedding cache hits, 0 new semantic calls, and 8 semantic cache hits**. Separate cache-table counts verified 23 unique extraction entries, 23 unique embedding entries, and 8 unique semantic-check entries; all function calls returned successfully. Function-call success does not imply supported metadata.

Notebook 04 was rerun after the cache test. Its acceptance checks passed: 2,688 unique current raw candidates, 25 processed current clean rows, 23 eligible and 2 quarantined; denominator accounting, rare-gift threshold, restricted-column exclusions, and the named human-review gate were checked. `analytics_yearly_trends` contains one 1909 row with 23 eligible letters, 0 accepted enrichments, and 0 coverage. Gift/category/theme analytics and all `app_*` views are empty. This is not evidence that the original letters contain no wishes; their AI metadata has not passed the quality gates. UC permissions were not inspected or changed by these assertions.

**Remaining blockers:** extraction quality needs improvement before enrichment-dependent analytics are useful. A genuine human source-page, date, privacy, rights, and metadata audit is still required; no approvals have been fabricated. The full corpus has not been cleaned or enriched, and LOC ingestion remains untested. The notebooks are runnable, but the present sample is not release-ready.

---

## Original newspaper scan pilot — verified 2026-12-15

Notebook `05_match_newspaper_scans` (workspace object `4219319790518835`) targets `main.santa_letters_history` explicitly; it does not use the 01–04 widgets. It selects exactly **20 distinct existing canonical IDs across every year 1909–1923**, using current `denton-whole-word-v3` raw records joined to provenance. Letter lengths range from 78–465 characters; five shared-page pairs exercise image reuse. This is a diverse engineering pilot, not a statistically representative accuracy estimate. Canonical IDs may exist in `letter_provenance` before those letters have been processed into the development-sample `letters_clean` table.

### Results and conservative publication

* Exact-date issue and cited-page candidates exist for **19/20 letters (95%)** in the two supplied title indexes. The 1919-12-12 issue was not found there; no adjacent date was substituted.
* **4/20 letters (20%)** passed individual body/name checks and an independent edit-distance check: Clay Oates (1909-12-22 p3), Richard Carl Smith (1912-12-11 p2), John Mark Gurley (1913-12-18 p2), Katherine Louise Kelly (1915-12-14 p3).
* **3/20 letters (15%)** additionally passed the stricter crop checks; Clay Oates has a verified page link only. Crops are 187×105, 160×111 and 174×88 native pixels respectively. No upscaling is represented as recovered detail.
* **16 unresolved rows** remain in `letter_scans` with null archive/image links: one missing issue and fifteen unverified letter-level text matches. An issue's existence alone is not evidence that the cited letter is on its page.
* `match_confidence` is an OCR-agreement heuristic, **not a calibrated probability**. Zero means no verified association. Positive scores are approximately 0.872–0.979.
* The source PDF explicitly labels newspaper citations **section, page, column**. `pdf_page` is a transcription-PDF page number, not a newspaper page. `newspaper_column` preserves the original citation; physical column numbering was **not independently confirmed**. The two same-date 1911 issues were both tested, not guessed between.

### New Delta tables only

* `letter_scans` — The original twelve fields (`letter_id`, `archive_item_id`, `newspaper_date`, `newspaper_page`, `newspaper_column`, `archive_page_url`, `iiif_manifest_url`, `page_image_url`, `cropped_letter_image_url`, `match_confidence`, `rights_statement`, `attribution`) plus `page_image_volume_path` and `cropped_letter_image_volume_path`. The original twenty pilot outcomes are preserved; the bounded database-only expansion below brings the table to 32 rows. Unresolved rows preserve source date/citation metadata but no unsupported archive association.
* `letter_scan_sample` — Twenty deterministic input records with raw IDs, authentic text and original citations.
* `letter_scan_cache` — Initially sixty-nine cached HTTP responses; seventy-five unique cached URLs after the database-only expansion. Each record stores URL, kind, bytes, content type, timestamp and SHA-256 for title metadata/indexes, policies, manifests, shared page images, OCR/image info or verified crops. Page images are cached per URL, not copied per letter. Cache loading is explicitly bounded; partition before scaling beyond this bounded batch.
* `letter_scan_audit` — Original twenty per-letter pilot outcomes plus diagnostic outcomes for the additional selected existing IDs. Evidence includes candidate ARKs, text metrics, rejection reasons, crop pixel checks, item-specific rights, source raw IDs and baseline source-table versions. The expansion preserves pre-existing audit records rather than rewriting their evidence on rerun. This remains one record per letter, not an append-only run history.

The initial twelve-column pilot notebook rerun verified **0 new HTTP requests and 72 cache hits**; its twenty-row output digest remained identical (`73b37b8978bfcc3ac98b833dd34235aef5ad3801baa4a350d0f1cd9765a56dad`). SHA-256 checks found zero corrupt cached payloads. Twelve same-page negative controls substituted a neighboring child's body while retaining the original author; **all twelve were rejected**. Independent OCR edit errors for the three crops were 2.0%, 4.8% and 5.4%; remote crops matched the requested dimensions and their parent page pixel regions within JPEG recompression tolerance. Automated checks are not a human visual review or a general accuracy guarantee.

All **twelve existing source table Delta versions stayed unchanged**: `letters_raw=3`, `letters_clean=3`, `letters_enriched=68`, `letter_provenance=3`, `quality_reviews=0`, `source_documents=3`, `archive_pages=2`, `ai_cache=48`, `enrichment_runs=4`, `pipeline_issues=2`, `extraction_validation=2`, `loc_letter_manifest=0`. No app UI, schedules, permissions, existing letter tables, AI metadata or app views were modified for this scan pilot.

### Image quality and scan-specific rights

The tested IIIF page images are only **1500 pixels wide** (heights 1814–3498); page-level median OCR word heights are 6–17 pixels. The tiny crops can be difficult to read and are not suitable evidence of print-quality reproduction. OCR mistakes, omitted/misread signatures, short names/initials, layout ambiguity and potentially inconsistent citations remain unresolved; no nearby page/date or fuzzy author guess was published to increase coverage. Higher-resolution source access and genuine human visual review are recommended before scaling or external presentation.

For **each of the four original pilot scan associations**, the accessible official item-specific IIIF manifest supplies `rights='pd'`, the attribution **Denton Public Library - The Portal to Texas History**, and a `license` field pointing to [The Portal to Texas History Terms of Use](https://texashistory.unt.edu/terms-of-use/). Also consult [Policies and Terms of Use](https://texashistory.unt.edu/about/portal/policies/). These item records indicate public domain; the terms URL is **not an independently granted Creative Commons license or blanket permission to redistribute all scans**. Retain the archive attribution and review rights for the intended reuse. The separate UNTL XML endpoint required archive access validation, which was not bypassed; XML rights were not claimed as verified. Rights for unresolved letter associations were not asserted. Historical scans may show unredacted names/addresses; this research cache and scan table are not approved for app exposure, and no human privacy/rights approval or UC access audit has been fabricated.

Run all cells of 05 on Python-capable Unity Catalog compute with outbound HTTPS to `texashistory.unt.edu`. Existing `requests`, BeautifulSoup and Pillow imports succeeded; no dependencies were installed or changed. Run only one writer at a time. The notebook separately validates the fixed twenty-letter pilot and a deterministic bounded batch of up to 64 additional existing canonical IDs. It is not a full-corpus expansion and does not resolve the earlier AI-enrichment release blockers.

---

## Database-only scan expansion — verified 2026-12-15

The additional batch uses only existing `denton-whole-word-v3` raw records joined to `letter_provenance` on raw ID and document ID. Exact source, 1909–1923 date scope, and section/page citation filters are applied together. No unrelated external letter images or invented canonical IDs were imported. The original sixteen unresolved pilot letters were retested and remain unresolved.

* **64 additional existing IDs tested**, using already cached issue/page candidates. The unchanged matcher initially supported 23 candidates. **163 same-page wrong-body/name challenges exposed ten ambiguous candidates**, all excluded; an independent OCR edit-distance check rejected one further candidate. These controls demonstrate a limitation of the original matcher, not that all candidate matches were correct.
* **12 additional verified page associations**, including **six verified crops**. The table now contains **32 unique existing IDs: 16 verified page associations and 16 original unresolved outcomes**. All sixteen page associations have volume paths; nine have crop volume paths. The images span seven distinct newspaper pages.
* **Nine new JPEGs saved: three pages and six crops**, under `/Volumes/main/santa_letters_history/archives/letter_scans/verified_expansion_01/{pages,crops}/`. Existing page files are reused rather than copied per letter. Together with the untouched seven pilot JPEGs, the table references **sixteen distinct verified files: seven pages and nine crops**.
* `/Volumes/main/santa_letters_history/archives/letter_scans/verified_expansion_01/index.json` records the selected and verified existing IDs plus per-image source URL, raw ID, volume path, SHA-256, byte length, native dimensions, attribution and rights statement. The original `verified_pilot/index.json` and existing files remain unchanged. Conflicting destination bytes or index contents are rejected, not overwritten.
* New crop checks retain the original strict coverage/sequence thresholds and add a neighboring-name boundary check. Independent OCR edit error must be at most 25% for a page association and 15% for a crop. The six new crops have 0–9.8% edit error and native dimensions from 160×59 to 191×64 pixels; each was checked against its parent image region, with mean pixel differences below 4.4 grayscale levels. These small archival crops are not print-quality reproductions or human visual approvals.
* Persisted audit raw IDs were independently joined back to source/provenance: **32 rows, 32 unique IDs, zero invalid source/date/page/column mappings**. All referenced file hashes and decoded dimensions were checked, as were all 75 cache payload hashes. All twelve source-table Delta versions remain at the values recorded above. Original scan rows, volume references, sample inputs and audit evidence were preserved.

The notebook now uses explicit MERGE column lists, so a twelve-field pilot record cannot erase additive volume-path columns. Additional verified records publish all fourteen fields only after files and supporting audit evidence exist. Only verified additional records enter `letter_scans`; unsuccessful additional attempts remain audit diagnostics rather than guessed scan links.

The expanded-table verification digest is `a7a80a04cd6084ba6d9cf9b5290f0b65ba6f84ae24d341a26323d83314e6159e`. Initial expansion execution made six new crop requests and reused cached pages/metadata. A complete rerun of all fifteen code cells subsequently verified **zero new HTTP requests, 102 cache hits, zero new image files and zero additional table IDs**, with the **same expanded-table digest**, 32 rows, sixteen verified page associations, nine crops and zero invalid source mappings. All sixteen referenced JPEG hashes/dimensions and all 75 cache payload hashes passed again; all twelve source-table versions remained unchanged.

All seven accepted newspaper issues have official manifest `rights='pd'` evidence and source attribution; that is not an independently granted CC0 license or blanket scan-redistribution permission. Historical names/addresses remain visible. No human visual, privacy or rights approval, UC access audit, app exposure or enrichment-quality approval is implied.

---

## Rights and licensing

### Underlying newspaper letters (1909–1923)

The original children's letters were published in US newspapers between 1909 and 1923. Under 17 USC § 304 (pre-1978 copyright term), these works had a maximum 95-year term from publication, which has expired. The underlying historical letter text is in the US public domain on this basis.

This assessment applies only to the underlying newspaper text, not to any modern compilation. Under 17 USC § 103, copyright in a compilation (such as the Denton transcription) extends only to the selection, coordination, and arrangement — it does not affect the public-domain status of the underlying pre-existing material.

References:
* [17 USC § 304 — Duration of copyright: subsisting copyrights](https://www.law.cornell.edu/uscode/text/17/304)
* [17 USC § 103 — Compilations and derivative works](https://copyright.gov/title17/92chap1.html)

### Denton Public Library compilation

Source PDF: <https://www.dentonpl.com/public/sc/news/santa_letters_1909-1920.pdf>
(Filename reads 1909–1920; the title page reads 1909–1923.)

The modern Denton compilation — including its introduction, arrangement, transcription accuracy, and any editorial additions — has **no blanket verified reuse license**. The public-domain determination above covers the historical newspaper letter text only, not the compilation as a whole. Do not claim a Denton reuse license derived from LOC policy or any other external source.

Denton Public Library Special Collections policy: <https://www.dentonpl.com/public/catalog/policies/special_collections.pdf>

### Archive storage

The downloaded PDF is stored in the UC Volume `/Volumes/{catalog}/{schema}/archives/`, which operators must restrict to authorized research users. This project has not changed permissions or verified inherited access. This is a **research archive, not an app asset**. The volume must not be exposed for app redistribution. Only rights-cleared underlying letter text (via `app_text` in the fail-closed views) may be surfaced externally.

### Library of Congress (LOC) — optional expansion

LOC Chronicling America materials follow their own rights and access policy:
<https://www.loc.gov/collections/chronicling-america/about-this-collection/rights-and-access/>

The `loc_letter_manifest` table supports manifest-led ingestion of verified OCR excerpts. Each manifest row must carry item-specific `rights_url`, `rights_basis`, character offsets, and reviewer identity. The pipeline does **not** automatically ingest LOC search results or catalog records. No LOC records have been ingested yet. LOC APIs have not been live-tested (compute was unavailable during rights research); no verified OCR letter items exist and no sample entries have been invented. OCR quality issues require human review before any excerpt enters the pipeline.

### Publication date accuracy

The `publication_date` stored for each letter is the date parsed from the source PDF's transcription table, not independently verified. Date anomalies exist (malformed formats, out-of-scope values). Do not treat the recorded date as independently confirmed when anomalies are present.

### Rights URL status

Notebook 01 was rerun after changing `rights_url` to Denton's own Special Collections policy. A separate read verified that both stored Denton document versions now reference that policy and that 12 current rows with malformed or out-of-scope dates carry an explicit `UNVERIFIED` rights basis. The rerun added zero documents and zero letter candidates, preserving 2,688 current candidates. The policy reference is provenance, not a reuse license.

---

## Human review requirements

Quality reviews in `quality_reviews` require an **actual human reviewer**. Each review must confirm:

* `boundary_ok` — Letter start/end boundaries are correct.
* `date_ok` — Publication date matches the source.
* `privacy_ok` — No unredacted personal information in `app_text`.
* `rights_ok` — Rights basis is valid for the intended use.
* `approved` — Overall approval, including review of AI-generated semantic metadata (wishes, themes, sentiment, references).

The `reviewer` field must identify the human who performed the review. Reviews must reference the exact `raw_id` and `content_hash` of the row being reviewed. The human reviewer must also assess the AI-generated metadata for the letter: no automated pipeline — including the semantic validation stage — can guarantee zero hallucination or 100% metadata accuracy.

**Never fabricate approvals or auto-populate review records.** App views are designed to fail closed: they return zero rows until genuine human reviews exist.

For LOC manifest entries, the same standard applies: `approved_by` must be a real reviewer identity, and both `boundary_reviewed` and `rights_approved` must be set by a human who inspected the OCR excerpt boundaries, dates, privacy implications, and item-specific rights.

---

## App access model

No application has been built. No UC grants or revokes have been applied. The fail-closed `app_*` views are the designated app interface. Before deploying an app, the operator must:

* Grant the app principal `SELECT` **only** on the `app_*` views.
* Ensure the app principal has **no** access to raw tables (`letters_raw`, `source_documents`, `archive_pages`), the archive Volume, `ai_cache`, `letters_clean`, `quality_reviews`, or `analytics_*` views. Review inherited UC grants, which may provide broader access than intended.
* `original_text` is restricted; only `app_text` (redacted) is exposed through app views.
* Views return zero rows until all review flags are satisfied for at least one review per letter.

---

## Analytics caveats

* **"Unusual" requests** (`analytics_unusual_requests`) are defined as gifts observed in ≤ 2 distinct letters. This is a frequency threshold, not an objective measure of unusualness.
* **Bias and unknowns** — The corpus is a convenience sample from one library's transcription of local newspapers. It is not representative of all children, all regions, or all years. Unknown quantities remain `NULL`. Null category and theme labels are coalesced to `'unknown'` only in the aggregation views, not in the underlying tables. No values are invented.
* **Development sample** — With the current development run, 25 current candidates were cleaned and 23 were eligible for enrichment; analytics are limited to that processed subset and successfully validated metadata. Do not draw full-corpus conclusions or estimate population statistics from this sample.
* **No gap-filling** — Missing years, missing categories, or low counts are reported as-is. No interpolation or extrapolation is performed.

---

## Concurrency and idempotency

* **Single writer** — Run only one notebook at a time per stage. Do not run two instances of the same notebook concurrently against the same schema.
* **Committed caches** — Successful `ai_cache` entries prevent redundant inference calls on rerun. `source_documents` with `status='complete'` and matching `extractor_version` skip re-download when `refresh_sources=false`.
* **Failure recovery** — A remote call may repeat if execution fails before its cache entry is committed. Extraction/embedding commit per response; semantic validation commits batches of at most eight responses, so an interrupted semantic batch may repeat up to eight calls. Distributed task retries may also repeat inference. This is an at-least-once recovery design, not an exactly-once cost guarantee.
* **Sample shrink safety** — Reducing `sample_size` never deletes previously processed rows in any table. MERGE semantics insert new rows and update existing ones.

---

## Run instructions

### Prerequisites

* **Compute**: Python-capable compute with Unity Catalog access: serverless notebook compute or a UC-enabled cluster. A SQL warehouse is **not** sufficient (the notebooks require Python for HTTP fetching and PDF processing).
* **Permissions**: `CREATE SCHEMA` on the target catalog; `CREATE TABLE` and `CREATE VOLUME` on the target schema. `USE CATALOG` and `USE SCHEMA` grants.
* **Network**: Outbound HTTPS access to `www.dentonpl.com` (notebook 01) and, if LOC is enabled, to `www.loc.gov`, `loc.gov`, `tile.loc.gov`, `chroniclingamerica.loc.gov`.
* **AI / embedding services**: Notebook 03 requires access to `ai_extract`, `ai_embed` with `system.ai.gte-large-en` by default, and `ai_query` with the validator service `system.ai.claude-sonnet-4-6` by default. The principal must have the required service execution permissions. Verify both configured model services are listed and callable before running.
* **No Python helper files**: All code is self-contained in the notebooks. There are no external `.py` modules to install or manage. The optional scan pilot 05 also requires outbound HTTPS to `texashistory.unt.edu`; see its separate instructions above.

### Running the pipeline

1. **01_ingest_archives** — Run all cells in order. The `%pip install` cell installs `PyMuPDF==1.26.6` and `pypdf==6.4.2`. The pip install may trigger a Python environment restart (not always automatic). If a restart occurs, all Python state is cleared; rerun from the configuration cell onward to restore widget values and utility functions.
2. **02_clean_letters** — Run after ingestion has written `letters_raw` and `source_documents`.
3. **03_enrich_letters** — Run after cleaning has written `letters_clean`. Requires network access to AI endpoints.
4. **04_build_analytics** — Run after enrichment has written `letters_enriched`. Creates or replaces views; can be rerun freely.

No orchestration job or schedule has been created. The notebooks can be orchestrated externally (e.g., via a Databricks job with task dependencies) if desired.

### Dependency licensing

* **PyMuPDF 1.26.6** — Used for PDF page-level text and coordinate extraction in notebook 01. Licensed under AGPL-3.0 with a commercial license option. Review the license terms if the pipeline is deployed in a context where AGPL obligations apply.
* **pypdf 6.4.2** — Used as the independent reference parser in extraction validation (notebook 01). Licensed under BSD. Review the extractor licensing terms as appropriate for your use case.

---

## Project structure

```
santa_letter_pipeline/
├── README.md                  ← This file
├── 01_ingest_archives          (notebook)
├── 02_clean_letters            (notebook)
├── 03_enrich_letters           (notebook)
├── 04_build_analytics          (notebook)
└── 05_match_newspaper_scans     (standalone pilot notebook)
```

No additional files, scripts, or configuration outside these notebooks.
