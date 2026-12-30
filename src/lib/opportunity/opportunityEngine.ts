/**
 * Opportunity OS — Deterministic Engine (Zero AI)
 * Safe URL validation, rule-based eligibility evaluator (missing ≠ failing),
 * deadline categorization, funnel analytics, CSV/JSON export & non-destructive restore.
 */

import type {
  EligibilityCheckDetail,
  EligibilityEvaluation,
  OpportunityCategory,
  OpportunityRecord,
  OpportunityStatus,
  OpportunityStore,
  UserAcademicProfile,
} from '../../types/opportunity.ts';

const OPPORTUNITY_STORAGE_PREFIX = 'ff_opportunity_os_v1_';

export const OPPORTUNITY_CATEGORIES: Array<{
  id: OpportunityCategory;
  label: string;
  subcategories: string[];
}> = [
  {
    id: 'academic',
    label: 'Academic',
    subcategories: ['Scholarship', 'Research Program', 'Competition', 'Olympiad', 'Grant'],
  },
  {
    id: 'technology',
    label: 'Technology',
    subcategories: ['Hackathon', 'Coding Contest', 'Workshop', 'Open Source', 'Challenge'],
  },
  {
    id: 'career_dev',
    label: 'Career Development',
    subcategories: ['Internship', 'Apprenticeship', 'Mentorship', 'Training'],
  },
  {
    id: 'learning',
    label: 'Learning',
    subcategories: ['Certification', 'Course', 'Technical Program'],
  },
  {
    id: 'community',
    label: 'Community & Events',
    subcategories: ['Student Fest', 'Conference', 'Volunteer', 'Tech Event'],
  },
];

export const PIPELINE_STATUSES: Array<{ id: OpportunityStatus; label: string }> = [
  { id: 'saved', label: 'Saved' },
  { id: 'researching', label: 'Researching' },
  { id: 'preparing', label: 'Preparing' },
  { id: 'applied', label: 'Applied' },
  { id: 'shortlisted', label: 'Shortlisted' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'withdrawn', label: 'Withdrawn' },
];

export function defaultOpportunityStore(): OpportunityStore {
  return {
    opportunities: [],
    profile: { skills: [] },
    sourceBookmarks: [],
    schemaVersion: 1,
  };
}

export function loadOpportunityStore(uid?: string | null): OpportunityStore {
  if (typeof window === 'undefined') return defaultOpportunityStore();
  try {
    const raw = window.localStorage.getItem(`${OPPORTUNITY_STORAGE_PREFIX}${uid || 'usr_guest'}`);
    if (!raw) return defaultOpportunityStore();
    const parsed = JSON.parse(raw) as Partial<OpportunityStore>;
    return {
      opportunities: Array.isArray(parsed.opportunities) ? parsed.opportunities : [],
      profile: {
        ...(parsed.profile || {}),
        skills: Array.isArray(parsed.profile?.skills) ? parsed.profile.skills : [],
      },
      sourceBookmarks: Array.isArray(parsed.sourceBookmarks) ? parsed.sourceBookmarks : [],
      schemaVersion: 1,
    };
  } catch {
    return defaultOpportunityStore();
  }
}

