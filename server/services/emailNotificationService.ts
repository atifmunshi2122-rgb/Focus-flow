import crypto from 'crypto';
import nodemailer from 'nodemailer';
import type { Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore, hasServiceAccountCredentials } from '../firebaseAdmin.js';

export type EmailProviderKind = 'gmail' | 'resend' | 'webhook' | 'unconfigured';

export type EmailDeliveryStatus =
  | 'queued'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'cancelled'
  | 'skipped_unconfigured'
  | 'skipped_unverified'
  | 'skipped_preference';

export type EmailTemplateKey =
  | 'personal_message'
  | 'couple_vault_event'
  | 'study_squad_event'
  | 'xp_milestone'
  | 'level_up'
  | 'rank_up'
  | 'mission_special_new'
  | 'mission_deadline_24h'
  | 'mission_completed'
  | 'syllabus_milestone'
  | 'study_goal_completed'
  | 'achievement_badge'
  | 'streak_milestone'
  | 'boss_defeated'
  | 'dungeon_completed'
  | 'fitness_passport_stamp'
  | 'daily_digest'
  | 'weekly_digest'
  | 'monthly_digest'
  | 'security_alert'
  | 'account_deletion_confirmation';

export interface EmailOutboxRecord {
  id: string;
  ownerUid: string;
  toEmail: string;
  emailVerified: boolean;
  templateKey: EmailTemplateKey;
  subject: string;
  htmlBody: string;
  textBody: string;
  deepLinkUrl: string;
  mandatory: boolean;
  status: EmailDeliveryStatus;
  provider: EmailProviderKind;
  providerMessageId?: string | null;
  idempotencyKey: string;
  attemptCount: number;
  maxAttempts: number;
  leaseExpiresAt?: string | null;
  lastError?: string | null;
  nextRetryAt?: string | null;
  sentAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EmailSendInput {
  ownerUid: string;
  toEmail: string | null | undefined;
  emailVerified: boolean;
  templateKey: EmailTemplateKey;
  context: {
    title: string;
    message: string;
    actorName?: string;
    highlightValue?: string;
    deepLinkUrl?: string;
    categoryLabel?: string;
    occurredAt?: string;
  };
  /** Optional pre-rendered rich HTML/text payload (used by Daily/Weekly/Monthly digests). */
  preRendered?: {
    subject: string;
    htmlBody: string;
    textBody: string;
    deepLinkUrl?: string;
  };
  idempotencyKey: string;
  mandatory?: boolean;
  emailEnabled?: boolean;
  categoryEmailEnabled?: boolean;
  now?: Date;
}

export interface EmailSendResult {
  id: string;
  status: EmailDeliveryStatus;
  provider: EmailProviderKind;
  deduped: boolean;
  providerMessageId?: string | null;
  error?: string | null;
}

function normalizeGmailAppPassword(raw?: string): string {
  return (raw || '').replace(/\s+/g, '').trim();
}

function resolveGmailPort(): { port: number; secure: boolean } {
  const raw = Number(process.env.GMAIL_SMTP_PORT?.trim() || '465');
  if (raw === 587) return { port: 587, secure: false };
  return { port: 465, secure: true };
}

function formatGmailFromAddress(gmailUser: string): string {
  const displayName = (process.env.EMAIL_FROM_NAME?.trim() || 'FocusFlow').replace(/[<>"]/g, '');
  return `${displayName} <${gmailUser}>`;
}

export function classifyEmailDeliveryError(err: unknown): {
  kind: 'auth' | 'quota' | 'rate_limit' | 'transient';
  retryable: boolean;
  backoffMsOverride?: number;
  safeMessage: string;
} {
  const rawMsg = err instanceof Error ? err.message : String(err || 'Email delivery failed');
  // Redact anything that looks like credentials or long tokens
  const safeMessage = rawMsg
    .replace(/(pass(word)?|app.?password|token|secret)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
    .slice(0, 400);

  if (/EAUTH|\b535\b|Invalid login|Username and Password not accepted|BadCredentials/i.test(rawMsg)) {
    return { kind: 'auth', retryable: false, safeMessage };
  }
  if (/Daily user sending limit|5\.4\.5|exceeded.*limit|quota/i.test(rawMsg)) {
    return { kind: 'quota', retryable: true, backoffMsOverride: 60 * 60_000, safeMessage };
  }
  if (/\b421\b|\b450\b|\b454\b|\b429\b|rate.?limit|Too many login attempts|try again later/i.test(rawMsg)) {
    return { kind: 'rate_limit', retryable: true, backoffMsOverride: 15 * 60_000, safeMessage };
  }
  return { kind: 'transient', retryable: true, safeMessage };
}

export function getEmailProviderConfig(): {
  provider: EmailProviderKind;
  configured: boolean;
  fromAddress: string | null;
  missingEnv: string[];
} {
  const requested = (process.env.EMAIL_PROVIDER?.trim().toLowerCase() || '') as EmailProviderKind | '';
  const gmailUser = process.env.GMAIL_SMTP_USER?.trim() || '';
  const gmailPass = normalizeGmailAppPassword(process.env.GMAIL_APP_PASSWORD);
  const resendKey = process.env.RESEND_API_KEY?.trim() || '';
  const fromAddress = process.env.EMAIL_FROM?.trim() || null;
  const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim() || '';

  const checkGmail = () => {
    if (gmailUser && gmailPass && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmailUser)) {
      return { provider: 'gmail' as const, configured: true, fromAddress: formatGmailFromAddress(gmailUser), missingEnv: [] };
    }
    const missing: string[] = [];
    if (!gmailUser || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmailUser)) missing.push('GMAIL_SMTP_USER');
    if (!gmailPass) missing.push('GMAIL_APP_PASSWORD');
    return { provider: 'unconfigured' as const, configured: false, fromAddress: null, missingEnv: missing };
  };

  const checkResend = () => {
    if (resendKey && fromAddress) {
      return { provider: 'resend' as const, configured: true, fromAddress, missingEnv: [] };
    }
    const missing: string[] = [];
    if (!resendKey) missing.push('RESEND_API_KEY');
    if (!fromAddress) missing.push('EMAIL_FROM');
    return { provider: 'unconfigured' as const, configured: false, fromAddress: null, missingEnv: missing };
  };

  const checkWebhook = () => {
    if (webhookUrl) {
      return { provider: 'webhook' as const, configured: true, fromAddress: fromAddress || 'noreply@focusflow.app', missingEnv: [] };
    }
    return { provider: 'unconfigured' as const, configured: false, fromAddress: null, missingEnv: ['EMAIL_WEBHOOK_URL'] };
  };

  // Explicit EMAIL_PROVIDER selection (fail closed if selected provider is missing creds)
  if (requested === 'gmail') return checkGmail();
  if (requested === 'resend') return checkResend();
  if (requested === 'webhook') return checkWebhook();

  // Backward-compatible auto-detection when EMAIL_PROVIDER is unset
  if (resendKey && fromAddress) return checkResend();
  if (gmailUser && gmailPass) return checkGmail();
  if (webhookUrl) return checkWebhook();

  const missing: string[] = [];
  if (!resendKey) missing.push('RESEND_API_KEY');
  if (!fromAddress) missing.push('EMAIL_FROM');
  return { provider: 'unconfigured', configured: false, fromAddress: null, missingEnv: missing };
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidEmailAddress(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function sanitizeAppUrl(url?: string): string {
  const base = (process.env.APP_PUBLIC_URL || 'https://focus-flow-by-atif.vercel.app').replace(/\/+$/, '');
  if (!url) return base;
  if (url.startsWith('/')) return `${base}${url}`;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    // fallback to base
  }
  return base;
}

export function deterministicEmailId(ownerUid: string, idempotencyKey: string): string {
  return `eml_${crypto.createHash('sha256').update(`${ownerUid}:${idempotencyKey}`).digest('hex').slice(0, 28)}`;
}

/**
 * Globally unique, PII-safe provider Idempotency-Key (for Resend / webhook providers).
 * Guarantees two different users can NEVER collide at the provider even if they pass the
 * same logical event/period idempotencyKey.
 */
export function buildProviderIdempotencyKey(ownerUid: string, idempotencyKey: string): string {
  const uidHash = crypto.createHash('sha256').update(ownerUid).digest('hex').slice(0, 16);
  const raw = `u_${uidHash}:${idempotencyKey}`;
  return raw.length <= 240 ? raw : `u_${uidHash}:${crypto.createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 40)}`;
}

export function renderEmailTemplate(
  templateKey: EmailTemplateKey,
  context: EmailSendInput['context']
): { subject: string; htmlBody: string; textBody: string; deepLinkUrl: string } {
  const safeLink = sanitizeAppUrl(context.deepLinkUrl);
  const title = String(context.title || 'FocusFlow Notification').trim();
  const message = String(context.message || '').trim();
  const category = String(context.categoryLabel || templateKey.replace(/_/g, ' ')).trim();
  const isSpecialSyllabus100 =
    templateKey === 'syllabus_milestone' && /100%/.test(`${title} ${context.highlightValue || ''}`);

  const subjectPrefix =
    templateKey === 'security_alert' || templateKey === 'account_deletion_confirmation'
      ? '[FocusFlow Security]'
      : isSpecialSyllabus100
        ? '[Congratulations]'
        : '[FocusFlow]';
  const subject = `${subjectPrefix} ${title}`.slice(0, 180);

  const highlightBlock = context.highlightValue
    ? `<div style="margin:16px 0;padding:12px 16px;border-radius:10px;background:#1e293b;color:#38bdf8;font-size:18px;font-weight:700;">${escapeHtml(context.highlightValue)}</div>`
    : '';

  const htmlBody = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;background:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#e2e8f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#111827;border:1px solid #1f2937;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:20px 24px;background:linear-gradient(135deg,#0f172a,#1e293b);border-bottom:1px solid #1f2937;">
        <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#38bdf8;font-weight:700;">${escapeHtml(category)}</div>
        <h1 style="margin:6px 0 0;font-size:20px;color:#f8fafc;">${escapeHtml(title)}</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#cbd5e1;">${escapeHtml(message)}</p>
        ${highlightBlock}
        ${context.actorName ? `<p style="margin:8px 0 0;font-size:12px;color:#94a3b8;">Triggered by: ${escapeHtml(context.actorName)}</p>` : ''}
        <div style="margin-top:24px;">
          <a href="${escapeHtml(safeLink)}" style="display:inline-block;padding:10px 18px;background:#0ea5e9;color:#0f172a;text-decoration:none;border-radius:8px;font-weight:700;font-size:13px;">Open in FocusFlow</a>
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 24px;border-top:1px solid #1f2937;font-size:11px;color:#64748b;">
        ${
          templateKey === 'security_alert' || templateKey === 'account_deletion_confirmation'
            ? 'This is a mandatory FocusFlow security notice and cannot be disabled through notification preferences.'
            : 'You are receiving this email based on your FocusFlow notification preferences. Manage preferences in Settings → Notifications.'
        }
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textBody = [
    `${category.toUpperCase()}: ${title}`,
    '',
    message,
    context.highlightValue ? `Highlight: ${context.highlightValue}` : '',
    context.actorName ? `Triggered by: ${context.actorName}` : '',
    '',
    `Open in FocusFlow: ${safeLink}`,
    '',
    templateKey === 'security_alert' || templateKey === 'account_deletion_confirmation'
      ? 'Mandatory FocusFlow security notice.'
      : 'Manage preferences in Settings -> Notifications.',
  ]
    .filter(Boolean)
    .join('\n');

  return { subject, htmlBody, textBody, deepLinkUrl: safeLink };
}

export interface EmailProviderTransport {
  send(params: {
    to: string;
    from: string;
    subject: string;
    html: string;
    text: string;
    idempotencyKey: string;
  }): Promise<{ messageId: string | null }>;
}

const defaultMemoryOutbox = new Map<string, EmailOutboxRecord>();
const memoryClaimLocks = new Set<string>();
const EMAIL_SEND_LEASE_MS = 5 * 60_000;

export function clearMemoryEmailOutboxForTesting(): void {
  defaultMemoryOutbox.clear();
  memoryClaimLocks.clear();
}

function createDefaultTransport(): { provider: EmailProviderKind; from: string | null; transport: EmailProviderTransport | null } {
  const cfg = getEmailProviderConfig();
  if (!cfg.configured) {
    return { provider: 'unconfigured', from: null, transport: null };
  }
  if (cfg.provider === 'gmail') {
    const gmailUser = process.env.GMAIL_SMTP_USER!.trim();
    const gmailPass = normalizeGmailAppPassword(process.env.GMAIL_APP_PASSWORD);
    const { port, secure } = resolveGmailPort();
    return {
      provider: 'gmail',
      from: cfg.fromAddress,
      transport: {
        async send({ to, from, subject, html, text, idempotencyKey }) {
          const transporter = nodemailer.createTransport({
            host: 'smtp.gmail.com',
            port,
            secure,
            requireTLS: !secure,
            pool: false,
            connectionTimeout: 10_000,
            greetingTimeout: 10_000,
            socketTimeout: 15_000,
            tls: {
              minVersion: 'TLSv1.2',
            },
            auth: {
              user: gmailUser,
              pass: gmailPass,
            },
          });
          try {
            // Single recipient only — never expose recipients via CC/BCC
            const info = await transporter.sendMail({
              from,
              to,
              subject,
              html,
              text,
              headers: {
                'X-FocusFlow-Idempotency-Key': idempotencyKey,
              },
            });
            return { messageId: info?.messageId ?? null };
          } finally {
            transporter.close();
          }
        },
      },
    };
  }
  if (cfg.provider === 'resend') {
    const apiKey = process.env.RESEND_API_KEY!.trim();
    return {
      provider: 'resend',
      from: cfg.fromAddress,
      transport: {
        async send({ to, from, subject, html, text, idempotencyKey }) {
          const res = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
              'Idempotency-Key': idempotencyKey,
            },
            body: JSON.stringify({ from, to: [to], subject, html, text }),
          });
          if (!res.ok) {
            const errText = await res.text().catch(() => '');
            throw new Error(`Resend API error ${res.status}: ${errText.slice(0, 200)}`);
          }
          const data = (await res.json().catch(() => ({}))) as { id?: string };
          return { messageId: data.id ?? null };
        },
      },
    };
  }

