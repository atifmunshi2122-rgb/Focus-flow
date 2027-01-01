import {
  JointVault,
  VaultMember,
  VaultContribution,
  VaultExpense,
  VaultSettlement,
  VaultWithdrawalRequest,
  MemberContributionStats,
  VaultSettlementCalculation,
  VaultMilestone,
  VaultSummary,
  VaultActivity,
} from '../types/vault.ts';

/**
 * Validate that a target ratio map is mathematically sound:
 * - Supports 1-member solo vaults ({ [uid]: 100 }) or 2-member joint vaults
 * - Exact key match for active memberUids with non-negative integers 0..100
 * - Combined sum equals exactly 100
 */
export function isValidRatio(ratio: Record<string, number>, memberUids: string[]): boolean {
  if (!ratio || typeof ratio !== 'object' || Array.isArray(ratio)) return false;
  const uniqueMembers = Array.from(new Set((memberUids || []).filter(Boolean)));
  if (uniqueMembers.length !== 1 && uniqueMembers.length !== 2) return false;
  const keys = Object.keys(ratio);
  if (keys.length !== uniqueMembers.length) return false;
  for (const uid of uniqueMembers) {
    if (!Object.prototype.hasOwnProperty.call(ratio, uid)) return false;
    const val = ratio[uid];
    if (typeof val !== 'number' || !Number.isInteger(val) || val < 0 || val > 100) {
      return false;
    }
  }
  const sum = uniqueMembers.reduce((acc, uid) => acc + ratio[uid], 0);
  return sum === 100;
}

/**
 * Precision-safe allocation of target paise according to ratio percentage
 * Guarantees zero penny-rounding drift.
 */
export function allocateTargetPaise(
  totalTargetPaise: number,
  ratioA: number,
  uidA: string,
  uidB: string
): Record<string, number> {
  const shareA = Math.floor((totalTargetPaise * ratioA) / 100);
  const shareB = totalTargetPaise - shareA;
  return {
    [uidA]: shareA,
    [uidB]: shareB,
  };
}

/**
 * Calculate member contribution stats, target shares, and completion percentages.
 */
function isVaultMemberActive(member: VaultMember, vault: JointVault): boolean {
  if (member.status === 'active') return true;
  if (member.status == null) {
    return !Array.isArray(vault.memberUids) || vault.memberUids.includes(member.uid);
  }
  return false;
}

export function computeMemberContributionStats(
  vault: JointVault,
  members: VaultMember[],
  contributions: VaultContribution[]
): Record<string, MemberContributionStats> {
  const stats: Record<string, MemberContributionStats> = {};
  const activeContributions = contributions.filter((c) => c.status === 'active');

  const activeMembers = members.filter((m) => m && m.uid && isVaultMemberActive(m, vault));
  const uidA = activeMembers[0]?.uid || (Array.isArray(vault.memberUids) ? vault.memberUids[0] : '') || '';
  const uidB =
    activeMembers.length >= 2
      ? activeMembers[1]?.uid || (Array.isArray(vault.memberUids) ? vault.memberUids[1] : '') || ''
      : '';

  const rawRatioA = uidA && vault.targetRatio && typeof vault.targetRatio[uidA] === 'number' ? vault.targetRatio[uidA] : 50;
  const ratioA = Number.isFinite(rawRatioA) ? Math.max(0, Math.min(100, rawRatioA)) : 50;
  const targets =
    uidA && uidB
      ? allocateTargetPaise(vault.targetPaise, ratioA, uidA, uidB)
      : uidA
      ? { [uidA]: vault.targetPaise }
      : {};

  for (const member of members) {
    const memberContribs = activeContributions.filter((c) => c.contributedByUid === member.uid);
    const totalPaise = memberContribs.reduce((acc, c) => acc + c.amountPaise, 0);
    const isActive = isVaultMemberActive(member, vault);

    const targetSharePaise = isActive ? targets[member.uid] ?? 0 : 0;
    const targetRatioPercent = !isActive
      ? 0
      : activeMembers.length <= 1
      ? 100
      : member.uid === uidA
      ? ratioA
      : 100 - ratioA;
    const progressPercent =
      isActive && targetSharePaise > 0 && Number.isFinite(totalPaise)
        ? Math.min(100, Math.round((totalPaise / targetSharePaise) * 100))
        : 0;

    stats[member.uid] = {
      uid: member.uid,
      name: member.name,
      totalPaise,
      count: memberContribs.length,
      targetSharePaise,
      targetRatioPercent,
      progressPercent,
    };
  }

  return stats;
}

/**
 * Calculate two-member shared expense settlement.
 *
 * Distinguishes:
 * 1. Joint expenses paid by each member
 * 2. Assigned shares of expenses for each member
 * 3. Reimbursements already settled between members
 * 4. Net outstanding settlement balance
 *
 * Formula:
 * netOwedByBtoA = (paidByA - shareOfA) - (settledByBtoA - settledByAtoB)
 * If > 0: Member B owes Member A
 * If < 0: Member A owes Member B
 * If == 0: Fully settled
 */
