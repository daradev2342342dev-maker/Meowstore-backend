-- Add Diamond & Game Product Editor columns to existing products table
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS product_type VARCHAR(50) NOT NULL DEFAULT 'Diamonds',
  ADD COLUMN IF NOT EXISTS quantity INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bonus_quantity INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS region VARCHAR(30) NOT NULL DEFAULT 'GLOBAL',
  ADD COLUMN IF NOT EXISTS badge VARCHAR(30),
  ADD COLUMN IF NOT EXISTS currency VARCHAR(10) NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS description TEXT;

CREATE INDEX IF NOT EXISTS idx_products_region ON products(game_id, region, is_available);
