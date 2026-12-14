# Giftology 2.0 — Greenfield Production Launch Runbook

> **Scope:** Authoritative cutover checklist for provisioning Supabase, Edge Functions, Vault secrets, webhooks, Vercel frontend hosting, mobile verification, and live ₹1 smoke tests.

---

## 1. Pre-Cutover Automated Gates

Run every gate from `giftology-2.0/` on a clean working tree and confirm **zero errors** before touching production infrastructure:

```bash
npm run typecheck
npm test
npm run build
npm run audit:security   # or: node scripts/security-audit.mjs
npm run audit:pwa        # or: node scripts/verify-pwa-cache.mjs
```

Confirm:
- `npm run typecheck` (`tsc --noEmit`) exits `0` with `strict`, `noUnusedLocals`, `noUnusedParameters`, and `noUncheckedIndexedAccess` enabled.
- `npm test` passes all unit suites (`phase2`, `personalizationSchema`, `phase4`, `phase5a`–`5e`, `giftFinderUrl`, `hamperPricing`, and Phase 6 pure-logic tests).
- `npm run audit:security` reports `[PASS]` on all 4 gates:
  1. Zero leaked server secret identifiers or `service_role` JWTs across `dist/`.
  2. Zero raw `supabase*.from(` / `supabase*.rpc(` calls outside `src/services/`.
  3. `src/services/index.ts` imports/exports zero `admin*` modules.
  4. Zero admin/studio symbols (`AdminOrdersPage`, `AdminSupportInboxPage`, `AdminAutomationsPage`, `AdminAutoListPage`, `AdminSettingsPage`, `process-razorpay-refund`, `adminSupportService`, `adminIntakeService`, `Admin Control Center`) in storefront entry chunks (`dist/assets/index-*.js`), and zero `.env`/secret files in `dist/assets/`.
- `npm run audit:pwa` reports `[PASS]` on `dist/manifest.webmanifest` (`#FAF8F5` / `#B45B3E` / `standalone` / `192x192` + `512x512` maskable PNGs in `dist/icons/`) and `dist/sw.js` (`NetworkOnly` on `/auth/`, `orders`, `carts`, `profiles`, `gift_personalizations`, `support_`, `/functions/v1/`, `razorpay`, `/admin/`).

---

## 2. Supabase Provisioning, PITR Backups & Ordered Migrations

### 2.1 Project & Backups
1. Provision a new Supabase project in **`ap-south-1` (Mumbai)** for lowest Indian storefront & UPI checkout latency.
2. Enable **Point-in-Time Recovery (PITR)** and daily automated backups in **Project Settings → Database → Backups**.
3. Enable **Supavisor Connection Pooling** (Transaction mode) for server/Edge workloads.
4. Link local CLI to staging first, then production:
   ```bash
   npx supabase login
   npx supabase link --project-ref <PROJECT_REF>
   ```

### 2.2 Exact Ordered Migration Execution (`0001` → `0017`)
Apply migrations in exact numerical order (via `npx supabase db push` or `psql` against the direct DB connection):

1. `supabase/migrations/0001_core_commerce_and_play_schema.sql`
2. `supabase/migrations/0002_gifting_discovery_checkout_and_fulfilment.sql`
3. `supabase/migrations/0003_ai_studio_agent_telegram_support_schema.sql`
4. `supabase/migrations/0004_rls_security_and_storage_buckets.sql`
5. `supabase/migrations/0005_search_extensions_and_triggers.sql`
6. `supabase/migrations/0006_intent_search_rpc.sql`
7. `supabase/migrations/0007_recommend_gifts_alignment.sql`
8. `supabase/migrations/0008_checkout_transactional_rpcs.sql`
9. `supabase/migrations/0009_unwrap_claims_and_play_rpcs.sql`
10. `supabase/migrations/0010_admin_audit_and_dashboard_rpcs.sql`
11. `supabase/migrations/0011_admin_fulfilment_and_refund_rpcs.sql`
12. `supabase/migrations/0012_admin_catalog_crm_settings_rpcs.sql`
13. `supabase/migrations/0013_ai_product_studio_rpcs.sql`
14. `supabase/migrations/0014_admin_automations_rpcs_and_triggers.sql`
15. `supabase/migrations/0015_telegram_command_center_rpcs.sql`
16. `supabase/migrations/0016_support_concierge_rpcs.sql`
17. `supabase/migrations/0017_logistics_whatsapp_retention_rpcs.sql`

### 2.3 Staging Seed & RLS Boundary Verification
- **Staging only:** Apply `supabase/seed.sql` to staging and verify catalog, hampers, pincode serviceability, and Play items load cleanly:
  ```bash
  psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/seed.sql
  ```
