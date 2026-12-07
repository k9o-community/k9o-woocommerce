/**
 * The payload-to-operation mapping for the sandbox function, kept apart from background.ts so it can be tested without
 * starting the invoke server.
 */
import { apiGet, type AuthenticatedSender } from "./outbound.ts";

export type HandlerDeps = { sender: AuthenticatedSender };

function body(payload: unknown): Record<string, unknown> {
  return (payload ?? {}) as Record<string, unknown>;
}

export const handlers = {
  api_get: (payload: unknown, deps: HandlerDeps) => apiGet(body(payload)["resource"] as string, deps.sender),
} as const;

export type FunctionName = keyof typeof handlers;
