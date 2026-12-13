# GIFTOLOGY 2.0 — MASTER EXECUTION CONTEXT (100% FROM SCRATCH / GREENFIELD)

**PIN IN EVERY AI SESSION**

- **Brand Identity:** Giftology — Make Every Moment Gift-Worthy
- **Build Mode:** 100% Greenfield Scratch Build (Brand-new GitHub repository, brand-new frontend codebase, brand-new UUID-based Supabase PostgreSQL database. Do NOT clone, copy, or preserve any legacy code or legacy database schemas.)
- **Active Target:** Commercial, editorial, mobile-first Indian D2C gifting platform
- **Execution Protocol:** Strict linear progression (Phase 01 -> Phase 02 -> Phase 03 -> Phase 04 -> Phase 05A -> Phase 05B -> Phase 05C -> Phase 05D -> Phase 05E -> Phase 06). Complete every Definition of Done checkbox and obtain explicit owner sign-off before advancing to the next phase.

## Core Mandate

Build Giftology 2.0 from the ground up as a commercial, editorial, mobile-first Indian D2C gifting platform backed by a clean, modern Supabase PostgreSQL architecture.

- **Clean Greenfield Database Architecture:** Every entity uses consistent UUID primary and foreign keys, `NUMERIC(10,2)` INR monetary columns, strict relational constraints, default-deny Row Level Security (RLS), and version-controlled SQL migrations in `supabase/migrations/`.
- **Editorial Storefront & Independent Operations Suite:** Build a distinctive gifting brand experience (Warm Alabaster, Deep Charcoal, Burnished Terracotta, Deep Pine) paired with a code-split Admin Operations Control Center, AI Product Studio, dynamic Admin AI Agent Bar, Unified Telegram Command Center, and AI Customer Support Concierge.

## Swarm Execution Policy (Multi-Agent vs. Single-Agent)

- **Phase 1 (Greenfield Setup & Fresh DB Schema):** SINGLE AGENT ONLY (NO SWARM). Configs, sequential SQL migrations, foreign keys, and RLS policies must be written by one agent to prevent schema and dependency conflicts.
- **Phase 2 (Design System, Shell & Search):** SWARM RECOMMENDED (3 parallel agents: Design System & iOS Primitives | Navigation & Pincode Shell | PostgreSQL Intent Search).
- **Phase 3 (Homepage, Gift Finder, PDP & Hampers):** SWARM RECOMMENDED (4 parallel agents: Homepage | Gift Finder RPC & UI | PDP & Personalization Studio | Custom Hamper Builder).
- **Phase 4 (Cart, Checkout, Payments, Unwrap & Claims):** SWARM RECOMMENDED (3 parallel agents: Cart & Checkout UI | Transactional RPC & Razorpay Edge Functions | QR Unwrap, Addressless Claims & Account/Play Hub).
- **Phase 5A–5E (Admin Suite, AI Studio, Agent Bar, Telegram, Support):** SWARM RECOMMENDED per phase across cleanly separated UI routes and Edge Functions.
- **Phase 6 (Logistics, SEO, PWA & Launch):** SWARM RECOMMENDED (Logistics/WhatsApp | SEO/CWV/PWA | Security & QA Checklist).

## Technology Foundation

- **Frontend:** Vite + React 18 + TypeScript (strict mode) + Tailwind CSS (local PostCSS build — NO CDN Tailwind) + React Router + TanStack Query (server state) + Zustand (ephemeral UI & builder draft state only) + Lucide Icons + Zod.
- **Backend & Persistence:** Supabase (PostgreSQL, Auth, Realtime, Storage, Edge Functions, pg_cron).
- **Payment Rails:** Razorpay (strictly server-side order creation, HMAC-SHA256 verification, and independent Razorpay Payment Lookup API check).
- **Logistics, Messaging & Control:** Shiprocket webhooks + WhatsApp Business API / Email + Unified Telegram Admin Bot.

## Commercial Gifting Differentiators

