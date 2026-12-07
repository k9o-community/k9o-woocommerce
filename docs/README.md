# WooCommerce

Reads orders, products, customers and coupons from a WooCommerce store through the WooCommerce REST API v3.

## Contents

1. [Quick start](#1-quick-start)
2. [What it does and does not do](#2-what-it-does-and-does-not-do)
3. [Requirements](#3-requirements)
4. [Install and configure](#4-install-and-configure)
5. [Troubleshooting](#5-troubleshooting)
6. [What it stores and where it sends data](#6-what-it-stores-and-where-it-sends-data)
7. [Limits](#7-limits)
8. [Placeholders](#8-placeholders)
9. [Where to go next](#9-where-to-go-next)

## 1. Quick start

Install the extension and bind its credential ([Install and configure](#4-install-and-configure)), then call it from server code.

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```ts
import { createClient } from "@k9o/core";

const k9o = createClient({
  baseUrl: "<gateway-url>",
  apiKey: process.env.K9O_API_KEY,
  orgSlug: "<org-slug>",
  projectSlug: "<project-slug>",
});

const result = await k9o.extensions.get("woocommerce").functions.apiGet({ resource: "orders" });
console.log(result);
```

Backend functions are called with the server SDK only. Values in angle brackets are listed in [Placeholders](#8-placeholders).

Each function has a Platform SDK sample (`.ts`) and a curl sample (`.sh`) in [snippets/illustrative/](snippets/illustrative/).

## 2. What it does and does not do

The `api_get` function sends a read request to a path under `/wp-json/wc/v3/` through the platform's authenticated-send route. The platform attaches your REST consumer key and secret as HTTP Basic credentials. The extension never holds or sees them, and it never takes a store URL: the store origin is your binding.

| Function | What it does |
|---|---|
| `api_get` | Reads one WooCommerce REST v3 resource, named in `resource`, for example `orders` or `products/42`. |

It does not:

- Write anything to the store.
- Receive store events. It declares no webhook ingress and no hooks.

## 3. Requirements

- A credential role named `woocommerce-api` (shape `http_basic`), bound to a WooCommerce REST consumer key and secret. You bind the store origin.

## 4. Install and configure

1. Install the extension in your project.
2. Bind the `woocommerce-api` role to your store origin, consumer key and consumer secret.

Settings: none.

Permissions: `egress authenticated_send` on the `woocommerce-api` role only.

## 5. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `WOOCOMMERCE_VALIDATION_ERROR` | `resource` is empty, absolute, or holds `.`, `..`, `#`, a backslash, an encoded dot or a control character. | Pass a relative resource name. |
| `WOOCOMMERCE_API_ERROR` | The store answered with an error status or a body that is not JSON. | Read the status; check the key's read access and the resource name. |
| `WOOCOMMERCE_CREDENTIAL_BROKER_UNAVAILABLE` | The platform's authenticated send did not complete, and no WooCommerce response was received. The error details carry `platformStatus` and `platformCode`. | Check that the role is bound and that the request's host and path are inside the binding. |

## 6. What it stores and where it sends data

The extension declares no tables. The data read from the store is returned to the caller.

It calls one host, the store origin you bind.

## 7. Limits

- One resource per call, read only (`GET`).
- The store's error body in an error is cut at 500 characters.
- Page sizes and rate limits are your store's.

## 8. Placeholders

| Placeholder | Stands for | Where to find it |
|---|---|---|
| <gateway-url> | Base URL of your platform API, scheme and host only | From the operator of your deployment |
| <org-slug> | Your organization's slug | Your organization settings |
| <project-slug> | The project the extension is installed in | Your project settings |
| `$K9O_BASE_URL` | Base URL of your platform API (curl samples) | From the operator of your deployment |
| `$K9O_PROJECT` | The slug of your project (curl samples) | Your project settings |
| `$K9O_API_KEY` | Your project API key, read from the environment | Your project settings |

## 9. Where to go next

- [Extension manifest](../manifest.ts): the functions, permissions and credential roles.
- [License](../LICENSE)
