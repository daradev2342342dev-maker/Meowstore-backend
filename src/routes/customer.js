import { randomUUID } from 'node:crypto';
import { hosted, query, table } from '../config/hosted.js';
import { readAll } from '../orders/localOrders.js';
import express from 'express';
import { getSupabaseOrThrow } from '../config/supabase.js';
import { authenticate } from '../middleware/auth.js';

const router = express.Router();

// GET /api/users/me
router.get('/users/me', authenticate, async (req, res) => {
  res.json({ success: true, data: req.user.profile });
});

// GET /api/orders/my
router.get('/orders/my', authenticate, async (req, res, next) => {
  try {
    const supabase = getSupabaseOrThrow();
    const { data, error } = await supabase
      .from('orders')
      .select('*, games(name, slug, image_url), products(name, currency_amount)')
      .eq('customer_id', req.user.id)
      .order('created_at', { ascending: false });
    if (error) throw error;
    const orders = hosted
      ? (await query(table('provider_orders').select('payload').eq('payload->>customer_id', req.user.id)
          .order('created_at', { ascending: false }).limit(200))).map(row => row.payload)
      : Object.values(await readAll()).filter(o => o.customer_id === req.user.id);
    const live = orders.map(({ id, order_number, created_at, total_amount, currency, payment_status,
      topup_status, product_name, game_name, game_slug }) => ({
      id, order_number, created_at, total_amount, currency, payment_status, topup_status,
      games: { name: game_name, slug: game_slug }, products: { name: product_name },
    }));
    res.json({ success: true, data: [...data, ...live].sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at)) });
  } catch (err) {
    next(err);
  }
});

// GET /api/notifications/my
router.get('/notifications/my', authenticate, async (req, res, next) => {
  try {
    const supabase = getSupabaseOrThrow();
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/notifications/:id/read
router.patch('/notifications/:id/read', authenticate, async (req, res, next) => {
  try {
    const supabase = getSupabaseOrThrow();
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', req.params.id)
      .eq('user_id', req.user.id);
    if (error) throw error;
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get('/support/tickets/my', authenticate, async (req, res, next) => {
  try {
    const tickets = await query(table('support_tickets')
      .select('ticket_number,subject,status,created_at,support_messages(message,is_staff_reply,created_at)')
      .eq('customer_id',req.user.id).order('created_at',{ ascending:false }).limit(100));
    res.json({ success: true, data: tickets });
  } catch (err) { next(err); }
});

// POST /api/support/tickets
router.post('/support/tickets', (req, res, next) => req.headers.authorization ? authenticate(req,res,next) : next(), async (req, res, next) => {
  try {
    const supabase = getSupabaseOrThrow();
    const { customerEmail, category = 'GENERAL', subject, message } = req.body;
    const customerId = req.user?.id === 'dev-admin' ? null : req.user?.id || null;
    if (![customerEmail,subject,message].every(v => typeof v === 'string' && v.trim()) || subject.length > 200 || customerEmail.length > 255 || message.length > 8000) {
      return res.status(400).json({ success: false, message: 'Email, subject, and message are required' });
    }

    const ticketNumber = `TKT-${randomUUID().slice(0, 18)}`;
    const { data: ticket, error } = await supabase
      .from('support_tickets')
      .insert({
        ticket_number: ticketNumber,
        customer_id: customerId,
        customer_email: customerEmail,
        category,
        subject,
      })
      .select()
      .single();

    if (error) throw error;

    const { error: messageError } = await supabase.from('support_messages').insert({
      ticket_id: ticket.id,
      sender_id: customerId,
      is_staff_reply: false,
      message,
    });

    if (messageError) {
      await supabase.from('support_tickets').delete().eq('id',ticket.id);
      throw messageError;
    }
    res.status(201).json({ success: true, data: ticket });
  } catch (err) {
    next(err);
  }
});

export default router;
