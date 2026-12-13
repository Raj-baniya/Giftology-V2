# PHASE 1: GREENFIELD REPO SCAFFOLD & FRESH UUID DATABASE ARCHITECTURE

**Execution Mode:** SINGLE AGENT ONLY (DO NOT USE SWARM for Phase 1 — Vite/Tailwind configs, sequential SQL migrations, UUID foreign keys, and RLS policies must be written by one agent to avoid conflicts).

Prerequisite: Read `00_MASTER_CONTEXT.md`. Do NOT build UI pages in this phase.

## Objective

Scaffold a brand-new, clean Giftology 2.0 repository and modern Vite/React/TypeScript/Tailwind workspace from scratch, author the complete fresh UUID-based Supabase PostgreSQL schema, lock down default-deny RLS and private Storage buckets, add search extensions and local dev seed data, verify RLS boundaries, and generate strict TypeScript types.

## Step 1: Greenfield Repository & Frontend Workspace Scaffold

**Do NOT clone, copy, or import any source files from any previous Giftology repository.**

1. Initialize a clean git repository (`git init -b main`) inside `giftology-2.0/` with `docs/plan/*.md` committed.
2. Scaffold Vite + React 18 + TypeScript (`strict: true`) + Tailwind CSS (local PostCSS/Vite build — NO CDN Tailwind).
3. Install core dependencies: `react-router-dom`, `@tanstack/react-query`, `zustand`, `@supabase/supabase-js`, `lucide-react`, `zod`.
4. Create the modular directory skeleton (placeholder index files only — no UI pages yet):
  - `src/app/`, `src/design-system/`, `src/services/`, `src/lib/`, `src/types/`
  - `src/features/` (home, gift-finder, catalog, personalization, hampers, cart-checkout, unwrap, claims, support, account, play, admin)
