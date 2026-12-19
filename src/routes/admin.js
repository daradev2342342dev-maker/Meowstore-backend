import { findProviderPackage, findLiveProduct } from '../catalog/livePackages.js';
import { updateLivePackage, validateFields } from '../catalog/packageEdits.js';
import express from 'express';
import { getSupabaseOrThrow, isSupabaseConfigured } from '../config/supabase.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { encryptSecret } from '../utils/crypto.js';
import { readAll } from '../orders/localOrders.js';
import { DEV_FALLBACK_GAMES, loadCatalog } from './catalog.js';

const router = express.Router();

// Protect all admin routes
router.use(authenticate, requireRole('SUPER_ADMIN', 'ADMIN', 'STAFF'));

router.get('/admin/catalog', async (req, res, next) => {
  try {
    res.json({ success: true, data: await loadCatalog(true) });
  } catch (err) { next(err); }
});

const sections = {
  customers: ['profiles', 'full_name,email,status,created_at'],
  payments: ['payments', 'transaction_ref,payment_method_code,amount,currency,status,created_at'],
  announcements: ['promotions', 'title,discount_text,is_active,start_date,end_date,created_at'],
  support: ['support_tickets', 'ticket_number,customer_email,subject,category,status,created_at,support_messages(message,is_staff_reply,created_at)'],
  logs: ['admin_logs', 'action,target_table,created_at'],
  settings: ['site_content', 'section_key,content,updated_at'],
  orders: ['orders', 'order_number,total_amount,payment_status,topup_status,created_at'],
};

async function localRows(section) {
  return Object.values(await readAll()).map(o => section === 'payments'
    ? { transaction_ref: o.order_number, payment_method_code: o.payment_method_code, amount: o.total_amount,
        currency: o.currency, status: o.payment_status, created_at: o.created_at }
    : { order_number: o.order_number, total_amount: o.total_amount, payment_status: o.payment_status,
        topup_status: o.topup_status, created_at: o.created_at });
}

router.get('/admin/records/:section', async (req, res, next) => {
  const { section } = req.params;
  if (!Object.hasOwn(sections, section)) return res.sendStatus(404);
  try {
    const [table, fields] = sections[section];
    const date = section === 'settings' ? 'updated_at' : 'created_at';
    const { data, error } = await getSupabaseOrThrow().from(table).select(fields).order(date, { ascending: false }).limit(200);
    if (error) throw error;
    if (['orders', 'payments'].includes(section)) {
      data.push(...await localRows(section));
      data.sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    }
    res.json({ success: true, data: data.slice(0, 200) });
  } catch (err) { next(err); }
});

