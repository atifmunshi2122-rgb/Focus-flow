/**
 * Module A — Device Command Center Deterministic Engine (Zero AI)
 */

import type {
  DeviceCategory,
  DeviceCenterStore,
  DeviceChecklistItem,
  DeviceRecord,
  DeviceSpecs,
} from '../../types/deviceCenter.ts';

const DEVICE_STORAGE_PREFIX = 'ff_device_center_v1_';

export const DEVICE_CATEGORIES: Array<{ id: DeviceCategory; label: string }> = [
  { id: 'laptop', label: 'Laptop' },
  { id: 'desktop', label: 'Desktop' },
  { id: 'smartphone', label: 'Smartphone' },
  { id: 'tablet', label: 'Tablet' },
  { id: 'smartwatch', label: 'Smartwatch' },
  { id: 'monitor', label: 'Monitor' },
  { id: 'keyboard', label: 'Keyboard' },
  { id: 'mouse', label: 'Mouse' },
  { id: 'headphones', label: 'Headphones' },
  { id: 'camera', label: 'Camera' },
  { id: 'gaming_console', label: 'Gaming Console' },
  { id: 'router', label: 'Router' },
  { id: 'printer', label: 'Printer' },
  { id: 'storage', label: 'Storage Device' },
  { id: 'other', label: 'Other' },
];

export const DEFAULT_DEVICE_CHECKLISTS: DeviceChecklistItem[] = [
  { id: 'chk_bk_files', label: 'Important files backed up', kind: 'backup', checked: false, lastCheckedAt: null },
  { id: 'chk_bk_ext', label: 'External storage drive checked', kind: 'backup', checked: false, lastCheckedAt: null },
  { id: 'chk_bk_cloud', label: 'Cloud backup reviewed', kind: 'backup', checked: false, lastCheckedAt: null },
  { id: 'chk_bk_docs', label: 'Receipts & warranty docs saved', kind: 'backup', checked: false, lastCheckedAt: null },
  { id: 'chk_sec_lock', label: 'Screen lock enabled', kind: 'security', checked: false, lastCheckedAt: null },
  { id: 'chk_sec_upd', label: 'OS & browser updates checked', kind: 'security', checked: false, lastCheckedAt: null },
  { id: 'chk_sec_rec', label: 'Account recovery options reviewed', kind: 'security', checked: false, lastCheckedAt: null },
];

export function defaultDeviceCenterStore(): DeviceCenterStore {
  return {
    devices: [],
    software: [],
    repairs: [],
    maintenance: [],
    documents: [],
    checklists: DEFAULT_DEVICE_CHECKLISTS.map((c) => ({ ...c })),
    schemaVersion: 1,
  };
}

export function loadDeviceCenterStore(uid?: string | null): DeviceCenterStore {
  if (typeof window === 'undefined') return defaultDeviceCenterStore();
  try {
    const raw = window.localStorage.getItem(`${DEVICE_STORAGE_PREFIX}${uid || 'usr_guest'}`);
    if (!raw) return defaultDeviceCenterStore();
    const parsed = JSON.parse(raw) as Partial<DeviceCenterStore>;
    const defaults = defaultDeviceCenterStore();
    return {
      devices: Array.isArray(parsed.devices) ? parsed.devices : [],
      software: Array.isArray(parsed.software) ? parsed.software : [],
      repairs: Array.isArray(parsed.repairs) ? parsed.repairs : [],
      maintenance: Array.isArray(parsed.maintenance) ? parsed.maintenance : [],
      documents: Array.isArray(parsed.documents) ? parsed.documents : [],
      checklists: Array.isArray(parsed.checklists) && parsed.checklists.length > 0
        ? parsed.checklists
        : defaults.checklists,
      schemaVersion: 1,
    };
  } catch {
    return defaultDeviceCenterStore();
  }
}

export function saveDeviceCenterStore(uid: string | null | undefined, store: DeviceCenterStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${DEVICE_STORAGE_PREFIX}${uid || 'usr_guest'}`,
      JSON.stringify(store)
    );
  } catch {
    // ignore quota errors
  }
}

/** Mask serial identifiers safely so full values are never exposed casually in UI. */
export function maskSerialIdentifier(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

export function getWarrantyStatus(
  warrantyExpiry: string | undefined,
  todayStr: string
): { state: 'active' | 'expiring_soon' | 'expired' | 'unknown'; daysRemaining: number | null } {
  if (!warrantyExpiry || !/^\d{4}-\d{2}-\d{2}$/.test(warrantyExpiry)) {
    return { state: 'unknown', daysRemaining: null };
  }
  const todayMs = new Date(`${todayStr}T12:00:00Z`).getTime();
  const expMs = new Date(`${warrantyExpiry}T12:00:00Z`).getTime();
  const diffDays = Math.round((expMs - todayMs) / 86_400_000);
  if (diffDays < 0) return { state: 'expired', daysRemaining: diffDays };
  if (diffDays <= 30) return { state: 'expiring_soon', daysRemaining: diffDays };
  return { state: 'active', daysRemaining: diffDays };
}

export interface SpecComparisonRow {
  field: keyof DeviceSpecs;
  label: string;
  values: string[];
  differs: boolean;
}

const SPEC_FIELDS: Array<{ field: keyof DeviceSpecs; label: string }> = [
  { field: 'processor', label: 'Processor' },
  { field: 'ram', label: 'RAM' },
  { field: 'storage', label: 'Storage' },
  { field: 'gpu', label: 'GPU' },
  { field: 'display', label: 'Display' },
  { field: 'battery', label: 'Battery' },
  { field: 'os', label: 'Operating System' },
  { field: 'colour', label: 'Colour' },
];

/** Side-by-side deterministic spec comparator (never invents missing specs). */
export function compareDeviceSpecs(devices: DeviceRecord[]): SpecComparisonRow[] {
  return SPEC_FIELDS.map(({ field, label }) => {
    const values = devices.map((d) => {
      const val = d.specs?.[field];
      return val && val.trim() ? val.trim() : 'Unavailable';
    });
    const differs = new Set(values).size > 1;
    return { field, label, values, differs };
  });
}

export function buildSoftwareCsvExport(store: DeviceCenterStore): string {
  const header = 'Software,Publisher,Version,Category,LicenseType,Device,RenewalDate';
  const rows = store.software.map((s) => {
    const dev = store.devices.find((d) => d.id === s.deviceId)?.name || 'Unassigned';
    const esc = (v?: string) => `"${(v || '').replace(/"/g, '""')}"`;
    return [esc(s.name), esc(s.publisher), esc(s.version), esc(s.category), esc(s.licenseType), esc(dev), esc(s.renewalDate)].join(',');
  });
  return [header, ...rows].join('\n');
}

export function buildDeviceJsonArchive(store: DeviceCenterStore): Record<string, unknown> {
  return {
    format: 'focusflow-device-center-v1',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    devices: store.devices.map(({ userId: _u, photoDataUrl: _p, ...rest }) => rest),
    software: store.software,
    repairs: store.repairs.map(({ receiptDataUrl: _r, ...rest }) => rest),
    maintenance: store.maintenance,
    checklists: store.checklists,
  };
}