export function saveOpportunityStore(uid: string | null | undefined, store: OpportunityStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${OPPORTUNITY_STORAGE_PREFIX}${uid || 'usr_guest'}`,
      JSON.stringify(store)
    );
  } catch {
    // ignore storage errors
  }
}

/** Strict URL validator — allows only http/https external links. */
export function isSafeHttpUrl(raw?: string): boolean {
  if (!raw || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export type DeadlineBucket =
  | 'overdue'
  | 'due_today'
  | 'due_soon'
  | 'upcoming'
  | 'unknown';

export function classifyDeadline(
  deadline: string | undefined,
  todayStr: string
): { bucket: DeadlineBucket; daysRemaining: number | null } {
  if (!deadline || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
    return { bucket: 'unknown', daysRemaining: null };
  }
  const todayMs = new Date(`${todayStr}T12:00:00Z`).getTime();
  const dlMs = new Date(`${deadline}T12:00:00Z`).getTime();
  const diffDays = Math.round((dlMs - todayMs) / 86_400_000);
  if (diffDays < 0) return { bucket: 'overdue', daysRemaining: diffDays };
  if (diffDays === 0) return { bucket: 'due_today', daysRemaining: 0 };
  if (diffDays <= 7) return { bucket: 'due_soon', daysRemaining: diffDays };
  return { bucket: 'upcoming', daysRemaining: diffDays };
}

/**
 * Deterministic Eligibility Evaluator.
 * CRITICAL: Missing user profile info is marked `missing_info`, NEVER `not_met`.
 */
export function evaluateEligibility(
  profile: UserAcademicProfile,
  opp: OpportunityRecord
): EligibilityEvaluation {
  const req = opp.eligibilityReq || {};
  const details: EligibilityCheckDetail[] = [];

  const checkStr = (field: string, userVal?: string, reqVal?: string) => {
    if (!reqVal || !reqVal.trim()) return;
    if (!userVal || !userVal.trim()) {
      details.push({
        field,
        userValue: 'Not provided',
        requirement: reqVal,
        result: 'missing_info',
        explanation: `Add your ${field.toLowerCase()} in Eligibility Profile to check.`,
      });
      return;
    }
    const met = userVal.trim().toLowerCase().includes(reqVal.trim().toLowerCase());
    details.push({
      field,
      userValue: userVal,
      requirement: reqVal,
      result: met ? 'met' : 'not_met',
      explanation: met ? `${field} matches requirement.` : `${field} does not match "${reqVal}".`,
    });
  };

  checkStr('Education Level', profile.educationLevel, req.educationLevel);
  checkStr('Course', profile.course, req.requiredCourse);
  checkStr('Branch', profile.branch, req.requiredBranch);
  checkStr('Country', profile.country, req.country);

  if (req.minYear !== undefined) {
    if (profile.currentYear === undefined) {
      details.push({
        field: 'Current Year',
        userValue: 'Not provided',
        requirement: `≥ Year ${req.minYear}`,
        result: 'missing_info',
        explanation: 'Provide your current academic year.',
      });
    } else {
      const met = profile.currentYear >= req.minYear;
      details.push({
        field: 'Current Year',
        userValue: `Year ${profile.currentYear}`,
        requirement: `≥ Year ${req.minYear}`,
        result: met ? 'met' : 'not_met',
        explanation: met ? 'Meets minimum year.' : `Requires Year ${req.minYear} or above.`,
      });
    }
  }

  if (req.maxAge !== undefined) {
    if (profile.age === undefined) {
      details.push({
        field: 'Age',
        userValue: 'Not provided',
        requirement: `≤ ${req.maxAge}`,
        result: 'missing_info',
        explanation: 'Provide age to verify age requirement.',
      });
    } else {
      const met = profile.age <= req.maxAge;
      details.push({
        field: 'Age',
        userValue: String(profile.age),
        requirement: `≤ ${req.maxAge}`,
        result: met ? 'met' : 'not_met',
        explanation: met ? 'Within maximum age limit.' : `Exceeds maximum age of ${req.maxAge}.`,
      });
    }
  }

  if (details.length === 0) {
    return {
      outcome: 'manual_verification',
      metCount: 0,
      notMetCount: 0,
      missingCount: 0,
      details: [],
    };
  }

  const metCount = details.filter((d) => d.result === 'met').length;
  const notMetCount = details.filter((d) => d.result === 'not_met').length;
  const missingCount = details.filter((d) => d.result === 'missing_info').length;

  let outcome: EligibilityEvaluation['outcome'] = 'meets_known';
  if (notMetCount > 0) outcome = metCount > 0 ? 'partially_meets' : 'does_not_meet';
  else if (missingCount > 0) outcome = 'needs_more_info';

  return { outcome, metCount, notMetCount, missingCount, details };
}

export function computePreparationProgress(opp: OpportunityRecord): {
  completed: number;
  total: number;
  pct: number;
} {
  const total = opp.checklist.length;
  if (total === 0) return { completed: 0, total: 0, pct: 0 };
  const completed = opp.checklist.filter((c) => c.done).length;
  return { completed, total, pct: Math.round((completed / total) * 100) };
}

export function computeOpportunityAnalytics(
  opportunities: OpportunityRecord[],
  todayStr: string
) {
  const active = opportunities.filter((o) => !o.deletedAt);
  const byCategory: Record<OpportunityCategory, number> = {
    academic: 0,
    technology: 0,
    career_dev: 0,
    learning: 0,
    community: 0,
  };
  let dueSoonCount = 0;
  let overdueCount = 0;
  let unverifiedCount = 0;

  for (const o of active) {
    byCategory[o.category] = (byCategory[o.category] || 0) + 1;
    const dl = classifyDeadline(o.applicationDeadline, todayStr);
    if (dl.bucket === 'due_soon' || dl.bucket === 'due_today') dueSoonCount += 1;
    if (dl.bucket === 'overdue' && !['applied', 'accepted', 'rejected', 'withdrawn'].includes(o.status)) {
      overdueCount += 1;
    }
    if (o.verificationStatus === 'needs_verification') unverifiedCount += 1;
  }

  const funnel = PIPELINE_STATUSES.map((st) => ({
    status: st.id,
    label: st.label,
    count: active.filter((o) => o.status === st.id).length,
  }));

  return {
    total: active.length,
    dueSoonCount,
    overdueCount,
    unverifiedCount,
    appliedCount: active.filter((o) => o.status === 'applied').length,
    acceptedCount: active.filter((o) => o.status === 'accepted').length,
    byCategory,
    funnel,
  };
}

export function buildOpportunityCsvExport(opportunities: OpportunityRecord[]): string {
  const header = 'Title,Organization,Category,Subcategory,Status,Deadline,Verification,OfficialURL';
  const esc = (v?: string) => `"${(v || '').replace(/"/g, '""')}"`;
  const rows = opportunities
    .filter((o) => !o.deletedAt)
    .map((o) =>
      [
        esc(o.title),
        esc(o.organization),
        esc(o.category),
        esc(o.subcategory),
        esc(o.status),
        esc(o.applicationDeadline),
        esc(o.verificationStatus),
        esc(o.officialWebsite),
      ].join(',')
    );
  return [header, ...rows].join('\n');
}

