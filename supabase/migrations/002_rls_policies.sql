-- ============================================================
-- MEOW STORE - ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE games ENABLE ROW LEVEL SECURITY;
ALTER TABLE game_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE game_account_fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_content ENABLE ROW LEVEL SECURITY;
ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;

-- Public read-only catalog & content
DROP POLICY IF EXISTS "Public read active games" ON games;
CREATE POLICY "Public read active games" ON games FOR SELECT USING (is_active = TRUE);
DROP POLICY IF EXISTS "Public read active categories" ON game_categories;
CREATE POLICY "Public read active categories" ON game_categories FOR SELECT USING (is_active = TRUE);
DROP POLICY IF EXISTS "Public read game fields" ON game_account_fields;
CREATE POLICY "Public read game fields" ON game_account_fields FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "Public read available products" ON products;
CREATE POLICY "Public read available products" ON products FOR SELECT USING (is_available = TRUE);
DROP POLICY IF EXISTS "Public read packages" ON product_packages;
CREATE POLICY "Public read packages" ON product_packages FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "Public read active promotions" ON promotions;
CREATE POLICY "Public read active promotions" ON promotions FOR SELECT USING (is_active = TRUE);
DROP POLICY IF EXISTS "Public read site content" ON site_content;
CREATE POLICY "Public read site content" ON site_content FOR SELECT USING (TRUE);

-- Profiles: users can view & update their own profile
DROP POLICY IF EXISTS "Users view own profile" ON profiles;
CREATE POLICY "Users view own profile" ON profiles FOR SELECT USING (auth.uid() = id);
DROP POLICY IF EXISTS "Users update own profile" ON profiles;
CREATE POLICY "Users update own profile" ON profiles FOR UPDATE USING (auth.uid() = id);

-- Orders: customers can view their own orders
DROP POLICY IF EXISTS "Users view own orders" ON orders;
CREATE POLICY "Users view own orders" ON orders FOR SELECT USING (auth.uid() = customer_id);
DROP POLICY IF EXISTS "Users view own order items" ON order_items;
CREATE POLICY "Users view own order items" ON order_items FOR SELECT USING (
  EXISTS (SELECT 1 FROM orders WHERE orders.id = order_items.order_id AND orders.customer_id = auth.uid())
);

-- Payments: customers can view payments for their own orders
DROP POLICY IF EXISTS "Users view own payments" ON payments;
CREATE POLICY "Users view own payments" ON payments FOR SELECT USING (
  EXISTS (SELECT 1 FROM orders WHERE orders.id = payments.order_id AND orders.customer_id = auth.uid())
);

-- Notifications: users can view and mark their own notifications read
DROP POLICY IF EXISTS "Users view own notifications" ON notifications;
CREATE POLICY "Users view own notifications" ON notifications FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users update own notifications" ON notifications;
CREATE POLICY "Users update own notifications" ON notifications FOR UPDATE USING (auth.uid() = user_id);

-- Support tickets & messages
DROP POLICY IF EXISTS "Users view own tickets" ON support_tickets;
CREATE POLICY "Users view own tickets" ON support_tickets FOR SELECT USING (auth.uid() = customer_id);
DROP POLICY IF EXISTS "Users create own tickets" ON support_tickets;
CREATE POLICY "Users create own tickets" ON support_tickets FOR INSERT WITH CHECK (auth.uid() = customer_id);
DROP POLICY IF EXISTS "Users view own ticket messages" ON support_messages;
CREATE POLICY "Users view own ticket messages" ON support_messages FOR SELECT USING (
  EXISTS (SELECT 1 FROM support_tickets WHERE support_tickets.id = support_messages.ticket_id AND support_tickets.customer_id = auth.uid())
);
DROP POLICY IF EXISTS "Users reply to own tickets" ON support_messages;
CREATE POLICY "Users reply to own tickets" ON support_messages FOR INSERT WITH CHECK (
  EXISTS (SELECT 1 FROM support_tickets WHERE support_tickets.id = support_messages.ticket_id AND support_tickets.customer_id = auth.uid())
);
