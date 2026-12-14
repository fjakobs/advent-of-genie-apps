-- The original Markdown destination guide plus AI brochure ideas (labelled as suggestions in the UI).
-- @param destination STRING = Innsbruck
SELECT
  destination, state_or_province, country, continent, guide_md,
  to_json(ai_suggested_brochure_angles) AS angles_json,
  extraction_parse_ok
FROM main.aogc_elf_winter_travel.elf_destination_guides
WHERE destination = :destination
