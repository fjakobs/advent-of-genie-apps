-- Review classification lookup: one row per DISTINCT review comment (15 in the source),
-- instead of running AI over ~100k review rows. Idempotent: AI runs only for comments
-- not yet classified with the current prompt_version; usage stats refresh every run.

CREATE TABLE IF NOT EXISTS main.gaoc.elf_review_themes (
  comment STRING NOT NULL COMMENT 'Exact review comment text from samples.wanderbricks.reviews',
  sentiment STRING COMMENT 'ai_analyze_sentiment: positive / negative / neutral / mixed',
  theme STRING COMMENT 'ai_classify primary theme',
  review_count BIGINT COMMENT 'Non-deleted reviews using this comment',
  property_count BIGINT COMMENT 'Distinct properties with this comment',
  avg_rating DOUBLE,
  min_rating DOUBLE,
  max_rating DOUBLE,
  prompt_version STRING,
  classified_at TIMESTAMP,
  stats_refreshed_at TIMESTAMP
) COMMENT 'Elf Winter Travel Agency: AI labels for the distinct review comments. Join to reviews on comment.';

MERGE INTO main.gaoc.elf_review_themes t
USING (
  SELECT comment,
         count(*) AS review_count,
         count(DISTINCT property_id) AS property_count,
         round(avg(rating), 2) AS avg_rating,
         min(rating) AS min_rating,
         max(rating) AS max_rating
  FROM samples.wanderbricks.reviews
  WHERE NOT is_deleted AND comment IS NOT NULL
  GROUP BY comment
) s
ON t.comment = s.comment
WHEN MATCHED THEN UPDATE SET
  review_count = s.review_count, property_count = s.property_count,
  avg_rating = s.avg_rating, min_rating = s.min_rating, max_rating = s.max_rating,
  stats_refreshed_at = current_timestamp()
WHEN NOT MATCHED THEN INSERT (comment, review_count, property_count, avg_rating, min_rating, max_rating, stats_refreshed_at)
  VALUES (s.comment, s.review_count, s.property_count, s.avg_rating, s.min_rating, s.max_rating, current_timestamp());

MERGE INTO main.gaoc.elf_review_themes t
USING (
  SELECT comment,
         ai_analyze_sentiment(comment) AS sentiment,
         ai_classify(comment, array('cleanliness', 'host', 'location', 'amenities', 'value', 'listing accuracy', 'overall experience')) AS theme
  FROM main.gaoc.elf_review_themes
  WHERE prompt_version IS DISTINCT FROM 'v1'
) s
ON t.comment = s.comment
WHEN MATCHED THEN UPDATE SET
  sentiment = s.sentiment, theme = s.theme, prompt_version = 'v1', classified_at = current_timestamp();
