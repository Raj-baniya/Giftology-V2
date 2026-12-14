// Generated from Giftology 2.0 PostgreSQL migrations (0001-0005).
// Re-generate with `supabase gen types typescript` once linked to live Supabase project.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      admin_activity_logs: {
        Row: {
          id: string;
          actor_id: string | null;
          actor_role: string | null;
          action: string;
          target_table: string;
          target_id: string | null;
          before_state: Json | null;
          after_state: Json | null;
          ip_address: string | null;
          user_agent: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          actor_id?: string | null;
          actor_role?: string | null;
          action: string;
          target_table: string;
          target_id?: string | null;
          before_state?: Json | null;
          after_state?: Json | null;
          ip_address?: string | null;
          user_agent?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          actor_id?: string | null;
          actor_role?: string | null;
          action?: string;
          target_table?: string;
          target_id?: string | null;
          before_state?: Json | null;
          after_state?: Json | null;
          ip_address?: string | null;
          user_agent?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      admin_automation_event_queue: {
        Row: {
          id: string;
          event_name: string;
          entity_table: string;
          entity_id: string;
          payload: Json;
          status: string;
          attempts: number;
          last_error: string | null;
          processed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_name: string;
          entity_table: string;
          entity_id: string;
          payload?: Json;
          status?: string;
          attempts?: number;
          last_error?: string | null;
          processed_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          event_name?: string;
          entity_table?: string;
          entity_id?: string;
          payload?: Json;
          status?: string;
          attempts?: number;
          last_error?: string | null;
          processed_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      admin_automation_runs: {
        Row: {
          id: string;
          automation_id: string | null;
          triggered_by: string | null;
          trigger_source: string;
          status: string;
          matched_count: number;
          affected_count: number;
          dry_run_summary: Json | null;
          result_metrics: Json | null;
          step_logs: Json;
          error_message: string | null;
          approved_by: string | null;
          started_at: string;
          completed_at: string | null;
        };
        Insert: {
          id?: string;
          automation_id?: string | null;
          triggered_by?: string | null;
          trigger_source?: string;
          status?: string;
          matched_count?: number;
          affected_count?: number;
          dry_run_summary?: Json | null;
          result_metrics?: Json | null;
          step_logs?: Json;
          error_message?: string | null;
          approved_by?: string | null;
          started_at?: string;
          completed_at?: string | null;
        };
        Update: {
          id?: string;
          automation_id?: string | null;
          triggered_by?: string | null;
          trigger_source?: string;
          status?: string;
          matched_count?: number;
          affected_count?: number;
          dry_run_summary?: Json | null;
          result_metrics?: Json | null;
          step_logs?: Json;
          error_message?: string | null;
          approved_by?: string | null;
          started_at?: string;
          completed_at?: string | null;
        };
        Relationships: [];
      };
      admin_automation_snapshots: {
        Row: {
          id: string;
          run_id: string;
          target_table: string;
          target_id: string;
          before_state: Json;
          after_state: Json;
          restored_at: string | null;
          restored_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          run_id: string;
          target_table: string;
          target_id: string;
          before_state: Json;
          after_state: Json;
          restored_at?: string | null;
          restored_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          run_id?: string;
          target_table?: string;
          target_id?: string;
          before_state?: Json;
          after_state?: Json;
          restored_at?: string | null;
          restored_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      admin_automations: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          created_by: string | null;
          trigger_type: string;
          schedule_cron: string | null;
          event_name: string | null;
          timezone: string;
          recipe: Json;
          status: string;
          approval_mode: string;
          next_run_at: string | null;
          last_run_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          description?: string | null;
          created_by?: string | null;
          trigger_type: string;
          schedule_cron?: string | null;
          event_name?: string | null;
          timezone?: string;
          recipe: Json;
          status?: string;
          approval_mode?: string;
          next_run_at?: string | null;
          last_run_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          description?: string | null;
          created_by?: string | null;
          trigger_type?: string;
          schedule_cron?: string | null;
          event_name?: string | null;
          timezone?: string;
          recipe?: Json;
          status?: string;
          approval_mode?: string;
          next_run_at?: string | null;
          last_run_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      ai_usage_ledger: {
        Row: {
          id: string;
          feature_domain: string;
          actor_id: string | null;
          model_id: string;
          input_tokens: number;
          output_tokens: number;
          estimated_usd: number;
          latency_ms: number | null;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          feature_domain: string;
          actor_id?: string | null;
          model_id: string;
          input_tokens?: number;
          output_tokens?: number;
          estimated_usd?: number;
          latency_ms?: number | null;
          metadata?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          feature_domain?: string;
          actor_id?: string | null;
          model_id?: string;
          input_tokens?: number;
          output_tokens?: number;
          estimated_usd?: number;
          latency_ms?: number | null;
          metadata?: Json;
          created_at?: string;
        };
        Relationships: [];
      };
      cart_items: {
        Row: {
          id: string;
          cart_id: string;
          product_id: string | null;
          variant_id: string | null;
          quantity: number;
          hamper_config: Json | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          cart_id: string;
          product_id?: string | null;
          variant_id?: string | null;
          quantity?: number;
          hamper_config?: Json | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          cart_id?: string;
          product_id?: string | null;
          variant_id?: string | null;
          quantity?: number;
          hamper_config?: Json | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      carts: {
        Row: {
          id: string;
          user_id: string | null;
          guest_token: string | null;
          status: string;
          coupon_code: string | null;
          abandoned_reminder_sent_at: string | null;
          contact_name: string | null;
          contact_phone: string | null;
          last_enquired_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string | null;
          guest_token?: string | null;
          status?: string;
          coupon_code?: string | null;
          abandoned_reminder_sent_at?: string | null;
          contact_name?: string | null;
          contact_phone?: string | null;
          last_enquired_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string | null;
          guest_token?: string | null;
          status?: string;
          coupon_code?: string | null;
          abandoned_reminder_sent_at?: string | null;
          contact_name?: string | null;
          contact_phone?: string | null;
          last_enquired_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      categories: {
        Row: {
          id: string;
          name: string;
          slug: string;
          description: string | null;
          image_url: string | null;
          sort_order: number;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          description?: string | null;
          image_url?: string | null;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          slug?: string;
          description?: string | null;
          image_url?: string | null;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      collection_products: {
        Row: {
          collection_id: string;
          product_id: string;
          sort_order: number;
        };
        Insert: {
          collection_id: string;
          product_id: string;
          sort_order?: number;
        };
        Update: {
          collection_id?: string;
          product_id?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      collections: {
        Row: {
          id: string;
          slug: string;
          title: string;
          subtitle: string | null;
          editorial_copy: string | null;
          banner_url: string | null;
          collection_type: string;
          starts_at: string | null;
          ends_at: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          title: string;
          subtitle?: string | null;
          editorial_copy?: string | null;
          banner_url?: string | null;
          collection_type?: string;
          starts_at?: string | null;
          ends_at?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          title?: string;
          subtitle?: string | null;
          editorial_copy?: string | null;
          banner_url?: string | null;
          collection_type?: string;
          starts_at?: string | null;
          ends_at?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      coupon_redemptions: {
        Row: {
          id: string;
          coupon_id: string;
          order_id: string;
          user_id: string | null;
          discount_applied: number;
          redeemed_at: string;
        };
        Insert: {
          id?: string;
          coupon_id: string;
          order_id: string;
          user_id?: string | null;
          discount_applied: number;
          redeemed_at?: string;
        };
        Update: {
          id?: string;
          coupon_id?: string;
          order_id?: string;
          user_id?: string | null;
          discount_applied?: number;
          redeemed_at?: string;
        };
        Relationships: [];
      };
      coupons: {
        Row: {
          id: string;
          code: string;
          discount_type: string;
          discount_value: number;
          min_order_amount: number;
          max_discount_amount: number | null;
          usage_limit: number | null;
          usage_count: number;
          per_user_limit: number | null;
          starts_at: string | null;
          expires_at: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          discount_type?: string;
          discount_value: number;
          min_order_amount?: number;
          max_discount_amount?: number | null;
          usage_limit?: number | null;
          usage_count?: number;
          per_user_limit?: number | null;
          starts_at?: string | null;
          expires_at?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          code?: string;
          discount_type?: string;
          discount_value?: number;
          min_order_amount?: number;
          max_discount_amount?: number | null;
          usage_limit?: number | null;
          usage_count?: number;
          per_user_limit?: number | null;
          starts_at?: string | null;
          expires_at?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      delivery_addresses: {
        Row: {
          id: string;
          user_id: string;
          label: string;
          recipient_name: string;
          recipient_phone: string;
          street_line_1: string;
          street_line_2: string | null;
          landmark: string | null;
          city: string;
          state: string;
          pincode: string;
          country: string;
          is_default: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          label?: string;
          recipient_name: string;
          recipient_phone: string;
          street_line_1: string;
          street_line_2?: string | null;
          landmark?: string | null;
          city: string;
          state: string;
          pincode: string;
          country?: string;
          is_default?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          label?: string;
          recipient_name?: string;
          recipient_phone?: string;
          street_line_1?: string;
          street_line_2?: string | null;
          landmark?: string | null;
          city?: string;
          state?: string;
          pincode?: string;
          country?: string;
          is_default?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      gift_addons: {
        Row: {
          id: string;
          type: string;
          title: string;
          description: string | null;
          preview_url: string | null;
          price: number;
          configuration_schema: Json;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          type: string;
          title: string;
          description?: string | null;
          preview_url?: string | null;
          price?: number;
          configuration_schema?: Json;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          type?: string;
          title?: string;
          description?: string | null;
          preview_url?: string | null;
          price?: number;
          configuration_schema?: Json;
          is_active?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      gift_claims: {
        Row: {
          id: string;
          order_id: string;
          claim_token: string;
          recipient_name: string | null;
          recipient_phone: string | null;
          expires_at: string;
          claimed_at: string | null;
          claimed_address: Json | null;
          preferred_delivery_date: string | null;
          status: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          claim_token: string;
          recipient_name?: string | null;
          recipient_phone?: string | null;
          expires_at: string;
          claimed_at?: string | null;
          claimed_address?: Json | null;
          preferred_delivery_date?: string | null;
          status?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          claim_token?: string;
          recipient_name?: string | null;
          recipient_phone?: string | null;
          expires_at?: string;
          claimed_at?: string | null;
          claimed_address?: Json | null;
          preferred_delivery_date?: string | null;
          status?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      gift_personalizations: {
        Row: {
          id: string;
          cart_item_id: string | null;
          order_item_id: string | null;
          recipient_name: string | null;
          sender_name: string | null;
          gift_message: string | null;
          photo_storage_path: string | null;
          addon_ids: string;
          custom_fields: Json;
          proof_status: string;
          revision_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          cart_item_id?: string | null;
          order_item_id?: string | null;
          recipient_name?: string | null;
          sender_name?: string | null;
          gift_message?: string | null;
          photo_storage_path?: string | null;
          addon_ids?: string;
          custom_fields?: Json;
          proof_status?: string;
          revision_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          cart_item_id?: string | null;
          order_item_id?: string | null;
          recipient_name?: string | null;
          sender_name?: string | null;
          gift_message?: string | null;
          photo_storage_path?: string | null;
          addon_ids?: string;
          custom_fields?: Json;
          proof_status?: string;
          revision_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      gift_reminders: {
        Row: {
          id: string;
          user_id: string;
          recipient_name: string;
          relationship: string | null;
          occasion: string;
          event_date: string;
          budget_tier: string | null;
          notify_days_before: number;
          last_notified_year: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          recipient_name: string;
          relationship?: string | null;
          occasion: string;
          event_date: string;
          budget_tier?: string | null;
          notify_days_before?: number;
          last_notified_year?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          recipient_name?: string;
          relationship?: string | null;
          occasion?: string;
          event_date?: string;
          budget_tier?: string | null;
          notify_days_before?: number;
          last_notified_year?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      gift_tags: {
        Row: {
          id: string;
          slug: string;
          label: string;
          group_type: string;
          icon: string | null;
          sort_order: number;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          label: string;
          group_type: string;
          icon?: string | null;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          label?: string;
          group_type?: string;
          icon?: string | null;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      gift_unwrap_cards: {
        Row: {
          id: string;
          order_id: string;
          token: string;
          media_type: string;
          media_storage_path: string | null;
          theme: string;
          message_text: string | null;
          sender_name: string | null;
          recipient_name: string | null;
          thank_you_reply: string | null;
          scan_count: number;
          first_scanned_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          token: string;
          media_type?: string;
          media_storage_path?: string | null;
          theme?: string;
          message_text?: string | null;
          sender_name?: string | null;
          recipient_name?: string | null;
          thank_you_reply?: string | null;
          scan_count?: number;
          first_scanned_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          token?: string;
          media_type?: string;
          media_storage_path?: string | null;
          theme?: string;
          message_text?: string | null;
          sender_name?: string | null;
          recipient_name?: string | null;
          thank_you_reply?: string | null;
          scan_count?: number;
          first_scanned_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      hamper_templates: {
        Row: {
          id: string;
          slug: string;
          title: string;
          description: string | null;
          box_image_url: string;
          base_price: number;
          min_items: number;
          max_items: number;
          bundle_discount_pct: number;
          dimensions_spec: Json;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          title: string;
          description?: string | null;
          box_image_url: string;
          base_price?: number;
          min_items?: number;
          max_items?: number;
          bundle_discount_pct?: number;
          dimensions_spec?: Json;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          title?: string;
          description?: string | null;
          box_image_url?: string;
          base_price?: number;
          min_items?: number;
          max_items?: number;
          bundle_discount_pct?: number;
          dimensions_spec?: Json;
          is_active?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      inventory_transactions: {
        Row: {
          id: string;
          variant_id: string;
          delta: number;
          reason: string;
          reference_id: string | null;
          actor_id: string | null;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          variant_id: string;
          delta: number;
          reason: string;
          reference_id?: string | null;
          actor_id?: string | null;
          notes?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          variant_id?: string;
          delta?: number;
          reason?: string;
          reference_id?: string | null;
          actor_id?: string | null;
          notes?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      logistics_webhook_logs: {
        Row: {
          id: string;
          shipment_id: string | null;
          awb_code: string;
          status: string;
          scanned_location: string | null;
          carrier_timestamp: string;
          raw_payload: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          shipment_id?: string | null;
          awb_code: string;
          status: string;
          scanned_location?: string | null;
          carrier_timestamp: string;
          raw_payload?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          shipment_id?: string | null;
          awb_code?: string;
          status?: string;
          scanned_location?: string | null;
          carrier_timestamp?: string;
          raw_payload?: Json;
          created_at?: string;
        };
        Relationships: [];
      };
      loyalty_transactions: {
        Row: {
          id: string;
          user_id: string;
          order_id: string | null;
          points_delta: number;
          transaction_type: string;
          description: string | null;
          actor_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          order_id?: string | null;
          points_delta: number;
          transaction_type: string;
          description?: string | null;
          actor_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          order_id?: string | null;
          points_delta?: number;
          transaction_type?: string;
          description?: string | null;
          actor_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          id: string;
          user_id: string;
          channel: string;
          title: string;
          body: string;
          link_url: string | null;
          is_read: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          channel?: string;
          title: string;
          body: string;
          link_url?: string | null;
          is_read?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          channel?: string;
          title?: string;
          body?: string;
          link_url?: string | null;
          is_read?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      order_items: {
        Row: {
          id: string;
          order_id: string;
          product_id: string | null;
          variant_id: string | null;
          quantity: number;
          product_title_snapshot: string;
          variant_snapshot: Json;
          unit_price_snapshot: number;
          tax_amount: number;
          personalization_snapshot: Json | null;
          hamper_config: Json | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          product_id?: string | null;
          variant_id?: string | null;
          quantity: number;
          product_title_snapshot: string;
          variant_snapshot?: Json;
          unit_price_snapshot: number;
          tax_amount?: number;
          personalization_snapshot?: Json | null;
          hamper_config?: Json | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          product_id?: string | null;
          variant_id?: string | null;
          quantity?: number;
          product_title_snapshot?: string;
          variant_snapshot?: Json;
          unit_price_snapshot?: number;
          tax_amount?: number;
          personalization_snapshot?: Json | null;
          hamper_config?: Json | null;
          created_at?: string;
        };
        Relationships: [];
      };
      order_status_history: {
        Row: {
          id: string;
          order_id: string;
          from_status: string | null;
          to_status: string;
          actor_id: string | null;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          from_status?: string | null;
          to_status: string;
          actor_id?: string | null;
          notes?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          from_status?: string | null;
          to_status?: string;
          actor_id?: string | null;
          notes?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      orders: {
        Row: {
          id: string;
          order_number: string;
          user_id: string | null;
          guest_token: string | null;
          guest_email: string | null;
          guest_phone: string | null;
          cart_id: string | null;
          status: string;
          payment_status: string;
          fulfillment_status: string;
          is_gift: boolean;
          send_to_recipient: boolean;
          hide_price_on_invoice: boolean;
          is_addressless_gift: boolean;
          scheduled_delivery_date: string | null;
          delivery_slot: string | null;
          subtotal_amount: number;
          discount_amount: number;
          shipping_amount: number;
          tax_amount: number;
          total_amount: number;
          coupon_id: string | null;
          loyalty_points_used: number;
          shipping_address_snapshot: Json | null;
          recipient_contact: Json | null;
          order_addons_snapshot: Json | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          order_number: string;
          user_id?: string | null;
          guest_token?: string | null;
          guest_email?: string | null;
          guest_phone?: string | null;
          cart_id?: string | null;
          status?: string;
          payment_status?: string;
          fulfillment_status?: string;
          is_gift?: boolean;
          send_to_recipient?: boolean;
          hide_price_on_invoice?: boolean;
          is_addressless_gift?: boolean;
          scheduled_delivery_date?: string | null;
          delivery_slot?: string | null;
          subtotal_amount?: number;
          discount_amount?: number;
          shipping_amount?: number;
          tax_amount?: number;
          total_amount?: number;
          coupon_id?: string | null;
          loyalty_points_used?: number;
          shipping_address_snapshot?: Json | null;
          recipient_contact?: Json | null;
          order_addons_snapshot?: Json | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          order_number?: string;
          user_id?: string | null;
          guest_token?: string | null;
          guest_email?: string | null;
          guest_phone?: string | null;
          cart_id?: string | null;
          status?: string;
          payment_status?: string;
          fulfillment_status?: string;
          is_gift?: boolean;
          send_to_recipient?: boolean;
          hide_price_on_invoice?: boolean;
          is_addressless_gift?: boolean;
          scheduled_delivery_date?: string | null;
          delivery_slot?: string | null;
          subtotal_amount?: number;
          discount_amount?: number;
          shipping_amount?: number;
          tax_amount?: number;
          total_amount?: number;
          coupon_id?: string | null;
          loyalty_points_used?: number;
          shipping_address_snapshot?: Json | null;
          recipient_contact?: Json | null;
          order_addons_snapshot?: Json | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      payment_webhook_events: {
        Row: {
          id: string;
          provider: string;
          provider_event_id: string;
          event_type: string;
          payload: Json;
          processed_at: string;
        };
        Insert: {
          id?: string;
          provider?: string;
          provider_event_id: string;
          event_type: string;
          payload: Json;
          processed_at?: string;
        };
        Update: {
          id?: string;
          provider?: string;
          provider_event_id?: string;
          event_type?: string;
          payload?: Json;
          processed_at?: string;
        };
        Relationships: [];
      };
      payments: {
        Row: {
          id: string;
          order_id: string;
          provider: string;
          provider_order_id: string | null;
          provider_payment_id: string | null;
          amount: number;
          currency: string;
          method: string | null;
          status: string;
          raw_payload: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          provider?: string;
          provider_order_id?: string | null;
          provider_payment_id?: string | null;
          amount: number;
          currency?: string;
          method?: string | null;
          status?: string;
          raw_payload?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          provider?: string;
          provider_order_id?: string | null;
          provider_payment_id?: string | null;
          amount?: number;
          currency?: string;
          method?: string | null;
          status?: string;
          raw_payload?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      play_comments: {
        Row: {
          id: string;
          video_id: string;
          user_id: string;
          body: string;
          moderation_status: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          video_id: string;
          user_id: string;
          body: string;
          moderation_status?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          video_id?: string;
          user_id?: string;
          body?: string;
          moderation_status?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      play_likes: {
        Row: {
          video_id: string;
          user_id: string;
          created_at: string;
        };
        Insert: {
          video_id: string;
          user_id: string;
          created_at?: string;
        };
        Update: {
          video_id?: string;
          user_id?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      play_shares: {
        Row: {
          id: string;
          video_id: string;
          user_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          video_id: string;
          user_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          video_id?: string;
          user_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      play_videos: {
        Row: {
          id: string;
          title: string;
          video_url: string;
          thumbnail_url: string | null;
          linked_product_id: string | null;
          likes_count: number;
          shares_count: number;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          video_url: string;
          thumbnail_url?: string | null;
          linked_product_id?: string | null;
          likes_count?: number;
          shares_count?: number;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          video_url?: string;
          thumbnail_url?: string | null;
          linked_product_id?: string | null;
          likes_count?: number;
          shares_count?: number;
          is_active?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      product_gift_tags: {
        Row: {
          product_id: string;
          tag_id: string;
          relevance_weight: number;
        };
        Insert: {
          product_id: string;
          tag_id: string;
          relevance_weight?: number;
        };
        Update: {
          product_id?: string;
          tag_id?: string;
          relevance_weight?: number;
        };
        Relationships: [];
      };
      product_intake_items: {
        Row: {
          id: string;
          job_id: string;
          source_hashes: string;
          raw_storage_paths: string;
          studio_image_urls: string;
          showcase_video_url: string | null;
          title: string | null;
          slug: string | null;
          short_description: string | null;
          long_description: string | null;
          bullet_points: Json;
          base_price: number | null;
          compare_at_price: number | null;
          sku: string | null;
          weight_grams: number | null;
          category_id: string | null;
          subcategory_id: string | null;
          suggested_tag_slugs: Json;
          suggested_collection_slugs: string;
          is_personalizable: boolean;
          personalization_schema: Json;
          is_hamper_eligible: boolean;
          dimensions_care: Json;
          variants: Json;
          seo_title: string | null;
          seo_description: string | null;
          review_status: string;
          committed_product_id: string | null;
          audit_receipt: Json | null;
          missing_required_fields: string[];
          confidence_score: number | null;
          awaiting_field: string | null;
          telegram_chat_id: number | null;
          telegram_user_id: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          job_id: string;
          source_hashes?: string;
          raw_storage_paths?: string;
          studio_image_urls?: string;
          showcase_video_url?: string | null;
          title?: string | null;
          slug?: string | null;
          short_description?: string | null;
          long_description?: string | null;
          bullet_points?: Json;
          base_price?: number | null;
          compare_at_price?: number | null;
          sku?: string | null;
          weight_grams?: number | null;
          category_id?: string | null;
          subcategory_id?: string | null;
          suggested_tag_slugs?: Json;
          suggested_collection_slugs?: string;
          is_personalizable?: boolean;
          personalization_schema?: Json;
          is_hamper_eligible?: boolean;
          dimensions_care?: Json;
          variants?: Json;
          seo_title?: string | null;
          seo_description?: string | null;
          review_status?: string;
          committed_product_id?: string | null;
          audit_receipt?: Json | null;
          missing_required_fields?: string[];
          confidence_score?: number | null;
          awaiting_field?: string | null;
          telegram_chat_id?: number | null;
          telegram_user_id?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          job_id?: string;
          source_hashes?: string;
          raw_storage_paths?: string;
          studio_image_urls?: string;
          showcase_video_url?: string | null;
          title?: string | null;
          slug?: string | null;
          short_description?: string | null;
          long_description?: string | null;
          bullet_points?: Json;
          base_price?: number | null;
          compare_at_price?: number | null;
          sku?: string | null;
          weight_grams?: number | null;
          category_id?: string | null;
          subcategory_id?: string | null;
          suggested_tag_slugs?: Json;
          suggested_collection_slugs?: string;
          is_personalizable?: boolean;
          personalization_schema?: Json;
          is_hamper_eligible?: boolean;
          dimensions_care?: Json;
          variants?: Json;
          seo_title?: string | null;
          seo_description?: string | null;
          review_status?: string;
          committed_product_id?: string | null;
          audit_receipt?: Json | null;
          missing_required_fields?: string[];
          confidence_score?: number | null;
          awaiting_field?: string | null;
          telegram_chat_id?: number | null;
          telegram_user_id?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      product_intake_jobs: {
        Row: {
          id: string;
          created_by: string | null;
          source_channel: string;
          processing_mode: string;
          backdrop_preset: string;
          video_duration_sec: number;
          status: string;
          total_items: number;
          processed_items: number;
          error_message: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          created_by?: string | null;
          source_channel?: string;
          processing_mode?: string;
          backdrop_preset?: string;
          video_duration_sec?: number;
          status?: string;
          total_items?: number;
          processed_items?: number;
          error_message?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          created_by?: string | null;
          source_channel?: string;
          processing_mode?: string;
          backdrop_preset?: string;
          video_duration_sec?: number;
          status?: string;
          total_items?: number;
          processed_items?: number;
          error_message?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      product_media: {
        Row: {
          id: string;
          product_id: string;
          url: string;
          alt_text: string | null;
          media_type: string;
          is_primary: boolean;
          source_hash: string | null;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          product_id: string;
          url: string;
          alt_text?: string | null;
          media_type?: string;
          is_primary?: boolean;
          source_hash?: string | null;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          product_id?: string;
          url?: string;
          alt_text?: string | null;
          media_type?: string;
          is_primary?: boolean;
          source_hash?: string | null;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      product_variants: {
        Row: {
          id: string;
          product_id: string;
          label: string;
          sku: string;
          price: number;
          compare_at_price: number | null;
          is_available: boolean;
          track_inventory: boolean;
          stock_quantity: number;
          reserved_quantity: number;
          low_stock_threshold: number;
          weight_grams: number | null;
          attributes: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          product_id: string;
          label?: string;
          sku: string;
          price: number;
          compare_at_price?: number | null;
          is_available?: boolean;
          track_inventory?: boolean;
          stock_quantity?: number;
          reserved_quantity?: number;
          low_stock_threshold?: number;
          weight_grams?: number | null;
          attributes?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          product_id?: string;
          label?: string;
          sku?: string;
          price?: number;
          compare_at_price?: number | null;
          is_available?: boolean;
          track_inventory?: boolean;
          stock_quantity?: number;
          reserved_quantity?: number;
          low_stock_threshold?: number;
          weight_grams?: number | null;
          attributes?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      products: {
        Row: {
          id: string;
          category_id: string | null;
          subcategory_id: string | null;
          title: string;
          slug: string;
          short_description: string | null;
          long_description: string | null;
          bullet_points: Json;
          status: string;
          is_featured: boolean;
          is_personalizable: boolean;
          personalization_schema: Json;
          delivery_sla_days: number;
          same_day_eligible: boolean;
          is_hamper_eligible: boolean;
          gift_box_preview_url: string | null;
          showcase_video_url: string | null;
          dimensions_care: Json;
          seo_title: string | null;
          seo_description: string | null;
          search_vector: unknown | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          category_id?: string | null;
          subcategory_id?: string | null;
          title: string;
          slug: string;
          short_description?: string | null;
          long_description?: string | null;
          bullet_points?: Json;
          status?: string;
          is_featured?: boolean;
          is_personalizable?: boolean;
          personalization_schema?: Json;
          delivery_sla_days?: number;
          same_day_eligible?: boolean;
          is_hamper_eligible?: boolean;
          gift_box_preview_url?: string | null;
          showcase_video_url?: string | null;
          dimensions_care?: Json;
          seo_title?: string | null;
          seo_description?: string | null;
          search_vector?: unknown | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          category_id?: string | null;
          subcategory_id?: string | null;
          title?: string;
          slug?: string;
          short_description?: string | null;
          long_description?: string | null;
          bullet_points?: Json;
          status?: string;
          is_featured?: boolean;
          is_personalizable?: boolean;
          personalization_schema?: Json;
          delivery_sla_days?: number;
          same_day_eligible?: boolean;
          is_hamper_eligible?: boolean;
          gift_box_preview_url?: string | null;
          showcase_video_url?: string | null;
          dimensions_care?: Json;
          seo_title?: string | null;
          seo_description?: string | null;
          search_vector?: unknown | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          id: string;
          full_name: string | null;
          email: string | null;
          phone: string | null;
          default_address_id: string | null;
          default_shipping_pincode: string | null;
          gifting_preferences: Json;
          loyalty_points_balance: number;
          role: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name?: string | null;
          email?: string | null;
          phone?: string | null;
          default_address_id?: string | null;
          default_shipping_pincode?: string | null;
          gifting_preferences?: Json;
          loyalty_points_balance?: number;
          role?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string | null;
          email?: string | null;
          phone?: string | null;
          default_address_id?: string | null;
          default_shipping_pincode?: string | null;
          gifting_preferences?: Json;
          loyalty_points_balance?: number;
          role?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      refunds: {
        Row: {
          id: string;
          order_id: string;
          payment_id: string | null;
          provider_refund_id: string | null;
          amount: number;
          reason: string;
          status: string;
          initiated_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          payment_id?: string | null;
          provider_refund_id?: string | null;
          amount: number;
          reason: string;
          status?: string;
          initiated_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          payment_id?: string | null;
          provider_refund_id?: string | null;
          amount?: number;
          reason?: string;
          status?: string;
          initiated_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      return_requests: {
        Row: {
          id: string;
          order_id: string;
          user_id: string | null;
          reason: string;
          inspection_condition: string | null;
          status: string;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          user_id?: string | null;
          reason: string;
          inspection_condition?: string | null;
          status?: string;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          user_id?: string | null;
          reason?: string;
          inspection_condition?: string | null;
          status?: string;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      reviews: {
        Row: {
          id: string;
          product_id: string;
          user_id: string | null;
          order_item_id: string | null;
          rating: number;
          title: string | null;
          body: string | null;
          is_verified_purchase: boolean;
          moderation_status: string;
          recipient_tag: string | null;
          occasion_tag: string | null;
          media_urls: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          product_id: string;
          user_id?: string | null;
          order_item_id?: string | null;
          rating: number;
          title?: string | null;
          body?: string | null;
          is_verified_purchase?: boolean;
          moderation_status?: string;
          recipient_tag?: string | null;
          occasion_tag?: string | null;
          media_urls?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          product_id?: string;
          user_id?: string | null;
          order_item_id?: string | null;
          rating?: number;
          title?: string | null;
          body?: string | null;
          is_verified_purchase?: boolean;
          moderation_status?: string;
          recipient_tag?: string | null;
          occasion_tag?: string | null;
          media_urls?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      settings: {
        Row: {
          id: string;
          key: string;
          value: Json;
          is_public: boolean;
          updated_at: string;
        };
        Insert: {
          id?: string;
          key: string;
          value?: Json;
          is_public?: boolean;
          updated_at?: string;
        };
        Update: {
          id?: string;
          key?: string;
          value?: Json;
          is_public?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      shipments: {
        Row: {
          id: string;
          order_id: string;
          provider: string;
          awb_code: string | null;
          courier_name: string | null;
          tracking_url: string | null;
          status: string;
          ndr_status: string | null;
          raw_events: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          provider?: string;
          awb_code?: string | null;
          courier_name?: string | null;
          tracking_url?: string | null;
          status?: string;
          ndr_status?: string | null;
          raw_events?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          provider?: string;
          awb_code?: string | null;
          courier_name?: string | null;
          tracking_url?: string | null;
          status?: string;
          ndr_status?: string | null;
          raw_events?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      stock_reservations: {
        Row: {
          id: string;
          order_id: string;
          variant_id: string;
          quantity: number;
          expires_at: string;
          status: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          variant_id: string;
          quantity: number;
          expires_at: string;
          status?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          variant_id?: string;
          quantity?: number;
          expires_at?: string;
          status?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      subcategories: {
        Row: {
          id: string;
          category_id: string;
          name: string;
          slug: string;
          sort_order: number;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          category_id: string;
          name: string;
          slug: string;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          category_id?: string;
          name?: string;
          slug?: string;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      support_conversations: {
        Row: {
          id: string;
          ticket_code: string;
          status: string;
          customer_id: string | null;
          guest_token: string;
          customer_name: string | null;
          customer_phone: string | null;
          customer_email: string | null;
          context_product_id: string | null;
          context_order_id: string | null;
          telegram_message_id: number | null;
          ai_summary: string | null;
          last_customer_msg_at: string | null;
          last_owner_reply_at: string | null;
          last_seen_at: string;
          priority: string;
          escalated_at: string | null;
          draft_owner_reply: string | null;
          resolved_at: string | null;
          metadata: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          ticket_code: string;
          status?: string;
          customer_id?: string | null;
          guest_token: string;
          customer_name?: string | null;
          customer_phone?: string | null;
          customer_email?: string | null;
          context_product_id?: string | null;
          context_order_id?: string | null;
          telegram_message_id?: number | null;
          ai_summary?: string | null;
          last_customer_msg_at?: string | null;
          last_owner_reply_at?: string | null;
          last_seen_at?: string;
          priority?: string;
          escalated_at?: string | null;
          draft_owner_reply?: string | null;
          resolved_at?: string | null;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          ticket_code?: string;
          status?: string;
          customer_id?: string | null;
          guest_token?: string;
          customer_name?: string | null;
          customer_phone?: string | null;
          customer_email?: string | null;
          context_product_id?: string | null;
          context_order_id?: string | null;
          telegram_message_id?: number | null;
          ai_summary?: string | null;
          last_customer_msg_at?: string | null;
          last_owner_reply_at?: string | null;
          last_seen_at?: string;
          priority?: string;
          escalated_at?: string | null;
          draft_owner_reply?: string | null;
          resolved_at?: string | null;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      support_rate_limits: {
        Row: {
          guest_token: string;
          window_start: string;
          message_count: number;
          updated_at: string;
        };
        Insert: {
          guest_token: string;
          window_start?: string;
          message_count?: number;
          updated_at?: string;
        };
        Update: {
          guest_token?: string;
          window_start?: string;
          message_count?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      support_knowledge_base: {
        Row: {
          id: string;
          slug: string;
          title: string;
          category: string;
          content: string;
          embedding_vector: number | null;
          is_public: boolean;
          search_vector: unknown | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          title: string;
          category?: string;
          content: string;
          embedding_vector?: number | null;
          is_public?: boolean;
          search_vector?: unknown | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          title?: string;
          category?: string;
          content?: string;
          embedding_vector?: number | null;
          is_public?: boolean;
          search_vector?: unknown | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      support_messages: {
        Row: {
          id: string;
          conversation_id: string;
          sender_type: string;
          content: string;
          raw_owner_instruction: string | null;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          conversation_id: string;
          sender_type: string;
          content: string;
          raw_owner_instruction?: string | null;
          metadata?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          conversation_id?: string;
          sender_type?: string;
          content?: string;
          raw_owner_instruction?: string | null;
          metadata?: Json;
          created_at?: string;
        };
        Relationships: [];
      };
      telegram_agent_sessions: {
        Row: {
          id: string;
          telegram_user_id: number;
          chat_id: number;
          state: string;
          raw_prompt: string;
          questions: Json;
          answers: Json;
          current_q_index: number;
          compiled_automation_id: string | null;
          expires_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          telegram_user_id: number;
          chat_id: number;
          state?: string;
          raw_prompt: string;
          questions?: Json;
          answers?: Json;
          current_q_index?: number;
          compiled_automation_id?: string | null;
          expires_at?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          telegram_user_id?: number;
          chat_id?: number;
          state?: string;
          raw_prompt?: string;
          questions?: Json;
          answers?: Json;
          current_q_index?: number;
          compiled_automation_id?: string | null;
          expires_at?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      telegram_authorized_users: {
        Row: {
          id: string;
          telegram_user_id: number;
          profile_id: string;
          telegram_username: string | null;
          is_active: boolean;
          authorized_at: string;
        };
        Insert: {
          id?: string;
          telegram_user_id: number;
          profile_id: string;
          telegram_username?: string | null;
          is_active?: boolean;
          authorized_at?: string;
        };
        Update: {
          id?: string;
          telegram_user_id?: number;
          profile_id?: string;
          telegram_username?: string | null;
          is_active?: boolean;
          authorized_at?: string;
        };
        Relationships: [];
      };
      telegram_callback_nonces: {
        Row: {
          nonce: string;
          telegram_user_id: number;
          action_type: string;
          payload: Json;
          is_consumed: boolean;
          expires_at: string;
          created_at: string;
        };
        Insert: {
          nonce?: string;
          telegram_user_id: number;
          action_type: string;
          payload?: Json;
          is_consumed?: boolean;
          expires_at?: string;
          created_at?: string;
        };
        Update: {
          nonce?: string;
          telegram_user_id?: number;
          action_type?: string;
          payload?: Json;
          is_consumed?: boolean;
          expires_at?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      telegram_escalation_threads: {
        Row: {
          id: string;
          conversation_id: string;
          telegram_chat_id: number;
          telegram_message_id: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          conversation_id: string;
          telegram_chat_id: number;
          telegram_message_id: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          conversation_id?: string;
          telegram_chat_id?: number;
          telegram_message_id?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      telegram_media_buffer: {
        Row: {
          id: string;
          media_group_id: string;
          telegram_user_id: number;
          chat_id: number;
          file_id: string;
          caption: string | null;
          intake_batch_id: string | null;
          processed: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          media_group_id: string;
          telegram_user_id: number;
          chat_id: number;
          file_id: string;
          caption?: string | null;
          intake_batch_id?: string | null;
          processed?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          media_group_id?: string;
          telegram_user_id?: number;
          chat_id?: number;
          file_id?: string;
          caption?: string | null;
          intake_batch_id?: string | null;
          processed?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      whatsapp_enquiries: {
        Row: {
          id: string;
          enquiry_code: string;
          cart_id: string | null;
          user_id: string | null;
          guest_token: string | null;
          source: string;
          customer_name: string;
          customer_phone: string;
          customer_note: string | null;
          items_snapshot: Json;
          estimated_total: number;
          status: string;
          admin_notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          enquiry_code: string;
          cart_id?: string | null;
          user_id?: string | null;
          guest_token?: string | null;
          source: string;
          customer_name: string;
          customer_phone: string;
          customer_note?: string | null;
          items_snapshot?: Json;
          estimated_total?: number;
          status?: string;
          admin_notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          enquiry_code?: string;
          cart_id?: string | null;
          user_id?: string | null;
          guest_token?: string | null;
          source?: string;
          customer_name?: string;
          customer_phone?: string;
          customer_note?: string | null;
          items_snapshot?: Json;
          estimated_total?: number;
          status?: string;
          admin_notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      wishlists: {
        Row: {
          id: string;
          user_id: string;
          product_id: string;
          variant_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          product_id: string;
          variant_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          product_id?: string;
          variant_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      worker_heartbeats: {
        Row: {
          worker_id: string;
          worker_type: string;
          status: string;
          metadata: Json;
          last_seen_at: string;
        };
        Insert: {
          worker_id: string;
          worker_type?: string;
          status?: string;
          metadata?: Json;
          last_seen_at?: string;
        };
        Update: {
          worker_id?: string;
          worker_type?: string;
          status?: string;
          metadata?: Json;
          last_seen_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      support_messages_customer_view: {
        Row: {
          id: string | null;
          conversation_id: string | null;
          sender_type: string | null;
          content: string | null;
          metadata: Json | null;
          created_at: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      is_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      has_staff_role: {
        Args: { required_role: string };
        Returns: boolean;
      };
      recommend_gifts: {
        Args: {
          p_recipient_slug?: string | null;
          p_occasion_slug?: string | null;
          p_interest_slugs?: string[];
          p_min_price?: number;
          p_max_price?: number;
          p_urgency_days?: number | null;
          p_limit_count?: number;
          p_offset_count?: number;
        };
        Returns: {
          product_id: string;
          title: string;
          slug: string;
          base_price: number;
          compare_at_price: number | null;
          primary_image_url: string | null;
          packaging_preview_url: string | null;
          is_personalizable: boolean;
          same_day_eligible: boolean;
          delivery_sla_days: number;
          match_score: number;
          fit_reason: string;
        }[];
      };
      check_duplicate_intake_hashes: {
        Args: { p_hashes: string[] };
        Returns: {
          intake_item_id: string;
          committed_product_id: string | null;
          matched_hash: string;
        }[];
      };
      consume_telegram_nonce: {
        Args: { p_nonce: string; p_user_id: number };
        Returns: {
          valid: boolean;
          payload: Json | null;
          action_type: string | null;
        }[];
      };
      search_catalog_intent: {
        Args: {
          p_query: string;
          p_max_price?: number | null;
          p_min_price?: number | null;
          p_limit?: number;
        };
        Returns: Json;
      };
      merge_guest_cart: {
        Args: { p_guest_token: string };
        Returns: string | null;
      };
      validate_coupon: {
        Args: {
          p_code: string;
          p_subtotal: number;
          p_user_id?: string | null;
        };
        Returns: {
          valid: boolean;
          coupon_id: string | null;
          discount_amount: number;
          message: string;
        }[];
      };
      create_order_with_reservation: {
        Args: { p_payload: Json };
        Returns: {
          order_id: string;
          order_number: string;
          total_amount: number;
        }[];
      };
      settle_paid_order: {
        Args: {
          p_order_id: string;
          p_provider_payment_id: string;
          p_payment_method?: string | null;
        };
        Returns: boolean;
      };
      release_expired_reservations: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      upsert_order_unwrap_card: {
        Args: {
          p_order_id: string;
          p_guest_token?: string | null;
          p_media_type?: string;
          p_media_storage_path?: string | null;
          p_theme?: string;
          p_message_text?: string | null;
          p_sender_name?: string | null;
          p_recipient_name?: string | null;
        };
        Returns: {
          id: string;
          token: string;
          media_type: string;
          media_storage_path: string | null;
          theme: string;
          message_text: string | null;
          sender_name: string | null;
          recipient_name: string | null;
          scan_count: number;
        }[];
      };
      claim_guest_order_to_account: {
        Args: { p_order_id: string; p_guest_token: string };
        Returns: boolean;
      };
      get_unwrap_card_by_token: {
        Args: { p_token: string };
        Returns: {
          id: string;
          media_type: string;
          media_storage_path: string | null;
          theme: string;
          message_text: string | null;
          sender_name: string | null;
          recipient_name: string | null;
          thank_you_reply: string | null;
          scan_count: number;
        }[];
      };
      submit_unwrap_thank_you: {
        Args: { p_token: string; p_reply: string };
        Returns: {
          id: string;
          thank_you_reply: string;
        }[];
      };
      get_gift_claim_by_token: {
        Args: { p_token: string };
        Returns: {
          status: string;
          expires_at: string;
          recipient_name: string | null;
          sender_name: string;
          item_titles: Json;
          claimed_at: string | null;
          preferred_delivery_date: string | null;
          max_sla_days: number;
        }[];
      };
      submit_gift_claim: {
        Args: {
          p_token: string;
          p_address: Json;
          p_phone: string;
          p_preferred_date: string;
        };
        Returns: {
          claim_id: string;
          status: string;
          preferred_delivery_date: string;
          claimed_at: string;
        }[];
      };
      toggle_play_like: {
        Args: { p_video_id: string };
        Returns: {
          video_id: string;
          liked: boolean;
          likes_count: number;
        }[];
      };
      record_play_share: {
        Args: { p_video_id: string };
        Returns: {
          video_id: string;
          shares_count: number;
        }[];
      };
      get_play_comments: {
        Args: { p_video_id: string };
        Returns: {
          id: string;
          video_id: string;
          user_id: string;
          author_name: string;
          body: string;
          created_at: string;
        }[];
      };
      log_admin_activity: {
        Args: {
          p_action: string;
          p_target_table: string;
          p_target_id?: string | null;
          p_before?: Json | null;
          p_after?: Json | null;
          p_metadata?: Json;
        };
        Returns: string;
      };
      admin_get_dashboard_metrics: {
        Args: { p_days?: number };
        Returns: Json;
      };
      admin_global_search: {
        Args: { p_query: string };
        Returns: Json;
      };
      admin_review_personalization_proof: {
        Args: {
          p_personalization_id: string;
          p_decision: string;
          p_reason?: string | null;
        };
        Returns: boolean;
      };
      admin_override_claim_address: {
        Args: {
          p_claim_id: string;
          p_address: Json;
          p_phone: string;
          p_delivery_date?: string | null;
        };
        Returns: boolean;
      };
      admin_resend_claim_reminder: {
        Args: {
          p_claim_id: string;
          p_channel?: string;
        };
        Returns: boolean;
      };
      admin_update_order_fulfillment: {
        Args: {
          p_order_id: string;
          p_fulfillment_status: string;
          p_awb_code?: string | null;
          p_courier_name?: string | null;
          p_ndr_status?: string | null;
          p_notes?: string | null;
        };
        Returns: boolean;
      };
      admin_record_return_inspection: {
        Args: {
          p_return_id: string;
          p_condition: string;
          p_resolution: string;
          p_notes?: string | null;
        };
        Returns: boolean;
      };
      admin_toggle_variant_availability: {
        Args: {
          p_variant_id: string;
          p_is_available: boolean;
        };
        Returns: boolean;
      };
      admin_adjust_loyalty_points: {
        Args: {
          p_user_id: string;
          p_delta: number;
          p_reason: string;
        };
        Returns: number;
      };
      admin_moderate_review: {
        Args: {
          p_review_id: string;
          p_status: string;
        };
        Returns: boolean;
      };
      admin_upsert_setting: {
        Args: {
          p_key: string;
          p_value: Json;
          p_is_public?: boolean;
        };
        Returns: string;
      };
      admin_get_ai_finops_status: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      commit_intake_item_to_catalog: {
        Args: {
          p_intake_item_id: string;
          p_target_status?: string;
        };
        Returns: string;
      };
      commit_ready_intake_job_as_drafts: {
        Args: { p_job_id: string };
        Returns: Json;
      };
      admin_toggle_automation: {
        Args: {
          p_automation_id: string;
          p_is_active: boolean;
        };
        Returns: Database['public']['Tables']['admin_automations']['Row'];
      };
      admin_rollback_automation_run: {
        Args: { p_run_id: string };
        Returns: Json;
      };
      issue_telegram_nonce: {
        Args: {
          p_user_id: number;
          p_action_type: string;
          p_payload?: Json;
          p_ttl_minutes?: number;
        };
        Returns: string;
      };
      admin_manage_telegram_user: {
        Args: {
          p_action: string;
          p_telegram_user_id: number;
          p_profile_id?: string | null;
          p_username?: string | null;
          p_is_active?: boolean;
        };
        Returns: Json;
      };
      admin_get_telegram_command_status: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      telegram_get_operational_status: {
        Args: { p_actor_profile_id: string };
        Returns: Json;
      };
      get_product_concierge_info: {
        Args: { p_product_id: string };
        Returns: Json;
      };
      get_pincode_sla: {
        Args: { p_pincode: string };
        Returns: Json;
      };
      lookup_order_status: {
        Args: {
          p_order_number: string;
          p_auth_last4?: string | null;
        };
        Returns: Json;
      };
      search_support_faqs: {
        Args: {
          p_query: string;
          p_limit?: number;
        };
        Returns: {
          id: string;
          slug: string;
          title: string;
          category: string;
          content: string;
          relevance: number;
        }[];
      };
      check_and_increment_support_rate_limit: {
        Args: {
          p_guest_token: string;
          p_max_per_hour?: number;
        };
        Returns: Json;
      };
      support_get_customer_conversation: {
        Args: {
          p_ticket_code?: string | null;
          p_conversation_id?: string | null;
          p_guest_token?: string | null;
        };
        Returns: Json;
      };
      support_touch_presence: {
        Args: {
          p_conversation_id: string;
          p_guest_token?: string | null;
        };
        Returns: string;
      };
      admin_get_support_customer_360: {
        Args: { p_conversation_id: string };
        Returns: Json;
      };
      admin_update_support_status: {
        Args: {
          p_conversation_id: string;
          p_status: string;
          p_priority?: string | null;
        };
        Returns: Json;
      };
      find_abandoned_carts_for_recovery: {
        Args: {
          p_inactive_hours?: number;
          p_limit?: number;
        };
        Returns: {
          cart_id: string;
          user_id: string | null;
          guest_token: string | null;
          customer_name: string | null;
          phone: string | null;
          email: string | null;
          item_count: number;
          first_item_title: string | null;
          cart_updated_at: string;
        }[];
      };
      find_due_gift_reminders: {
        Args: { p_target_date?: string };
        Returns: {
          reminder_id: string;
          user_id: string;
          customer_name: string | null;
          phone: string | null;
          email: string | null;
          recipient_name: string;
          relationship: string | null;
          occasion: string;
          budget_tier: string | null;
          event_date: string;
          days_until: number;
        }[];
      };
      submit_whatsapp_enquiry: {
        Args: {
          p_source: string;
          p_customer_name: string;
          p_customer_phone: string;
          p_items_snapshot: Json;
          p_estimated_total: number;
          p_customer_note?: string | null;
          p_cart_id?: string | null;
          p_guest_token?: string | null;
        };
        Returns: {
          id: string;
          enquiry_code: string;
          created_at: string;
        }[];
      };
      admin_list_whatsapp_enquiries: {
        Args: {
          p_status?: string | null;
          p_limit?: number;
        };
        Returns: {
          id: string;
          enquiry_code: string;
          cart_id: string | null;
          user_id: string | null;
          guest_token: string | null;
          source: string;
          customer_name: string;
          customer_phone: string;
          customer_note: string | null;
          items_snapshot: Json;
          estimated_total: number;
          status: string;
          admin_notes: string | null;
          created_at: string;
          updated_at: string;
        }[];
      };
      admin_list_active_cart_leads: {
        Args: { p_limit?: number };
        Returns: {
          cart_id: string;
          user_id: string | null;
          guest_token: string | null;
          customer_name: string | null;
          customer_phone: string | null;
          customer_email: string | null;
          item_count: number;
          estimated_total: number;
          items: Json;
          last_enquired_at: string | null;
          created_at: string;
          updated_at: string;
        }[];
      };
      admin_update_whatsapp_enquiry: {
        Args: {
          p_enquiry_id: string;
          p_status: string;
          p_admin_notes?: string | null;
        };
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