// GET /api/admin/overview
router.get('/admin/overview', async (req, res, next) => {
  try {
    if (!isSupabaseConfigured) {
      return res.json({
        success: true,
        data: { totalRevenue: 0, totalOrders: 0, totalCustomers: 0, recentOrders: [] },
      });
    }
    const supabase = getSupabaseOrThrow();
    const results = await Promise.all([
      supabase.from('orders').select('*', { count: 'exact', head: true }),
      supabase.from('profiles').select('*', { count: 'exact', head: true }),
      supabase
        .from('orders')
        .select('id, order_number, total_amount, payment_status, topup_status, created_at, games(name)')
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    for (const result of results) if (result.error) throw result.error;
    const [{ count: totalOrders }, { count: totalCustomers }, { data: recentOrders }] = results;
    const local = await localRows('orders');
    const { data: paidOrders, error: paidError } = await supabase
      .from('orders')
      .select('total_amount')
      .eq('payment_status', 'PAID');

    if (paidError) throw paidError;
    const totalRevenue = [...paidOrders, ...local.filter(o => o.payment_status === 'PAID')].reduce((sum, o) => sum + Number(o.total_amount || 0), 0);

    res.json({
      success: true,
      data: {
        totalRevenue: Number(totalRevenue.toFixed(2)),
        totalOrders: totalOrders + local.length,
        totalCustomers: totalCustomers || 0,
        recentOrders: [...recentOrders, ...local].sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0,10),
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/games
router.post('/admin/games', requireRole('SUPER_ADMIN', 'ADMIN'), async (req, res, next) => {
  try {
    if (!isSupabaseConfigured) {
      const created = {
        id: `game-${Date.now()}`,
        is_featured: true,
        is_popular: true,
        is_active: true,
        game_account_fields: [
          { id: `f-${Date.now()}`, field_key: 'player_id', field_label: 'Player ID', field_type: 'text', placeholder: 'Enter Player ID', is_required: true },
        ],
        products: [],
        ...req.body,
      };
      DEV_FALLBACK_GAMES.push(created);
      return res.status(201).json({ success: true, data: created });
    }
    const supabase = getSupabaseOrThrow();
    const { data, error } = await supabase.from('games').insert(req.body).select().single();
    if (error) throw error;
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/games/:id/toggle
router.patch('/admin/games/:id/toggle', requireRole('SUPER_ADMIN', 'ADMIN'), async (req, res, next) => {
  try {
    if (!isSupabaseConfigured) {
      const game = DEV_FALLBACK_GAMES.find((g) => g.id === req.params.id);
      if (!game) return res.status(404).json({ success: false, message: 'Game not found' });
      game.is_active = game.is_active === false ? true : false;
      return res.json({ success: true, data: game });
    }
    const supabase = getSupabaseOrThrow();
    const { data: existing } = await supabase.from('games').select('is_active').eq('id', req.params.id).single();
    const { data, error } = await supabase
      .from('games')
      .update({ is_active: !existing?.is_active })
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

async function editProvider(req, res, next, action) {
  try {
    const base = await findProviderPackage(req.params.id);
    if (!base) return res.status(404).json({ message: 'Package unavailable from provider.' });
    if (action === 'edit' && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body))) {
      return res.status(400).json({ message: 'Expected package fields.' });
    }
    const data = await updateLivePackage(base, action === 'edit' ? req.body : action);
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

router.delete('/admin/products/:id/overrides', requireRole('SUPER_ADMIN', 'ADMIN'), (req, res, next) =>
  editProvider(req, res, next, null));

async function validateMapping(gameId, sku) {
  const product = await findLiveProduct(sku);
  if (product) {
    if (!isSupabaseConfigured && DEV_FALLBACK_GAMES.some(g => g.id === gameId && g.slug === product.games.slug)) return;
    if (isSupabaseConfigured) {
      const { data, error } = await getSupabaseOrThrow().from('games').select('slug').eq('id',gameId).maybeSingle();
      if (error) throw error;
      if (data?.slug === product.games.slug) return;
    }
  }
  throw Object.assign(new Error('Choose an active provider package from the same game.'), { statusCode: 400 });
}

// POST /api/admin/products
router.post('/admin/products', requireRole('SUPER_ADMIN', 'ADMIN'), async (req, res, next) => {
  try {
    req.body = validateFields(req.body, false);
    if (!req.body.name || !req.body.selling_price || !req.body.game_id) return res.status(400).json({ message: 'Game, name and selling price are required.' });
    if (!req.body.sku && req.body.is_available !== false) return res.status(400).json({ message: 'Select a delivery package before publishing.' });
    if (req.body.sku) await validateMapping(req.body.game_id, req.body.sku);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.body.game_id || '');
    if (!isSupabaseConfigured || !isUuid) {
      const created = { id: `dev-${Date.now()}`, ...req.body, product_packages: { name: 'Popular', slug: 'popular' } };
      const game = DEV_FALLBACK_GAMES.find((g) => g.id === req.body.game_id);
      if (!game) return res.status(404).json({ message: 'Game not found.' });
      game.products.push(created);
      return res.status(201).json({ success: true, data: created });
    }
    const supabase = getSupabaseOrThrow();
    const { data, error } = await supabase.from('products').insert(req.body).select().single();
    if (error) throw error;
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/products/:id
router.put('/admin/products/:id', requireRole('SUPER_ADMIN', 'ADMIN'), async (req, res, next) => {
  try {
    if (req.params.id.startsWith('api:')) return editProvider(req, res, next, 'edit');
    req.body = validateFields(req.body, false);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id || '');
    if (!isSupabaseConfigured || !isUuid) {
      const source = DEV_FALLBACK_GAMES.find(g => g.products.some(p => p.id === req.params.id));
      if (!source) return res.status(404).json({ message: 'Package not found' });
      const target = DEV_FALLBACK_GAMES.find(g => g.id === (req.body.game_id ?? source.id));
      if (!target) return res.status(400).json({ message: 'Game not found' });
      const index = source.products.findIndex(p => p.id === req.params.id);
      const updated = { ...source.products[index], ...req.body, game_id: target.id };
      if (updated.sku?.startsWith('api:')) await validateMapping(target.id,updated.sku);
      if (source === target) source.products[index] = updated;
      else {
        source.products.splice(index, 1);
        target.products.push(updated);
      }
      return res.json({ success: true, data: updated });
    }
    const supabase = getSupabaseOrThrow();
    if (req.body.sku || req.body.game_id || req.body.is_available === true) {
      const { data: current, error: lookup } = await supabase.from('products').select('game_id,sku').eq('id', req.params.id).single();
      if (lookup) throw lookup;
      const sku = req.body.sku || current.sku;
      if (req.body.is_available === true && !sku) return res.status(400).json({ message: 'Select a delivery package before publishing.' });
      if (sku?.startsWith('api:')) await validateMapping(req.body.game_id || current.game_id, sku);
    }
    const { data, error } = await supabase
      .from('products')
      .update(req.body)
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/products/:id/duplicate
router.post('/admin/products/:id/duplicate', requireRole('SUPER_ADMIN', 'ADMIN'), async (req, res, next) => {
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id || '');
    if (!isSupabaseConfigured || !isUuid) {
      for (const g of DEV_FALLBACK_GAMES) {
        const orig = g.products.find((p) => p.id === req.params.id);
        if (orig) {
          const copy = { ...orig, sku: null, is_available: false, id: `dev-${Date.now()}`, name: `${orig.name} (Copy)` };
          g.products.push(copy);
          return res.status(201).json({ success: true, data: copy });
        }
      }
      return res.status(404).json({ success: false, message: 'Product not found' });
    }
    const supabase = getSupabaseOrThrow();
    const { data: orig, error: findErr } = await supabase.from('products').select('*').eq('id', req.params.id).single();
    if (findErr || !orig) return res.status(404).json({ success: false, message: 'Product not found' });
    const { id, created_at, updated_at, sku, ...rest } = orig;
    const { data, error } = await supabase
      .from('products')
      .insert({ ...rest, name: `${orig.name} (Copy)`, sku: null, is_available: false })
      .select()
      .single();
    if (error) throw error;
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/products/:id/toggle
router.patch('/admin/products/:id/toggle', requireRole('SUPER_ADMIN', 'ADMIN'), async (req, res, next) => {
  try {
    if (req.params.id.startsWith('api:')) return editProvider(req, res, next, 'toggle');
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id || '');
    if (!isSupabaseConfigured || !isUuid) {
      for (const g of DEV_FALLBACK_GAMES) {
        const p = g.products.find((item) => item.id === req.params.id);
        if (p) {
          p.is_available = p.is_available === false ? true : false;
          return res.json({ success: true, data: p });
        }
      }
      return res.status(404).json({ success: false, message: 'Product not found' });
    }
    const supabase = getSupabaseOrThrow();
    const { data: existing, error: lookup } = await supabase.from('products').select('is_available,game_id,sku').eq('id', req.params.id).maybeSingle();
    if (lookup) throw lookup;
    if (!existing) return res.status(404).json({ message: 'Product not found.' });
    if (!existing.is_available) await validateMapping(existing.game_id, existing.sku);
    const { data, error } = await supabase
      .from('products')
      .update({ is_available: !existing?.is_available })
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/products/:id
router.delete('/admin/products/:id', requireRole('SUPER_ADMIN', 'ADMIN'), async (req, res, next) => {
  try {
    if (req.params.id.startsWith('api:')) return res.status(400).json({ message: 'Disable provider packages instead.' });
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id || '');
    if (!isSupabaseConfigured || !isUuid) {
      for (const g of DEV_FALLBACK_GAMES) {
        g.products = g.products.filter((p) => p.id !== req.params.id);
      }
      return res.json({ success: true });
    }
    const supabase = getSupabaseOrThrow();
    const { error } = await supabase.from('products').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.use('/admin/products', (err, req, res, next) => {
  if (err.code === '23505') return res.status(409).json({ message: 'This delivery package is already linked to another product.' });
  if (err.code === '23503') return res.status(409).json({ message: 'This product is linked to other records. Disable it instead of deleting it.' });
  next(err);
});

// POST /api/providers (Encrypt API credentials before storing)
router.post('/providers', requireRole('SUPER_ADMIN'), async (req, res, next) => {
  try {
    const supabase = getSupabaseOrThrow();
    const { name, api_url, api_key, api_secret, auth_method, order_endpoint, balance_endpoint, status_endpoint, callback_url } = req.body;
    const { data, error } = await supabase
      .from('api_providers')
      .insert({
        name,
        api_url,
        encrypted_api_key: encryptSecret(api_key),
        encrypted_api_secret: encryptSecret(api_secret),
        auth_method,
        order_endpoint,
        balance_endpoint,
        status_endpoint,
        callback_url,
      })
      .select('id, name, api_url, auth_method, is_active, created_at')
      .single();

    if (error) throw error;
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