  // Generic HTTP webhook adapter (e.g. Cloudflare/SES/Postmark relay)
  const webhookUrl = process.env.EMAIL_WEBHOOK_URL!.trim();
  const webhookSecret = process.env.EMAIL_WEBHOOK_SECRET?.trim();
  return {
    provider: 'webhook',
    from: cfg.fromAddress,
    transport: {
      async send({ to, from, subject, html, text, idempotencyKey }) {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        };
        if (webhookSecret) {
          headers.Authorization = `Bearer ${webhookSecret}`;
        }
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({ from, to, subject, html, text, idempotencyKey }),
        });
        if (!res.ok) {
          throw new Error(`Email webhook error ${res.status}`);
        }
        const data = (await res.json().catch(() => ({}))) as { messageId?: string; id?: string };
        return { messageId: data.messageId ?? data.id ?? null };
      },
    },
  };
}

export class EmailNotificationService {
  constructor(
    private readonly dbProvider: () => Firestore | null = () => {
      if (!hasServiceAccountCredentials()) return null;
      try {
        return getAdminFirestore();
      } catch {
        return null;
      }
    },
    private readonly transportFactory: () => {
      provider: EmailProviderKind;
      from: string | null;
      transport: EmailProviderTransport | null;
    } = createDefaultTransport
  ) {}

