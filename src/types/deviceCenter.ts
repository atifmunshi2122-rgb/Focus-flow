/**
 * Module A — Device Command Center Types
 * 100% deterministic, zero AI, manual hardware inventory (no covert system scanning).
 */

export type DeviceCategory =
  | 'laptop'
  | 'desktop'
  | 'smartphone'
  | 'tablet'
  | 'smartwatch'
  | 'monitor'
  | 'keyboard'
  | 'mouse'
  | 'headphones'
  | 'camera'
  | 'gaming_console'
  | 'router'
  | 'printer'
  | 'storage'
  | 'other';

export type DeviceStatus = 'active' | 'in_repair' | 'inactive' | 'sold' | 'archived';

export interface DeviceSpecs {
  processor?: string;
  ram?: string;
  storage?: string;
  gpu?: string;
  display?: string;
  battery?: string;
  os?: string;
  colour?: string;
  other?: string;
}

export interface DeviceRecord {
  id: string;
  userId: string;
  name: string;
  brand: string;
  model: string;
  category: DeviceCategory;
  purchaseDate?: string; // YYYY-MM-DD
  purchasePriceInr?: number;
  warrantyExpiry?: string; // YYYY-MM-DD
  warrantyProvider?: string;
  serialMasked?: string; // Always store masked/last-4 only in UI metadata
  description?: string;
  status: DeviceStatus;
  photoDataUrl?: string;
  specs: DeviceSpecs;
  createdAt: string;
  updatedAt: string;
}

export type LicenseType =
  | 'free'
  | 'open_source'
  | 'subscription'
  | 'lifetime'
  | 'trial'
  | 'education'
  | 'other';

export interface SoftwareEntry {
  id: string;
  name: string;
  publisher?: string;
  version?: string;
  category: string;
  deviceId: string | null;
  installDate?: string;
  licenseType: LicenseType;
  renewalDate?: string; // YYYY-MM-DD
  website?: string;
  notes?: string; // Never store activation keys/passwords
  favourite?: boolean;
  createdAt: string;
}

export interface RepairRecord {
  id: string;
  deviceId: string;
  date: string; // YYYY-MM-DD
  description: string;
  center?: string;
  costInr?: number;
  partsReplaced?: string;
  status: 'scheduled' | 'in_progress' | 'completed';
  receiptDataUrl?: string;
  linkedFinanceTxId?: string | null;
  createdAt: string;
}

export interface MaintenanceTask {
  id: string;
  deviceId: string | null;
  title: string;
  category: 'cleaning' | 'battery' | 'storage' | 'software' | 'accessory' | 'custom';
  dueDate: string;
  completed: boolean;
  notes?: string;
}

export interface DeviceChecklistItem {
  id: string;
  label: string;
  kind: 'backup' | 'security';
  checked: boolean;
  lastCheckedAt?: string | null;
}

export interface DeviceDocumentItem {
  id: string;
  deviceId: string | null;
  fileName: string;
  category: 'receipt' | 'warranty' | 'manual' | 'invoice' | 'spec' | 'other';
  uploadedAt: string;
  notes?: string;
  dataUrl?: string;
}

export interface DeviceCenterStore {
  devices: DeviceRecord[];
  software: SoftwareEntry[];
  repairs: RepairRecord[];
  maintenance: MaintenanceTask[];
  documents: DeviceDocumentItem[];
  checklists: DeviceChecklistItem[];
  schemaVersion: 1;
}
