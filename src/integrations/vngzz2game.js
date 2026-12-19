import axios from 'axios';

const BASE_URL = process.env.VNGZZ_API_URL || 'https://www.vngzz2game.site/api/v1/game';

function getHeaders() {
  const apiKey = process.env.VNGZZ_API_KEY;
  if (!apiKey) {
    const err = new Error('VNGZZ_API_KEY is not configured in server .env');
    err.statusCode = 503;
    throw err;
  }
  return { 'X-API-Key': apiKey, 'Content-Type': 'application/json' };
}

export const SLUG_TO_GAME_CODE = {
  'mobile-legends': 'mlbb',
  'free-fire': 'freefire_sgmy',
  'magic-chess': 'magic_chess_gogo',
  'genshin-impact': 'genshin',
  'roblox-gift-card': 'Roblox_GiftsCards',
  'roblox-send': 'robux_send',
  'honor-of-kings': 'hok',
  'mobile-legends-sgmy': 'mlbb_sgmy',
  'mobile-legends-ph': 'mlbb_ph',
};

const idCache = new Map();
const CACHE_TTL_MS = 60 * 1000;

export async function checkPlayerId({ slug, userid, serverid }) {
  const game = SLUG_TO_GAME_CODE[slug] || slug;
  const cacheKey = JSON.stringify([game, userid, serverid]);
  const cached = idCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const params = { game, userid };
  if (serverid) params.serverid = serverid;

  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await axios.get(`${BASE_URL}/check_id`, {
        headers: getHeaders(),
        params,
        timeout: 25000,
        validateStatus: (status) => status < 500,
      });
      const data = res.data || {};
      const verified = validPlayer(data);
      if (verified) idCache.set(cacheKey, { data, expiresAt: Date.now() + CACHE_TTL_MS });
      return data;
    } catch (err) {
      lastErr = err;
      const isTransient = err.code === 'ECONNABORTED' || !err.response || err.response.status >= 500;
      if (!isTransient || attempt === 1) throw err;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
  }
  throw lastErr;
}

export function readCheckedName(result) {
  const sources = [result, result?.data, result?.player, result?.user].filter(Boolean);
  const keys = ['username', 'nickname', 'name', 'display_name', 'ign', 'player_name', 'in_game_name', 'char_name'];
  for (const source of sources) {
    for (const key of keys) {
      if (source[key]) return String(source[key]);
    }
  }
  return '';
}

export function validPlayer(result) {
  const status = String(result?.status || '').toUpperCase();
  return result?.valid !== false && result?.success !== false &&
    !['FAILED', 'ERROR', 'REJECTED', 'INVALID'].includes(status) &&
    (result?.valid === true || result?.success === true || status === 'APPROVED' || Boolean(readCheckedName(result)));
}

export async function getResellerProfile() {
  const res = await axios.get(`${BASE_URL}/profile`, { headers: getHeaders(), timeout: 10000 });
  return res.data;
}

export async function getProviderCategories() {
  const res = await axios.get(`${BASE_URL}/categories`, { headers: getHeaders(), timeout: 10000 });
  return res.data;
}

export async function getProviderProducts(gameCode) {
  const res = await axios.get(`${BASE_URL}/products`, {
    headers: getHeaders(),
    params: { game_code: gameCode },
    timeout: 10000,
  });
  return res.data;
}

export async function createProviderOrder({ gameCode, productCode, gameUserId, serverId, reference }) {
  const payload = {
    product_code: productCode,
    game_user_id: gameUserId,
    reference,
  };
  if (gameCode) payload.game_code = gameCode;
  if (serverId) payload.server_id = serverId;
  const res = await axios.post(`${BASE_URL}/create_order`, payload, { headers: getHeaders(), timeout: 15000 });
  return res.data;
}

export async function checkProviderOrder(reference) {
  const res = await axios.get(`${BASE_URL}/check_order`, {
    headers: getHeaders(),
    params: { reference },
    timeout: 10000,
  });
  return res.data;
}

export async function generateVngzzQr({ amount, currency = 'USD', slot = 'SLOT_3' }) {
  const qrUrl = process.env.VNGZZ_QR_URL || 'https://www.vngzz2game.site/api/v1/generate_qr';
  const res = await axios.post(
    qrUrl,
    { amount: Number(amount), currency, slot },
    { headers: getHeaders(), timeout: 15000 }
  );
  return res.data;
}
