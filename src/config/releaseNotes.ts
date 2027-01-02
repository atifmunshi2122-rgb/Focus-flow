export interface ReleaseNoteEntry {
  version: string;
  date: string;
  title: string;
  highlights: string[];
}

export const RELEASE_NOTES: readonly ReleaseNoteEntry[] = [
  {
    version: '2.1.0',
    date: '2027-01-02',
    title: 'Complete Privacy, Security, Multi-Channel Notifications & Unified Sync',
    highlights: [
      'Complete permanent account deletion with zero grace period and shared-data anonymization ("Deleted User").',
      'Persistent progressive FocusFlow ID lockout (4 fails -> 2m, then 1 fail -> 5m -> 15m -> 30m -> 1h cap), independent of Google Login.',
      'Independent Email, FCM Push, and In-App notification channels with event-to-channel policy and mandatory security alerts.',
      'Privacy & Security Center with profile visibility, DM permissions, block/unblock management, active sessions, and immutable security logs.',
      'Enhanced Accessibility & Motor Ergonomics with font scaling, color-blind modes, one-handed mode, haptics toggle, and live preview.',
      'Two-Way Google Sheets sync with 3-way conflict detection, explicit deletion conflicts, and unified Finance/Student Budget reconciliation.',
      'Personalization Studio with independent Desktop, Tablet, and Mobile dashboard layouts.',
    ],
  },
  {
    version: '2.0.0',
    date: '2026-12-28',
    title: 'Unified Finance OS, Couple Vaults & Achievement Passport 3.0',
    highlights: [
      'Unified Student Budget Manager, Monthly Allowance, and Finance Overview ledger.',
      'Dual-partner Couple Vault withdrawals with real-time notifications and idempotency guards.',
      'Public read-only Achievement Passport QR sharing with configurable expiration.',
    ],
  },
];

export const APP_CREDITS = [
  'React 19, TypeScript 7, Vite 8 & Tailwind CSS 4',
  'Firebase Authentication, Cloud Firestore, Cloud Storage & FCM',
  'Three.js / React Three Fiber (3D Focus Room & My Home)',
  'Lucide Icons & Motion',
];

export const ARCHITECTURE_LAYERS = [
  { name: 'Frontend', detail: 'React 19 + TypeScript + Vite SPA/PWA with device-tier responsive layouts.' },
  { name: 'Backend API', detail: 'Node.js 22 Express API (Vercel Serverless) with strict server-side auth & validation.' },
  { name: 'Database', detail: 'Cloud Firestore with owner-scoped security rules and Admin SDK transactional services.' },
  { name: 'Authentication', detail: 'Firebase Auth (Google Sign-In + independent 6-char FocusFlow ID with progressive lockout).' },
  { name: 'Push & Email', detail: 'Independent FCM Push, Server Email Outbox (Resend/Webhook), and In-App Notification Center.' },
  { name: 'Storage', detail: 'User-scoped Firebase Storage prefix (users/{uid}/) purged on permanent account deletion.' },
  { name: 'Data Sync & Sheets', detail: 'Firestore offline outbox + Two-Way Google Sheets with 3-way conflict resolution.' },
  { name: 'Security & Privacy', detail: 'Immutable security events, active session revocation, blocklists, and zero-secret diagnostics.' },
];

export const LEGAL_AND_SUPPORT_LINKS = [
  { label: 'Privacy Policy', href: '/PRIVACY_POLICY.md' },
  { label: 'Terms of Service', href: '/TERMS_OF_SERVICE.md' },
  { label: 'System Architecture Guide', href: '/SYSTEM_ARCHITECTURE.md' },
  { label: 'Backup & Recovery Guide', href: '/BACKUP_RECOVERY_GUIDE.md' },
  { label: 'Incident Response Guide', href: '/INCIDENT_RESPONSE_GUIDE.md' },
];
