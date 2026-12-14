-- Verified destination facts only: the evidence quote was found verbatim in the original guide.
-- @param destination STRING = Innsbruck
SELECT
  fact_type, name, detail, evidence_quote, climate
FROM main.aogc_elf_winter_travel.elf_destination_facts
WHERE destination = :destination AND fact_status = 'verified_fact'
ORDER BY CASE fact_type WHEN 'seasonal' THEN 0 WHEN 'festive' THEN 1 WHEN 'attraction' THEN 2 ELSE 3 END, name
