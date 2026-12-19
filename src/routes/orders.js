import { authenticate } from '../middleware/auth.js';
import { checkPlayerId, validPlayer } from '../integrations/vngzz2game.js';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getSupabaseOrThrow, isSupabaseConfigured } from '../config/supabase.js';
import { calculateOrderTotals } from '../utils/pricing.js';
import { DEV_FALLBACK_GAMES } from './catalog.js';
import { findLiveProduct } from '../catalog/livePackages.js';
import { getLocalOrder, saveLocalOrder } from '../orders/localOrders.js';

const router = express.Router();

function generateOrderNumber() {
  const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const randPart = uuidv4().replaceAll('-', '').slice(0, 16).toUpperCase();
  return `MEOW-${datePart}-${randPart}`;
}

// POST /api/coupons/validate
router.post('/coupons/validate', async (req, res, next) => {
  try {
    const supabase = getSupabaseOrThrow();
    const { code, subtotal } = req.body;
    if (!code) return res.status(400).json({ success: false, message: 'Coupon code is required' });

    const { data: coupon, error } = await supabase
      .from('coupons')
      .select('*')
      .eq('code', code.trim().toUpperCase())
      .eq('is_active', true)
      .single();

    if (error || !coupon) {
      return res.status(404).json({ success: false, message: 'Invalid or inactive coupon code' });
    }

    const totals = calculateOrderTotals({ unitPrice: Number(subtotal || 0), quantity: 1, coupon });
    res.json({ success: true, data: { coupon, couponDiscount: totals.couponDiscount } });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// POST /api/checkout (Create order with server-side price calculation)
router.post('/checkout', (req, res, next) => req.headers.authorization ? authenticate(req, res, next) : next(), async (req, res, next) => {
  try {
    const supabase = getSupabaseOrThrow();
    const {
      productId,
      quantity = 1,
      playerInfo = {},
      couponCode,
      paymentMethodCode = 'ABA_KHQR',
      customerEmail,
      idempotencyKey = uuidv4(),
    } = req.body;

    const customerId = req.user?.id || null;
    if (!productId) {
      return res.status(400).json({ success: false, message: 'productId is required' });
    }

    // Check idempotency
    const { data: existingOrder } = await supabase
      .from('orders')
      .select('*')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();

    if (existingOrder && existingOrder.customer_id !== customerId) return res.sendStatus(409);
    if (existingOrder) {
      return res.json({ success: true, data: existingOrder, idempotent: true });
    }

    // Fetch authoritative product price from DB (or fallback catalog if not seeded)
    let product = null;
    if (isSupabaseConfigured && !String(productId).startsWith('api:')) {
      const { data } = await supabase
        .from('products')
        .select('*, games!inner(id, name, slug, is_active)')
        .eq('games.is_active', true)
        .eq('id', productId)
        .eq('is_available', true)
        .maybeSingle();
      product = data;
    }

    if (!product && String(productId).startsWith('api:')) {
      product = await findLiveProduct(productId);
      if (product) {
        const { data: game, error } = await supabase.from('games').select('id,name,slug')
          .eq('slug', product.games.slug).eq('is_active', true).maybeSingle();
        if (error) throw error;
        product = game ? { ...product, game_id: game.id, games: game } : null;
      }
    }

    if (!product) {
      for (const g of DEV_FALLBACK_GAMES) {
        const found = g.is_active !== false && (g.products || []).find((p) => p.id === productId && p.is_available !== false);
        if (found) {
          product = {
            ...found,
            game_id: g.id,
            cost_price: found.cost_price ?? 0,
            game_code: g.game_code || null,
            games: { id: g.id, name: g.name, slug: g.slug },
          };
          break;
        }
      }
    }

    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found or unavailable' });
    }

    if (!['ABA_KHQR', 'ABA_PAYWAY'].includes(paymentMethodCode)) return res.status(400).json({ message: 'Unknown payment method.' });
    if (!String(product.id).startsWith('api:') && paymentMethodCode === 'ABA_KHQR') {
      const source = await findLiveProduct(product.sku);
      if (!source || source.games.slug !== product.games?.slug) {
        return res.status(409).json({ message: 'This package is unavailable for automatic top-up.' });
      }
      product = { ...product, provider_product_code: source.provider_product_code, game_code: source.game_code };
    }

    let coupon = null;
    if (couponCode) {
      const { data: cData } = await supabase
        .from('coupons')
        .select('*')
        .eq('code', couponCode.trim().toUpperCase())
        .eq('is_active', true)
        .maybeSingle();
      if (!cData) return res.status(400).json({ message: 'Invalid or inactive coupon.' });
      coupon = cData;
    }

    const totals = calculateOrderTotals({
      unitPrice: product.selling_price,
      quantity,
      coupon,
    });

    const orderNumber = generateOrderNumber();

    // Use the same payment and fulfillment path for direct and mapped provider packages.
    if (product.provider_product_code || String(product.id).startsWith('api:')) {
      if (quantity !== 1 || totals.totalAmount < 0.01 || paymentMethodCode !== 'ABA_KHQR' ||
          !product.provider_product_code || !product.game_code) {
        return res.status(400).json({ message: 'Invalid package, price or payment method.' });
      }
      const player = String(playerInfo?.player_id || '').trim();
      const server = String(playerInfo?.server_id || '').trim();
      if (!player || player.length > 100 || server.length > 100 ||
          (['mlbb','mlbb_sgmy','mlbb_ph','magic_chess_gogo'].includes(product.game_code) && !/^\d{1,8}$/.test(server))) {
        return res.status(400).json({ message: 'Check the player and server IDs.' });
      }
      const slug = product.games.slug === 'roblox-gift-card' ? 'roblox-send' : product.games.slug;
      const account = await checkPlayerId({ slug, userid: player, serverid: server || undefined });
      if (!validPlayer(account)) {
        return res.status(422).json({ message: 'Player verification failed. Check your account details.' });
      }
      const localOrder = {
        id: uuidv4(),
        customer_id: customerId,
        order_number: orderNumber,
        game_id: product.game_id,
        game_code: product.game_code || null,
        product_id: product.id,
        provider_product_code: product.provider_product_code || null,
        product_name: product.name,
        game_name: product.games?.name || null,
        game_slug: product.games?.slug || null,
        player_info: { player_id: player, server_id: server },
        quantity: totals.quantity,
        unit_price: totals.unitPrice,
        total_amount: totals.totalAmount,
        currency: 'USD',
        payment_method_code: paymentMethodCode,
        payment_status: 'PENDING',
        topup_status: 'PENDING_PAYMENT',
        created_at: new Date().toISOString(),
      };
      if (localOrder.provider_product_code) await saveLocalOrder(localOrder);
      return res.status(201).json({ success: true, data: localOrder });
    }

    const { data: order, error: orderErr } = await supabase
      .from('orders')
      .insert({
        order_number: orderNumber,
        customer_id: customerId,
        customer_email: customerEmail || null,
        game_id: product.game_id,
        product_id: product.id,
        player_info: playerInfo,
        quantity: totals.quantity,
        unit_price: totals.unitPrice,
        coupon_id: coupon?.id || null,
        coupon_discount: totals.couponDiscount,
        total_amount: totals.totalAmount,
        currency: 'USD',
        payment_method_code: paymentMethodCode,
        payment_status: 'PENDING',
        topup_status: 'PENDING_PAYMENT',
        idempotency_key: idempotencyKey,
      })
      .select()
      .single();

    if (orderErr) throw orderErr;

    await supabase.from('order_items').insert({
      order_id: order.id,
      product_id: product.id,
      product_name: product.name,
      quantity: totals.quantity,
      unit_price: totals.unitPrice,
      cost_price: product.cost_price,
      total_price: totals.subtotal,
    });

    res.status(201).json({ success: true, data: order });
  } catch (err) {
    next(err);
  }
});

// GET /api/tracking/:orderNumber (Public order tracking with masked player ID)
function maskPlayerInfo(playerInfo = {}) {
  const id = String(playerInfo?.player_id || '');
  return { player_id: id.length > 4 ? id.slice(0, 2) + '****' + id.slice(-2) : '****' };
}

router.get('/tracking/:orderNumber', async (req, res, next) => {
  try {
    res.set('Cache-Control','no-store');
    const local = await getLocalOrder(req.params.orderNumber.trim().toUpperCase());
    if (local) {
      return res.json({
        success: true,
        data: {
          order_number: local.order_number,
          total_amount: local.total_amount,
          currency: local.currency,
          payment_status: local.payment_status,
          topup_status: local.topup_status,
          player_info: maskPlayerInfo(local.player_info),
          provider_transaction_id: local.provider_transaction_id || null,
          created_at: local.created_at,
          updated_at: local.updated_at || local.created_at,
          completed_at: local.completed_at || null,
          games: { name: local.game_name || 'Roblox SEND', slug: local.game_slug || 'roblox-send' },
          products: { name: local.product_name || local.provider_product_code, currency_amount: null },
        },
      });
    }

    const supabase = getSupabaseOrThrow();
    const { data: order, error } = await supabase
      .from('orders')
      .select('order_number, total_amount, currency, payment_status, topup_status, player_info, provider_transaction_id, created_at, updated_at, completed_at, games(name, slug), products(name, currency_amount)')
      .eq('order_number', req.params.orderNumber.trim().toUpperCase())
      .single();

    if (error || !order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    res.json({
      success: true,
      data: {
        ...order,
        player_info: maskPlayerInfo(order.player_info),
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
