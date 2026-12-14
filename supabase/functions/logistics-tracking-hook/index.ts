import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import {
  normalizeCarrierStatus,
  verifyLogisticsApiKeyWithExpected,
  type NormalizedLogisticsMilestone,
} from '../_shared/logisticsRules.ts';
import { createSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import {
  sendBrandedWhatsAppMessage,
  type SendBrandedWhatsAppMessageResult,
} from '../_shared/whatsappClient.ts';

interface ScanEntry {
  location?: string;
  date?: string;
  activity?: string;
  status?: string;
}

interface LogisticsWebhookPayload {
  awb?: string;
  awb_code?: string;
  current_status?: string;
  status?: string;
  location?: string;
  current_timestamp?: string;
  etd?: string;
  courier_name?: string;
  scans?: ScanEntry[];
}

interface OrderShippingContext {
  id: string;
  order_number: string;
  user_id: string | null;
  guest_phone: string | null;
  status: string;
  fulfillment_status: string;
  is_gift: boolean;
  send_to_recipient: boolean;
  hide_price_on_invoice: boolean;
  shipping_address_snapshot: {
    recipient_name?: string;
    recipient_phone?: string;
    phone?: string;
  } | null;
  recipient_contact: {
    name?: string;
    recipient_name?: string;
    phone?: string;
    recipient_phone?: string;
  } | null;
}

function parseIsoTimestamp(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    const ms = Date.parse(raw.trim());
    if (!Number.isNaN(ms)) {
      return new Date(ms).toISOString();
    }
  }
  return new Date().toISOString();
}

function mapMilestoneToFulfillment(
  milestone: NormalizedLogisticsMilestone,
  currentOrderStatus: string,
  currentFulfillmentStatus: string,
): { fulfillmentStatus: string; orderStatus: string } {
  switch (milestone) {
    case 'dispatched':
    case 'in_transit':
    case 'out_for_delivery':
      return {
        fulfillmentStatus: 'dispatched',
        orderStatus:
          currentOrderStatus === 'delivered' ? currentOrderStatus : 'dispatched',
      };
    case 'delivered':
      return {
        fulfillmentStatus: 'delivered',
        orderStatus: 'delivered',
      };
    case 'ndr':
      return {
        fulfillmentStatus: 'ndr',
        orderStatus: currentOrderStatus,
      };
    case 'returned':
      return {
        fulfillmentStatus: 'returned',
        orderStatus: currentOrderStatus,
      };
    case 'pending':
    default:
      return {
        fulfillmentStatus: currentFulfillmentStatus,
        orderStatus: currentOrderStatus,
      };
  }
}