- **RLS Boundary Suite (Staging & Pre-Cutover):** Execute `supabase/tests/rls_boundary_test.sql` and confirm every assertion passes with zero unauthorized reads/writes or role-escalation gaps:
  ```bash
  psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_boundary_test.sql
  ```
- **Production Owner Bootstrapping:** Create the owner Auth user via Supabase Auth Dashboard, then promote the first `owner` role directly in SQL (anti-escalation trigger blocks client-side role edits).

---

## 3. Edge Functions Deployment & Vault Secret Injection

### 3.1 Inject Supabase Edge Secrets
Run the following secret injection command before deploying Edge Functions (never commit actual keys to `.env` in git or `VITE_*` variables):

```bash
npx supabase secrets set \
  SUPABASE_URL="https://<PROJECT_REF>.supabase.co" \
  SUPABASE_ANON_KEY="<SUPABASE_ANON_KEY>" \
  SUPABASE_SERVICE_ROLE_KEY="<SUPABASE_SERVICE_ROLE_KEY>" \
  PUBLIC_SITE_URL="https://<PRODUCTION_DOMAIN>" \
  SITE_URL="https://<PRODUCTION_DOMAIN>" \
  APP_URL="https://<PRODUCTION_DOMAIN>" \
  VITE_SITE_URL="https://<PRODUCTION_DOMAIN>" \
  RAZORPAY_KEY_ID="<RAZORPAY_LIVE_KEY_ID>" \
  RAZORPAY_KEY_SECRET="<RAZORPAY_LIVE_KEY_SECRET>" \
  RAZORPAY_WEBHOOK_SECRET="<RAZORPAY_WEBHOOK_SECRET>" \
  SHIPROCKET_EMAIL="<SHIPROCKET_API_USER_EMAIL>" \
  SHIPROCKET_PASSWORD="<SHIPROCKET_API_PASSWORD>" \
  SHIPROCKET_WEBHOOK_SECRET="<SHIPROCKET_WEBHOOK_SECRET>" \
  TELEGRAM_BOT_TOKEN="<TELEGRAM_BOT_TOKEN>" \
  TELEGRAM_WEBHOOK_SECRET="<TELEGRAM_WEBHOOK_SECRET>" \
  WHATSAPP_API_TOKEN="<WHATSAPP_CLOUD_API_TOKEN>" \
  WHATSAPP_PHONE_NUMBER_ID="<WHATSAPP_PHONE_NUMBER_ID>" \
  AI_LLM_PROVIDER="<openai|gemini|anthropic>" \
  AI_LLM_API_KEY="<AI_LLM_API_KEY>" \
  AI_LLM_BASE_URL="<AI_LLM_BASE_URL>" \
  AI_LLM_MODEL="<AI_LLM_MODEL>" \
  AI_IMAGE_STUDIO_PROVIDER="<AI_IMAGE_STUDIO_PROVIDER>" \
  AI_IMAGE_STUDIO_API_KEY="<AI_IMAGE_STUDIO_API_KEY>" \
  AI_IMAGE_STUDIO_ENDPOINT="<AI_IMAGE_STUDIO_ENDPOINT>" \
  AI_IMAGE_STUDIO_MODEL="<AI_IMAGE_STUDIO_MODEL>" \
  RESEND_API_KEY="<RESEND_API_KEY>" \
  DIGEST_FROM_EMAIL="concierge@<PRODUCTION_DOMAIN>" \
  CRON_SECRET="<RANDOM_32_BYTE_HEX_CRON_SECRET>" \
  UPSTASH_REDIS_REST_URL="<UPSTASH_REDIS_REST_URL>" \
  UPSTASH_REDIS_REST_TOKEN="<UPSTASH_REDIS_REST_TOKEN>"
```

### 3.2 Deploy All 17+ Edge Functions
Deploy every Edge Function across Phases 4–6 (`--no-verify-jwt` only on external webhook/public endpoints that validate their own cryptographic/secret headers or guest tokens):

```bash
# Payments & Reservation Release
npx supabase functions deploy create-razorpay-order
npx supabase functions deploy verify-razorpay-payment
npx supabase functions deploy razorpay-webhook --no-verify-jwt
npx supabase functions deploy process-razorpay-refund
npx supabase functions deploy release-expired-reservations --no-verify-jwt

# AI Product Studio & Automation Agent
npx supabase functions deploy vision-scan-product
npx supabase functions deploy studio-generate-views
npx supabase functions deploy agent-clarify-automation
npx supabase functions deploy agent-compile-and-dryrun
npx supabase functions deploy run-admin-automation
npx supabase functions deploy dispatch-scheduled-automations --no-verify-jwt

# Telegram Command Center
npx supabase functions deploy telegram-admin-webhook --no-verify-jwt
npx supabase functions deploy telegram-test-ping
npx supabase functions deploy flush-telegram-media-groups --no-verify-jwt

# Support Concierge & Logistics / SEO
npx supabase functions deploy support-chat-respond
npx supabase functions deploy support-relay-owner-reply
npx supabase functions deploy create-shipment
npx supabase functions deploy logistics-tracking-hook --no-verify-jwt
npx supabase functions deploy sitemap-xml --no-verify-jwt
```

