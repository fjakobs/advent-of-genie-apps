-- Unity Catalog views the app's Lakebase database is copied from (snapshot synced tables
-- main.santa_letters_history.mailroom_letters_synced and mailroom_mentions_synced).
-- The lex VALUES table mirrors shared/lexicon.ts; keep the two in sync.
-- After changing either view, re-run the synced tables' snapshot so the app sees the change.

CREATE OR REPLACE VIEW main.santa_letters_history.mailroom_letters
COMMENT 'Santa''s Mailroom app: one row per in-scope letter (1909-1923), source for the app''s Lakebase copy.'
AS
WITH current_doc AS (
  SELECT document_id, rights_basis, rights_url FROM (
    SELECT document_id, rights_basis, rights_url,
           ROW_NUMBER() OVER (PARTITION BY source_url ORDER BY fetched_at DESC, document_id DESC) AS rn
    FROM main.santa_letters_history.source_documents WHERE status = 'complete'
  ) WHERE rn = 1
),
best_enrichment AS (
  SELECT * FROM (
    SELECT e.*, ROW_NUMBER() OVER (PARTITION BY e.letter_id ORDER BY e.enrichment_id DESC) AS ern
    FROM main.santa_letters_history.letters_enriched e
    JOIN main.santa_letters_history.letters_clean c ON c.letter_id = e.letter_id AND c.content_hash = e.content_hash
    WHERE e.enrichment_version = 'santa-enrich-v1'
  ) WHERE ern = 1
),
letters AS (
  SELECT
    r.raw_id AS letter_key,
    p.letter_id,
    r.publication_date,
    year(r.publication_date) AS letter_year,
    r.newspaper_reference,
    r.pdf_page,
    r.source_url,
    d.rights_basis,
    d.rights_url,
    COALESCE(c.app_text, r.original_text) AS letter_text,
    lower(COALESCE(c.app_text, r.original_text)) AS t,
    c.letter_id IS NOT NULL AS is_reviewed_text,
    be.enrichment_id IS NOT NULL AS has_ai
  FROM main.santa_letters_history.letters_raw r
  JOIN current_doc d ON r.document_id = d.document_id
  LEFT JOIN main.santa_letters_history.letter_provenance p ON p.raw_id = r.raw_id
  LEFT JOIN main.santa_letters_history.letters_clean c ON c.letter_id = p.letter_id
  LEFT JOIN best_enrichment be ON be.letter_id = p.letter_id
  WHERE year(r.publication_date) BETWEEN 1909 AND 1923
    AND length(trim(r.original_text)) > 0
),
lex AS (
  SELECT * FROM VALUES
    ('doll', 'Doll', 'gift', 'Dolls & playthings', '\\bdolls?\\b'),
    ('sleepy_doll', 'Sleepy doll', 'gift', 'Dolls & playthings', 'sleepy|sleeping doll|go to sleep|shuts? (?:its|her) eyes|opens? and shuts?'),
    ('kewpie', 'Kewpie doll', 'gift', 'Dolls & playthings', 'kewpie'),
    ('doll_buggy', 'Doll buggy', 'gift', 'Dolls & playthings', 'doll buggy|doll carriage|go-cart|go cart|baby buggy'),
    ('tea_set', 'Tea set & dishes', 'gift', 'Dolls & playthings', 'tea.?set|set of dishes|\\bdishes\\b'),
    ('stove', 'Toy stove', 'gift', 'Dolls & playthings', '\\bstove\\b'),
    ('teddy', 'Teddy bear', 'gift', 'Dolls & playthings', 'teddy'),
    ('cradle', 'Doll bed & cradle', 'gift', 'Dolls & playthings', 'cradle|doll bed|doll trunk'),
    ('train', 'Toy train', 'gift', 'Toys & games', '\\btrains?\\b'),
    ('wagon', 'Wagon', 'gift', 'Toys & games', 'wagon'),
    ('rocking_horse', 'Rocking horse', 'gift', 'Toys & games', 'rock(?:y|ing).?horse'),
    ('ball', 'Ball', 'gift', 'Toys & games', 'football|foot ball|base.?ball|basket.?ball|\\bballs?\\b'),
    ('drum', 'Drum', 'gift', 'Toys & games', '\\bdrums?\\b'),
    ('horn', 'Horn', 'gift', 'Toys & games', '\\bhorns?\\b'),
    ('top_marbles', 'Tops & marbles', 'gift', 'Toys & games', '\\btops?\\b|marbles'),
    ('mechanical', 'Mechanical toy', 'gift', 'Toys & games', 'mechanical|wind.?up|erector|tinker.?toy|steam engine'),
    ('automobile', 'Automobile', 'gift', 'On the move', '\\bautos?\\b|automobile'),
    ('bicycle', 'Bicycle', 'gift', 'On the move', 'bicycle|\\bbikes?\\b|velocipede|tricycle'),
    ('skates', 'Skates', 'gift', 'On the move', 'skates'),
    ('sled', 'Sled', 'gift', 'On the move', '\\bsled\\b|sleigh'),
    ('airplane', 'Airplane', 'gift', 'On the move', 'aeroplane|airplane|air plane|flying machine'),
    ('irish_mail', 'Irish mail & kiddie car', 'gift', 'On the move', 'irish.?mail|kiddie car|kiddy car|scooter'),
    ('fireworks', 'Fireworks', 'gift', 'Bang & boom', 'fire.?works|fire.?crackers|sky.?rockets?|roman candles?|sparklers'),
    ('air_gun', 'Air gun', 'gift', 'Bang & boom', 'air.?guns?|air.?rifle'),
    ('pistol', 'Toy pistol & gun', 'gift', 'Bang & boom', 'pistol|cap gun|\\bguns?\\b'),
    ('sword', 'Sword', 'gift', 'Bang & boom', '\\bswords?\\b'),
    ('candy', 'Candy', 'gift', 'Sweets & fruit', 'cand(?:y|ies)'),
    ('nuts', 'Nuts', 'gift', 'Sweets & fruit', '\\bnuts\\b'),
    ('oranges', 'Oranges', 'gift', 'Sweets & fruit', 'oranges?'),
    ('apples', 'Apples', 'gift', 'Sweets & fruit', '\\bapples?\\b'),
    ('bananas', 'Bananas', 'gift', 'Sweets & fruit', 'bananas?'),
    ('book', 'Story book', 'gift', 'Books', '\\bbooks?\\b'),
    ('shoes', 'Shoes & boots', 'gift', 'Clothing', 'shoes|boots|overshoes|slippers'),
    ('gloves', 'Gloves & mittens', 'gift', 'Clothing', 'gloves|mittens'),
    ('coat', 'Coat, dress & sweater', 'gift', 'Clothing', '\\bcoat\\b|raincoat|sweater|\\bdress\\b|cloak'),
    ('cap', 'Cap & hat', 'gift', 'Clothing', '\\bcap\\b|\\bhat\\b|tam.?o.?shanter'),
    ('watch', 'Watch', 'gift', 'Keepsakes', '\\bwatch\\b|wrist watch'),
    ('ring', 'Ring', 'gift', 'Keepsakes', '\\brings?\\b'),
    ('jewelry', 'Necklace & bracelet', 'gift', 'Keepsakes', 'necklace|bracelet|locket|beads'),
    ('purse', 'Purse', 'gift', 'Keepsakes', 'purse|pocket.?book'),
    ('knife', 'Pocket knife', 'gift', 'Tools', 'knife'),
    ('tools', 'Tool chest', 'gift', 'Tools', '\\btools?\\b|hammer|\\bvise\\b|hatchet'),
    ('flashlight', 'Flashlight', 'gift', 'Tools', 'flash.?light|electric'),
    ('piano', 'Toy piano', 'gift', 'Music', 'piano'),
    ('harp', 'Harmonica', 'gift', 'Music', 'harmonica|mouth.?harp|french harp'),
    ('phonograph', 'Phonograph', 'gift', 'Music', 'phonograph|victrola|talking machine|graphophone'),
    ('pony', 'Pony', 'gift', 'Animals', 'pony|ponies'),
    ('puppy', 'Puppy & kitten', 'gift', 'Animals', 'pupp(?:y|ies)|\\bdog\\b|kitten|\\bkitty\\b'),
    ('war', 'Soldiers & the war', 'theme', 'Wishes beyond gifts', 'soldiers?|\\barmy\\b|\\bwar\\b|france|kaiser|\\bnavy\\b|red cross'),
    ('poor_children', 'Remember the poor', 'theme', 'Wishes beyond gifts', 'orphans?|poor (?:little )?(?:children|boys|girls|people|folks|kids|ones)|children who|have no (?:papa|mama|mother|father|home)'),
    ('for_family', 'Gifts for family', 'theme', 'Wishes beyond gifts', '(?:for|bring|forget|remember) (?:my |our )?(?:little |baby |big )?(?:brothers?|sisters?|baby|mama|mamma|papa|mother|father|grandma|grandmother|grandpa|cousins?)'),
    ('dont_forget', '“Don’t forget me”', 'theme', 'Wishes beyond gifts', 'don.?t forget|do not forget|please remember'),
    ('sickness', 'Sickness at home', 'theme', 'Wishes beyond gifts', '\\bsick\\b|hospital|\\bill\\b'),
    ('being_good', 'Promising to be good', 'theme', 'Wishes beyond gifts', '(?:been|be|am|i.?m) (?:a )?(?:very |real |real good |pretty )?good (?:boy|girl)|been good|been a good|will be good'),
    ('caring_santa', 'Caring for Santa', 'theme', 'Wishes beyond gifts', 'reindeer|chimney|mrs\\.? santa|your wife|be careful|don.?t get cold|freeze')
  AS lex(id, label, kind, category, pattern)
)
SELECT
  l.letter_key,
  l.publication_date,
  CAST(l.letter_year AS INT) AS letter_year,
  l.newspaper_reference,
  CAST(l.pdf_page AS INT) AS pdf_page,
  l.source_url,
  l.rights_basis,
  l.rights_url,
  replace(l.letter_text, CAST(CHAR(0) AS STRING), '') AS letter_text,
  l.is_reviewed_text,
  l.has_ai,
  to_json(be.wishes) AS ai_wishes_json,
  to_json(be.themes) AS ai_themes_json,
  to_json(be.historical_references) AS ai_references_json,
  be.metadata_origin AS ai_origin