  private async getOutboxRecord(ownerUid: string, id: string): Promise<EmailOutboxRecord | null> {
    const db = this.dbProvider();
    if (!db) {
      return defaultMemoryOutbox.get(`${ownerUid}:${id}`) ?? null;
    }
    const snap = await db.collection('users').doc(ownerUid).collection('email_outbox').doc(id).get();
    return snap.exists ? (snap.data() as EmailOutboxRecord) : null;
  }

  private async saveOutboxRecord(rec: EmailOutboxRecord): Promise<void> {
    const db = this.dbProvider();
    if (!db) {
      defaultMemoryOutbox.set(`${rec.ownerUid}:${rec.id}`, { ...rec });
      return;
    }
    await db.collection('users').doc(rec.ownerUid).collection('email_outbox').doc(rec.id).set(rec);
  }

  private async claimOutboxForSending(params: {
    ownerUid: string;
    id: string;
    now: Date;
    buildRecord: (existing: EmailOutboxRecord | null, attemptCount: number) => EmailOutboxRecord;
  }): Promise<{ claimed: boolean; existing: EmailOutboxRecord | null; record?: EmailOutboxRecord }> {
    const { ownerUid, id, now, buildRecord } = params;
    const nowIso = now.toISOString();
    const lockKey = `${ownerUid}:${id}`;
    const db = this.dbProvider();

    const isLeaseExpired = (rec: EmailOutboxRecord): boolean => {
      if (rec.status !== 'sending') return false;
      if (!rec.leaseExpiresAt) return false;
      const expMs = Date.parse(rec.leaseExpiresAt);
      return Number.isFinite(expMs) && expMs <= now.getTime();
    };

    if (!db) {
      if (memoryClaimLocks.has(lockKey)) {
        return { claimed: false, existing: defaultMemoryOutbox.get(lockKey) ?? null };
      }
      const existing = defaultMemoryOutbox.get(lockKey) ?? null;
      if (
        existing &&
        (existing.status === 'sent' ||
          existing.status === 'cancelled' ||
          (existing.status === 'sending' && !isLeaseExpired(existing)))
      ) {
        return { claimed: false, existing };
      }
      if (existing && existing.status === 'failed' && existing.attemptCount >= existing.maxAttempts) {
        return { claimed: false, existing };
      }
      memoryClaimLocks.add(lockKey);
      const attemptCount = (existing?.attemptCount ?? 0) + 1;
      const record = buildRecord(existing, attemptCount);
      record.leaseExpiresAt = new Date(now.getTime() + EMAIL_SEND_LEASE_MS).toISOString();
      record.updatedAt = nowIso;
      defaultMemoryOutbox.set(lockKey, { ...record });
      return { claimed: true, existing, record };
    }

    const ref = db.collection('users').doc(ownerUid).collection('email_outbox').doc(id);
    if (typeof db.runTransaction === 'function') {
      return await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const existing = snap.exists ? (snap.data() as EmailOutboxRecord) : null;
        if (
          existing &&
          (existing.status === 'sent' ||
            existing.status === 'cancelled' ||
            (existing.status === 'sending' && !isLeaseExpired(existing)))
        ) {
          return { claimed: false, existing };
        }
        if (existing && existing.status === 'failed' && existing.attemptCount >= existing.maxAttempts) {
          return { claimed: false, existing };
        }
        const attemptCount = (existing?.attemptCount ?? 0) + 1;
        const record = buildRecord(existing, attemptCount);
        record.leaseExpiresAt = new Date(now.getTime() + EMAIL_SEND_LEASE_MS).toISOString();
        record.updatedAt = nowIso;
        tx.set(ref, record);
        return { claimed: true, existing, record };
      });
    }

    const existing = await this.getOutboxRecord(ownerUid, id);
    if (
      existing &&
      (existing.status === 'sent' ||
        existing.status === 'cancelled' ||
        (existing.status === 'sending' && !isLeaseExpired(existing)))
    ) {
      return { claimed: false, existing };
    }
    const attemptCount = (existing?.attemptCount ?? 0) + 1;
    const record = buildRecord(existing, attemptCount);
    record.leaseExpiresAt = new Date(now.getTime() + EMAIL_SEND_LEASE_MS).toISOString();
    record.updatedAt = nowIso;
    await this.saveOutboxRecord(record);
    return { claimed: true, existing, record };
  }

  private releaseMemoryLock(ownerUid: string, id: string): void {
    memoryClaimLocks.delete(`${ownerUid}:${id}`);
  }

  async sendEmail(input: EmailSendInput): Promise<EmailSendResult> {
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    const mandatory = Boolean(input.mandatory);
    const id = deterministicEmailId(input.ownerUid, input.idempotencyKey);
    const { provider, from, transport } = this.transportFactory();

    const toEmail = (input.toEmail || '').trim().toLowerCase();
    const rendered = input.preRendered
      ? {
          subject: input.preRendered.subject.slice(0, 180),
          htmlBody: input.preRendered.htmlBody,
          textBody: input.preRendered.textBody,
          deepLinkUrl: sanitizeAppUrl(input.preRendered.deepLinkUrl ?? input.context.deepLinkUrl),
        }
      : renderEmailTemplate(input.templateKey, input.context);

    // Quick pre-check before touching claim state for terminal records
    const existingPre = await this.getOutboxRecord(input.ownerUid, id);
    if (
      existingPre &&
      (existingPre.status === 'sent' ||
        existingPre.status === 'cancelled' ||
        (existingPre.status === 'failed' && existingPre.attemptCount >= existingPre.maxAttempts))
    ) {
      return {
        id,
        status: existingPre.status,
        provider: existingPre.provider,
        deduped: true,
        providerMessageId: existingPre.providerMessageId ?? null,
      };
    }

    // Preference check (mandatory security / account deletion emails cannot be disabled)
    if (!mandatory && (input.emailEnabled === false || input.categoryEmailEnabled === false)) {
      const skipped: EmailOutboxRecord = {
        id,
        ownerUid: input.ownerUid,
        toEmail,
        emailVerified: input.emailVerified,
        templateKey: input.templateKey,
        subject: rendered.subject,
        htmlBody: rendered.htmlBody,
        textBody: rendered.textBody,
        deepLinkUrl: rendered.deepLinkUrl,
        mandatory,
        status: 'skipped_preference',
        provider,
        idempotencyKey: input.idempotencyKey,
        attemptCount: 0,
        maxAttempts: 3,
        createdAt: existingPre?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      await this.saveOutboxRecord(skipped);
      return { id, status: 'skipped_preference', provider, deduped: false };
    }

    // Verified registered email address check (mandatory security/deletion uses registered valid email)
    if (!isValidEmailAddress(toEmail) || (!mandatory && !input.emailVerified)) {
      const skipped: EmailOutboxRecord = {
        id,
        ownerUid: input.ownerUid,
        toEmail,
        emailVerified: input.emailVerified,
        templateKey: input.templateKey,
        subject: rendered.subject,
        htmlBody: rendered.htmlBody,
        textBody: rendered.textBody,
        deepLinkUrl: rendered.deepLinkUrl,
        mandatory,
        status: 'skipped_unverified',
        provider,
        idempotencyKey: input.idempotencyKey,
        attemptCount: 0,
        maxAttempts: 3,
        lastError: !isValidEmailAddress(toEmail)
          ? 'Invalid or missing recipient email address.'
          : 'Recipient email address is not verified.',
        createdAt: existingPre?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      await this.saveOutboxRecord(skipped);
      return { id, status: 'skipped_unverified', provider, deduped: false, error: skipped.lastError };
    }

    // Honest provider unconfigured state (never fakes email delivery!)
    if (!transport || !from) {
      const queued: EmailOutboxRecord = {
        id,
        ownerUid: input.ownerUid,
        toEmail,
        emailVerified: input.emailVerified,
        templateKey: input.templateKey,
        subject: rendered.subject,
        htmlBody: rendered.htmlBody,
        textBody: rendered.textBody,
        deepLinkUrl: rendered.deepLinkUrl,
        mandatory,
        status: 'skipped_unconfigured',
        provider: 'unconfigured',
        idempotencyKey: input.idempotencyKey,
        attemptCount: 0,
        maxAttempts: 3,
        lastError: 'Email provider is not configured (set RESEND_API_KEY and EMAIL_FROM, or EMAIL_WEBHOOK_URL).',
        createdAt: existingPre?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      await this.saveOutboxRecord(queued);
      return { id, status: 'skipped_unconfigured', provider: 'unconfigured', deduped: false, error: queued.lastError };
    }

    // Atomic claim (with stale lease recovery) so concurrent workers NEVER double-send
    const claim = await this.claimOutboxForSending({
      ownerUid: input.ownerUid,
      id,
      now,
      buildRecord: (existing, attemptCount) => ({
        id,
        ownerUid: input.ownerUid,
        toEmail,
        emailVerified: input.emailVerified,
        templateKey: input.templateKey,
        subject: rendered.subject,
        htmlBody: rendered.htmlBody,
        textBody: rendered.textBody,
        deepLinkUrl: rendered.deepLinkUrl,
        mandatory,
        status: 'sending',
        provider,
        idempotencyKey: input.idempotencyKey,
        attemptCount,
        maxAttempts: 3,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      }),
    });

    if (!claim.claimed || !claim.record) {
      return {
        id,
        status: claim.existing?.status ?? 'sending',
        provider: claim.existing?.provider ?? provider,
        deduped: true,
        providerMessageId: claim.existing?.providerMessageId ?? null,
      };
    }

    const sendingRecord = claim.record;
    const providerIdempotencyKey = buildProviderIdempotencyKey(input.ownerUid, input.idempotencyKey);
    try {
      const delivered = await transport.send({
        to: toEmail,
        from,
        subject: rendered.subject,
        html: rendered.htmlBody,
        text: rendered.textBody,
        idempotencyKey: providerIdempotencyKey,
      });
      const sentRec: EmailOutboxRecord = {
        ...sendingRecord,
        status: 'sent',
        providerMessageId: delivered.messageId,
        sentAt: nowIso,
        leaseExpiresAt: null,
        lastError: null,
        nextRetryAt: null,
        updatedAt: nowIso,
      };
      await this.saveOutboxRecord(sentRec);
      return {
        id,
        status: 'sent',
        provider,
        deduped: false,
        providerMessageId: delivered.messageId,
      };
    } catch (err) {
      const classified = classifyEmailDeliveryError(err);
      const attemptCount = sendingRecord.attemptCount;
      const shouldStopRetrying = !classified.retryable || attemptCount >= sendingRecord.maxAttempts;
      const backoffMs =
        classified.backoffMsOverride ??
        Math.min(3_600_000, 60_000 * Math.pow(3, Math.max(0, attemptCount - 1)));
      const failedRec: EmailOutboxRecord = {
        ...sendingRecord,
        status: shouldStopRetrying ? 'failed' : 'queued',
        leaseExpiresAt: null,
        lastError: classified.safeMessage,
        nextRetryAt: shouldStopRetrying ? null : new Date(now.getTime() + backoffMs).toISOString(),
        updatedAt: nowIso,
      };
      await this.saveOutboxRecord(failedRec);
      return { id, status: failedRec.status, provider, deduped: false, error: failedRec.lastError };
    } finally {
      this.releaseMemoryLock(input.ownerUid, id);
    }
  }

  async cancelPendingEmailsForUser(ownerUid: string, now = new Date()): Promise<{ cancelled: number }> {
    const nowIso = now.toISOString();
    const db = this.dbProvider();
    let cancelled = 0;
    if (!db) {
      for (const [k, rec] of defaultMemoryOutbox.entries()) {
        if (rec.ownerUid !== ownerUid) continue;
        if (rec.status === 'queued' || rec.status === 'sending' || rec.status === 'skipped_unconfigured') {
          defaultMemoryOutbox.set(k, {
            ...rec,
            status: 'cancelled',
            leaseExpiresAt: null,
            nextRetryAt: null,
            lastError: 'Account permanently deleted',
            updatedAt: nowIso,
          });
          cancelled++;
        }
      }
      return { cancelled };
    }
    const snap = await db.collection('users').doc(ownerUid).collection('email_outbox').limit(200).get();
    for (const d of snap.docs) {
      const rec = d.data() as EmailOutboxRecord;
      if (rec.status === 'queued' || rec.status === 'sending' || rec.status === 'skipped_unconfigured') {
        await d.ref.set(
          {
            status: 'cancelled',
            leaseExpiresAt: null,
            nextRetryAt: null,
            lastError: 'Account permanently deleted',
            updatedAt: nowIso,
          },
          { merge: true }
        );
        cancelled++;
      }
    }
    return { cancelled };
  }

  async listOutbox(ownerUid: string, limitCount = 50): Promise<EmailOutboxRecord[]> {
    const db = this.dbProvider();
    if (!db) {
      return [...defaultMemoryOutbox.values()]
        .filter((r) => r.ownerUid === ownerUid)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, limitCount);
    }
    const snap = await db
      .collection('users')
      .doc(ownerUid)
      .collection('email_outbox')
      .orderBy('createdAt', 'desc')
      .limit(Math.min(100, Math.max(1, limitCount)))
      .get();
    return snap.docs.map((d) => d.data() as EmailOutboxRecord);
  }

  async retryDueEmailsForUser(
    ownerUid: string,
    now = new Date(),
    options?: {
      verifyActive?: (uid: string) => Promise<boolean>;
    }
  ): Promise<{ retried: number; sent: number; failed: number; cancelled: number }> {
    const rows = await this.listOutbox(ownerUid, 100);
    const nowIso = now.toISOString();
    const due = rows.filter((r) => {
      if (r.attemptCount >= r.maxAttempts) return false;
      if (r.status === 'queued') return !r.nextRetryAt || r.nextRetryAt <= nowIso;
      // Recover stuck 'sending' jobs whose lease has expired
      if (r.status === 'sending' && r.leaseExpiresAt && r.leaseExpiresAt <= nowIso) return true;
      return false;
    });
    if (due.length > 0 && options?.verifyActive) {
      const isActive = await options.verifyActive(ownerUid).catch(() => false);
      if (!isActive) {
        const res = await this.cancelPendingEmailsForUser(ownerUid, now);
        return { retried: 0, sent: 0, failed: 0, cancelled: res.cancelled };
      }
    }
    let retried = 0;
    let sent = 0;
    let failed = 0;
    for (const row of due) {
      retried++;
      const res = await this.sendEmail({
        ownerUid: row.ownerUid,
        toEmail: row.toEmail,
        emailVerified: row.emailVerified,
        templateKey: row.templateKey,
        context: {
          title: row.subject.replace(/^\[[^\]]+\]\s*/, ''),
          message: row.textBody.split('\n\n')[1] || row.textBody,
          deepLinkUrl: row.deepLinkUrl,
        },
        preRendered:
          row.templateKey === 'daily_digest' ||
          row.templateKey === 'weekly_digest' ||
          row.templateKey === 'monthly_digest'
            ? {
                subject: row.subject,
                htmlBody: row.htmlBody,
                textBody: row.textBody,
                deepLinkUrl: row.deepLinkUrl,
              }
            : undefined,
        idempotencyKey: row.idempotencyKey,
        mandatory: row.mandatory,
        emailEnabled: true,
        categoryEmailEnabled: true,
        now,
      });
      if (res.status === 'sent') sent++;
      else if (res.status === 'failed' || res.status === 'queued') failed++;
    }
    return { retried, sent, failed, cancelled: 0 };
  }

  async retryDueEmailsPaginated(options?: {
    pageSize?: number;
    maxUsers?: number;
    now?: Date;
    verifyActive?: (uid: string) => Promise<boolean>;
  }): Promise<{ usersScanned: number; retried: number; sent: number; failed: number; cancelled: number }> {
    const db = this.dbProvider();
    const now = options?.now ?? new Date();
    if (!db) return { usersScanned: 0, retried: 0, sent: 0, failed: 0, cancelled: 0 };

    const pageSize = Math.min(200, Math.max(1, options?.pageSize ?? 50));
    const maxUsers = Math.max(pageSize, options?.maxUsers ?? 1000);
    let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
    let usersScanned = 0;
    let retried = 0;
    let sent = 0;
    let failed = 0;
    let cancelled = 0;

    while (usersScanned < maxUsers) {
      let q = db.collection('users').orderBy('__name__').limit(Math.min(pageSize, maxUsers - usersScanned));
      if (lastDoc) q = q.startAfter(lastDoc);
      const snap = await q.get();
      if (snap.empty) break;

      for (const doc of snap.docs) {
        usersScanned++;
        const r = await this.retryDueEmailsForUser(doc.id, now, {
          verifyActive: options?.verifyActive,
        }).catch(() => ({
          retried: 0,
          sent: 0,
          failed: 0,
          cancelled: 0,
        }));
        retried += r.retried;
        sent += r.sent;
        failed += r.failed;
        cancelled += r.cancelled;
      }

      lastDoc = snap.docs[snap.docs.length - 1];
      if (snap.docs.length < pageSize) break;
    }

    return { usersScanned, retried, sent, failed, cancelled };
  }
}

export const emailNotificationService = new EmailNotificationService();
