import { applyEdits } from './packageEdits.js';
import { getProviderProducts, SLUG_TO_GAME_CODE } from '../integrations/vngzz2game.js';

const cache = new Map();
const CACHE_TTL_MS = 60 * 1000;

function money(value) {
  return Math.round(Number(value) * 100) / 100;
}

function packageFor(name, index) {
  const text = String(name).toLowerCase();
  if (/week/.test(text)) return { name: 'Weekly', slug: 'weekly' };
  if (/month/.test(text)) return { name: 'Monthly', slug: 'monthly' };
  if (/pass|special|bundle|card|gift|membership/.test(text)) return { name: 'Special Packages', slug: 'special' };
  if (index === 0) return { name: 'Popular', slug: 'popular' };
  return { name: 'Packages', slug: 'diamonds' };
}

function displayName(rawName, gameCode) {
  const name = String(rawName || '').trim();
  if (!/^\d+$/.test(name)) return name;
  if (String(gameCode).startsWith('hok')) return `${name} Tokens`;
  if (/roblox|robux/i.test(gameCode)) return `${name} Robux`;
  return `${name} Diamonds`;
}

export function gameCodeForSlug(slug) {
  return SLUG_TO_GAME_CODE[slug] || null;
}

export async function liveProductsForCode(gameCode) {
  if (!gameCode || !process.env.VNGZZ_API_KEY) return [];
  const cached = cache.get(gameCode);
  if (cached && cached.expiresAt > Date.now()) return cached.products;

  const result = await getProviderProducts(gameCode);
  if (String(result?.status).toLowerCase() === 'error' || result?.success === false || !Array.isArray(result?.products)) throw new Error('Provider catalog unavailable');
  const source = result.products;
  const products = source
    .filter((item) => item && (item.product_code || item.code) && item.available !== false && item.status !== 'inactive')
    .map((item) => {
      const code = item.product_code || item.code;
      const cost = Number(item.sell_price ?? item.price ?? item.cost_price ?? 0);
      return {
        id: `api:${gameCode}:${code}`,
        name: displayName(item.name || code, gameCode),
        currency_amount: displayName(item.name || code, gameCode),
        cost_price: money(cost),
        selling_price: money(cost * 1.1),
        original_price: money(Math.max(cost * 1.1, cost * 1.25)),
        provider_product_code: code,
        game_code: gameCode,
        is_available: true,
        display_order: 0,
      };
    })
    .filter(item => Number.isFinite(item.selling_price) && item.selling_price > 0)
    .sort((a, b) => a.cost_price - b.cost_price)
    .map((item, index) => ({ ...item, product_packages: packageFor(item.name, index) }));

  cache.set(gameCode, { products, expiresAt: Date.now() + CACHE_TTL_MS });
  return products;
}

export function linkStoreProducts(store, live) {
  const available = new Set(live.filter(p => p.is_available).map(p => p.id));
  return store.map(p => ({ ...p, can_top_up: available.has(p.sku) }));
}

export async function withLivePackages(game) {
  if (!game) return game;
  const gameCode = game.game_code || gameCodeForSlug(game.slug);
  const store = game.products || [];
  if (!gameCode) return { ...game, products: linkStoreProducts(store, []) };
  let products;
  try {
    products = await liveProductsForCode(gameCode);
  } catch {
    return { ...game, products: linkStoreProducts(store, []), game_code: gameCode, providerUnavailable: true };
  }
  const live = await applyEdits(products);
  return { ...game, game_code: gameCode, providerEmpty: !live.length, products: [...linkStoreProducts(store, live), ...live]
    .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0)) };
}

const GAME_NAMES = {
  mlbb: 'Mobile Legends KH',
  mlbb_sgmy: 'Mobile Legends SG/MY',
  mlbb_ph: 'Mobile Legends PH',
  magic_chess_gogo: 'Magic Chess',
  freefire_sgmy: 'Free Fire',
  hok: 'Honor of Kings',
  robux_send: 'Roblox SEND',
  Roblox_GiftsCards: 'Roblox Gift Card - Code',
};

export async function findProviderPackage(productId) {
  const match = String(productId).match(/^api:([^:]+):(.+)$/);
  if (!match) return null;
  const [, gameCode, productCode] = match;
  if (!Object.values(SLUG_TO_GAME_CODE).includes(gameCode)) return null;
  const products = await liveProductsForCode(gameCode);
  const found = products.find((item) => String(item.provider_product_code) === productCode);
  if (!found) return null;
  const slug = Object.keys(SLUG_TO_GAME_CODE).find((key) => SLUG_TO_GAME_CODE[key] === gameCode);
  return {
    ...found,
    games: { id: slug || gameCode, name: GAME_NAMES[gameCode] || slug || gameCode, slug: slug || gameCode },
  };
}

export async function findLiveProduct(productId) {
  const base = await findProviderPackage(productId);
  if (!base) return null;
  const [product] = await applyEdits([base]);
  return product.is_available ? product : null;
}
