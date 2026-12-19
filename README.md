# MEOW-STORE-BACKEND

Express API for the MEOW STORE catalog, package editor, orders, payment integrations and top-ups. The storefront is maintained separately.

## Run locally

Use Node.js 24 and npm. Run the following from the repository root.

1. Run `npm ci`.
2. Copy `.env.example` to `.env` and replace the placeholders with your own settings.
3. For a new Supabase project, apply the SQL files in `supabase/migrations/` in numeric order. Review the optional seed data before applying it.
4. Run `npm test` and then `npm run dev`.
5. Check [API health](http://localhost:5050/api/health) and [games](http://localhost:5050/api/games). Health indicates that the process is responding. Verify provider and database connectivity separately.

## Hosting

- Use `npm ci` to install dependencies and `npm start` to run the server. Set `NODE_ENV=production` for external hosting. The service binds to 0.0.0.0 on the host's PORT, defaulting to 10000. Local development uses PORT=5050 in .env.
- Set FRONTEND_URL to the storefront origin without a trailing slash. Point the frontend's VITE_API_URL to the deployed backend URL ending in /api.
- Configure Supabase, VNGZZ, CutLuy and any enabled ABA integrations through the host's secret settings. Replace placeholder encryption and webhook secrets. Keep the Supabase service role key on the server.
- Package overrides use Supabase whenever it is configured. Render also stores provider orders in Supabase. To enable this on other hosts set STORE_STORAGE=supabase. Local provider orders otherwise use data files. Historical local files are not imported automatically.
- Apply supabase/migrations/004_hosted_store.sql after the base migrations. After 004, run supabase/migrations/005_store_consistency.sql to add missing game fields and restrict notification and ticket updates. Run 006_server_table_rls.sql to protect server-only tables. Apply only missing migrations on existing databases. Choose a trusted confirmed user in Supabase Auth and assign the ADMIN role_id to that user's profile. New accounts receive CUSTOMER.
- Use [Render Blueprints](https://render.com/docs/blueprint-spec) with render.yaml in this repository. The default free plan is for staging. [Free services can sleep](https://render.com/docs/free), so use an always-on service before processing real payments.
- On Render use a Web Service with the repository root as its working directory, build command `npm ci`, start command `npm start`, and health check path `/api/health`. The startup log prints the actual listening address.
- Check GET /api/ready separately for database and payment configuration before opening the store. Verify GET /api/products and an authenticated admin login separately.
- Use Supabase admin roles in production. Development mode accepts a local testing header and must stay private.
- Test payment callbacks and top-up fulfillment in a provider test environment before accepting live payments.

## CutLuy and automatic top-ups

For live provider packages, create an order through POST /api/checkout before requesting KHQR. Supply the order number as referenceId to POST /api/khqr/cutluy-create. The server uses the stored USD total and reuses the payment for that order. Select a provider package for each custom listing. Its SKU stores the linked provider ID. KHQR checkout requires an available delivery package from the same game.

Configure the payment.completed event for https://YOUR-HOST/api/webhooks/cutluy and set CUTLUY_WEBHOOK_SECRET to the endpoint signing secret from the [CutLuy dashboard](https://cutluy.com/docs). An always-running server checks linked payments and pending deliveries every 15 seconds, including after a browser closes. Keep an instance running. Review historical orders without payment IDs separately. Confirm the provider reference before handling a manual review to avoid duplicate fulfillment.
