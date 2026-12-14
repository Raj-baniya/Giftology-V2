import { z } from 'npm:zod@3.24.2';
import { requireAdminStaff } from '../_shared/aiFinops.ts';
import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import { sendBrandedWhatsAppMessage } from '../_shared/whatsappClient.ts';

const CreateShipmentSchema = z.object({
  order_id: z.string().uuid().optional(),
  orderId: z.string().uuid().optional(),
  awb_code: z.string().trim().min(3).max(64).optional(),
  awbCode: z.string().trim().min(3).max(64).optional(),
  courier_name: z.string().trim().min(2).max(120).optional(),
  courierName: z.string().trim().min(2).max(120).optional(),
  tracking_url: z.string().trim().url().max(500).optional(),
  trackingUrl: z.string().trim().url().max(500).optional(),
  length_cm: z.number().positive().max(300).optional(),
  breadth_cm: z.number().positive().max(300).optional(),
  height_cm: z.number().positive().max(300).optional(),
  weight_kg: z.number().positive().max(200).optional(),
});

interface OrderItemJoinRow {
  id: string;
  quantity: number;
  product_title_snapshot: string;
  unit_price_snapshot: number;
  variant_snapshot: Record<string, unknown> | null;
  product_variants: {
    weight_grams?: number | null;
    sku?: string | null;
  } | null;
  products: {
    dimensions_care?: Record<string, unknown> | null;
  } | null;
}

interface AddressSnapshot {
  recipient_name?: string;
  full_name?: string;
  recipient_phone?: string;
  phone?: string;
  street_line_1?: string;
  street_line_2?: string;
  city?: string;
  state?: string;
  pincode?: string;
  country?: string;
}

interface RecipientContactSnapshot {
  name?: string;
  recipient_name?: string;
  phone?: string;
  recipient_phone?: string;
  sender_name?: string;
}

const SHIPROCKET_API_BASE = 'https://apiv2.shiprocket.in/v1/external';

