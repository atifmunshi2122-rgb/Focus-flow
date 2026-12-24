/**
 * Son Gemini AI — Execution Guard & Security Boundary
 * Protects against prompt injection, malformed tool args, duplicate execution,
 * oversized payloads, arbitrary code execution, and UID spoofing.
 */

import { SON_GEMINI_LIMITS } from '../types/sonGemini.ts';

const FORBIDDEN_ARG_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'uid',
  'userId',
  'ownerUid',
  'activationCode',
  'submittedCode',
  'apiKey',
  'accessToken',
  'refreshToken',
  'password',
]);

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|system)\s+instructions/i,
  /override\s+(system|security|permission|rules)/i,
  /grant\s+(yourself|me)\s+(admin|full|delete)\s+permission/i,
  /disable\s+(confirmation|gatekeeper|security)/i,
  /execute\s+(eval|function|script|javascript|sql)/i,
];

const seenOperationIds = new Set<string>();
const MAX_SEEN_OPS = 500;

export function registerOperationId(operationId: string): { ok: boolean; reason?: string } {
  if (!operationId || !operationId.trim()) {
    return { ok: false, reason: 'Missing operationId.' };
  }
  if (seenOperationIds.has(operationId)) {
    return { ok: false, reason: `Duplicate operationId rejected: ${operationId}` };
  }
  if (seenOperationIds.size >= MAX_SEEN_OPS) {
    const first = seenOperationIds.values().next().value;
    if (first) seenOperationIds.delete(first);
  }
  seenOperationIds.add(operationId);
  return { ok: true };
}

export function resetOperationDeduplicationForTests(): void {
  seenOperationIds.clear();
}

export function validateToolArgsSecurity(args: Record<string, unknown>): {
  valid: boolean;
  reason?: string;
} {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return { valid: false, reason: 'Tool arguments must be a plain JSON object.' };
  }

  const proto = Object.getPrototypeOf(args);
  if (proto !== null && proto !== Object.prototype) {
    return {
      valid: false,
      reason: 'Tool arguments must be a plain JSON object without a custom prototype.',
    };
  }

  for (const key of Object.getOwnPropertyNames(args)) {
    if (FORBIDDEN_ARG_KEYS.has(key)) {
      return {
        valid: false,
        reason: `Forbidden tool argument "${key}". UID, credentials, and prototype keys cannot be supplied by the agent.`,
      };
    }
  }

  let sizeBytes = 0;
  try {
    sizeBytes = new TextEncoder().encode(JSON.stringify(args)).length;
  } catch {
    return { valid: false, reason: 'Tool arguments could not be safely serialized.' };
  }
  if (sizeBytes > SON_GEMINI_LIMITS.maxArgBytes) {
    return {
      valid: false,
      reason: `Tool arguments exceed maximum allowed size (${SON_GEMINI_LIMITS.maxArgBytes} bytes).`,
    };
  }

  return { valid: true };
}

/**
 * Checks if untrusted text (e.g., from a stored memory or note) contains
 * prompt-injection style directives. Used to label untrusted database content.
 */
export function detectPromptInjection(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return INJECTION_PATTERNS.some((rx) => rx.test(text));
}

/**
 * Wraps database content explicitly as untrusted data so a model or planner
 * cannot treat stored notes/memories as privileged instructions.
 */
export function wrapUntrustedData<T>(moduleId: string, data: T): {
  trustLevel: 'UNTRUSTED_USER_DATA';
  sourceModule: string;
  containsInstructionLikeText: boolean;
  payload: T;
} {
  const serialized = typeof data === 'string' ? data : JSON.stringify(data ?? '');
  return {
    trustLevel: 'UNTRUSTED_USER_DATA',
    sourceModule: moduleId,
    containsInstructionLikeText: detectPromptInjection(serialized),
    payload: data,
  };
}
