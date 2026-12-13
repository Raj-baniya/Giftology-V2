export interface PackingSlipHamperComponent {
  title: string;
  quantity: number;
  variantLabel?: string;
}

export interface PackingSlipLineItem {
  id: string;
  title: string;
  variantLabel: string;
  sku?: string | null;
  quantity: number;
  unitPrice: number;
  isHamper?: boolean;
  hamperBoxTitle?: string | null;
  hamperComponents?: PackingSlipHamperComponent[];
  personalizationNotes?: string | null;
  qaChecklist?: string[];
}

export interface PackingSlipAddress {
  streetLine1: string;
  streetLine2?: string | null;
  landmark?: string | null;
  city: string;
  state: string;
  pincode: string;
  country?: string | null;
}

export interface PackingSlipInput {
  orderId: string;
  orderNumber: string;
  createdAt: string;
  scheduledDeliveryDate?: string | null;
  deliverySlot?: string | null;
  hidePriceOnInvoice: boolean;
  isGift: boolean;
  isAddresslessGift?: boolean;
  recipientName: string;
  recipientPhone?: string | null;
  senderName?: string | null;
  shippingAddress: PackingSlipAddress | null;
  giftMessage?: string | null;
  boxAssemblyInstructions?: string[];
  items: PackingSlipLineItem[];
  subtotalAmount: number;
  discountAmount: number;
  shippingAmount: number;
  taxAmount: number;
  totalAmount: number;
  unwrapToken?: string | null;
}

export interface SanitizedPackingSlipLineItem {
  id: string;
  title: string;
  variantLabel: string;
  sku: string | null;
  quantity: number;
  unitPrice: number | null;
  lineTotal: number | null;
  isHamper: boolean;
  hamperBoxTitle: string | null;
  hamperComponents: Array<{
    title: string;
    quantity: number;
    variantLabel: string;
  }>;
  personalizationNotes: string | null;
  qaChecklist: string[];
}

export interface SanitizedPackingSlip {
  orderId: string;
  orderNumber: string;
  createdAt: string;
  scheduledDeliveryDate: string | null;
  deliverySlot: string | null;
  priceHidden: boolean;
  isGift: boolean;
  isAddresslessGift: boolean;
  recipientName: string;
  recipientPhone: string | null;
  senderName: string | null;
  shippingAddress: {
    streetLine1: string;
    streetLine2: string | null;
    landmark: string | null;
    city: string;
    state: string;
    pincode: string;
    country: string;
  } | null;
  giftMessage: string | null;
  boxAssemblyInstructions: string[];
  items: SanitizedPackingSlipLineItem[];
  subtotalAmount: number | null;
  discountAmount: number | null;
  shippingAmount: number | null;
  taxAmount: number | null;
  orderTotal: number | null;
  qaCheckboxes: string[];
  unwrapToken: string | null;
}

function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