### 3.3 Vercel Frontend Environment & `/sitemap.xml` Rewrite
In **Vercel Project Settings → Environment Variables** (Production & Preview), configure **only** public client variables:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_RAZORPAY_KEY_ID`
- `VITE_SITE_URL`
- `VITE_APP_ENV` (`production` / `staging`)
- `VITE_SENTRY_DSN` *(optional; when omitted, `initMonitoring()` runs with 0 KB external SDK bloat)*

If routing `/sitemap.xml` to the Supabase Edge Function via Vercel, add the external rewrite in `vercel.json` before the SPA fallback:
```json
{
  "source": "/sitemap.xml",
  "destination": "https://<PROJECT_REF>.supabase.co/functions/v1/sitemap-xml"
}
```

---

## 4. Webhook Endpoint Registration & Tamper Test `curl` Scripts

### 4.1 Register Live Webhooks
1. **Razorpay Dashboard → Webhooks:**
   - URL: `https://<PROJECT_REF>.supabase.co/functions/v1/razorpay-webhook`
   - Secret: `<RAZORPAY_WEBHOOK_SECRET>`
   - Events: `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`
2. **Shiprocket → Settings → Webhooks:**
   - URL: `https://<PROJECT_REF>.supabase.co/functions/v1/logistics-tracking-hook`
   - Header `x-api-key`: `<SHIPROCKET_WEBHOOK_SECRET>`
3. **Telegram Bot API `setWebhook`:**
   ```bash
   curl -sS -X POST "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook" \
     -H "Content-Type: application/json" \
     -d '{
       "url": "https://<PROJECT_REF>.supabase.co/functions/v1/telegram-admin-webhook",
       "secret_token": "'"${TELEGRAM_WEBHOOK_SECRET}"'",
       "allowed_updates": ["message", "callback_query"]
     }'
   ```

### 4.2 Mandatory Tamper Rejection Checks (Must Return `401` / `400`)

**1. Shiprocket Logistics Webhook Tamper Test (`x-api-key` -> `401`):**
```bash
curl -i -sS -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/logistics-tracking-hook" \
  -H "Content-Type: application/json" \
  -H "x-api-key: tampered-invalid-secret" \
  -d '{"awb":"AWB123456","current_status":"DELIVERED"}'
# Expected: HTTP/2 401 Unauthorized
```

**2. Telegram Admin Webhook Tamper Test (`X-Telegram-Bot-Api-Secret-Token` -> `401`):**
```bash
curl -i -sS -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/telegram-admin-webhook" \
  -H "Content-Type: application/json" \
  -H "X-Telegram-Bot-Api-Secret-Token: tampered-telegram-secret" \
  -d '{"update_id":1,"message":{"message_id":1,"text":"/start"}}'
# Expected: HTTP/2 401 Unauthorized
```

**3. Razorpay Webhook Tamper Test (`X-Razorpay-Signature` -> `400`/`401`):**
```bash
curl -i -sS -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/razorpay-webhook" \
  -H "Content-Type: application/json" \
  -H "X-Razorpay-Signature: 0000000000000000000000000000000000000000000000000000000000000000" \
  -d '{"event":"payment.captured","payload":{"payment":{"entity":{"id":"pay_tamper"}}}}'
# Expected: HTTP/2 400 or 401 (never 200)
```

---

## 5. Storage Bucket ACL Verification

Verify bucket visibility in **Supabase Dashboard → Storage** (configured in `0004_rls_security_and_storage_buckets.sql`):

| Bucket ID | Visibility | Allowed Access & Signed URL Policy |
|---|---|---|
| `personalization-uploads` | **Private (`public = false`)** | Guest/auth insert; admin/service-role read; **15-minute (`900s`) signed URLs** |
| `unwrap-media` | **Private (`public = false`)** | Admin write; Edge-issued **15-minute (`900s`) signed URLs** on unwrap view |
| `intake-raw` | **Private (`public = false`)** | Strictly admin/service-role; **15-minute (`900s`) signed URLs** |
| `catalog-media` | Public read (`public = true`) | Public `SELECT`; admin-only write |
| `play-videos` | Public read (`public = true`) | Public `SELECT`; admin-only write |
| `review-media` | Public read (`public = true`) | Public `SELECT`; admin-only write |

