import { isSupabaseConfigured } from '../config/supabase.js';
import { table, query } from '../config/hosted.js';
import fs from 'node:fs';
import path from 'node:path';

const file = path.resolve('data', 'package-edits.json');

async function readEdits(ids) {
  if (isSupabaseConfigured) {
    if (!ids.length) return {};
    const rows = await query(table('package_overrides').select('product_id,fields').in('product_id', ids));
    return Object.fromEntries(rows.map(row => [row.product_id, row.fields]));
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
}

export async function applyEdits(products) {
  const edits = await readEdits(products.map(p => p.id));
  return products.map(p => edits[p.id] ? { ...p, ...edits[p.id], customized: true } : p);
}

function invalid(field) {
  throw Object.assign(new Error('Invalid package field: ' + field), { statusCode: 400 });
}

export function validateFields(input, provider) {
  const patch = {};
  for (const [key, value] of Object.entries(input || {})) {
    switch (key) {
      case 'name':
      case 'currency_amount':
        if (key === 'currency_amount' && value == null) break;
        if (typeof value !== 'string' || (key === 'name' && !value.trim()) ||
            value.length > (key === 'name' ? 150 : 100)) invalid(key);
        patch[key] = value.trim();
        continue;
      case 'cost_price':
        if (provider) invalid(key);
        // Store products may have a zero cost.
      case 'original_price':
      case 'selling_price':
        if (key === 'original_price' && value === null) break;
        if (!Number.isFinite(value) || value < (key === 'cost_price' ? 0 : 0.01) ||
            value > 9999999999.99 || Number(value.toFixed(2)) !== value) invalid(key);
        break;
      case 'is_available':
        if (typeof value !== 'boolean') invalid(key);
        break;
      case 'product_type':
      case 'region':
        if (provider || typeof value !== 'string' || !value.trim() ||
            value.length > (key === 'region' ? 30 : 50)) invalid(key);
        patch[key] = value.trim();
        continue;
      case 'quantity':
      case 'bonus_quantity':
        if (provider) invalid(key);
        // Store quantity fields and the sort order are non-negative integers.
      case 'display_order':
        if (!Number.isInteger(value) || value < 0 || value > 2147483647) invalid(key);
        break;
      case 'sku':
        if (provider || typeof value !== 'string' || !value.startsWith('api:') || value.length > 100) invalid(key);
        break;
      case 'game_id':
        if (provider || typeof value !== 'string' || !value.trim()) invalid(key);
        break;
      default:
        invalid(key);
    }
    patch[key] = value;
  }
  return patch;
}

// Save only changed fields so untouched prices continue to follow the provider.
export async function updateLivePackage(base, input) {
  const edits = await readEdits([base.id]);
  const patch = { ...edits[base.id] };
  if (input === null) {
    delete edits[base.id];
  } else {
    const changes = input === 'toggle'
      ? { is_available: !(patch.is_available ?? base.is_available) }
      : validateFields(input, true);
    for (const [key, value] of Object.entries(changes)) {
      if (value === base[key]) delete patch[key];
      else patch[key] = value;
    }
    if (Object.keys(patch).length) edits[base.id] = patch;
    else delete edits[base.id];
  }
  if (isSupabaseConfigured) {
    if (edits[base.id]) await query(table('package_overrides').upsert({ product_id: base.id, fields: edits[base.id] }));
    else await query(table('package_overrides').delete().eq('product_id',base.id));
  } else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(edits, null, 2));
    fs.renameSync(file + '.tmp', file);
  }
  return { ...base, ...edits[base.id], customized: Boolean(edits[base.id]), providerManaged: true };
}
