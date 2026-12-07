/**
 * k9o-woocommerce — WooCommerce REST API connector, NOT INSTALLABLE in this
 * version.
 *
 * CREDENTIAL CUSTODY: this package holds no vendor
 * credential, at install, at rest or at use, and no webhook signing secret. It
 * declares the role it needs (`woocommerce-api`, shape `http_basic`: the
 * WooCommerce REST consumer key + secret sent as HTTP Basic). The platform
 * attaches the credential and binds the customer's store as the destination;
 * the extension builds a path-relative request (`/wp-json/wc/v3/...`) and
 * never takes the store URL. The authenticated-send verb is not
 * extension-callable yet, so every outbound call refuses with
 * WOOCOMMERCE_CREDENTIAL_BROKER_UNAVAILABLE (src/outbound.ts). Install and
 * inbound webhook handling are retired; the gateway verifies webhook
 * signatures at runtime. The credential-free normalisers in src/webhook.ts are
 * kept, unwired.
 *
 * No `hooks` and no webhook ingress are declared.
 *
 * Surfaces:
 *   - Runtime API `/api/woocommerce` (OpenAPI spec at ./openapi.yaml).
 *
 * No schema and no tables: nothing is persisted. The four tables that were declared
 * (events, orders, products, sync state) were never written by any code, so they are removed.
 */

import type { Manifest } from "@k9o/extension-manifest";
import { MANIFEST_VERSION_V2_LAUNCH } from "@k9o/extension-manifest";

export const manifest: Manifest = {
  manifest_version: MANIFEST_VERSION_V2_LAUNCH,
  slug: "woocommerce",
  name: "WooCommerce",
  version: "1.0.1",
  publisher: {
    name: "Kilimanjaro",
    url: "https://kilimanjaro.dev"
  },
  description:
    "WooCommerce REST API integration: order, product, customer, coupon CRUD — with self-hosted WordPress + WooCommerce plugin support and inbound webhooks for Pathmaker Workflow triggers (fraud check, fulfilment, notifications).",
  permissions: [
    { domain: "egress", action: "authenticated_send", qualifier: ["woocommerce-api"] },
  ],
  requires: [
    {
      role: "woocommerce-api",
      issuer: "operator-endpoint",
      shape: "http_basic",
      purpose:
        "Reads orders, products, customers and coupons from the connected store. HTTP Basic, REST consumer key and secret; the operator binds the store origin.",
    },
  ],
  surfaces: {
    console: null,
    runtime_api: { spec: "./openapi.yaml" },
    background_logic: {
      runtime_tier: "wasm",
      functions: [
        { name: "api_get", runtime: "bun", tier: "sandbox", entry_point: "src/background.ts", description: "Reads one WooCommerce REST v3 resource (for example orders or products/42) from the connected store." },
      ],
    },
  },
  attribution: {
    built_by: "Kilimanjaro",
    function_category: "payment-commerce",
  },
};
