/**
 * ExtensionError — typed error envelope per broadcast-011 Rule 2 cement.
 *
 * Extension-emitted errors carry a typed `<SLUG_SCREAMING>_*` code via the
 * envelope shape declared in openapi.yaml K9oErrorEnvelope component.
 * ExtensionError extends Error and preserves the original message, so
 * `.rejects.toThrow("<message>")` assertions keep working.
 *
 *  - Extension errors use the `WOOCOMMERCE_*` prefix in the code field.
 *  - Gateway-substrate errors use `K9O_*` (the extension does not emit those).
 */

export class ExtensionError extends Error {
  constructor(
    public readonly code: string,
    message?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message ?? code);
    this.name = "ExtensionError";
  }
}

/** WOOCOMMERCE_* codes emitted by src/outbound.ts and the retired entry points in src/main.ts. */
export const WoocommerceErrorCode = {
  VALIDATION_ERROR: "WOOCOMMERCE_VALIDATION_ERROR",
  API_ERROR: "WOOCOMMERCE_API_ERROR",
  CREDENTIAL_BROKER_UNAVAILABLE: "WOOCOMMERCE_CREDENTIAL_BROKER_UNAVAILABLE",
} as const;