export function computeVaultSettlement(
  members: VaultMember[],
  expenses: VaultExpense[],
  settlements: VaultSettlement[]
): VaultSettlementCalculation | null {
  const uniqueActiveMembers: VaultMember[] = [];
  const seenUids = new Set<string>();
  for (const m of members || []) {
    if (m && m.status === 'active' && m.uid && !seenUids.has(m.uid)) {
      seenUids.add(m.uid);
      uniqueActiveMembers.push(m);
    }
  }
  if (uniqueActiveMembers.length !== 2) return null;

  const memberA = uniqueActiveMembers[0];
  const memberB = uniqueActiveMembers[1];
  const activeExpenses = (expenses || []).filter(
    (e) => e && e.status === 'active' && Number.isSafeInteger(e.amountPaise) && e.amountPaise > 0
  );

  let paidByA = 0;
  let paidByB = 0;
  let shareOfA = 0;
  let shareOfB = 0;
  const unresolvedExpenseIds: string[] = [];

  for (const exp of activeExpenses) {
    if (exp.paidByUid !== memberA.uid && exp.paidByUid !== memberB.uid) {
      continue;
    }

    const rawA = exp.memberShares && typeof exp.memberShares[memberA.uid] === 'number' ? exp.memberShares[memberA.uid] : -1;
    const rawB = exp.memberShares && typeof exp.memberShares[memberB.uid] === 'number' ? exp.memberShares[memberB.uid] : -1;
    const hasValidCompleteShares =
      Number.isSafeInteger(rawA) &&
      rawA >= 0 &&
      Number.isSafeInteger(rawB) &&
      rawB >= 0 &&
      rawA + rawB === exp.amountPaise;

    if (hasValidCompleteShares) {
      if (exp.paidByUid === memberA.uid) paidByA += exp.amountPaise;
      else paidByB += exp.amountPaise;
      shareOfA += rawA;
      shareOfB += rawB;
    } else if (exp.splitMode === 'equal') {
      // Equal split has one deterministic reconstruction: 50/50
      if (exp.paidByUid === memberA.uid) paidByA += exp.amountPaise;
      else paidByB += exp.amountPaise;
      const half = Math.floor(exp.amountPaise / 2);
      const rem = exp.amountPaise - half * 2;
      const fallbackA = half + (exp.paidByUid === memberA.uid ? rem : 0);
      const fallbackB = exp.amountPaise - fallbackA;
      shareOfA += fallbackA;
      shareOfB += fallbackB;
    } else {
      // Non-equal legacy expense without valid shares cannot be safely guessed as 50/50 -> needs_review
      unresolvedExpenseIds.push(exp.id);
    }
  }

  let settledByAtoB = 0;
  let settledByBtoA = 0;

  for (const s of settlements || []) {
    if (!s || !Number.isSafeInteger(s.amountPaise) || s.amountPaise <= 0) continue;
    if (s.fromUid === memberA.uid && s.toUid === memberB.uid) {
      settledByAtoB += s.amountPaise;
    } else if (s.fromUid === memberB.uid && s.toUid === memberA.uid) {
      settledByBtoA += s.amountPaise;
    }
  }

  const netBalancePaise = (paidByA - shareOfA) - (settledByBtoA - settledByAtoB);

  let debtorUid: string | null = null;
  let debtorName: string | null = null;
  let creditorUid: string | null = null;
  let creditorName: string | null = null;

  if (netBalancePaise > 0) {
    debtorUid = memberB.uid;
    debtorName = memberB.name;
    creditorUid = memberA.uid;
    creditorName = memberA.name;
  } else if (netBalancePaise < 0) {
    debtorUid = memberA.uid;
    debtorName = memberA.name;
    creditorUid = memberB.uid;
    creditorName = memberB.name;
  }

  return {
    memberA: { uid: memberA.uid, name: memberA.name },
    memberB: { uid: memberB.uid, name: memberB.name },
    totalExpensesPaise: paidByA + paidByB,
    paidByA,
    paidByB,
    shareOfA,
    shareOfB,
    settledByAtoB,
    settledByBtoA,
    netBalancePaise,
    debtorUid,
    debtorName,
    creditorUid,
    creditorName,
    settled: netBalancePaise === 0,
    unresolvedExpenseCount: unresolvedExpenseIds.length,
    unresolvedExpenseIds,
  };
}

/**
 * Split expense amount into precision-safe integer member shares.
 */
