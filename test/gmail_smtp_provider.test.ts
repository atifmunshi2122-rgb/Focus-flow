import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyEmailDeliveryError,
  clearMemoryEmailOutboxForTesting,
  EmailNotificationService,
  getEmailProviderConfig,
} from '../server/services/emailNotificationService.ts';

function withEnv(vars: Record<string, string | undefined>, fn: () => void | Promise<void>) {
  const backup: Record<string, string | undefined> = {};
  for (const k of Object.keys(vars)) {
    backup[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  const restore = () => {
    for (const k of Object.keys(backup)) {
      if (backup[k] === undefined) delete process.env[k];
      else process.env[k] = backup[k];
    }
  };
  try {
    const out = fn();
    if (out && typeof (out as Promise<void>).finally === 'function') {
      return (out as Promise<void>).finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

test('1, 9 & 10: Provider selection supports Gmail SMTP, Resend, Webhook, and fails closed when selected provider is missing creds', () => {
  // Explicit Gmail SMTP
  withEnv(
    {
      EMAIL_PROVIDER: 'gmail',
      GMAIL_SMTP_USER: 'sender@gmail.com',
      GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop',
      EMAIL_FROM_NAME: 'FocusFlow App',
      RESEND_API_KEY: 're_ignored',
      EMAIL_FROM: 'ignored@example.com',
    },
    () => {
      const cfg = getEmailProviderConfig();
      assert.equal(cfg.provider, 'gmail');
      assert.equal(cfg.configured, true);
      assert.equal(cfg.fromAddress, 'FocusFlow App <sender@gmail.com>');
    }
  );

  // Explicit Gmail missing App Password -> fails closed (no silent fallback to Resend!)
  withEnv(
    {
      EMAIL_PROVIDER: 'gmail',
      GMAIL_SMTP_USER: 'sender@gmail.com',
      GMAIL_APP_PASSWORD: undefined,
      RESEND_API_KEY: 're_should_not_be_used',
      EMAIL_FROM: 'x@example.com',
    },
    () => {
      const cfg = getEmailProviderConfig();
      assert.equal(cfg.configured, false);
      assert.equal(cfg.provider, 'unconfigured');
      assert.deepEqual(cfg.missingEnv, ['GMAIL_APP_PASSWORD']);
    }
  );

  // Existing Resend provider still works (explicit & auto-detect)
  withEnv(
    {
      EMAIL_PROVIDER: undefined,
      GMAIL_SMTP_USER: undefined,
      GMAIL_APP_PASSWORD: undefined,
      RESEND_API_KEY: 're_test_key',
      EMAIL_FROM: 'FocusFlow <noreply@example.com>',
      EMAIL_WEBHOOK_URL: undefined,
    },
    () => {
      const cfg = getEmailProviderConfig();
      assert.equal(cfg.provider, 'resend');
      assert.equal(cfg.configured, true);
    }
  );

  // Existing Webhook provider still works
  withEnv(
    {
      EMAIL_PROVIDER: 'webhook',
      EMAIL_WEBHOOK_URL: 'https://relay.example.com/send',
      RESEND_API_KEY: undefined,
      EMAIL_FROM: undefined,
    },
    () => {
      const cfg = getEmailProviderConfig();
      assert.equal(cfg.provider, 'webhook');
      assert.equal(cfg.configured, true);
    }
  );
});

test('2: Successful mocked Gmail SMTP delivery sends individually with authenticated Gmail sender (no CC/BCC)', async () => {
  clearMemoryEmailOutboxForTesting();
  const captured: Array<{ to: string; from: string; subject: string }> = [];
  const svc = new EmailNotificationService(
    () => null,
    () => ({
      provider: 'gmail',
      from: 'FocusFlow <owner@gmail.com>',
      transport: {
        async send(params) {
          captured.push({ to: params.to, from: params.from, subject: params.subject });
          return { messageId: `<msg_${captured.length}@gmail.com>` };
        },
      },
    })
  );

  const r1 = await svc.sendEmail({
    ownerUid: 'u_gmail_1',
    toEmail: 'student1@example.com',
    emailVerified: true,
    templateKey: 'level_up',
    context: { title: 'Level Up! Level 6', message: 'Congrats!' },
    idempotencyKey: 'gmail_lvl:u1:6',
  });
  const r2 = await svc.sendEmail({
    ownerUid: 'u_gmail_2',
    toEmail: 'student2@example.com',
    emailVerified: true,
    templateKey: 'level_up',
    context: { title: 'Level Up! Level 6', message: 'Congrats!' },
    idempotencyKey: 'gmail_lvl:u2:6',
  });

  assert.equal(r1.status, 'sent');
  assert.equal(r1.provider, 'gmail');
  assert.equal(r2.status, 'sent');
  assert.equal(captured.length, 2);
  assert.equal(captured[0].to, 'student1@example.com');
  assert.equal(captured[1].to, 'student2@example.com');
  assert.equal(captured[0].from, 'FocusFlow <owner@gmail.com>');
});

test('3, 7 & 8: Gmail auth failure stops retrying immediately; quota & rate-limit errors defer with extended backoff', async () => {
  clearMemoryEmailOutboxForTesting();
  const authCls = classifyEmailDeliveryError(new Error('535-5.7.8 Username and Password not accepted (EAUTH) password=supersecret'));
  assert.equal(authCls.kind, 'auth');
  assert.equal(authCls.retryable, false);
  assert.ok(!authCls.safeMessage.includes('supersecret'));

  const quotaCls = classifyEmailDeliveryError(new Error('550 5.4.5 Daily user sending limit exceeded'));
  assert.equal(quotaCls.kind, 'quota');
  assert.equal(quotaCls.retryable, true);
  assert.equal(quotaCls.backoffMsOverride, 60 * 60_000);

  const rateCls = classifyEmailDeliveryError(new Error('454 4.7.0 Too many login attempts, please try again later'));
  assert.equal(rateCls.kind, 'rate_limit');
  assert.equal(rateCls.retryable, true);
  assert.equal(rateCls.backoffMsOverride, 15 * 60_000);

  // Auth error in sendEmail -> immediately terminal 'failed' (no retry loop!)
  const authSvc = new EmailNotificationService(
    () => null,
    () => ({
      provider: 'gmail',
      from: 'FocusFlow <owner@gmail.com>',
      transport: {
        async send() {
          throw new Error('535 Invalid login EAUTH');
        },
      },
    })
  );
  const authRes = await authSvc.sendEmail({
    ownerUid: 'u_gmail_auth',
    toEmail: 'a@example.com',
    emailVerified: true,
    templateKey: 'security_alert',
    context: { title: 'Test', message: 'Body' },
    idempotencyKey: 'gmail_auth_test',
    mandatory: true,
  });
  assert.equal(authRes.status, 'failed');
  const authOutbox = await authSvc.listOutbox('u_gmail_auth', 5);
  assert.equal(authOutbox[0].nextRetryAt, null);

  // Rate limit error -> queued with 15-min backoff
  const t0 = new Date('2027-01-02T10:00:00Z');
  const rateSvc = new EmailNotificationService(
    () => null,
    () => ({
      provider: 'gmail',
      from: 'FocusFlow <owner@gmail.com>',
      transport: {
        async send() {
          throw new Error('421 Temporary rate limit');
        },
      },
    })
  );
  const rateRes = await rateSvc.sendEmail({
    ownerUid: 'u_gmail_rate',
    toEmail: 'r@example.com',
    emailVerified: true,
    templateKey: 'daily_digest',
    context: { title: 'Daily', message: 'Body' },
    idempotencyKey: 'gmail_rate_test',
    now: t0,
  });
  assert.equal(rateRes.status, 'queued');
  const rateOutbox = await rateSvc.listOutbox('u_gmail_rate', 5);
  assert.equal(rateOutbox[0].nextRetryAt, new Date(t0.getTime() + 15 * 60_000).toISOString());
});

test('4, 5 & 6: Invalid recipient, unverified recipient, and disabled preferences are skipped cleanly without calling SMTP', async () => {
  clearMemoryEmailOutboxForTesting();
  let smtpCalls = 0;
  const svc = new EmailNotificationService(
    () => null,
    () => ({
      provider: 'gmail',
      from: 'FocusFlow <owner@gmail.com>',
      transport: {
        async send() {
          smtpCalls++;
          return { messageId: 'should_not_send' };
        },
      },
    })
  );

  // 4. Invalid recipient
  const rInvalid = await svc.sendEmail({
    ownerUid: 'u_inv',
    toEmail: 'not-an-email',
    emailVerified: true,
    templateKey: 'study_goal_completed',
    context: { title: 'Study', message: 'Done' },
    idempotencyKey: 'k_inv',
  });
  assert.equal(rInvalid.status, 'skipped_unverified');

  // 5. Unverified recipient
  const rUnver = await svc.sendEmail({
    ownerUid: 'u_unv',
    toEmail: 'user@example.com',
    emailVerified: false,
    templateKey: 'study_goal_completed',
    context: { title: 'Study', message: 'Done' },
    idempotencyKey: 'k_unv',
  });
  assert.equal(rUnver.status, 'skipped_unverified');

  // 6. Disabled email preferences
  const rPref = await svc.sendEmail({
    ownerUid: 'u_pref',
    toEmail: 'user@example.com',
    emailVerified: true,
    templateKey: 'study_goal_completed',
    context: { title: 'Study', message: 'Done' },
    idempotencyKey: 'k_pref',
    emailEnabled: false,
  });
  assert.equal(rPref.status, 'skipped_preference');
  assert.equal(smtpCalls, 0);
});
