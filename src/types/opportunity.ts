/**
 * Opportunity OS — Strongly Typed Data Model
 * Standalone module (completely separate from Career OS job applications).
 * 100% deterministic, zero AI, honest source verification & eligibility evaluation.
 */

export type OpportunityCategory =
  | 'academic'
  | 'technology'
  | 'career_dev'
  | 'learning'
  | 'community';

export type VerificationStatus =
  | 'verified_by_user'
  | 'official_source'
  | 'needs_verification'
  | 'expired'
  | 'closed'
  | 'archived';

export type OpportunityStatus =
  | 'saved'
  | 'interested'
  | 'researching'
  | 'eligible'
  | 'eligibility_uncertain'
  | 'not_eligible'
  | 'preparing'
  | 'applied'
  | 'shortlisted'
  | 'accepted'
  | 'rejected'
  | 'withdrawn'
  | 'expired'
  | 'archived';

export type OpportunityMode = 'online' | 'offline' | 'hybrid' | 'unknown';
export type OpportunityCost = 'free' | 'paid' | 'unknown';

export interface OpportunityEligibilityReq {
  educationLevel?: string;
  requiredCourse?: string;
  requiredBranch?: string;
  minYear?: number;
  maxYear?: number;
  minAge?: number;
  maxAge?: number;
  country?: string;
  requiredSkills?: string[];
}

export interface OpportunityChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface OpportunityStatusEvent {
  status: OpportunityStatus;
  at: string; // ISO
  note?: string;
}

export interface OpportunityRecord {
  id: string;
  userId: string;
  title: string;
  category: OpportunityCategory;
  subcategory: string;
  organization: string;
  description: string;
  officialWebsite?: string;
  applicationUrl?: string;
  sourceName?: string;
  location?: string;
  mode: OpportunityMode;
  cost: OpportunityCost;
  costAmountInr?: number;
  stipendOrPrize?: string;
  applicationDeadline?: string; // YYYY-MM-DD
  eventStartDate?: string; // YYYY-MM-DD
  requiredDocuments: string[];
  checklist: OpportunityChecklistItem[];
  eligibilityReq: OpportunityEligibilityReq;
  verificationStatus: VerificationStatus;
  lastVerifiedAt?: string;
  status: OpportunityStatus;
  statusHistory: OpportunityStatusEvent[];
  referenceNumber?: string;
  submittedAt?: string;
  favourite: boolean;
  tags: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface UserAcademicProfile {
  educationLevel?: string;
  course?: string;
  branch?: string;
  currentYear?: number;
  age?: number;
  country?: string;
  skills: string[];
}

export interface SourceBookmark {
  id: string;
  name: string;
  url: string;
  category: OpportunityCategory;
  notes?: string;
}

export interface OpportunityStore {
  opportunities: OpportunityRecord[];
  profile: UserAcademicProfile;
  sourceBookmarks: SourceBookmark[];
  schemaVersion: 1;
}

export type EligibilityOutcome =
  | 'meets_known'
  | 'partially_meets'
  | 'does_not_meet'
  | 'needs_more_info'
  | 'manual_verification';

export interface EligibilityCheckDetail {
  field: string;
  userValue: string;
  requirement: string;
  result: 'met' | 'not_met' | 'missing_info';
  explanation: string;
}

export interface EligibilityEvaluation {
  outcome: EligibilityOutcome;
  metCount: number;
  notMetCount: number;
  missingCount: number;
  details: EligibilityCheckDetail[];
}