function mapMilestoneToTemplate(
  milestone: NormalizedLogisticsMilestone,
):
  | 'gift_dispatched'
  | 'gift_out_for_delivery'
  | 'gift_delivered'
  | 'ndr_action_required'
  | null {
  switch (milestone) {
    case 'dispatched':
      return 'gift_dispatched';
    case 'out_for_delivery':
      return 'gift_out_for_delivery';
    case 'delivered':
      return 'gift_delivered';
    case 'ndr':
      return 'ndr_action_required';
    default:
      return null;
  }
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  const headerApiKey = req.headers.get('x-api-key');
  const expectedSecret = Deno.env.get('SHIPROCKET_WEBHOOK_SECRET');
  if (!verifyLogisticsApiKeyWithExpected(headerApiKey, expectedSecret)) {
    return errorResponse('Unauthorized: invalid or missing x-api-key.', 401);
  }

  let payload: LogisticsWebhookPayload;
  try {
    payload = (await req.json()) as LogisticsWebhookPayload;
  } catch {
    return errorResponse('Malformed JSON webhook payload.', 400);
  }

  const awbCode = (payload.awb ?? payload.awb_code ?? '').trim();
  const rawStatus = (payload.current_status ?? payload.status ?? '').trim();

  if (!awbCode || !rawStatus) {
    return errorResponse('Both awb/awb_code and current_status/status are required.', 400);
  }

  const scans = Array.isArray(payload.scans) ? payload.scans : [];
  const latestScan = scans.length > 0 ? scans[0] : undefined;
  const scannedLocation =
    (typeof payload.location === 'string' && payload.location.trim()) ||
    (typeof latestScan?.location === 'string' && latestScan.location.trim()) ||
    null;
  const carrierTimestampIso = parseIsoTimestamp(
    payload.current_timestamp ?? latestScan?.date ?? payload.etd,
  );
  const milestone = normalizeCarrierStatus(rawStatus);

  try {
    const supabaseAdmin = createSupabaseAdmin();

    const { data: shipment, error: shipErr } = await supabaseAdmin
      .from('shipments')
      .select('id, order_id, courier_name, tracking_url, status, ndr_status, raw_events')
      .eq('awb_code', awbCode)
      .maybeSingle();

    if (shipErr) {
      return errorResponse(`Shipment lookup failed: ${shipErr.message}`, 500);
    }

    const { data: insertedLogs, error: logErr } = await supabaseAdmin
      .from('logistics_webhook_logs')
      .upsert(
        {
          shipment_id: shipment?.id ?? null,
          awb_code: awbCode,
          status: rawStatus,
          scanned_location: scannedLocation,
          carrier_timestamp: carrierTimestampIso,
          raw_payload: payload as unknown as Record<string, unknown>,
        },
        { onConflict: 'awb_code,status', ignoreDuplicates: true },
      )
      .select('id');

    if (logErr) {
      return errorResponse(`Webhook log insert failed: ${logErr.message}`, 500);
    }

    if (!insertedLogs || insertedLogs.length === 0) {
      return jsonResponse(
        {
          received: true,
          duplicate: true,
          awb_code: awbCode,
          status: rawStatus,
        },
        200,
      );
    }

    if (!shipment) {
      return jsonResponse(
        {
          received: true,
          matched_shipment: false,
          awb_code: awbCode,
          milestone,
        },
        200,
      );
    }

    const existingEvents = Array.isArray(shipment.raw_events) ? shipment.raw_events : [];
    const nextEvents = [
      ...existingEvents,
      {
        raw_status: rawStatus,
        milestone,
        location: scannedLocation,
        carrier_timestamp: carrierTimestampIso,
        received_at: new Date().toISOString(),
      },
    ];

    const nextNdrStatus =
      milestone === 'ndr'
        ? rawStatus
        : milestone === 'delivered'
          ? null
          : shipment.ndr_status;

    const { error: shipUpdateErr } = await supabaseAdmin
      .from('shipments')
      .update({
        status: milestone,
        ndr_status: nextNdrStatus,
        courier_name:
          (typeof payload.courier_name === 'string' && payload.courier_name.trim()) ||
          shipment.courier_name,
        raw_events: nextEvents,
        updated_at: new Date().toISOString(),
      })
      .eq('id', shipment.id);

    if (shipUpdateErr) {
      return errorResponse(`Shipment update failed: ${shipUpdateErr.message}`, 500);
    }

    const { data: orderData, error: orderFetchErr } = await supabaseAdmin
      .from('orders')
      .select(
        'id, order_number, user_id, guest_phone, status, fulfillment_status, is_gift, send_to_recipient, hide_price_on_invoice, shipping_address_snapshot, recipient_contact',
      )
      .eq('id', shipment.order_id)
      .maybeSingle();

    if (orderFetchErr) {
      return errorResponse(`Order lookup failed: ${orderFetchErr.message}`, 500);
    }

    const order = orderData as OrderShippingContext | null;
    if (!order) {
      return jsonResponse(
        {
          received: true,
          matched_shipment: true,
          matched_order: false,
          awb_code: awbCode,
          milestone,
        },
        200,
      );
    }

    const { fulfillmentStatus, orderStatus } = mapMilestoneToFulfillment(
      milestone,
      order.status,
      order.fulfillment_status,
    );

    const { error: orderUpdateErr } = await supabaseAdmin
      .from('orders')
      .update({
        fulfillment_status: fulfillmentStatus,
        status: orderStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', order.id);

    if (orderUpdateErr) {
      return errorResponse(`Order update failed: ${orderUpdateErr.message}`, 500);
    }

    await supabaseAdmin.from('order_status_history').insert({
      order_id: order.id,
      from_status: order.fulfillment_status,
      to_status: fulfillmentStatus,
      notes: `Carrier tracking update (${rawStatus})${scannedLocation ? ` at ${scannedLocation}` : ''} · AWB: ${awbCode}`,
    });

    const templateName = mapMilestoneToTemplate(milestone);
    const notifications: {
      buyer?: SendBrandedWhatsAppMessageResult;
      recipient?: SendBrandedWhatsAppMessageResult;
    } = {};

    if (templateName) {
      let buyerPhone = (
        order.guest_phone ??
        order.shipping_address_snapshot?.recipient_phone ??
        order.shipping_address_snapshot?.phone ??
        ''
      ).trim();

      if (order.user_id) {
        const { data: profile } = await supabaseAdmin
          .from('profiles')
          .select('phone')
          .eq('id', order.user_id)
          .maybeSingle();
        if (profile?.phone?.trim()) {
          buyerPhone = profile.phone.trim();
        }
      }

      const recipientPhone = (
        order.recipient_contact?.phone ??
        order.recipient_contact?.recipient_phone ??
        order.shipping_address_snapshot?.recipient_phone ??
        order.shipping_address_snapshot?.phone ??
        ''
      ).trim();

      const trackingUrl =
        shipment.tracking_url ??
        `https://shiprocket.co/tracking/${encodeURIComponent(awbCode)}`;

      const baseParams = {
        order_number: order.order_number,
        awb_code: awbCode,
        courier_name: shipment.courier_name ?? 'Courier Partner',
        tracking_url: trackingUrl,
        milestone,
        location: scannedLocation ?? 'In transit',
      };

      if (buyerPhone || order.user_id) {
        notifications.buyer = await sendBrandedWhatsAppMessage({
          supabaseAdmin,
          recipientPhone: buyerPhone,
          userId: order.user_id,
          templateName,
          isRecipientMessage: Boolean(order.hide_price_on_invoice || order.is_gift),
          orderNumber: order.order_number,
          params: baseParams,
          fallbackTitle: `Order ${order.order_number} · ${milestone.replace(/_/g, ' ')}`,
          fallbackBody: `Tracking update for order ${order.order_number}: ${rawStatus}${scannedLocation ? ` (${scannedLocation})` : ''}.`,
          linkUrl: `/orders/${order.id}/confirmation`,
        });
      }

      if (order.send_to_recipient && recipientPhone && recipientPhone !== buyerPhone) {
        notifications.recipient = await sendBrandedWhatsAppMessage({
          supabaseAdmin,
          recipientPhone,
          userId: null,
          templateName,
          isRecipientMessage: true,
          orderNumber: order.order_number,
          params: {
            ...baseParams,
            recipient_name:
              order.recipient_contact?.name ??
              order.recipient_contact?.recipient_name ??
              order.shipping_address_snapshot?.recipient_name ??
              'Friend',
          },
          fallbackTitle: `Gift Tracking Update · ${milestone.replace(/_/g, ' ')}`,
          fallbackBody: `Your gift delivery update: ${rawStatus}${scannedLocation ? ` (${scannedLocation})` : ''}.`,
          linkUrl: trackingUrl,
        });
      }
    }

    return jsonResponse(
      {
        received: true,
        duplicate: false,
        awb_code: awbCode,
        milestone,
        fulfillment_status: fulfillmentStatus,
        notifications,
      },
      200,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Logistics webhook error.';
    return errorResponse(message, 500);
  }
});
