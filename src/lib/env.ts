import { z } from 'zod';

const publicEnvSchema = z.object({
  VITE_SUPABASE_URL: z.string().url().optional(),
  VITE_SUPABASE_ANON_KEY: z.string().min(1).optional(),
  VITE_RAZORPAY_KEY_ID: z.string().min(1).optional(),
  VITE_SITE_URL: z.string().url().optional(),
  VITE_SENTRY_DSN: z.string().url().optional(),
  VITE_WHATSAPP_NUMBER: z.string().min(1).optional(),
});

export const publicEnv = publicEnvSchema.parse({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL || undefined,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY || undefined,
  VITE_RAZORPAY_KEY_ID: import.meta.env.VITE_RAZORPAY_KEY_ID || undefined,
  VITE_SITE_URL: import.meta.env.VITE_SITE_URL || undefined,
  VITE_SENTRY_DSN: import.meta.env.VITE_SENTRY_DSN || undefined,
  VITE_WHATSAPP_NUMBER: import.meta.env.VITE_WHATSAPP_NUMBER || undefined,
});
