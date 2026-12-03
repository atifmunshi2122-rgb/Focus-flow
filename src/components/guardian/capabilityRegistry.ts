import type {
  CapabilityStatus,
  GuardianPlatform,
  GuardianSectionMeta,
  PlatformCapabilityProfile,
} from './types.ts';

export const GUARDIAN_SECTIONS: readonly GuardianSectionMeta[] = [
  {
    id: 'overview',
    label: 'Guardian Overview',
    shortLabel: 'Overview',
    description: 'Platform capability readiness, setup checklist, and zero-fabrication status.',
  },
  {
    id: 'devices',
    label: 'My Devices',
    shortLabel: 'Devices',
    description: 'Register, pair, and manage authorized personal or family devices.',
  },
  {
    id: 'family',
    label: 'Family Circle',
    shortLabel: 'Family',
    description: 'Consent-based family roles, invitations, and explicit device association.',
  },
  {
    id: 'screen_time',
    label: 'Screen Time',
    shortLabel: 'Screen Time',
    description: 'Daily and weekly screen-time summaries from paired native companions.',
    requiresNativeCompanion: true,
    requiredPlatforms: ['android', 'ios', 'windows'],
  },
  {
    id: 'app_insights',
    label: 'App Insights',
    shortLabel: 'App Insights',
    description: 'Per-app usage rankings and category breakdowns from native usage APIs.',
    requiresNativeCompanion: true,
    requiredPlatforms: ['android', 'ios', 'windows'],
  },
  {
    id: 'live_view',
    label: 'Live View',
    shortLabel: 'Live View',
    description: 'Consent-first real-time WebRTC screen sharing and camera view from paired Android devices.',
    requiresNativeCompanion: true,
    requiredPlatforms: ['android'],
  },
  {
    id: 'app_control',
    label: 'App Control',
    shortLabel: 'App Control',
    description: 'Platform-approved app limits, bedtime schedules, and policy enforcement status.',
    requiresNativeCompanion: true,
    requiredPlatforms: ['android', 'ios', 'windows'],
  },
  {
    id: 'web_protection',
    label: 'Web Protection',
    shortLabel: 'Web Safety',
    description: 'Website allowlists, blocklists, and companion filtering policies.',
    requiresNativeCompanion: true,
    requiredPlatforms: ['android', 'ios', 'windows'],
  },
  {
    id: 'location',
    label: 'Location Sharing',
    shortLabel: 'Location',
    description: 'Opt-in location sharing with explicit user permission and battery visibility.',
  },
  {
    id: 'safe_zones',
    label: 'Safe Zones',
    shortLabel: 'Safe Zones',
    description: 'Opt-in geofence entry and exit alerts for authorized family devices.',
    requiresNativeCompanion: true,
    requiredPlatforms: ['android', 'ios'],
  },
  {
    id: 'focus_mode',
    label: 'Focus Mode',
    shortLabel: 'Focus Mode',
    description: 'Schedule distraction-free study blocks across paired companion devices.',
  },
  {
    id: 'activity',
    label: 'Activity Timeline',
    shortLabel: 'Timeline',
    description: 'Chronological audit trail of pairing, policy sync, and authorized events.',
  },
  {
    id: 'alerts',
    label: 'Alerts & Reports',
    shortLabel: 'Alerts',
    description: 'Device offline warnings, permission expirations, and safety reports.',
  },
  {
    id: 'permissions',
    label: 'Permissions & Privacy',
    shortLabel: 'Privacy',
    description: 'Transparent consent controls, data retention, and revocation safeguards.',
  },
] as const;

export interface PwaRuntimeSignals {
  hasNotificationApi: boolean;
  notificationPermission: 'default' | 'granted' | 'denied' | 'unsupported';
  hasGeolocationApi: boolean;
  geolocationPermission?: 'prompt' | 'granted' | 'denied' | 'unknown';
  hasServiceWorker: boolean;
}

export function detectPwaRuntimeSignals(): PwaRuntimeSignals {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      hasNotificationApi: false,
      notificationPermission: 'unsupported',
      hasGeolocationApi: false,
      geolocationPermission: 'unknown',
      hasServiceWorker: false,
    };
  }

  const hasNotificationApi = typeof Notification !== 'undefined';
  const notificationPermission: PwaRuntimeSignals['notificationPermission'] = hasNotificationApi
    ? Notification.permission
    : 'unsupported';

  return {
    hasNotificationApi,
    notificationPermission,
    hasGeolocationApi: 'geolocation' in navigator,
    geolocationPermission: 'unknown',
    hasServiceWorker: 'serviceWorker' in navigator,
  };
}

