/**
 * Offline QR Beam Codec (Zero AI, Zero Cloud Quota)
 * Encodes/decodes compact ffbeam://v1:<base64url> payloads for Laptop <-> Phone transfer.
 */

export type QrBeamType = 'timer_preset' | 'tasks' | 'study_note';

export interface QrBeamPayload {
  v: 1;
  type: QrBeamType;
  title: string;
  body: string;
  createdAt: string;
}

const PREFIX = 'ffbeam://v1:';
const MAX_PAYLOAD_BYTES = 1800; // Safe upper bound for crisp phone camera QR scanning

function bytesToBase64Url(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE)));
  }
  return btoa(parts.join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function encodeQrBeamPayload(input: Omit<QrBeamPayload, 'v' | 'createdAt'>): {
  ok: true;
  encoded: string;
  bytes: number;
} | {
  ok: false;
  error: string;
} {
  const payload: QrBeamPayload = {
    v: 1,
    type: input.type,
    title: input.title.trim().slice(0, 120) || 'FocusFlow Beam',
    body: input.body.trim(),
    createdAt: new Date().toISOString(),
  };

  if (!payload.body) {
    return { ok: false, error: 'Add content to beam before generating a QR code.' };
  }

  const rawBytes = new TextEncoder().encode(JSON.stringify(payload));
  if (rawBytes.length > MAX_PAYLOAD_BYTES) {
    return {
      ok: false,
      error: `Payload is too large for reliable offline QR scanning (${rawBytes.length} / ${MAX_PAYLOAD_BYTES} bytes). Shorten the text.`,
    };
  }

  const encoded = `${PREFIX}${bytesToBase64Url(rawBytes)}`;
  return { ok: true, encoded, bytes: rawBytes.length };
}

export function decodeQrBeamPayload(raw: string): {
  ok: true;
  payload: QrBeamPayload;
} | {
  ok: false;
  error: string;
} {
  const trimmed = raw.trim();
  if (!trimmed.startsWith(PREFIX)) {
    return { ok: false, error: 'Invalid beam code. Expected a string starting with ffbeam://v1:.' };
  }

  try {
    const b64 = trimmed.slice(PREFIX.length);
    const bytes = base64UrlToBytes(b64);
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as Partial<QrBeamPayload>;
    if (
      parsed.v !== 1 ||
      (parsed.type !== 'timer_preset' && parsed.type !== 'tasks' && parsed.type !== 'study_note') ||
      typeof parsed.title !== 'string' ||
      typeof parsed.body !== 'string'
    ) {
      return { ok: false, error: 'Beam payload structure is invalid or unsupported.' };
    }
    return {
      ok: true,
      payload: {
        v: 1,
        type: parsed.type,
        title: parsed.title,
        body: parsed.body,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
      },
    };
  } catch {
    return { ok: false, error: 'Could not decode beam payload. Check that the full text was copied.' };
  }
}
