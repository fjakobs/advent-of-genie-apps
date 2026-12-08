-- North Pole gift shop holiday baseline, derived from the real TPC-DS retail
-- dataset (samples.tpcds_sf1). December store sales are the holiday shopping
-- baseline, split into three shopping phases that map to the three game rounds:
--   black_friday   = first third of December (early-season doorbusters)
--   christmas_rush  = mid December (peak gifting)
--   last_minute     = final week (last-minute panic buying)
-- Each row is the historical actual for one product category in one phase.
SELECT
  i.i_category                                                         AS category,
  CASE
    WHEN d.d_dom <= 10 THEN 'black_friday'
    WHEN d.d_dom <= 24 THEN 'christmas_rush'
    ELSE 'last_minute'
  END                                                                  AS phase,
  SUM(ss.ss_quantity)                                                  AS units_sold,
  ROUND(AVG(ss.ss_list_price), 2)                                      AS list_price,
  ROUND(AVG(ss.ss_wholesale_cost), 2)                                  AS unit_cost,
  ROUND(AVG(ss.ss_sales_price), 2)                                     AS avg_sale_price,
  ROUND(SUM(ss.ss_ext_sales_price), 0)                                 AS revenue,
  ROUND(SUM(ss.ss_net_profit), 0)                                      AS net_profit,
  COUNT(DISTINCT ss.ss_promo_sk)                                       AS promos_run
FROM samples.tpcds_sf1.store_sales ss
JOIN samples.tpcds_sf1.date_dim d ON ss.ss_sold_date_sk = d.d_date_sk
JOIN samples.tpcds_sf1.item i ON ss.ss_item_sk = i.i_item_sk
WHERE d.d_moy = 12
  AND i.i_category IS NOT NULL
GROUP BY
  i.i_category,
  CASE
    WHEN d.d_dom <= 10 THEN 'black_friday'
    WHEN d.d_dom <= 24 THEN 'christmas_rush'
    ELSE 'last_minute'
  END
ORDER BY category, phase;
