/**
 * Digital Wellbeing 2.0 — Secure App ↔ Extension Bridge Protocol (v2.0)
 * Strict origin allowlist, schema validation, protocol versioning, message/request IDs,
 * duplicate detection, payload byte-size cap, and timestamp freshness checks.
 */

import {
  classifyWellbeingOrigin,
  resolveDefaultOriginEnvironment,
  type OriginEnvironment,
} from './origins.ts';

export const WELLBEING_PROTOCOL_VERSION = 'ff-wb-2.0' as const;
export const MAX_WELLBEING_PAYLOAD_BYTES = 65_536; // 64 KB hard limit
export const MAX_TIMESTAMP_DRIFT_MS = 5 * 60 * 1000; // ±5 minutes

export const SUPPORTED_BRIDGE_MESSAGE_TYPES = [
  'FF_WB_HANDSHAKE_INIT',
  'FF_WB_HANDSHAKE_ACK',
  'FF_WB_FOCUS_STATE',
  'FF_WB_SYNC_RULES',
  'FF_WB_SYNC_BLOCKER',
  'FF_WB_SYNC_PRIVACY',
  'FF_WB_SYNC_FINANCE',
  'FF_WB_CONSUME_CAPTURES',
  'FF_WB_REQUEST_SNAPSHOT',
  'FF_WB_SNAPSHOT_RESPONSE',
  'FF_WB_CLEAR_LOCAL_HISTORY',
  'FF_WB_CLEAR_LOCAL_ACK',
  'FF_WB_PAIR_DEVICE',
  'FF_WB_PAIR_ACK',
  'FF_WB_UNPAIR_DEVICE',
  'FF_WB_UNPAIR_ACK',
  'FF_WB_GOOGLE_AUTH_SESSION',
  'FF_WB_GOOGLE_AUTH_ACK',
  'FF_WB_ACK',
] as const;

export type BridgeMessageType = (typeof SUPPORTED_BRIDGE_MESSAGE_TYPES)[number];

export interface WellbeingBridgeEnvelope<T = Record<string, unknown>> {
  protocol: typeof WELLBEING_PROTOCOL_VERSION;
  type: BridgeMessageType;
  messageId: string;
  requestId?: string;
  timestamp: number;
  sender: 'focusflow_app' | 'focusflow_extension';
  payload: T;
}

export interface ValidationResult<T = Record<string, unknown>> {
  ok: boolean;
  error?: string;
  envelope?: WellbeingBridgeEnvelope<T>;
}

/**
 * Strict allowlist of exact FocusFlow first-party origins.
 * Never authorizes wildcard hosting-provider domains or arbitrary third-party origins.
 */
export function isAllowedWellbeingOrigin(
  origin: string,
  environment: OriginEnvironment = resolveDefaultOriginEnvironment()
): boolean {
  return classifyWellbeingOrigin(origin, environment).valid;
}

export function createBridgeMessageId(prefix = 'msg'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createBridgeEnvelope<T extends Record<string, unknown>>(params: {
  type: BridgeMessageType;
  sender: 'focusflow_app' | 'focusflow_extension';
  payload: T;
  requestId?: string;
  nowMs?: number;
}): WellbeingBridgeEnvelope<T> {
  return {
    protocol: WELLBEING_PROTOCOL_VERSION,
    type: params.type,
    messageId: createBridgeMessageId(params.sender === 'focusflow_app' ? 'app' : 'ext'),
    requestId: params.requestId,
    timestamp: params.nowMs ?? Date.now(),
    sender: params.sender,
    payload: params.payload,
  };
}

/**
 * Ring-buffer duplicate message detector (prevents replay/double processing).
 */
export class MessageDedupeWindow {
  private readonly maxEntries: number;
  private readonly seen = new Set<string>();
  private readonly order: string[] = [];

  constructor(maxEntries = 500) {
    this.maxEntries = maxEntries;
  }

  has(messageId: string): boolean {
    return this.seen.has(messageId);
  }

  record(messageId: string): boolean {
    if (this.seen.has(messageId)) return false;
    this.seen.add(messageId);
    this.order.push(messageId);
    while (this.order.length > this.maxEntries) {
      const oldest = this.order.shift();
      if (oldest) this.seen.delete(oldest);
    }
    return true;
  }
}

const FORBIDDEN_PAYLOAD_KEYS = new Set([
  'firestorePath',
  'collectionPath',
  'uid',
  'userId',
  'authToken',
  'idToken',
  'accessToken',
  'password',
  'rawHtml',
  'fullUrl',
  'queryParams',
  'urlFragment',
  'formContents',
  'pageContent',
  'privateBrowsing',
]);

function containsForbiddenKeys(obj: unknown, depth = 0): boolean {
  if (!obj || typeof obj !== 'object' || depth > 5) return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => containsForbiddenKeys(item, depth + 1));
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (FORBIDDEN_PAYLOAD_KEYS.has(k)) return true;
    if (containsForbiddenKeys(v, depth + 1)) return true;
  }
  return false;
}

