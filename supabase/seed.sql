-- ============================================================
-- MEOW STORE - INITIAL SEED DATA
-- ============================================================

-- Roles
INSERT INTO roles (name, description) VALUES
  ('SUPER_ADMIN', 'Full system access'),
  ('ADMIN', 'Store and catalog management'),
  ('STAFF', 'Order processing and customer support'),
  ('CUSTOMER', 'Standard customer account')
ON CONFLICT (name) DO NOTHING;

-- Categories
INSERT INTO game_categories (name, slug, display_order) VALUES
  ('MOBA', 'moba', 1),
  ('Battle Royale', 'battle-royale', 2),
  ('RPG & Open World', 'rpg', 3),
  ('Sandbox', 'sandbox', 4),
  ('Sports', 'sports', 5)
ON CONFLICT (slug) DO NOTHING;

-- Product Packages
INSERT INTO product_packages (name, slug, display_order) VALUES
  ('Popular', 'popular', 1),
  ('Diamonds', 'diamonds', 2),
  ('Membership', 'membership', 3),
  ('Weekly', 'weekly', 4),
  ('Monthly', 'monthly', 5),
  ('Special Packages', 'special', 6)
ON CONFLICT (slug) DO NOTHING;

-- Payment Methods
INSERT INTO payment_methods (code, name, description, is_active, display_order) VALUES
  ('ABA_KHQR', 'ABA KHQR', 'Instant QR scan with ABA Mobile or any Bakong KHQR app', TRUE, 1),
  ('ABA_PAYWAY', 'ABA PayWay', 'Pay securely via ABA PayWay Checkout', TRUE, 2)
ON CONFLICT (code) DO NOTHING;

-- Games
INSERT INTO games (name, slug, publisher, description, image_url, is_featured, is_popular, is_active, display_order) VALUES
  ('Mobile Legends KH', 'mobile-legends', 'Moonton', 'Instant MLBB Diamonds & Weekly Diamond Pass.', '/images/mobile-legends.jpg', TRUE, TRUE, TRUE, 1),
  ('Magic Chess', 'magic-chess', 'Moonton', 'Instant Magic Chess: Go Go Diamonds & Passes.', '/images/magic-chess.jpg', TRUE, TRUE, TRUE, 2),
  ('Roblox Gift Card - Code', 'roblox-gift-card', 'Roblox Corp', 'Instant Roblox Digital Gift Card & Robux Codes.', '/images/roblox-gift-card.jpg', TRUE, TRUE, TRUE, 3),
  ('Free Fire', 'free-fire', 'Garena', 'Fast Free Fire Diamonds & Memberships.', '/images/free-fire.jpg', TRUE, TRUE, TRUE, 4),
  ('Genshin Impact', 'genshin-impact', 'HoYoverse', 'Genesis Crystals & Blessing of the Welkin Moon.', '/images/genshin-impact.jpg', TRUE, TRUE, TRUE, 5),
  ('Honor of Kings', 'honor-of-kings', 'Level Infinite', 'Instant Tokens for Honor of Kings.', '/images/honor-of-kings.jpg', TRUE, TRUE, TRUE, 6),
  ('Mobile Legends SG/MY', 'mobile-legends-sgmy', 'Moonton', 'Instant MLBB SG/MY Diamonds & Weekly Diamond Pass.', '/images/mobile-legends-sgmy.jpg', TRUE, TRUE, TRUE, 7),
  ('Mobile Legends PH', 'mobile-legends-ph', 'Moonton', 'Instant MLBB PH Diamonds & Weekly Diamond Pass.', '/images/mobile-legends-ph.jpg', TRUE, TRUE, TRUE, 8),
  ('Roblox SEND', 'roblox-send', 'Roblox Corp', 'Robux sent straight to your Roblox username.', '/images/roblox-send.jpg', TRUE, TRUE, TRUE, 9)
ON CONFLICT (slug) DO NOTHING;

-- Game Account Fields
INSERT INTO game_account_fields (game_id, field_key, field_label, field_type, placeholder, is_required, display_order)
SELECT id, 'player_id', 'Player ID (User ID)', 'text', 'e.g. 123456789', TRUE, 1 FROM games WHERE slug IN ('mobile-legends','mobile-legends-sgmy','mobile-legends-ph','magic-chess')
ON CONFLICT DO NOTHING;

INSERT INTO game_account_fields (game_id, field_key, field_label, field_type, placeholder, is_required, display_order)
SELECT id, 'server_id', 'Server ID (Zone ID)', 'text', 'e.g. 1234', TRUE, 2 FROM games WHERE slug IN ('mobile-legends','mobile-legends-sgmy','mobile-legends-ph','magic-chess')
ON CONFLICT DO NOTHING;

INSERT INTO game_account_fields (game_id, field_key, field_label, field_type, placeholder, is_required, display_order)
SELECT id, 'player_id', 'Roblox Username', 'text', 'e.g. Builderman', TRUE, 1 FROM games WHERE slug IN ('roblox-send','roblox-gift-card')
ON CONFLICT DO NOTHING;

INSERT INTO game_account_fields (game_id, field_key, field_label, field_type, placeholder, is_required, display_order)
SELECT id, 'player_id', 'Player ID', 'text', 'e.g. 9876543210', TRUE, 1 FROM games WHERE slug IN ('free-fire', 'pubg-mobile', 'honor-of-kings', 'efootball')
ON CONFLICT DO NOTHING;

INSERT INTO game_account_fields (game_id, field_key, field_label, field_type, placeholder, is_required, display_order)
SELECT id, 'player_id', 'UID', 'text', 'e.g. 800123456', TRUE, 1 FROM games WHERE slug = 'genshin-impact'
ON CONFLICT DO NOTHING;

INSERT INTO game_account_fields (game_id, field_key, field_label, field_type, placeholder, is_required, display_order)
SELECT id, 'server_id', 'Server', 'select', 'Select Server', TRUE, 2 FROM games WHERE slug = 'genshin-impact'
ON CONFLICT DO NOTHING;

-- Products are loaded from the configured provider.
-- Default Site Content
INSERT INTO site_content (section_key, content) VALUES
  ('hero', '{"headline": "Instant Game Top-Ups, Kawaii Prices!", "subheadline": "Play More, Pay Less! Fast, secure, 24/7 automated delivery via ABA PayWay & KHQR.", "ctaText": "Top Up Now"}'::jsonb),
  ('settings', '{"siteName": "MEOW STORE", "slogan": "Play More, Pay Less!", "currency": "USD", "supportEmail": "support@meowstore.gg", "telegram": "https://t.me/meowstore"}'::jsonb)
ON CONFLICT (section_key) DO NOTHING;
