import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  Laptop,
  Plus,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  DEVICE_CATEGORIES,
  buildDeviceJsonArchive,
  buildSoftwareCsvExport,
  compareDeviceSpecs,
  getWarrantyStatus,
  loadDeviceCenterStore,
  maskSerialIdentifier,
  saveDeviceCenterStore,
} from '../../lib/deviceCenter/deviceCenterEngine.ts';
import type {
  DeviceCategory,
  DeviceCenterStore,
  DeviceRecord,
  LicenseType,
  RepairRecord,
  SoftwareEntry,
} from '../../types/deviceCenter.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

type DeviceTab = 'overview' | 'devices' | 'compare' | 'software' | 'repairs' | 'checklists';

export const DeviceCommandCenter: React.FC = () => {
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const todayStr = useMemo(
    () => getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE),
    [settings?.timezone]
  );

  const [store, setStore] = useState<DeviceCenterStore>(() => loadDeviceCenterStore(uid));
  const [tab, setTab] = useState<DeviceTab>('overview');

  // Device form
  const [devName, setDevName] = useState('');
  const [devBrand, setDevBrand] = useState('');
  const [devModel, setDevModel] = useState('');
  const [devCategory, setDevCategory] = useState<DeviceCategory>('laptop');
  const [devSerial, setDevSerial] = useState('');
  const [devWarranty, setDevWarranty] = useState('');
  const [devRam, setDevRam] = useState('');
  const [devCpu, setDevCpu] = useState('');
  const [devStorage, setDevStorage] = useState('');

  // Software form
  const [swName, setSwName] = useState('');
  const [swLicense, setSwLicense] = useState<LicenseType>('free');
  const [swDeviceId, setSwDeviceId] = useState<string>('');
  const [swRenewal, setSwRenewal] = useState('');

  // Repair form
  const [repDeviceId, setRepDeviceId] = useState('');
  const [repDesc, setRepDesc] = useState('');
  const [repCost, setRepCost] = useState('');

  // Comparison selection
  const [compareIds, setCompareIds] = useState<string[]>([]);

  useEffect(() => {
    setStore(loadDeviceCenterStore(uid));
  }, [uid]);

  const persist = (next: DeviceCenterStore) => {
    setStore(next);
    saveDeviceCenterStore(uid, next);
  };

  const kpis = useMemo(() => {
    const active = store.devices.filter((d) => d.status === 'active').length;
    const archived = store.devices.filter((d) => d.status === 'archived').length;
    const warrantyAlerts = store.devices.filter((d) => {
      const s = getWarrantyStatus(d.warrantyExpiry, todayStr);
      return s.state === 'expiring_soon';
    }).length;
    return { total: store.devices.length, active, archived, warrantyAlerts };
  }, [store.devices, todayStr]);

  const handleAddDevice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!devName.trim()) {
      showToast('Enter a device name', 'error');
      return;
    }
    const now = new Date().toISOString();
    const record: DeviceRecord = {
      id: `dev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      userId: uid,
      name: devName.trim(),
      brand: devBrand.trim() || 'Generic',
      model: devModel.trim() || 'Model N/A',
      category: devCategory,
      warrantyExpiry: devWarranty || undefined,
      serialMasked: maskSerialIdentifier(devSerial),
      status: 'active',
      specs: {
        processor: devCpu.trim() || undefined,
        ram: devRam.trim() || undefined,
        storage: devStorage.trim() || undefined,
      },
      createdAt: now,
      updatedAt: now,
    };
    persist({ ...store, devices: [record, ...store.devices] });
    setDevName('');
    setDevBrand('');
    setDevModel('');
    setDevSerial('');
    setDevWarranty('');
    setDevCpu('');
    setDevRam('');
    setDevStorage('');
    showToast(`Registered ${record.name}`, 'success');
  };

  const handleAddSoftware = (e: React.FormEvent) => {
    e.preventDefault();
    if (!swName.trim()) {
      showToast('Enter software name', 'error');
      return;
    }
    const entry: SoftwareEntry = {
      id: `sw_${Date.now()}`,
      name: swName.trim(),
      category: 'General',
      deviceId: swDeviceId || null,
      licenseType: swLicense,
      renewalDate: swRenewal || undefined,
      createdAt: new Date().toISOString(),
    };
    persist({ ...store, software: [entry, ...store.software] });
    setSwName('');
    setSwRenewal('');
    showToast(`Added ${entry.name} (license metadata only)`, 'success');
  };

  const handleAddRepair = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repDeviceId || !repDesc.trim()) {
      showToast('Select a device and enter repair details', 'error');
      return;
    }
    const rec: RepairRecord = {
      id: `rep_${Date.now()}`,
      deviceId: repDeviceId,
      date: todayStr,
      description: repDesc.trim(),
      costInr: repCost ? Number(repCost) : undefined,
      status: 'completed',
      createdAt: new Date().toISOString(),
    };
    persist({ ...store, repairs: [rec, ...store.repairs] });
    setRepDesc('');
    setRepCost('');
    showToast('Repair logged to timeline', 'success');
  };

  const downloadFile = (text: string, name: string, mime: string) => {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedCompareDevices = store.devices.filter((d) => compareIds.includes(d.id));
  const compRows = selectedCompareDevices.length >= 2 ? compareDeviceSpecs(selectedCompareDevices) : [];

  return (
    <div className="space-y-5">
      <ThemeCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-sky-500/15 text-sky-700 dark:text-sky-300">
              <Laptop className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-[var(--ff-text-primary)]">Device Command Center</h1>
              <p className="text-xs text-[var(--ff-text-muted)]">
                Manual hardware inventory, masked serials, software registry, warranty &amp; repair lifecycle.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <ThemeButton
              variant="secondary"
              size="sm"
              onClick={() => downloadFile(buildSoftwareCsvExport(store), `software-registry-${todayStr}.csv`, 'text/csv')}
            >
              <Download className="w-3.5 h-3.5" /> Software CSV
            </ThemeButton>
            <ThemeButton
              variant="secondary"
              size="sm"
              onClick={() =>
                downloadFile(
                  JSON.stringify(buildDeviceJsonArchive(store), null, 2),
                  `device-archive-${todayStr}.json`,
                  'application/json'
                )
              }
            >
              <Download className="w-3.5 h-3.5" /> JSON Archive
            </ThemeButton>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Registered</div>
            <div className="text-lg font-mono font-bold text-[var(--ff-text-primary)]">{kpis.total}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Active</div>
            <div className="text-lg font-mono font-bold text-emerald-700 dark:text-emerald-300">{kpis.active}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Warranty ≤30d</div>
            <div className="text-lg font-mono font-bold text-amber-700 dark:text-amber-300">{kpis.warrantyAlerts}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Repairs Logged</div>
            <div className="text-lg font-mono font-bold text-sky-700 dark:text-sky-300">{store.repairs.length}</div>
          </div>
        </div>
      </ThemeCard>

      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'overview', label: 'Overview & Add', icon: Laptop },
            { id: 'devices', label: `My Devices (${store.devices.length})`, icon: Cpu },
            { id: 'compare', label: 'Spec Comparison', icon: Cpu },
            { id: 'software', label: `Software (${store.software.length})`, icon: ShieldCheck },
            { id: 'repairs', label: `Repairs (${store.repairs.length})`, icon: Wrench },
            { id: 'checklists', label: 'Backup & Security', icon: CheckCircle2 },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <ThemeButton key={t.id} variant={tab === t.id ? 'primary' : 'secondary'} size="sm" onClick={() => setTab(t.id)}>
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </ThemeButton>
          );
        })}
      </div>

      {tab === 'overview' && (
        <ThemeCard className="p-5 space-y-3">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Register a Device</h3>
          <form onSubmit={handleAddDevice} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <ThemeInput placeholder="Device Name *" value={devName} onChange={(e) => setDevName(e.target.value)} />
            <ThemeInput placeholder="Brand (e.g. Apple)" value={devBrand} onChange={(e) => setDevBrand(e.target.value)} />
            <ThemeInput placeholder="Model (e.g. MacBook Air M2)" value={devModel} onChange={(e) => setDevModel(e.target.value)} />
            <select
              value={devCategory}
              onChange={(e) => setDevCategory(e.target.value as DeviceCategory)}
              className="h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            >
              {DEVICE_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
            <ThemeInput placeholder="Processor (optional)" value={devCpu} onChange={(e) => setDevCpu(e.target.value)} />
            <ThemeInput placeholder="RAM (optional)" value={devRam} onChange={(e) => setDevRam(e.target.value)} />
            <ThemeInput placeholder="Storage (optional)" value={devStorage} onChange={(e) => setDevStorage(e.target.value)} />
            <ThemeInput placeholder="Serial (masked on save)" value={devSerial} onChange={(e) => setDevSerial(e.target.value)} />
            <ThemeInput type="date" value={devWarranty} onChange={(e) => setDevWarranty(e.target.value)} />
            <ThemeButton type="submit" variant="primary" size="sm">
              <Plus className="w-4 h-4" /> Register Device
            </ThemeButton>
          </form>
        </ThemeCard>
      )}

      {tab === 'devices' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {store.devices.length === 0 ? (
            <ThemeCard className="p-8 text-center text-xs text-[var(--ff-text-muted)] md:col-span-2">
              No devices registered yet. Add your laptop, phone, or accessories in Overview &amp; Add.
            </ThemeCard>
          ) : (
            store.devices.map((d) => {
              const w = getWarrantyStatus(d.warrantyExpiry, todayStr);
              return (
                <ThemeCard key={d.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">{d.name}</h4>
                      <div className="text-[11px] text-[var(--ff-text-muted)]">{d.brand} · {d.model}</div>
                    </div>
                    <ThemeBadge tone={w.state === 'expired' ? 'danger' : w.state === 'expiring_soon' ? 'warning' : 'success'}>
                      {w.state === 'unknown' ? d.category : `Warranty: ${w.state.replace('_', ' ')}`}
                    </ThemeBadge>
                  </div>
                  <div className="text-[11px] font-mono text-[var(--ff-text-secondary)]">
                    CPU: {d.specs.processor || 'Unavailable'} · RAM: {d.specs.ram || 'Unavailable'} · Storage: {d.specs.storage || 'Unavailable'}
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-[var(--ff-border-color)]/50">
                    <span className="font-mono text-[10px] text-[var(--ff-text-muted)]">
                      Serial: {d.serialMasked || 'Not set'}
                    </span>
                    <button
                      type="button"
                      onClick={() => persist({ ...store, devices: store.devices.filter((x) => x.id !== d.id) })}
                      className="p-1.5 rounded-lg text-rose-700 dark:text-rose-300 hover:bg-rose-500/10"
                      aria-label={`Remove ${d.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </ThemeCard>
              );
            })
          )}
        </div>
      )}

      {tab === 'compare' && (
        <ThemeCard className="p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            {store.devices.map((d) => {
              const sel = compareIds.includes(d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() =>
                    setCompareIds((prev) => (sel ? prev.filter((x) => x !== d.id) : [...prev, d.id].slice(-3)))
                  }
                  className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                    sel ? 'bg-[var(--ff-accent)] text-white border-transparent' : 'border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
                  }`}
                >
                  {d.name}
                </button>
              );
            })}
          </div>
          {compRows.length === 0 ? (
            <p className="text-xs text-[var(--ff-text-muted)]">Select at least 2 registered devices to compare specifications.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-[var(--ff-border-color)]">
                  <tr>
                    <th className="py-2 text-left">Specification</th>
                    {selectedCompareDevices.map((d) => (
                      <th key={d.id} className="py-2 text-left">{d.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ff-border-color)]/50">
                  {compRows.map((row) => (
                    <tr key={row.field} className={row.differs ? 'bg-amber-500/8' : ''}>
                      <td className="py-2 font-semibold">{row.label}</td>
                      {row.values.map((v, i) => (
                        <td key={i} className="py-2 font-mono">{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ThemeCard>
      )}

      {tab === 'software' && (
        <ThemeCard className="p-5 space-y-4">
          <form onSubmit={handleAddSoftware} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
            <ThemeInput placeholder="Software name" value={swName} onChange={(e) => setSwName(e.target.value)} />
            <select
              value={swLicense}
              onChange={(e) => setSwLicense(e.target.value as LicenseType)}
              className="h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            >
              <option value="free">Free</option>
              <option value="open_source">Open Source</option>
              <option value="subscription">Subscription</option>
              <option value="lifetime">Lifetime</option>
              <option value="education">Education</option>
              <option value="trial">Trial</option>
            </select>
            <select
              value={swDeviceId}
              onChange={(e) => setSwDeviceId(e.target.value)}
              className="h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            >
              <option value="">All / Unassigned</option>
              {store.devices.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
            <ThemeInput type="date" value={swRenewal} onChange={(e) => setSwRenewal(e.target.value)} />
            <ThemeButton type="submit" variant="primary" size="sm">Add Software</ThemeButton>
          </form>
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            Security rule: store metadata only — never enter activation keys or account passwords.
          </p>
          <div className="divide-y divide-[var(--ff-border-color)]/60 text-xs">
            {store.software.map((s) => (
              <div key={s.id} className="py-2 flex items-center justify-between gap-2">
                <span><strong>{s.name}</strong> · {s.licenseType}</span>
                <span className="font-mono text-[11px] text-[var(--ff-text-muted)]">{s.renewalDate || 'No renewal'}</span>
              </div>
            ))}
          </div>
        </ThemeCard>
      )}

      {tab === 'repairs' && (
        <ThemeCard className="p-5 space-y-4">
          <form onSubmit={handleAddRepair} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
            <select
              value={repDeviceId}
              onChange={(e) => setRepDeviceId(e.target.value)}
              className="h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            >
              <option value="">Select device...</option>
              {store.devices.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
            <ThemeInput placeholder="Repair description" value={repDesc} onChange={(e) => setRepDesc(e.target.value)} />
            <ThemeInput type="number" placeholder="Cost (₹ optional)" value={repCost} onChange={(e) => setRepCost(e.target.value)} />
            <ThemeButton type="submit" variant="primary" size="sm">Log Repair</ThemeButton>
          </form>
          <div className="divide-y divide-[var(--ff-border-color)]/60 text-xs">
            {store.repairs.map((r) => (
              <div key={r.id} className="py-2 flex items-center justify-between gap-2">
                <span><strong>{store.devices.find((d) => d.id === r.deviceId)?.name || 'Device'}</strong>: {r.description}</span>
                <span className="font-mono text-[11px]">{r.date}{r.costInr ? ` · ₹${r.costInr}` : ''}</span>
              </div>
            ))}
          </div>
        </ThemeCard>
      )}

      {tab === 'checklists' && (
        <ThemeCard className="p-5 space-y-3">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Backup &amp; Security Checklists</h3>
          <div className="space-y-2 text-xs">
            {store.checklists.map((chk) => (
              <label
                key={chk.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={chk.checked}
                    onChange={() =>
                      persist({
                        ...store,
                        checklists: store.checklists.map((c) =>
                          c.id === chk.id
                            ? { ...c, checked: !c.checked, lastCheckedAt: new Date().toISOString() }
                            : c
                        ),
                      })
                    }
                  />
                  <span className={chk.checked ? 'line-through text-[var(--ff-text-muted)]' : ''}>{chk.label}</span>
                </span>
                <ThemeBadge tone={chk.kind === 'backup' ? 'info' : 'success'}>{chk.kind}</ThemeBadge>
              </label>
            ))}
          </div>
        </ThemeCard>
      )}
    </div>
  );
};

export default DeviceCommandCenter;
