import crypto from 'crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore, hasServiceAccountCredentials } from '../firebaseAdmin.js';

export type EmailProviderKind = 'resend' | 'webhook' | 'unconfigured';

export type EmailDeliveryStatus =
  | 'queued'
  | 'sending'
  | 'sent'
  | 'failed'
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

export function getEmailProviderConfig(): {
  provider: EmailProviderKind;
  configured: boolean;
  fromAddress: string | null;
  missingEnv: string[];
} {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const fromAddress = process.env.EMAIL_FROM?.trim() || null;
  if (resendKey && fromAddress) {
    return { provider: 'resend', configured: true, fromAddress, missingEnv: [] };
  }
  const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
  if (webhookUrl) {
    return { provider: 'webhook', configured: true, fromAddress: fromAddress || 'noreply@focusflow.app', missingEnv: [] };
  }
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

function createDefaultTransport(): { provider: EmailProviderKind; from: string | null; transport: EmailProviderTransport | null } {
  const cfg = getEmailProviderConfig();
  if (!cfg.configured) {
    return { provider: 'unconfigured', from: null, transport: null };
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

  async sendEmail(input: EmailSendInput): Promise<EmailSendResult> {
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    const mandatory = Boolean(input.mandatory);
    const id = deterministicEmailId(input.ownerUid, input.idempotencyKey);
    const { provider, from, transport } = this.transportFactory();

    // Idempotency check: never send duplicate email for the same event key
    const existing = await this.getOutboxRecord(input.ownerUid, id);
    if (existing && (existing.status === 'sent' || existing.status === 'sending')) {
      return {
        id,
        status: existing.status,
        provider: existing.provider,
        deduped: true,
        providerMessageId: existing.providerMessageId ?? null,
      };
    }

    const toEmail = (input.toEmail || '').trim().toLowerCase();
    const rendered = renderEmailTemplate(input.templateKey, input.context);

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
        createdAt: existing?.createdAt ?? nowIso,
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
        createdAt: existing?.createdAt ?? nowIso,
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
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      await this.saveOutboxRecord(queued);
      return { id, status: 'skipped_unconfigured', provider: 'unconfigured', deduped: false, error: queued.lastError };
    }

    const attemptCount = (existing?.attemptCount ?? 0) + 1;
    const sendingRecord: EmailOutboxRecord = {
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
    };
    await this.saveOutboxRecord(sendingRecord);

    try {
      const delivered = await transport.send({
        to: toEmail,
        from,
        subject: rendered.subject,
        html: rendered.htmlBody,
        text: rendered.textBody,
        idempotencyKey: input.idempotencyKey,
      });
      const sentRec: EmailOutboxRecord = {
        ...sendingRecord,
        status: 'sent',
        providerMessageId: delivered.messageId,
        sentAt: nowIso,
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
      const msg = err instanceof Error ? err.message : 'Email delivery failed';
      const backoffMs = Math.min(3_600_000, 60_000 * Math.pow(3, Math.max(0, attemptCount - 1)));
      const failedRec: EmailOutboxRecord = {
        ...sendingRecord,
        status: attemptCount >= 3 ? 'failed' : 'queued',
        lastError: msg.slice(0, 400),
        nextRetryAt: attemptCount >= 3 ? null : new Date(now.getTime() + backoffMs).toISOString(),
        updatedAt: nowIso,
      };
      await this.saveOutboxRecord(failedRec);
      return { id, status: failedRec.status, provider, deduped: false, error: failedRec.lastError };
    }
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

  async retryDueEmailsForUser(ownerUid: string, now = new Date()): Promise<{ retried: number; sent: number; failed: number }> {
    const rows = await this.listOutbox(ownerUid, 100);
    const due = rows.filter(
      (r) => r.status === 'queued' && r.attemptCount < r.maxAttempts && (!r.nextRetryAt || r.nextRetryAt <= now.toISOString())
    );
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
        idempotencyKey: row.idempotencyKey,
        mandatory: row.mandatory,
        emailEnabled: true,
        categoryEmailEnabled: true,
        now,
      });
      if (res.status === 'sent') sent++;
      else if (res.status === 'failed' || res.status === 'queued') failed++;
    }
    return { retried, sent, failed };
  }
}

export const emailNotificationService = new EmailNotificationService();