function readPositiveNumber(val: unknown): number | null {
  const num = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function resolvePackageMetrics(
  items: OrderItemJoinRow[],
  overrides: {
    length_cm?: number;
    breadth_cm?: number;
    height_cm?: number;
    weight_kg?: number;
  },
): { lengthCm: number; breadthCm: number; heightCm: number; weightKg: number } {
  let totalGrams = 0;
  let maxLength = 20;
  let maxBreadth = 15;
  let sumHeight = 0;

  for (const item of items) {
    const qty = Math.max(1, Number(item.quantity ?? 1));
    const unitGrams = readPositiveNumber(item.product_variants?.weight_grams) ?? 250;
    totalGrams += unitGrams * qty;

    const dims = item.products?.dimensions_care ?? {};
    const l = readPositiveNumber(dims.length_cm ?? dims.length);
    const b = readPositiveNumber(dims.breadth_cm ?? dims.width_cm ?? dims.breadth ?? dims.width);
    const h = readPositiveNumber(dims.height_cm ?? dims.height);

    if (l && l > maxLength) maxLength = l;
    if (b && b > maxBreadth) maxBreadth = b;
    sumHeight += (h ?? 8) * Math.min(qty, 3);
  }

  const weightKg =
    overrides.weight_kg ?? Math.max(0.25, Math.round((totalGrams / 1000) * 100) / 100);
  const lengthCm = overrides.length_cm ?? maxLength;
  const breadthCm = overrides.breadth_cm ?? maxBreadth;
  const heightCm = overrides.height_cm ?? Math.max(10, Math.min(120, sumHeight || 10));

  return { lengthCm, breadthCm, heightCm, weightKg };
}

async function createShiprocketAwb(params: {
  email: string;
  password: string;
  orderNumber: string;
  orderCreatedAt: string;
  address: AddressSnapshot;
  buyerEmail: string;
  buyerPhone: string;
  items: OrderItemJoinRow[];
  metrics: { lengthCm: number; breadthCm: number; heightCm: number; weightKg: number };
  subTotal: number;
  pickupLocation: string;
}): Promise<{
  awbCode: string;
  courierName: string;
  trackingUrl: string;
  shiprocketOrderId: number | null;
  shiprocketShipmentId: number | null;
}> {
  const loginRes = await fetch(`${SHIPROCKET_API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: params.email, password: params.password }),
  });
  const loginText = await loginRes.text();
  if (!loginRes.ok) {
    throw new Error(`Shiprocket auth failed (${loginRes.status}): ${loginText.slice(0, 250)}`);
  }
  const loginData = JSON.parse(loginText) as { token?: string };
  const token = loginData.token?.trim();
  if (!token) {
    throw new Error('Shiprocket auth response missing token.');
  }

  const fullName = (
    params.address.recipient_name ??
    params.address.full_name ??
    'Gift Recipient'
  ).trim();
  const [firstName, ...restNames] = fullName.split(/\s+/);
  const lastName = restNames.join(' ') || '.';

  const billingPhone = (
    params.address.recipient_phone ??
    params.address.phone ??
    params.buyerPhone
  )
    .replace(/\D/g, '')
    .slice(-10);

  const adhocPayload = {
    order_id: params.orderNumber,
    order_date: params.orderCreatedAt.slice(0, 16).replace('T', ' '),
    pickup_location: params.pickupLocation,
    billing_customer_name: firstName || 'Giftology',
    billing_last_name: lastName,
    billing_address: params.address.street_line_1 ?? '',
    billing_address_2: params.address.street_line_2 ?? '',
    billing_city: params.address.city ?? '',
    billing_pincode: params.address.pincode ?? '',
    billing_state: params.address.state ?? '',
    billing_country: params.address.country ?? 'India',
    billing_email: params.buyerEmail || 'orders@giftology.in',
    billing_phone: billingPhone || '9999999999',
    shipping_is_billing: true,
    order_items: params.items.map((item, idx) => ({
      name: item.product_title_snapshot.slice(0, 120),
      sku:
        item.product_variants?.sku ??
        (typeof item.variant_snapshot?.sku === 'string'
          ? item.variant_snapshot.sku
          : `GFT-${idx + 1}`),
      units: Math.max(1, Number(item.quantity ?? 1)),
      selling_price: Math.max(0, Number(item.unit_price_snapshot ?? 0)),
    })),
    payment_method: 'Prepaid',
    sub_total: Math.max(1, Number(params.subTotal || 1)),
    length: params.metrics.lengthCm,
    breadth: params.metrics.breadthCm,
    height: params.metrics.heightCm,
    weight: params.metrics.weightKg,
  };

  const createRes = await fetch(`${SHIPROCKET_API_BASE}/orders/create/adhoc`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(adhocPayload),
  });
  const createText = await createRes.text();
  if (!createRes.ok) {
    throw new Error(
      `Shiprocket order creation failed (${createRes.status}): ${createText.slice(0, 300)}`,
    );
  }
  const createData = JSON.parse(createText) as {
    order_id?: number;
    shipment_id?: number;
    awb_code?: string;
    courier_name?: string;
  };

  const shipmentId = createData.shipment_id ?? null;
  let awbCode = createData.awb_code?.trim() ?? '';
  let courierName = createData.courier_name?.trim() ?? '';

  if (!awbCode && shipmentId) {
    const awbRes = await fetch(`${SHIPROCKET_API_BASE}/courier/assign/awb`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ shipment_id: shipmentId }),
    });
    const awbText = await awbRes.text();
    if (!awbRes.ok) {
      throw new Error(`Shiprocket AWB assign failed (${awbRes.status}): ${awbText.slice(0, 300)}`);
    }
    const awbData = JSON.parse(awbText) as {
      response?: {
        data?: {
          awb_code?: string;
          courier_name?: string;
        };
      };
    };
    awbCode = awbData.response?.data?.awb_code?.trim() ?? '';
    courierName = awbData.response?.data?.courier_name?.trim() ?? courierName;
  }

  if (!awbCode) {
    throw new Error('Shiprocket did not return an AWB code for shipment.');
  }

  return {
    awbCode,
    courierName: courierName || 'Shiprocket Partner Courier',
    trackingUrl: `https://shiprocket.co/tracking/${encodeURIComponent(awbCode)}`,
    shiprocketOrderId: createData.order_id ?? null,
    shiprocketShipmentId: shipmentId,
  };
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  const auth = await requireAdminStaff(req, ['super_admin', 'operations']);
  if (!auth.ok) {
    return auth.response;
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return errorResponse('Invalid JSON payload.', 400);
  }

  const parsed = CreateShipmentSchema.safeParse(rawBody);
  if (!parsed.success) {
    return errorResponse('Invalid create-shipment payload.', 400, parsed.error.flatten());
  }

  const orderId = parsed.data.order_id ?? parsed.data.orderId ?? '';
  if (!orderId) {
    return errorResponse('order_id is required.', 400);
  }

  const manualAwb = (parsed.data.awb_code ?? parsed.data.awbCode ?? '').trim();
  const manualCourier = (parsed.data.courier_name ?? parsed.data.courierName ?? '').trim();
  const manualTrackingUrl = (parsed.data.tracking_url ?? parsed.data.trackingUrl ?? '').trim();

  const { supabaseAdmin } = auth;

  try {
    const { data: order, error: orderError } = await supabaseAdmin
      .from('orders')
      .select(
        'id, order_number, user_id, guest_email, guest_phone, status, payment_status, fulfillment_status, is_gift, send_to_recipient, hide_price_on_invoice, is_addressless_gift, total_amount, shipping_address_snapshot, recipient_contact, created_at',
      )
      .eq('id', orderId)
      .maybeSingle();

    if (orderError) {
      return errorResponse(orderError.message, 500);
    }
    if (!order) {
      return errorResponse('Order not found.', 404);
    }

    if (
      order.status === 'pending_payment' ||
      order.status === 'cancelled' ||
      order.status === 'refunded' ||
      order.status === 'expired'
    ) {
      return errorResponse(
        `Cannot create shipment for order in status '${order.status}'.`,
        422,
      );
    }

    const address = (order.shipping_address_snapshot ?? null) as AddressSnapshot | null;
    if (!address || !address.street_line_1 || !address.pincode) {
      return errorResponse(
        'Order is missing a confirmed shipping address (addressless gift claim may still be pending).',
        422,
      );
    }

    const { data: itemRows, error: itemsError } = await supabaseAdmin
      .from('order_items')
      .select(
        'id, quantity, product_title_snapshot, unit_price_snapshot, variant_snapshot, product_variants(weight_grams, sku), products(dimensions_care)',
      )
      .eq('order_id', orderId);

    if (itemsError) {
      return errorResponse(itemsError.message, 500);
    }

    const orderItems = (itemRows ?? []) as unknown as OrderItemJoinRow[];
    const metrics = resolvePackageMetrics(orderItems, {
      length_cm: parsed.data.length_cm,
      breadth_cm: parsed.data.breadth_cm,
      height_cm: parsed.data.height_cm,
      weight_kg: parsed.data.weight_kg,
    });

    let buyerProfile: { full_name?: string | null; email?: string | null; phone?: string | null } | null =
      null;
    if (order.user_id) {
      const { data: profileData } = await supabaseAdmin
        .from('profiles')
        .select('full_name, email, phone')
        .eq('id', order.user_id)
        .maybeSingle();
      buyerProfile = profileData;
    }

    const buyerEmail = (buyerProfile?.email ?? order.guest_email ?? '').trim();
    const buyerPhone = (
      buyerProfile?.phone ??
      order.guest_phone ??
      address.recipient_phone ??
      address.phone ??
      ''
    ).trim();

    const srEmail = (Deno.env.get('SHIPROCKET_EMAIL') ?? '').trim();
    const srPassword = (Deno.env.get('SHIPROCKET_PASSWORD') ?? '').trim();
    const pickupLocation = (Deno.env.get('SHIPROCKET_PICKUP_LOCATION') ?? 'Primary').trim();

    let awbCode: string;
    let courierName: string;
    let trackingUrl: string;
    let carrierMode: 'shiprocket_live' | 'manual_override' | 'staging_stub';
    let carrierMeta: Record<string, unknown> = {};

    if (manualAwb) {
      awbCode = manualAwb;
      courierName = manualCourier || 'Giftology Partner Courier';
      trackingUrl =
        manualTrackingUrl || `https://shiprocket.co/tracking/${encodeURIComponent(awbCode)}`;
      carrierMode = 'manual_override';
    } else if (srEmail && srPassword) {
      const srResult = await createShiprocketAwb({
        email: srEmail,
        password: srPassword,
        orderNumber: order.order_number,
        orderCreatedAt: order.created_at,
        address,
        buyerEmail,
        buyerPhone,
        items: orderItems,
        metrics,
        subTotal: Number(order.total_amount ?? 0),
        pickupLocation,
      });
      awbCode = srResult.awbCode;
      courierName = srResult.courierName;
      trackingUrl = srResult.trackingUrl;
      carrierMode = 'shiprocket_live';
      carrierMeta = {
        shiprocket_order_id: srResult.shiprocketOrderId,
        shiprocket_shipment_id: srResult.shiprocketShipmentId,
      };
    } else {
      const suffix = Date.now().toString(36).toUpperCase().slice(-5);
      awbCode = `GFTAWB-${order.order_number.replace(/[^A-Z0-9]/gi, '').slice(-8)}-${suffix}`;
      courierName = manualCourier || 'Giftology Express (Staging Stub)';
      trackingUrl =
        manualTrackingUrl || `https://giftology.in/track/${encodeURIComponent(awbCode)}`;
      carrierMode = 'staging_stub';
    }

    const nowIso = new Date().toISOString();
    const { data: existingShipment, error: shipFetchErr } = await supabaseAdmin
      .from('shipments')
      .select('id, awb_code, courier_name, tracking_url, status, raw_events')
      .eq('order_id', orderId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (shipFetchErr) {
      return errorResponse(shipFetchErr.message, 500);
    }

    const initialEvent = {
      event: 'shipment_created',
      status: 'dispatched',
      awb_code: awbCode,
      courier_name: courierName,
      mode: carrierMode,
      metrics,
      hide_price_on_invoice: Boolean(order.hide_price_on_invoice),
      created_at: nowIso,
      ...carrierMeta,
    };

    const existingEvents = Array.isArray(existingShipment?.raw_events)
      ? existingShipment.raw_events
      : [];
    const nextEvents = [...existingEvents, initialEvent];

    let savedShipment: Record<string, unknown>;
    if (existingShipment?.id) {
      const { data: updatedShip, error: shipUpdateErr } = await supabaseAdmin
        .from('shipments')
        .update({
          awb_code: awbCode,
          courier_name: courierName,
          tracking_url: trackingUrl,
          status: 'dispatched',
          raw_events: nextEvents,
          updated_at: nowIso,
        })
        .eq('id', existingShipment.id)
        .select('*')
        .single();

      if (shipUpdateErr) {
        return errorResponse(shipUpdateErr.message, 500);
      }
      savedShipment = updatedShip as Record<string, unknown>;
    } else {
      const { data: insertedShip, error: shipInsertErr } = await supabaseAdmin
        .from('shipments')
        .insert({
          order_id: orderId,
          provider: 'shiprocket',
          awb_code: awbCode,
          courier_name: courierName,
          tracking_url: trackingUrl,
          status: 'dispatched',
          raw_events: nextEvents,
        })
        .select('*')
        .single();

      if (shipInsertErr) {
        return errorResponse(shipInsertErr.message, 500);
      }
      savedShipment = insertedShip as Record<string, unknown>;
    }

    const { error: orderUpdateErr } = await supabaseAdmin
      .from('orders')
      .update({
        fulfillment_status: 'dispatched',
        status: 'dispatched',
        updated_at: nowIso,
      })
      .eq('id', orderId);

    if (orderUpdateErr) {
      return errorResponse(orderUpdateErr.message, 500);
    }

    await supabaseAdmin.from('order_status_history').insert({
      order_id: orderId,
      from_status: order.status,
      to_status: 'dispatched',
      actor_id: auth.actorId,
      notes: `Shipment dispatched via ${courierName} · AWB: ${awbCode} (${carrierMode})`,
    });

    await supabaseAdmin.from('admin_activity_logs').insert({
      actor_id: auth.actorId,
      actor_role: auth.role,
      action: 'create_shipment',
      target_table: 'shipments',
      target_id: typeof savedShipment.id === 'string' ? savedShipment.id : null,
      before_state: existingShipment ?? null,
      after_state: savedShipment,
      metadata: {
        order_id: orderId,
        order_number: order.order_number,
        awb_code: awbCode,
        courier_name: courierName,
        carrier_mode: carrierMode,
        hide_price_on_invoice: Boolean(order.hide_price_on_invoice),
        metrics,
      },
    });

    const buyerDispatchResult = await sendBrandedWhatsAppMessage({
      supabaseAdmin,
      recipientPhone: buyerPhone,
      userId: order.user_id,
      templateName: 'gift_dispatched',
      isRecipientMessage: Boolean(order.hide_price_on_invoice && order.send_to_recipient && !buyerPhone),
      orderNumber: order.order_number,
      params: {
        customer_name: buyerProfile?.full_name ?? address.recipient_name ?? 'Valued Guest',
        order_number: order.order_number,
        courier_name: courierName,
        awb_code: awbCode,
        tracking_url: trackingUrl,
        ...(order.hide_price_on_invoice ? {} : { total_amount: Number(order.total_amount ?? 0) }),
      },
      fallbackTitle: `Order ${order.order_number} Dispatched`,
      fallbackBody: `Your gift order ${order.order_number} has been dispatched via ${courierName} (AWB: ${awbCode}).`,
      linkUrl: `/orders/${order.id}/confirmation`,
    });

    const recipientContact = (order.recipient_contact ?? null) as RecipientContactSnapshot | null;
    const recipientPhone = (
      recipientContact?.phone ??
      recipientContact?.recipient_phone ??
      address.recipient_phone ??
      address.phone ??
      ''
    ).trim();

    let recipientDispatchResult = null;
    if (order.send_to_recipient && recipientPhone) {
      recipientDispatchResult = await sendBrandedWhatsAppMessage({
        supabaseAdmin,
        recipientPhone,
        userId: null,
        templateName: 'gift_dispatched',
        isRecipientMessage: true,
        orderNumber: order.order_number,
        params: {
          recipient_name:
            recipientContact?.name ??
            recipientContact?.recipient_name ??
            address.recipient_name ??
            'Friend',
          sender_name: recipientContact?.sender_name ?? buyerProfile?.full_name ?? 'Someone special',
          order_number: order.order_number,
          courier_name: courierName,
          awb_code: awbCode,
          tracking_url: trackingUrl,
        },
        fallbackTitle: 'A Gift Is On Its Way To You',
        fallbackBody: `A curated gift is on the way via ${courierName} (Tracking: ${awbCode}).`,
        linkUrl: trackingUrl,
      });
    }

    return jsonResponse({
      ok: true,
      mode: carrierMode,
      shipment: savedShipment,
      metrics,
      whatsapp: {
        buyer: buyerDispatchResult,
        recipient: recipientDispatchResult,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Shipment creation failed.';
    return errorResponse(message, 500);
  }
});
