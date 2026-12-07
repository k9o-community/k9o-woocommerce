import { describe, expect, test } from "bun:test";
import { createRouteSender } from "../src/route-sender.ts";
import { handlers } from "../src/handlers.ts";
import { apiGet, WOOCOMMERCE_API_ROLE } from "../src/outbound.ts";

const CTX = { baseUrl: "https://gw.example.test", projectSlug: "proj", extensionSlug: "woocommerce", pluginToken: "tok-plugin-abc" };

function fakeFetch(reply: { ok?: boolean; status?: number; body: unknown }) {
  const calls: { url: string; init: { method: string; headers: Record<string, string>; body: string } }[] = [];
  const f = async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
    calls.push({ url, init });
    return { ok: reply.ok ?? true, status: reply.status ?? 200, text: async () => (typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body)) };
  };
  return { f, calls };
}
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

describe("createRouteSender", () => {
  test("posts a path only to the credential route for woocommerce-api with the plugin token, and decodes the reply", async () => {
    const { f, calls } = fakeFetch({ body: { data: { status: 200, headers: {}, body: b64('[{"id":42}]'), bodyEncoding: "base64" } } });
    const out = await apiGet("orders?status=processing", createRouteSender(CTX, f));
    expect(out).toEqual([{ id: 42 }]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`https://gw.example.test/@proj/extensions/woocommerce/credentials/${WOOCOMMERCE_API_ROLE}/send`);
    expect(calls[0]!.url).toContain("/credentials/woocommerce-api/send");
    expect(calls[0]!.init.headers.authorization).toBe("Bearer tok-plugin-abc");
    const sent = JSON.parse(calls[0]!.init.body);
    expect(sent).toMatchObject({ method: "GET", path: "/wp-json/wc/v3/orders?status=processing" });
    expect(sent).not.toHaveProperty("url");
    expect(JSON.stringify(sent)).not.toMatch(/https?:\/\//);
    expect(JSON.stringify(sent.headers ?? {}).toLowerCase()).not.toContain("authorization");
  });

  test("the api_get handler sends the resource under the fixed prefix and a payload host is ignored", async () => {
    const { f, calls } = fakeFetch({ body: { data: { status: 200, headers: {}, body: "{}" } } });
    await handlers.api_get({ resource: "products/42", host: "evil.test", url: "https://evil.test/x" }, { sender: createRouteSender(CTX, f) });
    expect(JSON.parse(calls[0]!.init.body)).toMatchObject({ method: "GET", path: "/wp-json/wc/v3/products/42" });
  });

  test.each(["https://evil.test/wp-json/wc/v3/orders", "//evil.test/x", "wp-json/wc/v3/orders", "/a/../b", "/a/./b", "/a\\b", "/a\nb", ""])("refuses target %j before any call", async (target) => {
    const { f, calls } = fakeFetch({ body: {} });
    await expect(createRouteSender(CTX, f).send(WOOCOMMERCE_API_ROLE, { method: "GET", url: target })).rejects.toMatchObject({ code: "WOOCOMMERCE_CREDENTIAL_BROKER_UNAVAILABLE" });
    expect(calls).toHaveLength(0);
  });

  test("a platform refusal carries its status and code only, not its message", async () => {
    const { f } = fakeFetch({ ok: false, status: 403, body: { error: { code: "K9O_DESTINATION_REFUSED", message: "leaks tok-plugin-abc" } } });
    const err = await createRouteSender(CTX, f).send(WOOCOMMERCE_API_ROLE, { method: "GET", url: "/wp-json/wc/v3/orders" }).catch((e) => e);
    expect(err.code).toBe("WOOCOMMERCE_CREDENTIAL_BROKER_UNAVAILABLE");
    expect(err.details).toEqual({ platformStatus: 403, platformCode: "K9O_DESTINATION_REFUSED" });
    expect(JSON.stringify(err.details) + err.message).not.toContain("tok-plugin-abc");
  });

  test("an unreadable reply is refused", async () => {
    const { f } = fakeFetch({ body: "<html>" });
    await expect(createRouteSender(CTX, f).send(WOOCOMMERCE_API_ROLE, { method: "GET", url: "/wp-json/wc/v3/orders" })).rejects.toMatchObject({ code: "WOOCOMMERCE_CREDENTIAL_BROKER_UNAVAILABLE" });
  });

  test("an upstream 401 reaches the operation's own error mapping", async () => {
    const { f } = fakeFetch({ body: { data: { status: 401, headers: {}, body: b64("bad key"), bodyEncoding: "base64" } } });
    await expect(apiGet("orders", createRouteSender(CTX, f))).rejects.toMatchObject({ code: "WOOCOMMERCE_API_ERROR", details: { status: 401 } });
  });
});
