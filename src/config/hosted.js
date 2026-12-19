import { getSupabaseOrThrow } from './supabase.js';

export const hosted = process.env.RENDER === 'true' || process.env.STORE_STORAGE === 'supabase';

export function table(name) {
  return getSupabaseOrThrow().from(name);
}

export async function query(request) {
  const { data, error } = await request;
  if (error) {
    console.error('Supabase storage error', error.code);
    throw Object.assign(new Error('Store database unavailable. Check Supabase migrations and permissions.'), { statusCode: 503 });
  }
  return data;
}