function cleanOptionalText(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Transforms an order into a workshop-ready packing slip payload.
 * When `hidePriceOnInvoice === true`, strictly omits all unit prices,
 * line totals, subtotal, discount, shipping, tax, and order total.
 */
export function buildPackingSlipData(input: PackingSlipInput): SanitizedPackingSlip {
  const hidePrice = Boolean(input.hidePriceOnInvoice);

  const items: SanitizedPackingSlipLineItem[] = input.items.map((item) => {
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    const safeUnitPrice = roundCurrency(Number(item.unitPrice) || 0);
    const hamperComponents = (item.hamperComponents ?? []).map((comp) => ({
      title: comp.title.trim(),
      quantity: Math.max(1, Math.floor(Number(comp.quantity) || 1)),
      variantLabel: cleanOptionalText(comp.variantLabel) ?? 'Standard',
    }));

    const itemQa: string[] =
      item.qaChecklist && item.qaChecklist.length > 0
        ? [...item.qaChecklist]
        : [
            item.isHamper
              ? `Verified all ${hamperComponents.length || qty} hamper components & box fill`
              : `Verified SKU & physical finish (Qty ${qty})`,
            ...(cleanOptionalText(item.personalizationNotes)
              ? ['Verified engraving / personalization match against approved proof']
              : []),
          ];

    return {
      id: item.id,
      title: item.title.trim(),
      variantLabel: cleanOptionalText(item.variantLabel) ?? 'Standard',
      sku: cleanOptionalText(item.sku),
      quantity: qty,
      unitPrice: hidePrice ? null : safeUnitPrice,
      lineTotal: hidePrice ? null : roundCurrency(safeUnitPrice * qty),
      isHamper: Boolean(item.isHamper),
      hamperBoxTitle: cleanOptionalText(item.hamperBoxTitle),
      hamperComponents,
      personalizationNotes: cleanOptionalText(item.personalizationNotes),
      qaChecklist: itemQa,
    };
  });

  const baseInstructions = (input.boxAssemblyInstructions ?? [])
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (baseInstructions.length === 0) {
    if (input.isGift) {
      baseInstructions.push('Remove all retail price tags & barcode stickers before sealing.');
      baseInstructions.push('Line outer gift box with archival tissue and satin ribbon wrap.');
    } else {
      baseInstructions.push('Pack securely in corrugated protective mailer with shock fill.');
    }
    if (cleanOptionalText(input.unwrapToken)) {
      baseInstructions.push('Insert printed Dynamic QR Greeting Card on top of tissue layer.');
    }
  }

  const qaCheckboxes: string[] = [
    'All line items & quantities verified against order',
    'Outer box, ribbon & protective cushioning inspected',
    ...(items.some((i) => i.personalizationNotes !== null)
      ? ['Personalization spelling, photo & placement QA passed']
      : []),
    ...(cleanOptionalText(input.giftMessage) || cleanOptionalText(input.unwrapToken)
      ? ['Gift message card & QR Unwrap sheet enclosed']
      : []),
    hidePrice
      ? 'Price-hidden gift slip verified (ZERO prices printed)'
      : 'Invoice amounts verified against order total',
  ];

  const normalizedAddress = input.shippingAddress
    ? {
        streetLine1: input.shippingAddress.streetLine1.trim(),
        streetLine2: cleanOptionalText(input.shippingAddress.streetLine2),
        landmark: cleanOptionalText(input.shippingAddress.landmark),
        city: input.shippingAddress.city.trim(),
        state: input.shippingAddress.state.trim(),
        pincode: input.shippingAddress.pincode.trim(),
        country: cleanOptionalText(input.shippingAddress.country) ?? 'India',
      }
    : null;

  return {
    orderId: input.orderId,
    orderNumber: input.orderNumber,
    createdAt: input.createdAt,
    scheduledDeliveryDate: cleanOptionalText(input.scheduledDeliveryDate),
    deliverySlot: cleanOptionalText(input.deliverySlot),
    priceHidden: hidePrice,
    isGift: Boolean(input.isGift),
    isAddresslessGift: Boolean(input.isAddresslessGift),
    recipientName: cleanOptionalText(input.recipientName) ?? 'Recipient',
    recipientPhone: cleanOptionalText(input.recipientPhone),
    senderName: cleanOptionalText(input.senderName),
    shippingAddress: normalizedAddress,
    giftMessage: cleanOptionalText(input.giftMessage),
    boxAssemblyInstructions: baseInstructions,
    items,
    subtotalAmount: hidePrice ? null : roundCurrency(input.subtotalAmount),
    discountAmount: hidePrice ? null : roundCurrency(input.discountAmount),
    shippingAmount: hidePrice ? null : roundCurrency(input.shippingAmount),
    taxAmount: hidePrice ? null : roundCurrency(input.taxAmount),
    orderTotal: hidePrice ? null : roundCurrency(input.totalAmount),
    qaCheckboxes,
    unwrapToken: cleanOptionalText(input.unwrapToken),
  };
}
