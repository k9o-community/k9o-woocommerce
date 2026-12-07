/**
 * k9o-woocommerce: install and webhooks are not handled here.
 *
 * No extension holds a vendor credential, at install, at rest or at use. The
 * platform attaches the WooCommerce REST credential (HTTP Basic) to outbound
 * calls, binds the store destination, and the gateway verifies inbound webhook
 * signatures at runtime. The verb that does the sending is not extension-
 * callable yet, so install, webhook handling and the outbound operations in
 * outbound.ts refuse with WOOCOMMERCE_CREDENTIAL_BROKER_UNAVAILABLE.
 *
 * What remains is credential-free: the request builders/validators in
 * outbound.ts and the webhook normalisers in webhook.ts.
 */

import { ExtensionError, WoocommerceErrorCode } from "./error.ts";

/** Why every credential-handling entry point refuses. */
export const RETIRED_MESSAGE =
  "WooCommerce install and webhook handling are retired until the platform's credential service is available. An extension may not hold a consumer credential or a webhook signing secret, so authenticated send must run in the platform and webhook signatures are verified by the gateway, which does not offer the extension-callable verb yet (ruling 2026-10-10).";

export type {
  OrderEvent,
  ProductEvent,
  WebhookHandlePayload,
  WebhookHandleResult,
} from "./webhook.ts";
export { normaliseWebhook, normaliseOrderEvent, normaliseProductEvent } from "./webhook.ts";

// Outbound operations (behind the authenticated-send seam; refuse by default).
export {
  apiGet,
  refusingSender,
  WOOCOMMERCE_API_ROLE,
  type AuthenticatedSender,
  type SenderRequest,
  type SenderResponse,
} from "./outbound.ts";

function retired(): ExtensionError {
  return new ExtensionError(WoocommerceErrorCode.CREDENTIAL_BROKER_UNAVAILABLE, RETIRED_MESSAGE);
}

/** Retired: refuses. The store URL and credential are bound by the platform, not taken here. */
export async function install(..._args: unknown[]): Promise<never> {
  throw retired();
}

/** Retired: nothing is held, so there is nothing to clear. */
export function uninstall(): void {}

/** Retired: refuses. At runtime the gateway verifies webhook signatures. */
export async function handleWebhook(..._args: unknown[]): Promise<never> {
  throw retired();
}
