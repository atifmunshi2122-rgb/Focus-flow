#!/usr/bin/env node
/**
 * FocusFlow ID Backfill Script (Phase 7)
 *
 * Safely assigns unique 6-character FocusFlow IDs to existing permanent Firebase Auth users
 * who do not yet have one.
 *
 * Safety defaults:
 *   - DRY-RUN by default (no Firestore writes unless --apply is explicitly passed).
 *   - Targeting a production project with --apply requires --confirm-production.
 *   - Skips disabled, anonymous, and synthetic guest/demo accounts.
 *   - Idempotent & resumable: existing users with a valid focusFlowId are never modified.
 *   - Never prints raw FocusFlow IDs in logs.
 *
 * Usage:
 *   npx tsx scripts/backfillFocusFlowIds.ts                          # dry-run
 *   npx tsx scripts/backfillFocusFlowIds.ts --apply                  # non-prod apply
 *   npx tsx scripts/backfillFocusFlowIds.ts --apply --confirm-production
 */

import { pathToFileURL } from 'url';
import { getAdminAuth, getAdminFirestore, getServiceAccountInfo } from '../server/firebaseAdmin.js';
import {
  createFirestoreFocusFlowIdStore,
  getFocusFlowIdForUid,
  isSyntheticOrGuestUid,
  provisionFocusFlowIdForUid,
  type FocusFlowIdStoreAdapter,
} from '../server/services/focusFlowIdService.js';

export interface BackfillAuthUser {
  uid: string;
  email?: string;
  displayName?: string;
  photoURL?: string;
  disabled?: boolean;
  providerData?: Array<{ providerId?: string }>;
}

export interface BackfillListUsersResult {
  users: BackfillAuthUser[];
  pageToken?: string;
}

export interface BackfillAuthLister {
  listUsers(maxResults?: number, pageToken?: string): Promise<BackfillListUsersResult>;
}

export interface BackfillOptions {
  apply: boolean;
  confirmProduction: boolean;
  projectId: string;
  pageSize?: number;
  limit?: number;
  logger?: (line: string) => void;
}

export interface BackfillDeps {
  authLister: BackfillAuthLister;
  store: FocusFlowIdStoreAdapter;
  generateCandidate?: () => string;
}

export interface BackfillSummary {
  mode: 'dry_run' | 'apply';
  projectId: string;
  scanned: number;
  eligible: number;
  alreadyProvisioned: number;
  provisioned: number;
  wouldProvision: number;
  skippedDisabled: number;
  skippedAnonymous: number;
  skippedSynthetic: number;
  errors: number;
}

export function isProductionProjectId(projectId: string): boolean {
  const lower = (projectId || '').trim().toLowerCase();
  if (!lower) return true;
  if (
    lower.includes('dev') ||
    lower.includes('staging') ||
    lower.includes('test') ||
    lower.includes('local') ||
    lower.includes('demo') ||
    lower.includes('sandbox')
  ) {
    return false;
  }
  return true;
}

export function isAnonymousAuthUser(user: BackfillAuthUser): boolean {
  const hasEmail = typeof user.email === 'string' && user.email.trim().length > 0;
  const hasProviders = Array.isArray(user.providerData) && user.providerData.length > 0;
  return !hasEmail && !hasProviders;
}

export async function runBackfillFocusFlowIds(
  options: BackfillOptions,
  deps: BackfillDeps
): Promise<BackfillSummary> {
  const log = options.logger ?? ((line: string) => console.log(line));
  const pageSize = Math.min(1000, Math.max(1, options.pageSize ?? 500));

  if (options.apply && isProductionProjectId(options.projectId) && !options.confirmProduction) {
    throw new Error(
      `Refusing to run --apply against production project "${options.projectId}" without --confirm-production.`
    );
  }

  const summary: BackfillSummary = {
    mode: options.apply ? 'apply' : 'dry_run',
    projectId: options.projectId,
    scanned: 0,
    eligible: 0,
    alreadyProvisioned: 0,
    provisioned: 0,
    wouldProvision: 0,
    skippedDisabled: 0,
    skippedAnonymous: 0,
    skippedSynthetic: 0,
    errors: 0,
  };

  let pageToken: string | undefined;

  do {
    const page = await deps.authLister.listUsers(pageSize, pageToken);

    for (const user of page.users) {
      if (options.limit && summary.scanned >= options.limit) {
        pageToken = undefined;
        break;
      }

      summary.scanned += 1;

      if (isSyntheticOrGuestUid(user.uid)) {
        summary.skippedSynthetic += 1;
        continue;
      }

      if (user.disabled) {
        summary.skippedDisabled += 1;
        continue;
      }

      if (isAnonymousAuthUser(user)) {
        summary.skippedAnonymous += 1;
        continue;
      }

      summary.eligible += 1;

      try {
        const existing = await getFocusFlowIdForUid(user.uid, { store: deps.store });
        if (existing?.focusFlowId) {
          summary.alreadyProvisioned += 1;
          continue;
        }

        if (!options.apply) {
          summary.wouldProvision += 1;
          continue;
        }

        const result = await provisionFocusFlowIdForUid(
          user.uid,
          {
            email: user.email,
            name: user.displayName,
            avatarUrl: user.photoURL,
          },
          {
            store: deps.store,
            generateCandidate: deps.generateCandidate,
          }
        );

        if (result.created) {
          summary.provisioned += 1;
        } else {
          summary.alreadyProvisioned += 1;
        }
      } catch (err) {
        summary.errors += 1;
        log(
          `[Backfill] Error processing user uid=${user.uid}: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    }

    pageToken = options.limit && summary.scanned >= options.limit ? undefined : page.pageToken;
  } while (pageToken);

  log(`[Backfill] Completed (${summary.mode}) for project=${summary.projectId}: ${JSON.stringify(summary)}`);
  return summary;
}

function parseCliArgs(argv: string[]) {
  const apply = argv.includes('--apply');
  const confirmProduction = argv.includes('--confirm-production');
  let limit: number | undefined;
  let pageSize: number | undefined;

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--limit' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1]!, 10);
      if (Number.isFinite(parsed) && parsed > 0) limit = parsed;
    }
    if (argv[i] === '--page-size' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1]!, 10);
      if (Number.isFinite(parsed) && parsed > 0) pageSize = parsed;
    }
  }

  return { apply, confirmProduction, limit, pageSize };
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  const saInfo = getServiceAccountInfo();
  const projectId = saInfo.projectId || process.env.FIREBASE_PROJECT_ID || 'unknown-project';

  const auth = getAdminAuth();
  const db = getAdminFirestore();

  const summary = await runBackfillFocusFlowIds(
    {
      apply: args.apply,
      confirmProduction: args.confirmProduction,
      projectId,
      limit: args.limit,
      pageSize: args.pageSize,
    },
    {
      authLister: {
        listUsers: (maxResults, nextPageToken) => auth.listUsers(maxResults, nextPageToken),
      },
      store: createFirestoreFocusFlowIdStore(db),
    }
  );

  if (summary.errors > 0) {
    process.exitCode = 1;
  }
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  main().catch((err) => {
    console.error('[Backfill] Fatal error:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
