import express from 'express';
import { getSupabaseOrThrow, isSupabaseConfigured } from '../config/supabase.js';
import { checkPlayerId, readCheckedName, validPlayer, SLUG_TO_GAME_CODE } from '../integrations/vngzz2game.js';
import { withLivePackages } from '../catalog/livePackages.js';

const router = express.Router();

export const DEV_FALLBACK_GAMES = [
  {
    id: 'mlbb-1',
    name: 'Mobile Legends KH',
    slug: 'mobile-legends',
    publisher: 'Moonton',
    description: 'Instant MLBB Diamonds & Weekly Diamond Pass.',
    image_url: '/images/mobile-legends.jpg',
    is_featured: true,
    is_popular: true,
    is_active: true,
    game_account_fields: [
      { id: 'f1', field_key: 'player_id', field_label: 'Player ID (User ID)', field_type: 'text', placeholder: 'e.g. 123456789', is_required: true },
      { id: 'f2', field_key: 'server_id', field_label: 'Server ID (Zone ID)', field_type: 'text', placeholder: 'e.g. 1234', is_required: true },
    ],
    products: [],
  },
  {
    id: 'mcgg-1',
    name: 'Magic Chess',
    slug: 'magic-chess',
    publisher: 'Moonton',
    description: 'Instant Magic Chess: Go Go Diamonds & Passes.',
    image_url: '/images/magic-chess.jpg',
    is_featured: true,
    is_popular: true,
    is_active: true,
    game_account_fields: [
      { id: 'mc-f1', field_key: 'player_id', field_label: 'Player ID (User ID)', field_type: 'text', placeholder: 'e.g. 123456789', is_required: true },
      { id: 'mc-f2', field_key: 'server_id', field_label: 'Server ID (Zone ID)', field_type: 'text', placeholder: 'e.g. 1234', is_required: true },
    ],
    products: [],
  },
  {
    id: 'roblox-1',
    name: 'Roblox Gift Card Redeem',
    slug: 'roblox-gift-card',
    publisher: 'Roblox Corp',
    description: 'Instant Roblox Digital Gift Card & Robux Codes.',
    image_url: '/images/roblox-gift-card.jpg',
    is_featured: true,
    is_popular: true,
    is_active: true,
    game_account_fields: [
      { id: 'rb-f1', field_key: 'player_id', field_label: 'Roblox Username', field_type: 'text', placeholder: 'e.g. Builderman', is_required: true },
    ],
    products: [],
  },
  {
    id: 'roblox-send-1',
    name: 'Roblox SEND',
    slug: 'roblox-send',
    publisher: 'Roblox Corp',
    description: 'Robux sent straight to your Roblox username.',
    image_url: '/images/roblox-send.jpg',
    is_featured: true,
    is_popular: true,
    is_active: true,
    game_code: 'robux_send',
    game_account_fields: [
      { id: 'rbs-f1', field_key: 'player_id', field_label: 'Roblox Username', field_type: 'text', placeholder: 'e.g. Builderman', is_required: true },
    ],
    products: [],
  },
  {
    id: 'ff-1',
    name: 'Free Fire',
    slug: 'free-fire',
    publisher: 'Garena',
    description: 'Fast Free Fire Diamonds & Memberships.',
    image_url: '/images/free-fire.jpg',
    is_featured: true,
    is_popular: true,
    is_active: true,
    game_account_fields: [
      { id: 'ff-f1', field_key: 'player_id', field_label: 'Player ID', field_type: 'text', placeholder: 'e.g. 9876543210', is_required: true },
    ],
    products: [],
  },
  {
    id: 'gi-1',
    name: 'Genshin Impact',
    slug: 'genshin-impact',
    publisher: 'HoYoverse',
    description: 'Genesis Crystals & Blessing of the Welkin Moon.',
    image_url: '/images/genshin-impact.jpg',
    is_featured: true,
    is_popular: true,
    is_active: true,
    game_account_fields: [
      { id: 'gi-f1', field_key: 'player_id', field_label: 'UID', field_type: 'text', placeholder: 'e.g. 800123456', is_required: true },
      { id: 'gi-f2', field_key: 'server_id', field_label: 'Server (Asia / America / Europe / TW-HK-MO)', field_type: 'text', placeholder: 'e.g. Asia', is_required: true },
    ],
    products: [],
  },
  {
    id: 'hok-1',
    name: 'Honor of Kings',
    slug: 'honor-of-kings',
    publisher: 'Level Infinite',
    description: 'Instant Tokens for Honor of Kings.',
    image_url: '/images/honor-of-kings.jpg',
    is_featured: true,
    is_popular: true,
    is_active: true,
    game_account_fields: [
      { id: 'hok-f1', field_key: 'player_id', field_label: 'Player ID (UID)', field_type: 'text', placeholder: 'e.g. 123456789', is_required: true },
    ],
    products: [],
  },
  {
    id: 'mlbb-sgmy-1',
    name: 'Mobile Legends SG/MY',
    slug: 'mobile-legends-sgmy',
    publisher: 'Moonton',
    description: 'Instant MLBB SG/MY Diamonds & Weekly Diamond Pass.',
    image_url: '/images/mobile-legends-sgmy.jpg',
    is_featured: true,
    is_popular: true,
    is_active: true,
    game_account_fields: [
      { id: 'sgmy-f1', field_key: 'player_id', field_label: 'Player ID (User ID)', field_type: 'text', placeholder: 'e.g. 123456789', is_required: true },
      { id: 'sgmy-f2', field_key: 'server_id', field_label: 'Server ID (Zone ID)', field_type: 'text', placeholder: 'e.g. 1234', is_required: true },
    ],
    products: [],
  },
  {
    id: 'mlbb-ph-1',
    name: 'Mobile Legends PH',
    slug: 'mobile-legends-ph',
    publisher: 'Moonton',
    description: 'Instant MLBB PH Diamonds & Weekly Diamond Pass.',
    image_url: '/images/mobile-legends-ph.jpg',
    is_featured: true,
    is_popular: true,
    is_active: true,
    game_account_fields: [
      { id: 'ph-f1', field_key: 'player_id', field_label: 'Player ID (User ID)', field_type: 'text', placeholder: 'e.g. 123456789', is_required: true },
      { id: 'ph-f2', field_key: 'server_id', field_label: 'Server ID (Zone ID)', field_type: 'text', placeholder: 'e.g. 1234', is_required: true },
    ],
    products: [],
  },
];