Verify anonymous direct object fetch against a private bucket URL returns `400`/`403`/`404`:
```bash
curl -i -sS "https://<PROJECT_REF>.supabase.co/storage/v1/object/public/personalization-uploads/test-probe.jpg"
curl -i -sS "https://<PROJECT_REF>.supabase.co/storage/v1/object/public/unwrap-media/test-probe.mp4"
curl -i -sS "https://<PROJECT_REF>.supabase.co/storage/v1/object/public/intake-raw/test-probe.jpg"
```

---

## 6. Real-Device Mobile Matrix QA Checklist

### 6.1 iPhone 13–16 Pro (iOS Safari)
- [ ] **Safe areas:** Sticky bottom Bag/Checkout bar and Bottom Sheet drawers respect `env(safe-area-inset-bottom)` without overlapping the iOS Home Indicator.
- [ ] **No auto-zoom on focus:** All `<input>`, `<textarea>`, and `<select>` fields render at `>= 16px` computed font-size across Checkout, Gift Finder, Personalization, Support Drawer, and Admin forms.
- [ ] **Dynamic URL bar collapse:** Full-height Play feed, Unwrap experience, and Drawers use `100dvh` / `useVisualViewport` cleanly with zero clipped CTAs when Safari's bottom bar expands or collapses.
- [ ] **Camera & Microphone capture:** Personalization image upload and QR greeting video/audio recording work under `Permissions-Policy: camera=(self), microphone=(self)`.

### 6.2 Android Chrome (UPI App Handoff)
- [ ] **GPay / PhonePe / Paytm UPI intent:** Triggering UPI checkout opens the installed UPI app cleanly and returns to the Giftology PWA/tab without losing guest cart or order state.
- [ ] **Order Confirmation & Claim Link:** Returning from UPI app lands on Order Confirmation with live payment verification and shareable `/unwrap/:token` / `/claim/:token` links.

### 6.3 Responsive Viewport Matrix (`768px`, `1024px`, `1440px`, `1920px`)
- [ ] **`768px` (Tablet):** Mega-menu/filter drawers, 2–3 column product grid, and Hamper Builder stack without horizontal overflow (`scrollWidth <= innerWidth`).
- [ ] **`1024px` (Small Laptop):** Editorial header, Gift Finder wizard, and Admin sidebar/workspace fit cleanly without truncated action buttons.
- [ ] **`1440px` (Desktop):** Storefront editorial rhythm, Product Detail dual-pane gallery/personalization studio, and Admin Workbench columns align cleanly.
- [ ] **`1920px` (Wide Desktop):** Container `max-w` bounds keep editorial typography readable without stretched full-bleed cards.

---

## 7. Live Smoke Validation Protocol & Lighthouse Targets

### 7.1 End-to-End Live Smoke Tests (Production)
1. **₹1 Live UPI Transaction + Refund:**
   - Place a live ₹1 test order using guest checkout + UPI (GPay/PhonePe) via Razorpay.
   - Confirm `verify-razorpay-payment` and `razorpay-webhook` transition the order to `paid` and decrement stock.
   - Trigger a partial and/or full refund from **Admin → Orders** (`process-razorpay-refund`) and confirm Razorpay refund status + `order_status_history` audit entry.
2. **Live Telegram Photo / ZIP Product Intake + `/agent` Dry-Run:**
   - Send a product photo (or `.zip` batch) with caption to the Telegram Admin Bot (`telegram-admin-webhook` -> `intake-raw` -> `vision-scan-product`).
   - Run `/agent` in Telegram (or Admin Automations) and verify `agent-compile-and-dryrun` returns a structured preview before committing any live execution.
3. **Live Support Chat Escalation → Owner Polish → Realtime / WhatsApp Relay:**
   - Start a customer inquiry in the Storefront Support Drawer (`support-chat-respond`) and trigger escalation to the owner.
   - Reply from **Admin → Support Inbox** (or Telegram reply) with AI polish (`support-relay-owner-reply`).
   - Confirm the customer receives the reply via Supabase Realtime inside Support Drawer and/or WhatsApp Cloud API relay.

### 7.2 Lighthouse Mobile Production Targets
Run Chrome Lighthouse (Mobile throttling, production URL) against `/`, `/shop`, and `/gift-finder`:
- **Performance:** `>= 90`
- **Accessibility:** `>= 95`
- **Best Practices:** `>= 95`
- **SEO:** `>= 95`