FROM letters l
LEFT JOIN best_enrichment be ON be.letter_id = l.letter_id;

CREATE OR REPLACE VIEW main.santa_letters_history.mailroom_mentions
COMMENT 'Santa''s Mailroom app: one row per letter and wish or theme it mentions (patterns mirror the app''s shared/lexicon.ts).'
AS
WITH current_doc AS (
  SELECT document_id, rights_basis, rights_url FROM (
    SELECT document_id, rights_basis, rights_url,
           ROW_NUMBER() OVER (PARTITION BY source_url ORDER BY fetched_at DESC, document_id DESC) AS rn
    FROM main.santa_letters_history.source_documents WHERE status = 'complete'
  ) WHERE rn = 1
),
best_enrichment AS (
  SELECT * FROM (
    SELECT e.*, ROW_NUMBER() OVER (PARTITION BY e.letter_id ORDER BY e.enrichment_id DESC) AS ern
    FROM main.santa_letters_history.letters_enriched e
    JOIN main.santa_letters_history.letters_clean c ON c.letter_id = e.letter_id AND c.content_hash = e.content_hash
    WHERE e.enrichment_version = 'santa-enrich-v1'
  ) WHERE ern = 1
),
letters AS (
  SELECT
    r.raw_id AS letter_key,
    p.letter_id,
    r.publication_date,
    year(r.publication_date) AS letter_year,
    r.newspaper_reference,
    r.pdf_page,
    r.source_url,
    d.rights_basis,
    d.rights_url,
    COALESCE(c.app_text, r.original_text) AS letter_text,
    lower(COALESCE(c.app_text, r.original_text)) AS t,
    c.letter_id IS NOT NULL AS is_reviewed_text,
    be.enrichment_id IS NOT NULL AS has_ai
  FROM main.santa_letters_history.letters_raw r
  JOIN current_doc d ON r.document_id = d.document_id
  LEFT JOIN main.santa_letters_history.letter_provenance p ON p.raw_id = r.raw_id
  LEFT JOIN main.santa_letters_history.letters_clean c ON c.letter_id = p.letter_id
  LEFT JOIN best_enrichment be ON be.letter_id = p.letter_id
  WHERE year(r.publication_date) BETWEEN 1909 AND 1923
    AND length(trim(r.original_text)) > 0
),
lex AS (
  SELECT * FROM VALUES
    ('doll', 'Doll', 'gift', 'Dolls & playthings', '\\bdolls?\\b'),
    ('sleepy_doll', 'Sleepy doll', 'gift', 'Dolls & playthings', 'sleepy|sleeping doll|go to sleep|shuts? (?:its|her) eyes|opens? and shuts?'),
    ('kewpie', 'Kewpie doll', 'gift', 'Dolls & playthings', 'kewpie'),
    ('doll_buggy', 'Doll buggy', 'gift', 'Dolls & playthings', 'doll buggy|doll carriage|go-cart|go cart|baby buggy'),
    ('tea_set', 'Tea set & dishes', 'gift', 'Dolls & playthings', 'tea.?set|set of dishes|\\bdishes\\b'),
    ('stove', 'Toy stove', 'gift', 'Dolls & playthings', '\\bstove\\b'),
    ('teddy', 'Teddy bear', 'gift', 'Dolls & playthings', 'teddy'),
    ('cradle', 'Doll bed & cradle', 'gift', 'Dolls & playthings', 'cradle|doll bed|doll trunk'),
    ('train', 'Toy train', 'gift', 'Toys & games', '\\btrains?\\b'),
    ('wagon', 'Wagon', 'gift', 'Toys & games', 'wagon'),
    ('rocking_horse', 'Rocking horse', 'gift', 'Toys & games', 'rock(?:y|ing).?horse'),
    ('ball', 'Ball', 'gift', 'Toys & games', 'football|foot ball|base.?ball|basket.?ball|\\bballs?\\b'),
    ('drum', 'Drum', 'gift', 'Toys & games', '\\bdrums?\\b'),
    ('horn', 'Horn', 'gift', 'Toys & games', '\\bhorns?\\b'),
    ('top_marbles', 'Tops & marbles', 'gift', 'Toys & games', '\\btops?\\b|marbles'),
    ('mechanical', 'Mechanical toy', 'gift', 'Toys & games', 'mechanical|wind.?up|erector|tinker.?toy|steam engine'),
    ('automobile', 'Automobile', 'gift', 'On the move', '\\bautos?\\b|automobile'),
    ('bicycle', 'Bicycle', 'gift', 'On the move', 'bicycle|\\bbikes?\\b|velocipede|tricycle'),
    ('skates', 'Skates', 'gift', 'On the move', 'skates'),
    ('sled', 'Sled', 'gift', 'On the move', '\\bsled\\b|sleigh'),
    ('airplane', 'Airplane', 'gift', 'On the move', 'aeroplane|airplane|air plane|flying machine'),
    ('irish_mail', 'Irish mail & kiddie car', 'gift', 'On the move', 'irish.?mail|kiddie car|kiddy car|scooter'),
    ('fireworks', 'Fireworks', 'gift', 'Bang & boom', 'fire.?works|fire.?crackers|sky.?rockets?|roman candles?|sparklers'),
    ('air_gun', 'Air gun', 'gift', 'Bang & boom', 'air.?guns?|air.?rifle'),
    ('pistol', 'Toy pistol & gun', 'gift', 'Bang & boom', 'pistol|cap gun|\\bguns?\\b'),
    ('sword', 'Sword', 'gift', 'Bang & boom', '\\bswords?\\b'),
    ('candy', 'Candy', 'gift', 'Sweets & fruit', 'cand(?:y|ies)'),
    ('nuts', 'Nuts', 'gift', 'Sweets & fruit', '\\bnuts\\b'),
    ('oranges', 'Oranges', 'gift', 'Sweets & fruit', 'oranges?'),
    ('apples', 'Apples', 'gift', 'Sweets & fruit', '\\bapples?\\b'),
    ('bananas', 'Bananas', 'gift', 'Sweets & fruit', 'bananas?'),
    ('book', 'Story book', 'gift', 'Books', '\\bbooks?\\b'),
    ('shoes', 'Shoes & boots', 'gift', 'Clothing', 'shoes|boots|overshoes|slippers'),
    ('gloves', 'Gloves & mittens', 'gift', 'Clothing', 'gloves|mittens'),
    ('coat', 'Coat, dress & sweater', 'gift', 'Clothing', '\\bcoat\\b|raincoat|sweater|\\bdress\\b|cloak'),
    ('cap', 'Cap & hat', 'gift', 'Clothing', '\\bcap\\b|\\bhat\\b|tam.?o.?shanter'),
    ('watch', 'Watch', 'gift', 'Keepsakes', '\\bwatch\\b|wrist watch'),
    ('ring', 'Ring', 'gift', 'Keepsakes', '\\brings?\\b'),
    ('jewelry', 'Necklace & bracelet', 'gift', 'Keepsakes', 'necklace|bracelet|locket|beads'),
    ('purse', 'Purse', 'gift', 'Keepsakes', 'purse|pocket.?book'),
    ('knife', 'Pocket knife', 'gift', 'Tools', 'knife'),
    ('tools', 'Tool chest', 'gift', 'Tools', '\\btools?\\b|hammer|\\bvise\\b|hatchet'),
    ('flashlight', 'Flashlight', 'gift', 'Tools', 'flash.?light|electric'),
    ('piano', 'Toy piano', 'gift', 'Music', 'piano'),
    ('harp', 'Harmonica', 'gift', 'Music', 'harmonica|mouth.?harp|french harp'),
    ('phonograph', 'Phonograph', 'gift', 'Music', 'phonograph|victrola|talking machine|graphophone'),
    ('pony', 'Pony', 'gift', 'Animals', 'pony|ponies'),
    ('puppy', 'Puppy & kitten', 'gift', 'Animals', 'pupp(?:y|ies)|\\bdog\\b|kitten|\\bkitty\\b'),
    ('war', 'Soldiers & the war', 'theme', 'Wishes beyond gifts', 'soldiers?|\\barmy\\b|\\bwar\\b|france|kaiser|\\bnavy\\b|red cross'),
    ('poor_children', 'Remember the poor', 'theme', 'Wishes beyond gifts', 'orphans?|poor (?:little )?(?:children|boys|girls|people|folks|kids|ones)|children who|have no (?:papa|mama|mother|father|home)'),
    ('for_family', 'Gifts for family', 'theme', 'Wishes beyond gifts', '(?:for|bring|forget|remember) (?:my |our )?(?:little |baby |big )?(?:brothers?|sisters?|baby|mama|mamma|papa|mother|father|grandma|grandmother|grandpa|cousins?)'),
    ('dont_forget', '“Don’t forget me”', 'theme', 'Wishes beyond gifts', 'don.?t forget|do not forget|please remember'),
    ('sickness', 'Sickness at home', 'theme', 'Wishes beyond gifts', '\\bsick\\b|hospital|\\bill\\b'),
    ('being_good', 'Promising to be good', 'theme', 'Wishes beyond gifts', '(?:been|be|am|i.?m) (?:a )?(?:very |real |real good |pretty )?good (?:boy|girl)|been good|been a good|will be good'),
    ('caring_santa', 'Caring for Santa', 'theme', 'Wishes beyond gifts', 'reindeer|chimney|mrs\\.? santa|your wife|be careful|don.?t get cold|freeze')
  AS lex(id, label, kind, category, pattern)
)
SELECT l.letter_key, x.id AS item_id, x.kind, x.category, CAST(l.letter_year AS INT) AS letter_year
FROM letters l JOIN lex x ON l.t RLIKE x.pattern;
