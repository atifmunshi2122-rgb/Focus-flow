export type GuardianSectionId =
  | 'overview'
  | 'devices'
  | 'family'
  | 'screen_time'
  | 'app_insights'
  | 'live_view'
  | 'app_control'
  | 'web_protection'
  | 'location'
  | 'safe_zones'
  | 'focus_mode'
  | 'activity'
  | 'alerts'
  | 'permissions';

export type GuardianPlatform = 'pwa' | 'android' | 'ios' | 'windows';

export type CapabilityStatus =
  | 'supported'
  | 'permission_required'
  | 'entitlement_required'
  | 'conditional'
  | 'unsupported'
  | 'unavailable'
  | 'error';

export interface GuardianCapabilityItem {
  id: string;
  label: string;
  description: string;
  status: CapabilityStatus;
  requirementNote: string;
}

export interface PlatformCapabilityProfile {
  platform: GuardianPlatform;
  platformLabel: string;
  companionInstalled: boolean;
  summary: string;
  capabilities: GuardianCapabilityItem[];
}

export interface GuardianSectionMeta {
  id: GuardianSectionId;
  label: string;
  shortLabel: string;
  description: string;
  requiresNativeCompanion?: boolean;
  requiredPlatforms?: GuardianPlatform[];
}

export interface GuardianDeviceRecord {
  id: string;
  nickname: string;
  platform: GuardianPlatform;
  osVersion: string;
  online: boolean;
  lastSyncAt: string | null;
}

export interface GuardianFamilyMemberRecord {
  id: string;
  displayName: string;
  role: 'parent' | 'child' | 'personal';
  linkedDevicesCount: number;
  verifiedAt: string;
}

