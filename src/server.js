import 'dotenv/config';
import { startReconciliation } from './orders/localOrders.js';
import app from './app.js';

// Only npm run dev opts into loopback. The hosted entry point always binds all IPv4 interfaces.
const local = process.argv.includes('--local') && !process.env.RENDER && process.env.NODE_ENV !== 'production';
const port = Number(process.env.PORT || (local ? 5050 : 10000));
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error('PORT must be a valid TCP port');
}

const host = local ? 'localhost' : '0.0.0.0';
const server = app.listen(port, host, () => {
  const address = server.address();
  console.log('MEOW STORE API listening on ' + address.address + ':' + address.port);
  startReconciliation();
});