- **1. PDP-First Gifting Clarity & Live Cutoffs:** Gift-box presentation slides, wrapping previews, upfront free-shipping thresholds, and live dispatch cutoff timers (*"Order within 1h 42m for Tomorrow Delivery"*) directly on the product page.
- **2. Always-Available Stock Policy:** Made-to-order / continuous availability by default—zero artificial scarcity warnings or stock-count checkout blocks.
- **3. Guest-First Collapsible Gifting Checkout:** Zero forced pre-checkout signup wall (1-tap account creation on confirmation), dynamic recipient-labeled fields, and gift controls in both cart and checkout.
- **4. QR Video & Voice Digital Unwrap Cards:** Post-purchase recording studio linked to a printable dynamic QR code on the greeting card, opening a zero-login animated unwrap screen (`/unwrap/:token`) with 1-tap "Send Thank-You Note".
- **5. Addressless "Send via WhatsApp Link" Gifting:** Buyers pay now when they don't know the recipient's address and share a private claim link (`/claim/:token`) where the recipient enters their own address and delivery date with prices hidden.
- **6. Zero-Dead-End Intent Search:** Natural gifting queries ("birthday gift under 500"), `pg_trgm` typo tolerance, grouped Intent/Collection/Product suggestions, and fallback routing into the Gift Finder.
- **7. AI Operations + Full Telegram Control + Support Intermediary:** Native AI Product Studio, dynamic Admin AI Agent Bar (clarification interview + dry-run preview + 1-click rollback), Unified Telegram Bot controlling product auto-listing, AI automations, and live customer support escalations.

## Always-Available Stock Policy (Applies Across All Phases)

Giftology operates primarily on a made-to-order / continuous-supply model:

- **Schema Design:** `product_variants` includes `is_available BOOLEAN NOT NULL DEFAULT true` and `track_inventory BOOLEAN NOT NULL DEFAULT false` (alongside `stock_quantity INTEGER DEFAULT 0` for optional capped limited-edition drops).
- **Storefront Behavior:** When `track_inventory = false` and `is_available = true`, ALWAYS display affirmative availability (e.g., *"Available · Ready to Craft & Ship"*). Never display fake scarcity ("Only 3 left") or block Add to Bag.
- **Checkout Engine:** Reject ONLY when `products.status != 'active'` or `product_variants.is_available = false`. When `track_inventory = false`, bypass stock quantity locks and `stock_reservations`. Enforce hard stock holds ONLY when an admin explicitly enables `track_inventory = true` on a capped drop.
- **AI Auto-Lister:** Never prompt for or block on missing `stock_quantity`; all auto-listed variants default to `is_available = true`, `track_inventory = false`.
- **Admin Overrides:** 1-click Available / Paused switch per product/variant in Admin, AI Agent Bar, and Telegram.

## Canonical Staff RBAC Roles (Used Consistently Across All Phases)

- `profiles.role CHECK IN ('customer', 'super_admin', 'operations', 'catalog_manager', 'support')`
- Helper functions: `is_admin()` (true for any staff role) and `has_staff_role(required_role TEXT)` (true for `super_admin` or matching role).

## Non-Negotiable Engineering Guardrails

- **1. Zero Client-Side Financial Trust:** Authoritative pricing, coupons, loyalty math, and Razorpay verification execute strictly server-side.
- **2. Constrained AI Operations:** Admin AI Agent and Telegram commands may only invoke an allowlisted, RBAC-checked Tool Registry—zero arbitrary LLM SQL.
- **3. No Fake Functionality:** Zero dead buttons, zero hardcoded production products in React components, zero mock checkouts. Flag missing external API keys cleanly.
- **4. Secret Hygiene:** Zero private credentials in `VITE_*` variables or `vite.config.ts`. All secrets live exclusively in Supabase Edge Function secrets.
- **5. Mobile & iOS Safari First:** Build for 375px–430px screens first using `100dvh`, `env(safe-area-inset-*)`, 16px+ form inputs (no iOS focus zoom), and 44x44px minimum touch targets.
- **6. Clean Version-Controlled Migrations:** Every schema change lives in `supabase/migrations/` and is tested locally/on staging before production.

## Master Environment Variables & Secrets Reference

### Frontend Public Environment (`.env` — `VITE_*` ONLY):

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_RAZORPAY_KEY_ID`
- `VITE_SITE_URL`
- `VITE_SENTRY_DSN` *(Optional)*

### Supabase Edge Function Secrets (Server-Side Only — NEVER Exposed to Client)

| Domain | Key Identifier |
| --- | --- |
| **Database & Auth** | `SUPABASE_SERVICE_ROLE_KEY` |
| **Payments** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` |
| **Fulfillment** | `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_WEBHOOK_SECRET` |
| **Messaging** | `WHATSAPP_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` |
| **Telegram Command Center** | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` |
| **AI Subsystems** | `AI_LLM_API_KEY`, `AI_IMAGE_STUDIO_API_KEY` *(Optional)* |