export function updateOpportunityStatus(
  opportunities: OpportunityRecord[],
  oppId: string,
  nextStatus: OpportunityStatus,
  nowIso: string = new Date().toISOString()
): OpportunityRecord[] {
  return opportunities.map((o) => {
    if (o.id !== oppId) return o;
    // Skip duplicate status history entries when the user selects the same status again.
    if (o.status === nextStatus) return o;
    return {
      ...o,
      status: nextStatus,
      // Preserve the first applied date if the opportunity was previously marked applied.
      submittedAt: o.submittedAt || (nextStatus === 'applied' ? nowIso : undefined),
      statusHistory: [
        ...o.statusHistory,
        { status: nextStatus, at: nowIso, note: 'User-recorded update' },
      ],
      updatedAt: nowIso,
    };
  });
}

export function softDeleteOpportunity(
  opportunities: OpportunityRecord[],
  oppId: string,
  nowIso: string = new Date().toISOString()
): OpportunityRecord[] {
  return opportunities.map((o) =>
    o.id === oppId ? { ...o, deletedAt: nowIso, updatedAt: nowIso } : o
  );
}

export function restoreOpportunity(
  opportunities: OpportunityRecord[],
  oppId: string,
  nowIso: string = new Date().toISOString()
): OpportunityRecord[] {
  return opportunities.map((o) =>
    o.id === oppId ? { ...o, deletedAt: null, updatedAt: nowIso } : o
  );
}

export function buildOpportunityJsonBackup(store: OpportunityStore): Record<string, unknown> {
  return {
    format: 'focusflow-opportunity-os-v1',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    opportunities: store.opportunities.map(({ userId: _omit, ...rest }) => rest),
    profile: store.profile,
    sourceBookmarks: store.sourceBookmarks,
  };
}