export function splitExpense(
  amountPaise: number,
  splitMode: 'equal' | 'ratio' | 'custom',
  uidA: string,
  uidB: string,
  ratioA = 50,
  customShares?: { [uid: string]: number }
): Record<string, number> {
  if (splitMode === 'equal') {
    const shareA = Math.floor(amountPaise / 2);
    const shareB = amountPaise - shareA;
    return { [uidA]: shareA, [uidB]: shareB };
  }

  if (splitMode === 'ratio') {
    const shareA = Math.floor((amountPaise * ratioA) / 100);
    const shareB = amountPaise - shareA;
    return { [uidA]: shareA, [uidB]: shareB };
  }

  // Custom split
  if (customShares) {
    const shareA = customShares[uidA] || 0;
    const shareB = customShares[uidB] || 0;
    if (shareA + shareB === amountPaise && shareA >= 0 && shareB >= 0) {
      return { [uidA]: shareA, [uidB]: shareB };
    }
  }

  // Fallback to equal split if custom shares invalid
  const fallbackA = Math.floor(amountPaise / 2);
  return { [uidA]: fallbackA, [uidB]: amountPaise - fallbackA };
}

/**
 * Calculate milestones (25%, 50%, 75%, 100%) and their achievement status.
 */
export function computeMilestones(
  targetPaise: number,
  totalContributedPaise: number,
  activities: VaultActivity[] = []
): VaultMilestone[] {
  const percentages: (25 | 50 | 75 | 100)[] = [25, 50, 75, 100];
  return percentages.map((percent) => {
    const milestoneTarget = Math.floor((targetPaise * percent) / 100);
    const achieved = targetPaise > 0 && totalContributedPaise >= milestoneTarget;
    const activity = activities.find(
      (a) => a.type === 'milestone_achieved' && (a.metadata as { percent?: number } | undefined)?.percent === percent
    );

    return {
      percent,
      targetPaise: milestoneTarget,
      achieved,
      achievedAt: activity?.timestamp,
    };
  });
}

/**
 * Build a complete, unified summary for a vault.
 */
export function buildVaultSummary(
  vault: JointVault,
  members: VaultMember[],
  contributions: VaultContribution[],
  expenses: VaultExpense[] = [],
  settlements: VaultSettlement[] = [],
  activities: VaultActivity[] = [],
  withdrawalRequests: VaultWithdrawalRequest[] = []
): VaultSummary {
  const activeContributions = contributions.filter((c) => c.status === 'active');
  const totalContributedPaise = activeContributions.reduce((acc, c) => acc + c.amountPaise, 0);
  const totalWithdrawnPaise = withdrawalRequests
    .filter((w) => w.status === 'approved')
    .reduce((acc, w) => acc + w.amountPaise, 0);
  const currentBalancePaise = Math.max(0, totalContributedPaise - totalWithdrawnPaise);
  const pendingWithdrawalPaise = withdrawalRequests
    .filter((w) => w.status === 'pending')
    .reduce((acc, w) => acc + w.amountPaise, 0);
  const availableForWithdrawalPaise = Math.max(0, currentBalancePaise - pendingWithdrawalPaise);

  const remainingTargetPaise = Math.max(0, vault.targetPaise - currentBalancePaise);
  const progressPercentage =
    vault.targetPaise > 0 ? Math.min(100, Math.round((currentBalancePaise / vault.targetPaise) * 100)) : 100;

  const memberStats = computeMemberContributionStats(vault, members, contributions);
  const settlement = computeVaultSettlement(members, expenses, settlements);
  const milestones = computeMilestones(vault.targetPaise, totalContributedPaise, activities);
  const recentActivity = [...activities]
    .sort((a, b) => {
      const tsA = typeof a.timestamp === 'string' ? a.timestamp : '';
      const tsB = typeof b.timestamp === 'string' ? b.timestamp : '';
      const cmp = tsB.localeCompare(tsA);
      return cmp !== 0 ? cmp : String(b.id || '').localeCompare(String(a.id || ''));
    })
    .slice(0, 30);

  const reversedContributionIds = Array.from(
    new Set(contributions.filter((c) => c && c.status === 'reversed' && c.id).map((c) => c.id))
  );
  const reversedExpenseIds = Array.from(
    new Set(expenses.filter((e) => e && e.status === 'reversed' && e.id).map((e) => e.id))
  );

  const sortedWithdrawalRequests = [...withdrawalRequests].sort((a, b) => {
    const tsA = typeof a.createdAt === 'string' ? a.createdAt : '';
    const tsB = typeof b.createdAt === 'string' ? b.createdAt : '';
    const cmp = tsB.localeCompare(tsA);
    return cmp !== 0 ? cmp : String(b.id || '').localeCompare(String(a.id || ''));
  });

  return {
    vault,
    members,
    totalContributedPaise,
    remainingTargetPaise,
    progressPercentage,
    memberStats,
    settlement,
    milestones,
    recentActivity,
    reversedContributionIds,
    reversedExpenseIds,
    totalWithdrawnPaise,
    currentBalancePaise,
    pendingWithdrawalPaise,
    availableForWithdrawalPaise,
    withdrawalRequests: sortedWithdrawalRequests,
  };
}

