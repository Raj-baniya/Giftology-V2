-- =============================================================================
-- Giftology 2.0 — 0003: AI Product Studio, Admin AI Agent Bar,
--                       Unified Telegram Command & AI Support Concierge
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. AI Product Studio & FinOps (Phase 5B)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_intake_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  source_channel TEXT NOT NULL DEFAULT 'web_admin' CHECK (source_channel IN ('web_admin', 'telegram')),
  processing_mode TEXT NOT NULL DEFAULT 'free_local'
    CHECK (processing_mode IN ('free_local', 'ai_editorial', 'keep_original')),
  backdrop_preset TEXT NOT NULL DEFAULT 'warm_alabaster',
  video_duration_sec INTEGER NOT NULL DEFAULT 0 CHECK (video_duration_sec IN (0, 5, 8, 10, 15)),
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'queued_for_worker', 'processing', 'ready_for_review', 'completed', 'failed')),
  total_items INTEGER NOT NULL DEFAULT 0,
  processed_items INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_intake_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES public.product_intake_jobs(id) ON DELETE CASCADE,
  source_hashes TEXT[] NOT NULL DEFAULT '{}',
  raw_storage_paths TEXT[] NOT NULL DEFAULT '{}',
  studio_image_urls TEXT[] NOT NULL DEFAULT '{}',
  showcase_video_url TEXT,
  title TEXT,
  slug TEXT,
  short_description TEXT,
  long_description TEXT,
  bullet_points JSONB NOT NULL DEFAULT '[]'::jsonb,
  base_price NUMERIC(10,2) CHECK (base_price IS NULL OR base_price >= 0),
  compare_at_price NUMERIC(10,2) CHECK (compare_at_price IS NULL OR compare_at_price >= 0),
  sku TEXT,
  weight_grams INTEGER DEFAULT 250,
  category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  subcategory_id UUID REFERENCES public.subcategories(id) ON DELETE SET NULL,
  suggested_tag_slugs JSONB NOT NULL DEFAULT '[]'::jsonb,
  suggested_collection_slugs TEXT[] NOT NULL DEFAULT '{}',
  is_personalizable BOOLEAN NOT NULL DEFAULT false,
  personalization_schema JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_hamper_eligible BOOLEAN NOT NULL DEFAULT false,
  dimensions_care JSONB NOT NULL DEFAULT '{}'::jsonb,
  variants JSONB NOT NULL DEFAULT '[]'::jsonb,
  seo_title TEXT,
  seo_description TEXT,
  review_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending', 'needs_input', 'ready', 'draft_saved', 'published', 'skipped', 'archived')),
  committed_product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  audit_receipt JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_usage_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  feature_domain TEXT NOT NULL
    CHECK (feature_domain IN ('product_studio', 'vision_scanner', 'admin_agent', 'support_concierge', 'support_polish')),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  model_id TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  estimated_usd NUMERIC(10,6) NOT NULL DEFAULT 0 CHECK (estimated_usd >= 0),
  latency_ms INTEGER,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. Admin AI Agent Bar & Dynamic Automations (Phase 5C)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_automations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('manual', 'schedule', 'event')),
  schedule_cron TEXT,
  event_name TEXT,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  recipe JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'paused' CHECK (status IN ('active', 'paused', 'archived')),
  last_run_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.admin_automation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_id UUID REFERENCES public.admin_automations(id) ON DELETE CASCADE,
  triggered_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  trigger_source TEXT NOT NULL DEFAULT 'manual' CHECK (trigger_source IN ('manual', 'schedule', 'event', 'telegram')),
  status TEXT NOT NULL DEFAULT 'running'
    CHECK (status IN ('dry_run', 'awaiting_approval', 'approved', 'rejected', 'running', 'completed', 'failed', 'rolled_back')),
  matched_count INTEGER NOT NULL DEFAULT 0,
  affected_count INTEGER NOT NULL DEFAULT 0,
  dry_run_summary JSONB,
  result_metrics JSONB,
  error_message TEXT,
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.admin_automation_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.admin_automation_runs(id) ON DELETE CASCADE,
  target_table TEXT NOT NULL,
  target_id UUID NOT NULL,
  before_state JSONB NOT NULL,
  after_state JSONB NOT NULL,
  restored_at TIMESTAMPTZ,
  restored_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 3. Unified Telegram Command Center (Phase 5D)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.telegram_authorized_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_user_id BIGINT NOT NULL UNIQUE,
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  telegram_username TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  authorized_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.telegram_media_buffer (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  media_group_id TEXT NOT NULL,
  telegram_user_id BIGINT NOT NULL,
  chat_id BIGINT NOT NULL,
  file_id TEXT NOT NULL,
  caption TEXT,
  intake_batch_id UUID,
  processed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.telegram_callback_nonces (
  nonce UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_user_id BIGINT NOT NULL,
  action_type VARCHAR(64) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_consumed BOOLEAN NOT NULL DEFAULT false,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '15 minutes'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.telegram_agent_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_user_id BIGINT NOT NULL,
  chat_id BIGINT NOT NULL,
  state VARCHAR(32) NOT NULL DEFAULT 'interviewing'
    CHECK (state IN ('interviewing', 'dry_run_ready', 'completed', 'cancelled')),
  raw_prompt TEXT NOT NULL,
  questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  current_q_index INTEGER NOT NULL DEFAULT 0,
  compiled_automation_id UUID REFERENCES public.admin_automations(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '2 hours'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.worker_heartbeats (
  worker_id TEXT PRIMARY KEY,
  worker_type TEXT NOT NULL DEFAULT 'media_studio',
  status TEXT NOT NULL DEFAULT 'online',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 4. AI Support Concierge & Owner Escalation Relay (Phase 5E)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.support_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_code VARCHAR(16) NOT NULL UNIQUE,
  status VARCHAR(32) NOT NULL DEFAULT 'ai_handling'
    CHECK (status IN ('ai_handling', 'awaiting_owner', 'owner_replied', 'resolved')),
  customer_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  guest_token VARCHAR(64) NOT NULL,
  customer_name VARCHAR(128),
  customer_phone VARCHAR(32),
  customer_email VARCHAR(160),
  context_product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  context_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  telegram_message_id BIGINT,
  ai_summary TEXT,
  last_customer_msg_at TIMESTAMPTZ,
  last_owner_reply_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.support_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.support_conversations(id) ON DELETE CASCADE,
  sender_type VARCHAR(24) NOT NULL
    CHECK (sender_type IN ('customer', 'ai', 'owner_instruction', 'owner_direct', 'internal_note', 'system')),
  content TEXT NOT NULL,
  raw_owner_instruction TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (sender_type IN ('owner_instruction', 'internal_note') OR raw_owner_instruction IS NULL)
);

CREATE TABLE IF NOT EXISTS public.telegram_escalation_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.support_conversations(id) ON DELETE CASCADE,
  telegram_chat_id BIGINT NOT NULL,
  telegram_message_id BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (telegram_chat_id, telegram_message_id)
);

CREATE TABLE IF NOT EXISTS public.support_knowledge_base (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  content TEXT NOT NULL,
  embedding_vector DOUBLE PRECISION[],
  is_public BOOLEAN NOT NULL DEFAULT true,
  search_vector TSVECTOR,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 5. Indexes
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_intake_items_hashes_gin ON public.product_intake_items USING GIN (source_hashes);
CREATE INDEX IF NOT EXISTS idx_intake_items_job_status ON public.product_intake_items(job_id, review_status);
CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON public.ai_usage_ledger(created_at DESC, feature_domain);
CREATE INDEX IF NOT EXISTS idx_admin_automations_status ON public.admin_automations(status, trigger_type);
CREATE INDEX IF NOT EXISTS idx_admin_runs_automation ON public.admin_automation_runs(automation_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_snapshots_run ON public.admin_automation_snapshots(run_id);
CREATE INDEX IF NOT EXISTS idx_tg_media_group ON public.telegram_media_buffer(media_group_id) WHERE processed = false;
CREATE INDEX IF NOT EXISTS idx_tg_nonces_exp ON public.telegram_callback_nonces(expires_at) WHERE is_consumed = false;
CREATE INDEX IF NOT EXISTS idx_support_conv_customer ON public.support_conversations(customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_support_conv_guest ON public.support_conversations(guest_token);
CREATE INDEX IF NOT EXISTS idx_support_msg_conv_created ON public.support_messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_support_kb_search ON public.support_knowledge_base USING GIN (search_vector);
