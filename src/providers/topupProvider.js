import axios from 'axios';
import { decryptSecret } from '../utils/crypto.js';

/**
 * Provider-independent Automatic Game Top-Up API Adapter.
 * Decrypts provider credentials only on the server at request time.
 */
export async function submitTopUpToProvider({ provider, providerProductId, order, playerInfo }) {
  if (!provider || !provider.is_active) {
    const err = new Error('No active top-up provider configured for this product.');
    err.statusCode = 503;
    err.code = 'PROVIDER_NOT_CONFIGURED';
    throw err;
  }

  const apiKey = decryptSecret(provider.encrypted_api_key);
  const headers = { 'Content-Type': 'application/json' };

  if (provider.auth_method === 'BEARER' && apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  } else if (provider.auth_method === 'API_KEY' && apiKey) {
    headers['X-API-Key'] = apiKey;
  }

  const endpoint = provider.order_endpoint || `${provider.api_url}/orders`;
  const payload = {
    reference_id: order.order_number,
    product_id: providerProductId,
    quantity: order.quantity,
    player_info: playerInfo,
    callback_url: provider.callback_url,
  };

  const response = await axios.post(endpoint, payload, { headers, timeout: 15000 });
  return {
    providerOrderId: response.data?.transaction_id || response.data?.order_id || null,
    status: response.data?.status || 'PROCESSING',
    raw: response.data,
  };
}
