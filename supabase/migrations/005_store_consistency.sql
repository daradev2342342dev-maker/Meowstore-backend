BEGIN;

-- Restrict direct browser writes to account fields intended for self-service.
REVOKE UPDATE ON public.notifications FROM PUBLIC, anon, authenticated;
GRANT UPDATE (is_read) ON public.notifications TO authenticated;
DROP POLICY IF EXISTS "Users reply to own tickets" ON public.support_messages;
CREATE POLICY "Users reply to own tickets" ON public.support_messages FOR INSERT
WITH CHECK (
  sender_id = auth.uid() AND NOT is_staff_reply AND
  EXISTS (SELECT 1 FROM public.support_tickets t WHERE t.id = ticket_id AND t.customer_id = auth.uid())
);
CREATE INDEX IF NOT EXISTS provider_orders_customer_date
ON public.provider_orders ((payload->>'customer_id'), created_at DESC);

-- Backfill only missing player and server fields. Leave custom labels and game status alone.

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


NOTIFY pgrst, 'reload schema';
COMMIT;