// GET /api/games
router.get('/games', async (req, res, next) => {
  try {
    if (!isSupabaseConfigured) {
      const list = req.query.includeInactive === 'true'
        ? DEV_FALLBACK_GAMES
        : DEV_FALLBACK_GAMES.filter((g) => g.is_active !== false);
      return res.json({ success: true, data: list });
    }
    const supabase = getSupabaseOrThrow();
    const { featured, popular, search, category } = req.query;
    let query = supabase
      .from('games')
      .select('*, game_categories(name, slug), game_account_fields(*)')
      .eq('is_active', true)
      .order('display_order', { ascending: true });

    if (featured === 'true') query = query.eq('is_featured', true);
    if (popular === 'true') query = query.eq('is_popular', true);
    if (search) query = query.ilike('name', `%${search}%`);
    if (category) query = query.eq('game_categories.slug', category);

    const { data, error } = await query;
    if (error || !data) {
      const list = req.query.includeInactive === 'true'
        ? DEV_FALLBACK_GAMES
        : DEV_FALLBACK_GAMES.filter((g) => g.is_active !== false);
      return res.json({ success: true, data: list });
    }
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

async function publicGame(game) {
  const result = await withLivePackages(game);
  return { ...result, products: result.products.filter(p => p.is_available !== false)
    .map(({ cost_price, provider_product_code, sku, ...product }) => product) };
}

// GET /api/games/:slug
router.get('/games/:slug', async (req, res, next) => {
  try {
    if (!isSupabaseConfigured) {
      const game = DEV_FALLBACK_GAMES.find((g) => g.slug === req.params.slug && g.is_active !== false);
      if (!game) return res.status(404).json({ success: false, message: 'Game not found' });
      return res.json({ success: true, data: await publicGame(game) });
    }
    const supabase = getSupabaseOrThrow();
    const { data: game, error } = await supabase
      .from('games')
      .select('*, game_categories(name, slug), game_account_fields(*)')
      .eq('slug', req.params.slug)
      .eq('is_active', true)
      .maybeSingle();

    if (error) {
      const fallback = DEV_FALLBACK_GAMES.find((g) => g.slug === req.params.slug && g.is_active !== false);
      if (fallback) return res.json({ success: true, data: await publicGame(fallback) });
      return res.status(404).json({ success: false, message: 'Game not found' });
    }

    if (!game) return res.status(404).json({ success: false, message: 'Game not found' });
    const { data: products, error: productError } = await supabase
      .from('products')
      .select('*, product_packages(name, slug)')
      .eq('game_id', game.id)
      .eq('is_available', true)
      .order('display_order', { ascending: true });

    if (productError) throw productError;
    const defaults = DEV_FALLBACK_GAMES.find(g => g.slug === game.slug);
    const payload = { ...game, products: products || [],
      game_account_fields: game.game_account_fields?.length ? game.game_account_fields : defaults?.game_account_fields || [] };
    res.json({ success: true, data: await publicGame(payload) });
  } catch (err) {
    next(err);
  }
});

const SERVER_ID_GAMES = new Set([
  'mobile-legends',
  'mobile-legends-sgmy',
  'mobile-legends-ph',
  'magic-chess',
]);

// POST /api/games/:slug/verify-id
router.post('/games/:slug/verify-id', async (req, res, next) => {
  try {
    const playerId = String(req.body.player_id || req.body.userid || '').trim();
    const serverId = String(req.body.server_id || req.body.serverid || '').trim();
    const slug = req.params.slug;

    if (!playerId) {
      return res.status(400).json({ success: false, message: 'Player ID / Username is required' });
    }
    if (SERVER_ID_GAMES.has(slug) && !serverId) {
      return res.status(400).json({ success: false, message: 'Server ID (Zone ID) is required' });
    }
    if (SERVER_ID_GAMES.has(slug) && !/^\d{1,8}$/.test(serverId)) {
      return res.status(400).json({ success: false, message: 'Server ID must be numbers only' });
    }
    if (slug === 'roblox-gift-card' && !/^[A-Za-z0-9_]{3,20}$/.test(playerId)) {
      return res.status(400).json({ success: false, message: 'Enter a Roblox username (3-20 letters, numbers, or _)' });
    }
    if (slug === 'genshin-impact' || !SLUG_TO_GAME_CODE[slug]) {
      const uidOk = /^\d{6,12}$/.test(playerId);
      if (!uidOk || (slug === 'genshin-impact' && !serverId)) {
        return res.status(400).json({ success: false, message: 'Enter a numeric UID and server' });
      }
      return res.json({
        success: true,
        verified: true,
        validFormat: true,
        message: 'UID format is valid. This game has no live username lookup.',
        data: { username: playerId, nickname: playerId, region: serverId || null },
      });
    }

    if (process.env.VNGZZ_API_KEY) {
      try {
        const result = await checkPlayerId({
          slug: slug === 'roblox-gift-card' ? 'roblox-send' : slug,
          userid: playerId,
          serverid: serverId || undefined,
        });
        const username = readCheckedName(result);
        const region = result?.data?.region || result?.region || null;
        if (!validPlayer(result)) {
          return res.json({
            success: true,
            verified: false,
            notFound: true,
            message: result?.message || 'User not found or invalid.',
          });
        }
        return res.json({
          success: true,
          validFormat: true,
          verified: true,
          message: username ? `Player Name: ${username}` : 'ID verified',
          data: { nickname: username, username, region, raw: result },
        });
      } catch (apiErr) {
        const msg = apiErr.response?.data?.message || apiErr.message || 'User not found or invalid.';
        return res.json({
          success: true,
          verified: false,
          notFound: true,
          message: msg,
        });
      }
    }

    const checkApiUrl = process.env.GAME_ID_CHECK_API_URL;
    if (!checkApiUrl) {
      return res.json({
        success: true,
        validFormat: true,
        verified: false,
        message: 'ID / Username format is valid. Configure GAME_ID_CHECK_API_URL in .env for live username lookup.',
      });
    }

    const { default: axios } = await import('axios');
    const response = await axios.post(checkApiUrl, { game: req.params.slug, player_id: playerId, server_id: serverId }, { timeout: 10000 });
    res.json({ success: true, validFormat: true, verified: true, data: response.data });
  } catch (err) {
    next(err);
  }
});

// GET /api/categories
router.get('/categories', async (req, res, next) => {
  try {
    const supabase = getSupabaseOrThrow();
    const { data, error } = await supabase
      .from('game_categories')
      .select('*')
      .eq('is_active', true)
      .order('display_order', { ascending: true });
    if (error) throw error;
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export async function loadCatalog(admin = false, gameId) {
  let games = DEV_FALLBACK_GAMES;
  if (isSupabaseConfigured) {
    const { data, error } = await getSupabaseOrThrow().from('games')
      .select('id,name,slug,is_active,image_url,products(*,product_packages(name,slug))')
      .order('display_order');
    if (error) throw error;
    games = data;
  }
  const selected = games.filter(g => (admin || g.is_active !== false) && (!gameId || g.id === gameId));
  const hydrated = await Promise.all(selected.map(withLivePackages));
  const products = hydrated.flatMap(g => g.products.filter(p => admin || p.is_available !== false)
    .map(({ cost_price, provider_product_code, sku, ...p }) => ({
      ...p, ...(admin ? {cost_price, provider_product_code, sku} : {}),
      game_id: g.id, games: { name: g.name, slug: g.slug }, providerManaged: p.id.startsWith('api:')
    })));
  return { games: hydrated.map(({products, ...game}) => game), products };
}

router.get('/products', async (req, res, next) => {
  try {
    const { products, games } = await loadCatalog(false, req.query.gameId);
    const data = req.query.bestSeller === 'true' ? products.filter(p => p.is_best_seller) : products;
    res.json({ success: true, data, games });
  } catch (err) { next(err); }
});

// GET /api/packages
router.get('/packages', async (req, res, next) => {
  try {
    const supabase = getSupabaseOrThrow();
    const { data, error } = await supabase
      .from('product_packages')
      .select('*')
      .order('display_order', { ascending: true });
    if (error) throw error;
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// GET /api/promotions
router.get('/promotions', async (req, res, next) => {
  try {
    const supabase = getSupabaseOrThrow();
    const { data, error } = await supabase
      .from('promotions')
      .select('*')
      .eq('is_active', true)
      .order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// GET /api/site-content
router.get('/site-content', async (req, res, next) => {
  try {
    if (!isSupabaseConfigured) {
      return res.json({
        success: true,
        data: {
          hero: { headline: 'MEOW STORE', subheadline: 'Fast, secure, 24/7 automated game top-ups.', ctaText: 'Top Up Now' },
          settings: { siteName: 'MEOW STORE', slogan: 'TOPUP', currency: 'USD' },
        },
      });
    }
    const supabase = getSupabaseOrThrow();
    const { data, error } = await supabase.from('site_content').select('*');
    if (error || !data || data.length === 0) {
      return res.json({
        success: true,
        data: {
          hero: { headline: 'MEOW STORE', subheadline: 'Fast, secure, 24/7 automated game top-ups.', ctaText: 'Top Up Now' },
          settings: { siteName: 'MEOW STORE', slogan: 'TOPUP', currency: 'USD' },
        },
      });
    }
    const mapped = {};
    (data || []).forEach((row) => {
      mapped[row.section_key] = row.content;
    });
    res.json({ success: true, data: mapped });
  } catch (err) {
    next(err);
  }
});

export default router;
