import { type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { requireAdminStaff } from '../_shared/aiFinops.ts';
import { computeNextIstRunIso } from '../_shared/automationGuards.ts';
import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import { constantTimeEqual } from '../_shared/razorpay.ts';
import { createSupabaseAdmin } from '../_shared/supabaseAdmin.ts';

interface ScheduledDispatchResult {
  automation_id: string;
  name: string;
  status_code: number;
  run_status: string;
  run_id: string | null;
  next_run_at: string | null;
  error?: string;
}

interface EventDispatchResult {
  event_id: string;
  event_name: string;
  matched_automations: number;
  status: 'dispatched' | 'failed';
  error?: string;
}

function isAuthorizedCronOrService(req: Request): boolean {
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const cronSecret = Deno.env.get('CRON_SECRET') ?? '';

  const authHeader = req.headers.get('authorization') ?? '';
  if (serviceRoleKey && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (constantTimeEqual(bearer, serviceRoleKey)) {
      return true;
    }
  }

  const headerSecret = req.headers.get('x-cron-secret')?.trim() ?? '';
  if (cronSecret && headerSecret && constantTimeEqual(headerSecret, cronSecret)) {
    return true;
  }

  return false;
}

async function authorizeDispatcher(
  req: Request,
): Promise<{ ok: true; supabaseAdmin: SupabaseClient } | { ok: false; response: Response }> {
  if (isAuthorizedCronOrService(req)) {
    return { ok: true, supabaseAdmin: createSupabaseAdmin() };
  }

  const staffAuth = await requireAdminStaff(req, ['super_admin']);
  if (!staffAuth.ok) {
    return {
      ok: false,
      response: errorResponse(
        'Unauthorized: x-cron-secret, service_role bearer, or super_admin JWT required.',
        401,
      ),
    };
  }

  return { ok: true, supabaseAdmin: staffAuth.supabaseAdmin };
}

async function invokeRunAdminAutomation(
  automationId: string,
  triggerSource: 'schedule' | 'event',
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const cronSecret = Deno.env.get('CRON_SECRET') ?? '';

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY for internal dispatch.');
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
  };
  if (cronSecret) {
    headers['x-cron-secret'] = cronSecret;
  }

  const res = await fetch(`${supabaseUrl}/functions/v1/run-admin-automation`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      mode: 'execute_saved',
      automation_id: automationId,
      triggerSource,
    }),
  });

  const rawText = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    parsed = { raw: rawText.slice(0, 400) };
  }

  return { statusCode: res.status, payload: parsed };
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST' && req.method !== 'GET') {
    return errorResponse('Method not allowed', 405);
  }

  const auth = await authorizeDispatcher(req);
  if (!auth.ok) {
    return auth.response;
  }

  const { supabaseAdmin } = auth;
  const now = new Date();
  const nowIso = now.toISOString();

  try {
    // -------------------------------------------------------------------------
    // 1. Poll & dispatch due scheduled automations (Asia/Kolkata aligned)
    // -------------------------------------------------------------------------
    const { data: dueAutomations, error: dueErr } = await supabaseAdmin
      .from('admin_automations')
      .select('id, name, schedule_cron, next_run_at')
      .eq('status', 'active')
      .eq('trigger_type', 'schedule')
      .or(`next_run_at.is.null,next_run_at.lte.${nowIso}`)
      .order('next_run_at', { ascending: true, nullsFirst: true })
      .limit(25);

    if (dueErr) {
      return errorResponse(`Failed to query scheduled automations: ${dueErr.message}`, 500);
    }

    const scheduledResults: ScheduledDispatchResult[] = [];

    for (const auto of dueAutomations ?? []) {
      const cronExpr = typeof auto.schedule_cron === 'string' ? auto.schedule_cron.trim() : '';
      const nextRunAt = cronExpr ? computeNextIstRunIso(cronExpr, now) : null;

      try {
        const { statusCode, payload } = await invokeRunAdminAutomation(String(auto.id), 'schedule');
        const runStatus =
          typeof payload.status === 'string'
            ? payload.status
            : statusCode >= 200 && statusCode < 300
              ? 'completed'
              : 'failed';
        const runId = typeof payload.run_id === 'string' ? payload.run_id : null;

        await supabaseAdmin
          .from('admin_automations')
          .update({
            next_run_at: nextRunAt,
            updated_at: new Date().toISOString(),
          })
          .eq('id', auto.id);

        scheduledResults.push({
          automation_id: String(auto.id),
          name: String(auto.name),
          status_code: statusCode,
          run_status: runStatus,
          run_id: runId,
          next_run_at: nextRunAt,
          ...(statusCode >= 400
            ? {
                error:
                  typeof payload.error === 'string'
                    ? payload.error
                    : `HTTP ${statusCode} from run-admin-automation`,
              }
            : {}),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Scheduled dispatch failed';
        await supabaseAdmin
          .from('admin_automations')
          .update({
            next_run_at: nextRunAt,
            updated_at: new Date().toISOString(),
          })
          .eq('id', auto.id);

        scheduledResults.push({
          automation_id: String(auto.id),
          name: String(auto.name),
          status_code: 500,
          run_status: 'failed',
          run_id: null,
          next_run_at: nextRunAt,
          error: message,
        });
      }
    }

    // -------------------------------------------------------------------------
    // 2. Drain pending event queue (`admin_automation_event_queue`)
    // -------------------------------------------------------------------------
    const { data: pendingEvents, error: eventsErr } = await supabaseAdmin
      .from('admin_automation_event_queue')
      .select('id, event_name, payload, created_at')
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .limit(50);

    if (eventsErr) {
      return errorResponse(`Failed to query admin_automation_event_queue: ${eventsErr.message}`, 500);
    }

    const eventResults: EventDispatchResult[] = [];

    for (const evt of pendingEvents ?? []) {
      const eventName = String(evt.event_name ?? '').trim();
      if (!eventName) {
        await supabaseAdmin
          .from('admin_automation_event_queue')
          .update({
            status: 'failed',
            error_message: 'Event row has empty event_name.',
          })
          .eq('id', evt.id);
        eventResults.push({
          event_id: String(evt.id),
          event_name: '',
          matched_automations: 0,
          status: 'failed',
          error: 'Empty event_name',
        });
        continue;
      }

      const { data: eventAutomations, error: matchErr } = await supabaseAdmin
        .from('admin_automations')
        .select('id, name')
        .eq('status', 'active')
        .eq('trigger_type', 'event')
        .eq('event_name', eventName);

      if (matchErr) {
        await supabaseAdmin
          .from('admin_automation_event_queue')
          .update({
            status: 'failed',
            error_message: matchErr.message,
          })
          .eq('id', evt.id);
        eventResults.push({
          event_id: String(evt.id),
          event_name: eventName,
          matched_automations: 0,
          status: 'failed',
          error: matchErr.message,
        });
        continue;
      }

      const matches = eventAutomations ?? [];
      let failureMessage: string | null = null;

      for (const auto of matches) {
        try {
          const { statusCode, payload } = await invokeRunAdminAutomation(String(auto.id), 'event');
          if (statusCode >= 400) {
            failureMessage =
              typeof payload.error === 'string'
                ? payload.error
                : `Automation ${auto.id} failed with HTTP ${statusCode}`;
          }
        } catch (err) {
          failureMessage = err instanceof Error ? err.message : `Automation ${auto.id} dispatch error`;
        }
      }

      if (failureMessage) {
        await supabaseAdmin
          .from('admin_automation_event_queue')
          .update({
            status: 'failed',
            error_message: failureMessage,
          })
          .eq('id', evt.id);
        eventResults.push({
          event_id: String(evt.id),
          event_name: eventName,
          matched_automations: matches.length,
          status: 'failed',
          error: failureMessage,
        });
      } else {
        await supabaseAdmin
          .from('admin_automation_event_queue')
          .update({
            status: 'dispatched',
            dispatched_at: new Date().toISOString(),
            error_message: null,
          })
          .eq('id', evt.id);
        eventResults.push({
          event_id: String(evt.id),
          event_name: eventName,
          matched_automations: matches.length,
          status: 'dispatched',
        });
      }
    }

    return jsonResponse({
      ok: true,
      executed_at: nowIso,
      scheduled_due_count: (dueAutomations ?? []).length,
      scheduled_results: scheduledResults,
      events_processed_count: (pendingEvents ?? []).length,
      event_results: eventResults,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return errorResponse(message, 500);
  }
});
