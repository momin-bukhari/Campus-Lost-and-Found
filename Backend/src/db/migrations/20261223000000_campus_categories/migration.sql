-- Keep existing category IDs and respect categories retired by administrators.
INSERT INTO campus."Category" ("name")
SELECT defaults.name
FROM (VALUES
  ('Accessories'),
  ('Bags & Backpacks'),
  ('Books & Documents'),
  ('Clothing'),
  ('Electronics'),
  ('Keys'),
  ('Stationery'),
  ('Wallets & ID Cards'),
  ('Water Bottles & Lunch Boxes'),
  ('Other')
) AS defaults(name)
WHERE NOT EXISTS (
  SELECT 1 FROM campus."Category" existing
  WHERE lower(trim(existing."name")) = lower(defaults.name)
)
ON CONFLICT ("name") DO NOTHING;