5. Enforce Secret Hygiene:
  - Create `.env.example` containing ONLY public `VITE_*` keys (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_RAZORPAY_KEY_ID`, `VITE_SITE_URL`, `VITE_SENTRY_DSN`).
  - Add `.env`, `.env.local`, and `.env.*.local` to `.gitignore`.
  - Verify `vite.config.ts` NEVER injects private API keys into client builds.
6. Initialize Supabase CLI workspace: `supabase/config.toml`, `supabase/migrations/`, `supabase/functions/`, `supabase/tests/`, `supabase/seed.sql`.

## Step 2: Fresh UUID PostgreSQL Schema (`supabase/migrations/`)

Use consistent UUID primary/foreign keys across every table and `NUMERIC(10,2)` for all INR monetary values.

### Migration 0001_core_commerce_and_play_schema.sql

- `profiles`: `id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`, `full_name TEXT`, `email TEXT`, `phone TEXT`, `default_address_id UUID`, `default_shipping_pincode TEXT`, `gifting_preferences JSONB DEFAULT '{}'::jsonb`, `loyalty_points_balance INTEGER NOT NULL DEFAULT 0`, `role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','super_admin','operations','catalog_manager','support'))`, `created_at TIMESTAMPTZ DEFAULT now()`, `updated_at TIMESTAMPTZ DEFAULT now()`. Include `auth.users` signup trigger to auto-create profile row.
- `categories`: `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `name TEXT NOT NULL`, `slug TEXT UNIQUE NOT NULL`, `description TEXT`, `image_url TEXT`, `sort_order INTEGER DEFAULT 0`, `is_active BOOLEAN DEFAULT true`, `created_at TIMESTAMPTZ DEFAULT now()`.
- `subcategories`: `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `category_id UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT`, `name TEXT NOT NULL`, `slug TEXT UNIQUE NOT NULL`, `sort_order INTEGER DEFAULT 0`, `is_active BOOLEAN DEFAULT true`, `created_at TIMESTAMPTZ DEFAULT now()`.
- `products`: `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `category_id UUID REFERENCES categories(id) ON DELETE SET NULL`, `subcategory_id UUID REFERENCES subcategories(id) ON DELETE SET NULL`, `title TEXT NOT NULL`, `slug TEXT UNIQUE NOT NULL`, `short_description TEXT`, `long_description TEXT`, `bullet_points JSONB DEFAULT '[]'::jsonb`, `status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','archived'))`, `is_personalizable BOOLEAN NOT NULL DEFAULT false`, `personalization_schema JSONB DEFAULT '{}'::jsonb`, `delivery_sla_days INTEGER NOT NULL DEFAULT 3`, `same_day_eligible BOOLEAN NOT NULL DEFAULT false`, `is_hamper_eligible BOOLEAN NOT NULL DEFAULT false`, `gift_box_preview_url TEXT`, `showcase_video_url TEXT`, `dimensions_care JSONB DEFAULT '{}'::jsonb`, `seo_title TEXT`, `seo_description TEXT`, `search_vector TSVECTOR`, `created_at TIMESTAMPTZ DEFAULT now()`, `updated_at TIMESTAMPTZ DEFAULT now()`.
- `product_media`: `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE`, `url TEXT NOT NULL`, `alt_text TEXT`, `media_type TEXT DEFAULT 'image' CHECK (media_type IN ('image','packaging_preview','video'))`, `sort_order INTEGER DEFAULT 0`, `created_at TIMESTAMPTZ DEFAULT now()`.
- `product_variants`: `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE`, `label TEXT NOT NULL DEFAULT 'Standard'`, `sku TEXT UNIQUE NOT NULL`, `price NUMERIC(10,2) NOT NULL CHECK (price >= 0)`, `compare_at_price NUMERIC(10,2)`, `is_available BOOLEAN NOT NULL DEFAULT true`, `track_inventory BOOLEAN NOT NULL DEFAULT false`, `stock_quantity INTEGER NOT NULL DEFAULT 0`, `reserved_quantity INTEGER NOT NULL DEFAULT 0`, `low_stock_threshold INTEGER NOT NULL DEFAULT 5`, `weight_grams INTEGER DEFAULT 250`, `attributes JSONB DEFAULT '{}'::jsonb`, `created_at TIMESTAMPTZ DEFAULT now()`, `updated_at TIMESTAMPTZ DEFAULT now()`.
- `orders`: `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `order_number TEXT UNIQUE NOT NULL`, `user_id UUID REFERENCES profiles(id) ON DELETE SET NULL`, `guest_email TEXT`, `guest_phone TEXT`, `status TEXT NOT NULL DEFAULT 'pending_payment'`, `payment_status TEXT NOT NULL DEFAULT 'pending'`, `fulfillment_status TEXT NOT NULL DEFAULT 'pending'`, `is_gift BOOLEAN NOT NULL DEFAULT false`, `send_to_recipient BOOLEAN NOT NULL DEFAULT false`, `hide_price_on_invoice BOOLEAN NOT NULL DEFAULT true`, `is_addressless_gift BOOLEAN NOT NULL DEFAULT false`, `scheduled_delivery_date DATE`, `delivery_slot TEXT`, `subtotal_amount NUMERIC(10,2) NOT NULL`, `discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0`, `shipping_amount NUMERIC(10,2) NOT NULL DEFAULT 0`, `tax_amount NUMERIC(10,2) NOT NULL DEFAULT 0`, `total_amount NUMERIC(10,2) NOT NULL`, `coupon_id UUID`, `loyalty_points_used INTEGER NOT NULL DEFAULT 0`, `shipping_address_snapshot JSONB`, `recipient_contact JSONB`, `notes TEXT`, `created_at TIMESTAMPTZ DEFAULT now()`, `updated_at TIMESTAMPTZ DEFAULT now()`.
- `order_items`: `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE`, `product_id UUID REFERENCES products(id) ON DELETE SET NULL`, `variant_id UUID REFERENCES product_variants(id) ON DELETE SET NULL`, `quantity INTEGER NOT NULL CHECK (quantity > 0)`, `product_title_snapshot TEXT NOT NULL`, `variant_snapshot JSONB NOT NULL`, `unit_price_snapshot NUMERIC(10,2) NOT NULL`, `tax_amount NUMERIC(10,2) NOT NULL DEFAULT 0`, `personalization_snapshot JSONB`, `hamper_config JSONB`, `created_at TIMESTAMPTZ DEFAULT now()`.
- `reviews`: `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE`, `user_id UUID REFERENCES profiles(id) ON DELETE SET NULL`, `order_item_id UUID REFERENCES order_items(id) ON DELETE SET NULL`, `rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5)`, `title TEXT`, `body TEXT`, `is_verified_purchase BOOLEAN NOT NULL DEFAULT false`, `moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending','approved','rejected'))`, `recipient_tag TEXT`, `occasion_tag TEXT`, `media_urls TEXT[] DEFAULT '{}'`, `created_at TIMESTAMPTZ DEFAULT now()`.
- `settings`: `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `key TEXT UNIQUE NOT NULL`, `value JSONB NOT NULL`, `is_public BOOLEAN NOT NULL DEFAULT false`, `updated_at TIMESTAMPTZ DEFAULT now()`.
- Giftology Play tables: `play_videos` (id, title, video_url, thumbnail_url, linked_product_id REFERENCES products(id), likes_count, shares_count, is_active, created_at), `play_likes` (video_id, user_id, PRIMARY KEY), `play_comments` (id, video_id, user_id, body, moderation_status, created_at), `play_shares` (id, video_id, user_id, created_at).

### Migration 0002_gifting_discovery_checkout_and_fulfilment.sql

- **Discovery & Curation:** `gift_tags` (`group_type IN 'occasion','recipient','relationship','personality','interest','urgency'`), `product_gift_tags` (`relevance_weight SMALLINT DEFAULT 5`), `collections` (`collection_type IN 'curated','seasonal','limited','budget','premium','last_minute'`), `collection_products`, `hamper_templates`.
- **Personalization, QR Digital Unwrap & Addressless Claims:** `gift_addons` (`'wrap','greeting_card','qr_video_card','ribbon'`), `gift_personalizations` (`proof_status IN 'pending','approved','needs_revision'`), `gift_unwrap_cards` (unique token, media_type, media_storage_path, thank_you_reply, scan_count), `gift_claims` (unique claim_token, claimed_address, preferred_delivery_date, status).
- **Cart, Wishlist & Gifting Calendar:** `carts` (user_id, guest_token UNIQUE, coupon_code, abandoned_reminder_sent_at), `cart_items` (hamper_config JSONB), `wishlists`, `gift_reminders`, `delivery_addresses`.
- **Inventory Ledger, Payments, Shipping & Governance:** `inventory_transactions`, `stock_reservations` (used only when `product_variants.track_inventory = true`), `payments`, `payment_webhook_events` (`UNIQUE(provider_event_id)`), `refunds`, `shipments` (with awb_code, courier_name, status, ndr_status, raw_events JSONB), `logistics_webhook_logs` (`UNIQUE(awb_code, status)`), `order_status_history`, `return_requests`, `coupons`, `coupon_redemptions`, `loyalty_transactions`, `notifications`, `admin_activity_logs`.

### Migration 0003_ai_studio_agent_telegram_support_schema.sql

- **AI Product Studio & FinOps (Phase 5B):** `product_intake_jobs`, `product_intake_items` (GIN index on `source_hashes TEXT[]`), `ai_usage_ledger`.
- **Admin AI Agent Bar (Phase 5C):** `admin_automations`, `admin_automation_runs`, `admin_automation_snapshots`.
- **Unified Telegram Command Center (Phase 5D):** `telegram_authorized_users`, `telegram_media_buffer`, `telegram_callback_nonces`, `telegram_agent_sessions`, `worker_heartbeats`.
- **AI Support Concierge & Owner Escalation Relay (Phase 5E):** `support_conversations` (`ticket_code UNIQUE`, status, customer_id, guest_token, customer_name, customer_phone, customer_email, context_product_id, context_order_id, telegram_message_id, ai_summary, last_customer_msg_at, last_owner_reply_at), `support_messages` (conversation_id, `sender_type CHECK IN ('customer','ai','owner_instruction','owner_direct','internal_note','system')`, content, raw_owner_instruction, metadata JSONB), `support_knowledge_base`.

## Step 3: Security, RLS & Storage Buckets (`0004_rls_security_and_storage_buckets.sql`)

- Enable ROW LEVEL SECURITY on EVERY table with default-deny policies.
- Create SECURITY DEFINER helpers `is_admin()` and `has_staff_role(required_role TEXT)` checking `profiles.role` in (`'super_admin','operations','catalog_manager','support'`).
- Add a BEFORE UPDATE trigger on profiles blocking non-admin updates to `role` or `loyalty_points_balance`.
- Restrict anon reads strictly to active catalog/variants/media/collections/tags/addons, approved reviews, active play_videos, public support_knowledge_base, and settings where `is_public = true`.
- **Support Privacy RLS:** Customers (authenticated or matching x-guest-token header) may read `support_messages` ONLY where `sender_type IN ('customer','ai','owner_direct','system')`, strictly excluding `owner_instruction` and `internal_note` rows and never exposing `raw_owner_instruction`.
- Provision Storage buckets & RLS policies:
  - **Private buckets:** `personalization-uploads` (5 MB; JPEG/PNG/WebP), `unwrap-media` (25 MB; MP4/WebM/MP3/M4A), `intake-raw` (50 MB; admin only).
  - **Public read / admin write buckets:** `catalog-media`, `play-videos`, `review-media`.

## Step 4: Search Extensions, Triggers, Dev Seed & Types (`0005_search_extensions_and_triggers.sql`)

- Enable `pg_trgm` extension.
- Create weighted `search_vector` trigger + GIN index on `products` (indexing title, short_description, seo_title, seo_description) + pg_trgm GIN index on `products.title`.
- Create reusable `set_updated_at()` trigger across mutable tables.
- Create `supabase/seed.sql` with realistic local development sample records (categories, gift_tags, 6–8 sample gifts with `is_available = true` and `track_inventory = false`, gift_addons, 1 hamper_template, public settings, sample FAQs — strictly DB seed data, never hardcoded in React).
- Write `supabase/tests/rls_boundary_test.sql` verifying anon, Customer A, Customer B, and Admin boundaries (including profile self-escalation denial and hidden support owner_instruction rows).
- Apply migrations to the fresh dev Supabase project (if MCP is connected to the fresh project) and generate `src/types/database.types.ts` + typed `src/services/supabaseClient.ts`.
- Verify `npx tsc --noEmit` and `npm run build` pass with zero errors.

## Phase 1 Definition of Done (Gate)

- Clean greenfield `giftology-2.0/` repo initialized with Vite + React + TypeScript + local Tailwind CSS and zero legacy files.
- All 5 ordered UUID SQL migrations apply cleanly on a fresh Supabase database with zero errors.
- Automated RLS boundary tests verify anon, Customer A, Customer B, and Admin isolation (including support owner_instruction privacy and profile role protection).
- `src/types/database.types.ts` generated, `src/services/supabaseClient.ts` typed, and both `npx tsc --noEmit` and `npm run build` pass cleanly.