export function buildGuardianCapabilityRegistry(
  signals: PwaRuntimeSignals = detectPwaRuntimeSignals()
): Record<GuardianPlatform, PlatformCapabilityProfile> {
  const pushStatus: CapabilityStatus = !signals.hasNotificationApi
    ? 'unsupported'
    : signals.notificationPermission === 'granted'
      ? 'supported'
      : 'permission_required';

  const locationStatus: CapabilityStatus = !signals.hasGeolocationApi
    ? 'unsupported'
    : signals.geolocationPermission === 'granted'
      ? 'supported'
      : 'permission_required';

  return {
    pwa: {
      platform: 'pwa',
      platformLabel: 'Existing PWA (Web)',
      companionInstalled: true,
      summary:
        'Central Guardian management dashboard, UI workflows, and opt-in browser notifications/location.',
      capabilities: [
        {
          id: 'pwa_dashboard',
          label: 'Guardian Dashboard',
          description: 'Centralized overview, navigation, and capability status inspection.',
          status: 'supported',
          requirementNote: 'Operational inside FocusFlow PWA.',
        },
        {
          id: 'pwa_family_ui',
          label: 'Family Management Interface',
          description: 'Create family circles, invite members, and manage consent roles.',
          status: 'supported',
          requirementNote: 'UI foundation ready; backend/Firestore sync in Stage 2.',
        },
        {
          id: 'pwa_device_ui',
          label: 'Device Registration Interface',
          description: 'Pairing tokens, device nicknames, and session revocation controls.',
          status: 'supported',
          requirementNote: 'UI foundation ready; device pairing backend in Stage 2.',
        },
        {
          id: 'pwa_web_push',
          label: 'Browser Push Alerts',
          description: 'Deliver Guardian alerts via existing Firebase Web Push infrastructure.',
          status: pushStatus,
          requirementNote:
            pushStatus === 'supported'
              ? 'Browser notification permission granted.'
              : pushStatus === 'unsupported'
                ? 'Notification API unavailable in this browser.'
                : 'Requires explicit browser Notification permission.',
        },
        {
          id: 'pwa_location',
          label: 'Opt-In Browser Location',
          description: 'Share foreground browser location only when explicitly authorized.',
          status: locationStatus,
          requirementNote:
            locationStatus === 'supported'
              ? 'Browser location permission granted.'
              : locationStatus === 'unsupported'
                ? 'Geolocation API unavailable in this browser.'
                : 'Requires explicit browser Geolocation permission.',
        },
        {
          id: 'pwa_bg_app_monitoring',
          label: 'Background Monitoring of Installed Apps',
          description: 'Inspect usage of other native apps installed on the device.',
          status: 'unsupported',
          requirementNote:
            'Web browsers cannot monitor other installed native applications; requires a native companion.',
        },
      ],
    },
    android: {
      platform: 'android',
      platformLabel: 'Android Companion',
      companionInstalled: false,
      summary: 'Native Kotlin companion (Stage 3) using approved Android UsageStats and management APIs.',
      capabilities: [
        {
          id: 'android_app_usage',
          label: 'Installed-App Usage Monitoring',
          description: 'Per-app daily/weekly usage statistics via UsageStatsManager.',
          status: 'permission_required',
          requirementNote: 'Requires Android companion app + explicit Usage Access permission.',
        },
        {
          id: 'android_app_restrictions',
          label: 'App Restrictions & Schedules',
          description: 'Scheduled app limits and focus enforcement.',
          status: 'conditional',
          requirementNote:
            'Requires Android companion + Accessibility/Device Owner or managed-device provisioning.',
        },
        {
          id: 'android_bg_location',
          label: 'Background Location & Safe Zones',
          description: 'Opt-in family location updates and geofence transitions.',
          status: 'permission_required',
          requirementNote: 'Requires Android companion + runtime foreground/background location permission.',
        },
      ],
    },
    ios: {
      platform: 'ios',
      platformLabel: 'iOS Companion',
      companionInstalled: false,
      summary: 'Native Swift companion (Stage 6) using Apple Screen Time frameworks.',
      capabilities: [
        {
          id: 'ios_screen_time',
          label: 'Screen Time & App Controls',
          description: 'Managed app shields, schedules, and activity reports.',
          status: 'entitlement_required',
          requirementNote:
            'Requires iOS companion + Apple FamilyControls, ManagedSettings, and DeviceActivity entitlements.',
        },
        {
          id: 'ios_location',
          label: 'Location & Safe Zones',
          description: 'Opt-in family safety location with CoreLocation authorization.',
          status: 'permission_required',
          requirementNote: 'Requires iOS companion + explicit iOS Location Services authorization.',
        },
      ],
    },
    windows: {
      platform: 'windows',
      platformLabel: 'Windows Companion',
      companionInstalled: false,
      summary: 'Native Windows companion (Stage 7) for supported desktop usage and focus controls.',
      capabilities: [
        {
          id: 'windows_usage',
          label: 'Desktop Usage & Focus Monitoring',
          description: 'Foreground window/app activity and focus session enforcement.',
          status: 'conditional',
          requirementNote:
            'Requires native Windows companion; clearly distinguishes measured vs estimated usage.',
        },
        {
          id: 'windows_filtering',
          label: 'App & Website Controls',
          description: 'Supported Windows management and filtering policies.',
          status: 'conditional',
          requirementNote: 'Requires native Windows companion with standard OS-supported controls.',
        },
      ],
    },
  };
}

export const CAPABILITY_STATUS_META: Record<
  CapabilityStatus,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'accent' }
> = {
  supported: { label: 'Supported', tone: 'success' },
  permission_required: { label: 'Permission Required', tone: 'warning' },
  entitlement_required: { label: 'Entitlement Required', tone: 'warning' },
  conditional: { label: 'Conditional (Native)', tone: 'accent' },
  unsupported: { label: 'Unsupported on Platform', tone: 'neutral' },
  unavailable: { label: 'Unavailable', tone: 'neutral' },
  error: { label: 'Error', tone: 'danger' },
};

