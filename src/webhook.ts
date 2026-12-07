/**
 * Pure WooCommerce webhook normalisers. They hold no credential and verify
 * nothing: at runtime the gateway verifies X-WC-Webhook-Signature before a
 * delivery reaches any code. Nothing here is wired to an entry point.
 */

export type OrderEvent = {
  eventId: string;
  topic: string;
  orderId: number;
  orderNumber: string;
  status: string;
  totalAmount: string;
  currency: string;
  customerEmail: string;
  createdAt: string;
  raw: Record<string, unknown>;
};

export type ProductEvent = {
  eventId: string;
  topic: string;
  productId: number;
  name: string;
  type: string;
  status: string;
  price: string;
  stockStatus: string;
  raw: Record<string, unknown>;
};

export type WebhookHandlePayload = {
  headers: Record<string, string | undefined>;
  rawBody: string;
};

export type WebhookHandleResult =
  | { accepted: true; eventType: "order"; event: OrderEvent }
  | { accepted: true; eventType: "product"; event: ProductEvent }
  | { accepted: true; eventType: "customer"; event: Record<string, unknown> }
  | { accepted: true; eventType: "unknown"; topic: string }
  | { accepted: false; reason: string };

function headerValue(headers: Record<string, string | undefined>, name: string): string {
  const want = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === want && v !== undefined) return String(v);
  }
  return "";
}

/**
 * normaliseWebhook — classify the topic (X-WC-Webhook-Topic) and parse the
 * body into a typed event. WooCommerce sends one event per POST.
 * No signature check: the gateway already verified the delivery.
 */
export function normaliseWebhook(payload: WebhookHandlePayload): WebhookHandleResult {
  const topic = headerValue(payload.headers, "x-wc-webhook-topic");
  const deliveryId = headerValue(payload.headers, "x-wc-webhook-delivery-id");

  let parsed: Record<string, unknown>;
  try {
    const v: unknown = JSON.parse(payload.rawBody);
    if (v === null || typeof v !== "object" || Array.isArray(v)) {
      return { accepted: false, reason: "invalid JSON body" };
    }
    parsed = v as Record<string, unknown>;
  } catch {
    return { accepted: false, reason: "invalid JSON body" };
  }

  if (topic.startsWith("order.")) {
    return { accepted: true, eventType: "order", event: normaliseOrderEvent(deliveryId, topic, parsed) };
  }
  if (topic.startsWith("product.")) {
    return { accepted: true, eventType: "product", event: normaliseProductEvent(deliveryId, topic, parsed) };
  }
  if (topic.startsWith("customer.")) {
    return { accepted: true, eventType: "customer", event: parsed };
  }
  return { accepted: true, eventType: "unknown", topic };
}

export function normaliseOrderEvent(
  eventId: string,
  topic: string,
  raw: Record<string, unknown>,
): OrderEvent {
  const billing = (raw["billing"] as Record<string, unknown> | undefined) ?? {};
  return {
    eventId,
    topic,
    orderId: Number(raw["id"] ?? 0),
    orderNumber: String(raw["number"] ?? raw["id"] ?? ""),
    status: String(raw["status"] ?? ""),
    totalAmount: String(raw["total"] ?? "0"),
    currency: String(raw["currency"] ?? "USD"),
    customerEmail: String(billing["email"] ?? ""),
    createdAt: String(raw["date_created"] ?? new Date().toISOString()),
    raw,
  };
}

export function normaliseProductEvent(
  eventId: string,
  topic: string,
  raw: Record<string, unknown>,
): ProductEvent {
  return {
    eventId,
    topic,
    productId: Number(raw["id"] ?? 0),
    name: String(raw["name"] ?? ""),
    type: String(raw["type"] ?? "simple"),
    status: String(raw["status"] ?? "publish"),
    price: String(raw["price"] ?? "0"),
    stockStatus: String(raw["stock_status"] ?? "instock"),
    raw,
  };
}