/**
 * Validates an incoming bridge message strictly:
 *   1. Origin allowlist check
 *   2. Protocol version check
 *   3. Supported message type check
 *   4. Sender check
 *   5. MessageId + duplicate detection
 *   6. Timestamp freshness (±5 min)
 *   7. Payload byte size (<= 64 KB)
 *   8. Rejection of privileged/arbitrary keys (Firestore paths, UIDs, tokens)
 */
export function validateWellbeingEnvelope(params: {
  origin: string;
  expectedSender: 'focusflow_app' | 'focusflow_extension';
  raw: unknown;
  dedupeWindow?: MessageDedupeWindow;
  nowMs?: number;
}): ValidationResult {
  const { origin, expectedSender, raw, dedupeWindow, nowMs = Date.now() } = params;

  if (!isAllowedWellbeingOrigin(origin)) {
    return { ok: false, error: `Origin not allowlisted: ${origin}` };
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Malformed envelope: expected object' };
  }

  const candidate = raw as Record<string, unknown>;
  if (candidate.protocol !== WELLBEING_PROTOCOL_VERSION) {
    return { ok: false, error: `Unsupported protocol version: ${String(candidate.protocol)}` };
  }

  if (
    typeof candidate.type !== 'string' ||
    !(SUPPORTED_BRIDGE_MESSAGE_TYPES as readonly string[]).includes(candidate.type)
  ) {
    return { ok: false, error: `Unsupported message type: ${String(candidate.type)}` };
  }

  if (candidate.sender !== expectedSender) {
    return { ok: false, error: `Unexpected sender: ${String(candidate.sender)}` };
  }

  if (typeof candidate.messageId !== 'string' || candidate.messageId.length < 4 || candidate.messageId.length > 128) {
    return { ok: false, error: 'Invalid or missing messageId' };
  }

  if (dedupeWindow && dedupeWindow.has(candidate.messageId)) {
    return { ok: false, error: `Duplicate messageId rejected: ${candidate.messageId}` };
  }

  if (
    typeof candidate.timestamp !== 'number' ||
    !Number.isFinite(candidate.timestamp) ||
    Math.abs(nowMs - candidate.timestamp) > MAX_TIMESTAMP_DRIFT_MS
  ) {
    return { ok: false, error: 'Timestamp outside allowed freshness window' };
  }

  if (!candidate.payload || typeof candidate.payload !== 'object' || Array.isArray(candidate.payload)) {
    return { ok: false, error: 'Payload must be a plain object' };
  }

  let serializedBytes = 0;
  try {
    serializedBytes = new TextEncoder().encode(JSON.stringify(candidate)).length;
  } catch {
    return { ok: false, error: 'Payload is not JSON-serializable' };
  }
  if (serializedBytes > MAX_WELLBEING_PAYLOAD_BYTES) {
    return { ok: false, error: `Payload exceeds ${MAX_WELLBEING_PAYLOAD_BYTES} byte limit` };
  }

  if (containsForbiddenKeys(candidate.payload)) {
    return { ok: false, error: 'Payload contains forbidden privileged keys' };
  }

  if (dedupeWindow) {
    dedupeWindow.record(candidate.messageId);
  }

  return {
    ok: true,
    envelope: candidate as unknown as WellbeingBridgeEnvelope,
  };
}
