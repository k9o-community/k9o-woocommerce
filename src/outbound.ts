/**
 * k9o-woocommerce — outbound WooCommerce REST operations behind the
 * credential seam.
 *
 * No code in this file reads, stores, decrypts or forwards a vendor
 * credential, and it never names the store host. Every request is handed to an
 * injected `AuthenticatedSender` which mirrors the platform oracle verb
 * `authenticated_send(role, request)`: the extension builds the canonical
 * request (method, path-relative url, headers, body); the platform attaches the
 * HTTP Basic credential inside its own boundary, sends the request to the store
 * the install's descriptor binds, and returns only the downstream response.
 *
 * That verb is not extension-callable yet, so the production default
 * (`refusingSender`) refuses every call with
 * WOOCOMMERCE_CREDENTIAL_BROKER_UNAVAILABLE. It performs no network I/O.
 *
 * Operation: apiGet (GET /wp-json/wc/v3/<resource>).
 */

import { ExtensionError, WoocommerceErrorCode } from "./error.ts";

// ---------------------------------------------------------------------------
// Seam
// ---------------------------------------------------------------------------

/** Credential role the install descriptor binds for WooCommerce REST calls (http_basic). */
export const WOOCOMMERCE_API_ROLE = "woocommerce-api";

/** Path prefix of the WooCommerce REST API v3. */
export const WC_API_PREFIX = "/wp-json/wc/v3/";

export type SenderRequest = {
  method: string;
  /**
   * Path-relative request target (e.g. `/wp-json/wc/v3/orders/42`). The
   * destination host is bound by the install; a sender must ignore any host.
   */
  url: string;
  headers?: Record<string, string>;
  body?: string;
};

export type SenderResponse = {
  status: number;
  headers: Record<string, string>;
  body: string;
};

/** Mirrors the oracle verb `authenticated_send(role, request)`. */
export interface AuthenticatedSender {
  send(role: string, request: SenderRequest): Promise<SenderResponse>;
}

/** Production default: refuses until the platform verb exists. */
export const refusingSender: AuthenticatedSender = {
  async send(): Promise<SenderResponse> {
    throw new ExtensionError(
      WoocommerceErrorCode.CREDENTIAL_BROKER_UNAVAILABLE,
      "WooCommerce calls require the platform's authenticated-send verb, which is not available yet. " +
        "No request was made.",
    );
  },
};

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const MAX_ERROR_BODY = 500;

function invalid(message: string): ExtensionError {
  return new ExtensionError(WoocommerceErrorCode.VALIDATION_ERROR, message);
}

/**
 * Normalise a resource such as `orders`, `/products/42` or
 * `orders?status=processing` into a path under /wp-json/wc/v3/. A single
 * leading slash is stripped (as before). Anything that could leave that prefix
 * or name a host is rejected.
 */
function resourcePath(resource: unknown): string {
  if (typeof resource !== "string" || resource.trim().length === 0) {
    throw invalid("resource must be a non-empty string.");
  }
  if (CONTROL_CHARS.test(resource)) throw invalid("resource contains control characters.");
  const rel = resource.replace(/^\//, "");
  const qIdx = rel.indexOf("?");
  const pathPart = qIdx === -1 ? rel : rel.slice(0, qIdx);
  if (pathPart.length === 0) throw invalid("resource must name a WooCommerce resource.");
  if (rel.includes("#") || rel.includes("\\") || rel.includes("%2e") || rel.includes("%2E")) {
    throw invalid("resource contains an illegal character.");
  }
  if (pathPart.includes("://") || pathPart.startsWith("/")) {
    throw invalid("resource must be path-relative.");
  }
  if (pathPart.split("/").some((s) => s === ".." || s === ".")) {
    throw invalid("resource must not contain '.' or '..' segments.");
  }
  return `${WC_API_PREFIX}${rel}`;
}

// ---------------------------------------------------------------------------
// apiGet
// ---------------------------------------------------------------------------

function truncate(text: string): string {
  return text.length > MAX_ERROR_BODY ? `${text.slice(0, MAX_ERROR_BODY)}...` : text;
}

/**
 * apiGet — fetch a WooCommerce REST resource (e.g. "orders", "products/42").
 *
 * Non-2xx -> WOOCOMMERCE_API_ERROR with message
 * `WooCommerce API error <status>: <body>` (same text as before).
 */
export async function apiGet<T = unknown>(
  resource: string,
  sender: AuthenticatedSender = refusingSender,
): Promise<T> {
  const url = resourcePath(resource);
  const res = await sender.send(WOOCOMMERCE_API_ROLE, {
    method: "GET",
    url,
    headers: { Accept: "application/json" },
  });

  if (res.status < 200 || res.status >= 300) {
    const text = res.body ? truncate(res.body) : "(unreadable)";
    throw new ExtensionError(
      WoocommerceErrorCode.API_ERROR,
      `WooCommerce API error ${res.status}: ${text}`,
      { status: res.status, path: url },
    );
  }

  try {
    return JSON.parse(res.body) as T;
  } catch {
    throw new ExtensionError(
      WoocommerceErrorCode.API_ERROR,
      `WooCommerce returned a non-JSON response at GET ${url}`,
      { status: res.status, path: url, body: truncate(res.body ?? "") },
    );
  }
}
