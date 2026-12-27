import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Link2,
  Loader2,
  ShieldCheck,
  Star,
  Upload,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { formatCurrency } from '../../lib/currency.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { triggerMicroConfetti } from '../../lib/microConfetti.ts';
import { playTactileSfx } from '../../lib/tactileAudio.ts';
import { sheetHubStore } from '../../lib/sheetHub/sheetHubStore.ts';
import {
  autoMapColumns,
  buildBillsPreview,
  buildEnvelopesPreview,
  buildFitnessLogsPreview,
  buildStudyAttendancePreview,
  buildSubscriptionsPreview,
  buildTasksPreview,
  buildTemplateCsvContent,
  buildTimeBlocksPreview,
  buildTransactionsPreview,
  convertSheetHubTabToDataset,
  extractGoogleSheetCsvUrl,
  formatMinutesLabel,
  parseDelimitedTextToDataset,
  UNIVERSAL_TARGET_CONFIGS,
  type ColumnMapping,
  type ParsedBillRow,
  type ParsedEnvelopeRow,
  type ParsedFitnessLogRow,
  type ParsedStudyAttendanceRow,
  type ParsedSubscriptionRow,
  type ParsedTaskRow,
  type ParsedTimeBlockRow,
  type ParsedTransactionRow,
  type TabularDataset,
  type UniversalImportTarget,
} from '../../lib/universalSheetImporter.ts';
import {
  loadAttendanceRecords,
  saveAttendanceRecords,
  type AttendanceSubjectRecord,
} from '../../lib/studyPowerPackEngine.ts';
import { loadHomeWorkoutStore, saveHomeWorkoutStore } from '../../lib/homeWorkoutEngine.ts';
import type {
  Bill,
  BudgetEnvelope,
  ExpenseCategory,
  ExpenseTransaction,
  IncomeTransaction,
  SubscriptionPlan,
  Task,
  TimeBlock,
} from '../../types/index.ts';
import type { SheetConnection, SheetTabSchema } from '../../types/sheetHub.ts';
import {
  ThemeBadge,
  ThemeButton,
  ThemeInput,
  ThemeModal,
  ThemeProgressBar,
  ThemeSelect,
  ThemeTextarea,
} from '../ui/ThemePrimitives.tsx';

type ImportSourceTab = 'sheet_hub' | 'csv_file' | 'paste_url';
type ModalStep = 'source' | 'preview';

export interface UniversalSheetImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  target: UniversalImportTarget;
  onImported?: (count: number) => void;
}

export const UniversalSheetImportModal: React.FC<UniversalSheetImportModalProps> = ({
  isOpen,
  onClose,
  target,
  onImported,
}) => {
  const { user, firebaseUser, settings, currency, showToast, triggerRefresh, setCurrentTab } = useApp();
  const activeUid = firebaseUser?.uid || user?.id || 'usr_guest';
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = useMemo(() => getTodayDateString(tz), [tz]);
  const config = UNIVERSAL_TARGET_CONFIGS[target];

  const [step, setStep] = useState<ModalStep>('source');
  const [sourceTab, setSourceTab] = useState<ImportSourceTab>('sheet_hub');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Connected Sheet Hub state
  const [connections, setConnections] = useState<SheetConnection[]>([]);
  const [loadingConns, setLoadingConns] = useState(false);
  const [selectedConnId, setSelectedConnId] = useState('');
  const [tabs, setTabs] = useState<SheetTabSchema[]>([]);
  const [loadingTabs, setLoadingTabs] = useState(false);
  const [selectedTabId, setSelectedTabId] = useState('');
  const [loadingTabRows, setLoadingTabRows] = useState(false);

  // Paste / Public URL state
  const [sheetUrlInput, setSheetUrlInput] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Parsed dataset & mapping
  const [dataset, setDataset] = useState<TabularDataset | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [skipDuplicates, setSkipDuplicates] = useState(true);

  // Existing records for deduplication & category matching
  const [existingTasks, setExistingTasks] = useState<Task[]>([]);
  const [existingBlocks, setExistingBlocks] = useState<TimeBlock[]>([]);
  const [existingExpenses, setExistingExpenses] = useState<ExpenseTransaction[]>([]);
  const [existingIncomes, setExistingIncomes] = useState<IncomeTransaction[]>([]);
  const [existingBills, setExistingBills] = useState<Bill[]>([]);
  const [existingSubs, setExistingSubs] = useState<SubscriptionPlan[]>([]);
  const [existingEnvelopes, setExistingEnvelopes] = useState<BudgetEnvelope[]>([]);
  const [existingAttendance, setExistingAttendance] = useState<AttendanceSubjectRecord[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);

  // Import execution state
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importDoneSummary, setImportDoneSummary] = useState<{ imported: number; skipped: number; failed: number } | null>(null);

  // Reset and load initial data on open
  useEffect(() => {
    if (!isOpen) {
      setStep('source');
      setErrorMsg(null);
      setDataset(null);
      setMapping({});
      setPastedText('');
      setSheetUrlInput('');
      setImportDoneSummary(null);
      setImportProgress(0);
      return;
    }

    let active = true;
    setLoadingConns(true);
    setErrorMsg(null);

    sheetHubStore
      .listConnections(activeUid)
      .then((list) => {
        if (!active) return;
        setConnections(list);
        if (list.length > 0) {
          setSelectedConnId(list[0].id);
        } else {
          setSourceTab('csv_file');
        }
      })
      .catch(() => {
        if (active) setSourceTab('csv_file');
      })
      .finally(() => {
        if (active) setLoadingConns(false);
      });

    // Load existing data for dedupe & category resolution
    const loadExisting = async () => {
      try {
        if (target === 'tasks') {
          const list = await api.getTasks().catch(() => [] as Task[]);
          if (active) setExistingTasks(list);
        } else if (target === 'timeblocks') {
          const list = await api.getTimeBlocks().catch(() => [] as TimeBlock[]);
          if (active) setExistingBlocks(list);
        } else if (target === 'transactions') {
          const [exp, inc, cats] = await Promise.all([
            api.getExpenses().catch(() => [] as ExpenseTransaction[]),
            api.getIncomes().catch(() => [] as IncomeTransaction[]),
            api.getCategories().catch(() => [] as ExpenseCategory[]),
          ]);
          if (active) {
            setExistingExpenses(exp);
            setExistingIncomes(inc);
            setCategories(cats);
          }
        } else if (target === 'bills') {
          const [billsList, cats] = await Promise.all([
            api.getBills('ALL').catch(() => [] as Bill[]),
            api.getCategories().catch(() => [] as ExpenseCategory[]),
          ]);
          if (active) {
            setExistingBills(billsList);
            setCategories(cats);
          }
        } else if (target === 'subscriptions') {
          const [subsList, cats] = await Promise.all([
            api.getSubscriptions().catch(() => [] as SubscriptionPlan[]),
            api.getCategories().catch(() => [] as ExpenseCategory[]),
          ]);
          if (active) {
            setExistingSubs(subsList);
            setCategories(cats);
          }
        } else if (target === 'envelopes') {
          const [envsList, cats] = await Promise.all([
            api.getEnvelopes(todayStr.slice(0, 7)).catch(() => [] as BudgetEnvelope[]),
            api.getCategories().catch(() => [] as ExpenseCategory[]),
          ]);
          if (active) {
            setExistingEnvelopes(envsList);
            setCategories(cats);
          }
        } else if (target === 'study_attendance') {
          if (active) setExistingAttendance(loadAttendanceRecords(activeUid));
        }
      } catch {
        // non-fatal
      }
    };
    void loadExisting();

    return () => {
      active = false;
    };
  }, [isOpen, activeUid, target]);

  // Load tabs when a connected sheet is selected
  useEffect(() => {
    if (!isOpen || !selectedConnId) {
      setTabs([]);
      setSelectedTabId('');
      return;
    }
    let active = true;
    setLoadingTabs(true);
    sheetHubStore
      .listTabsForConnection(activeUid, selectedConnId)
      .then((list) => {
        if (!active) return;
        setTabs(list);
        if (list.length > 0) setSelectedTabId(list[0].id);
      })
      .catch(() => {
        if (active) setTabs([]);
      })
      .finally(() => {
        if (active) setLoadingTabs(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, activeUid, selectedConnId]);

  const loadDatasetAndAdvance = (nextDataset: TabularDataset) => {
    if (nextDataset.headers.length === 0 || nextDataset.rows.length === 0) {
      setErrorMsg('No data rows found. Make sure the first row has column headers and at least 1 data row.');
      return;
    }
    setErrorMsg(null);
    setDataset(nextDataset);
    setMapping(autoMapColumns(nextDataset.headers, target));
    setImportDoneSummary(null);
    setStep('preview');
    playTactileSfx('tap');
  };

  const handleLoadFromSheetHub = async () => {
    const conn = connections.find((c) => c.id === selectedConnId);
    const tab = tabs.find((t) => t.id === selectedTabId);
    if (!conn || !tab) {
      setErrorMsg('Select a connected spreadsheet and tab first.');
      return;
    }
    setLoadingTabRows(true);
    setErrorMsg(null);
    try {
      const rows = await sheetHubStore.loadTabRows(activeUid, tab.id, conn.id);
      const ds = convertSheetHubTabToDataset(tab, rows, conn.title);
      loadDatasetAndAdvance(ds);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load rows from connected sheet.');
    } finally {
      setLoadingTabRows(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      const ds = parseDelimitedTextToDataset(text, file.name);
      loadDatasetAndAdvance(ds);
    } catch {
      setErrorMsg('Could not read the selected file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleFetchPublicSheetUrl = async () => {
    const csvUrl = extractGoogleSheetCsvUrl(sheetUrlInput);
    if (!csvUrl) {
      setErrorMsg('Paste a valid Google Sheets link (e.g. https://docs.google.com/spreadsheets/d/.../edit).');
      return;
    }
    setFetchingUrl(true);
    setErrorMsg(null);
    try {
      const res = await fetch(csvUrl);
      if (!res.ok) {
        throw new Error('Sheet is private or unreachable. Set sharing to "Anyone with the link" or connect it in Sheet Sync Hub.');
      }
      const text = await res.text();
      if (text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) {
        throw new Error('This Google Sheet requires sign-in. Connect it in Sheet Sync Hub or copy-paste rows below.');
      }
      const ds = parseDelimitedTextToDataset(text, 'Google Sheet URL');
      loadDatasetAndAdvance(ds);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to fetch Google Sheet CSV.');
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleParsePastedText = () => {
    if (!pastedText.trim()) {
      setErrorMsg('Paste rows copied from Google Sheets, Excel, or CSV first.');
      return;
    }
    const ds = parseDelimitedTextToDataset(pastedText, 'Pasted Table');
    loadDatasetAndAdvance(ds);
  };

  const handleDownloadTemplate = () => {
    const csv = buildTemplateCsvContent(target);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = config.templateFilename;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Downloaded ${config.templateFilename}`, 'info');
  };

  // Compute live typed preview whenever dataset or mapping changes
  const previewRows = useMemo(() => {
    if (!dataset) return [];
    if (target === 'tasks') return buildTasksPreview(dataset, mapping, existingTasks, todayStr);
    if (target === 'timeblocks') return buildTimeBlocksPreview(dataset, mapping, existingBlocks, todayStr);
    if (target === 'transactions') {
      return buildTransactionsPreview(dataset, mapping, categories, existingExpenses, existingIncomes, todayStr);
    }
    if (target === 'bills') return buildBillsPreview(dataset, mapping, categories, existingBills, todayStr);
    if (target === 'envelopes') return buildEnvelopesPreview(dataset, mapping, categories, existingEnvelopes);
    if (target === 'fitness_logs') return buildFitnessLogsPreview(dataset, mapping, todayStr);
    if (target === 'study_attendance') return buildStudyAttendancePreview(dataset, mapping, existingAttendance);
    return buildSubscriptionsPreview(dataset, mapping, categories, existingSubs, todayStr);
  }, [dataset, mapping, target, existingTasks, existingBlocks, existingExpenses, existingIncomes, existingBills, existingSubs, existingEnvelopes, existingAttendance, categories, todayStr]);

  const duplicateCount = useMemo(
    () => previewRows.filter((r) => r.isDuplicate).length,
    [previewRows]
  );

  const rowsToImport = useMemo(
    () => (skipDuplicates ? previewRows.filter((r) => !r.isDuplicate) : previewRows),
    [previewRows, skipDuplicates]
  );

  const handleExecuteImport = async () => {
    if (rowsToImport.length === 0 || isImporting) return;
    setIsImporting(true);
    setImportProgress(5);
    setErrorMsg(null);

    let imported = 0;
    let failed = 0;
    const total = rowsToImport.length;

    for (let i = 0; i < total; i++) {
      const row = rowsToImport[i];
      try {
        if (target === 'tasks') {
          const r = row as ParsedTaskRow;
          const createdTask = await api.createTask(
            {
              title: r.title,
              description: r.description,
              priority: r.priority,
              important: r.important,
              status: r.status,
              category: r.category,
              estimatedPomodoros: r.estimatedPomodoros,
              dueDate: r.dueDate,
              recurrence: 'none',
              subtasks: [],
            },
            { silentNotification: true }
          );
          if (r.important && createdTask?.id && typeof window !== 'undefined') {
            try {
              const impKey = `ff_important_tasks_v1_${activeUid}`;
              const existingImp = JSON.parse(window.localStorage.getItem(impKey) || '{}');
              existingImp[createdTask.id] = true;
              window.localStorage.setItem(impKey, JSON.stringify(existingImp));
            } catch {
              // ignore storage errors
            }
          }
        } else if (target === 'timeblocks') {
          const r = row as ParsedTimeBlockRow;
          await api.createTimeBlock({
            title: r.title,
            date: r.date,
            startMinute: r.startMinute,
            endMinute: r.endMinute,
            category: r.category,
            completed: false,
            notes: r.notes,
          });
        } else if (target === 'transactions') {
          const r = row as ParsedTransactionRow;
          if (r.kind === 'income') {
            await api.createIncome({
              source: r.description,
              amountPaise: r.amountPaise,
              date: r.date,
              category: r.categoryName,
              notes: r.notes,
            });
          } else {
            await api.createExpense({
              description: r.description,
              amountPaise: r.amountPaise,
              date: r.date,
              type: r.kind,
              categoryId: r.categoryId,
              categoryName: r.categoryName,
              paymentMethod: r.paymentMethod,
              notes: r.notes,
              billId: null,
            });
          }
        } else if (target === 'bills') {
          const r = row as ParsedBillRow;
          await api.createBill({
            name: r.name,
            amountPaise: r.amountPaise,
            dueDate: r.dueDate,
            categoryId: r.categoryId,
            notes: r.notes,
          });
        } else if (target === 'subscriptions') {
          const r = row as ParsedSubscriptionRow;
          await api.createSubscription({
            name: r.name,
            amountPaise: r.amountPaise,
            billingCycle: r.billingCycle,
            nextRenewalDate: r.nextRenewalDate,
            categoryId: r.categoryId,
            autoRenew: r.autoRenew,
            status: r.status,
            reminderDays: r.reminderDays,
            websiteUrl: r.websiteUrl,
            notes: r.notes,
          });
        } else if (target === 'envelopes') {
          const r = row as ParsedEnvelopeRow;
          await api.createEnvelope({
            name: r.name,
            allocatedPaise: r.allocatedPaise,
            categoryId: r.categoryId,
            color: r.color,
            monthKey: todayStr.slice(0, 7),
          });
        } else if (target === 'fitness_logs') {
          const r = row as ParsedFitnessLogRow;
          const hwStore = loadHomeWorkoutStore(activeUid);
          const currDay = hwStore.dailyLogs[r.date] || { waterMl: 0, steps: 0, sleepHours: 0, meals: [] };
          if (r.calories > 0 || r.proteinGrams > 0) {
            currDay.meals = [
              {
                id: `meal_imp_${Date.now()}_${i}`,
                label: r.notes || 'Imported Log',
                calories: r.calories,
                proteinG: r.proteinGrams,
                time: 'Sheet',
              },
              ...currDay.meals,
            ];
          }
          hwStore.dailyLogs[r.date] = currDay;
          if (r.weightKg !== null) {
            hwStore.bodyProfile = { ...hwStore.bodyProfile, weightKg: r.weightKg };
          }
          saveHomeWorkoutStore(activeUid, hwStore);
        } else if (target === 'study_attendance') {
          const r = row as ParsedStudyAttendanceRow;
          const curr = loadAttendanceRecords(activeUid);
          const normName = r.subjectName.trim().toLowerCase();
          const existingIdx = curr.findIndex((rec) => rec.subjectName.trim().toLowerCase() === normName);
          if (existingIdx >= 0) {
            curr[existingIdx] = {
              ...curr[existingIdx],
              attended: r.attended,
              held: r.held,
              credits: r.credits,
              gradePoint: r.gradePoint,
              updatedAt: new Date().toISOString(),
            };
          } else {
            curr.push({
              id: `att_imp_${Date.now()}_${i}`,
              subjectCode: r.subjectName.slice(0, 6).toUpperCase().replace(/\s+/g, ''),
              subjectName: r.subjectName,
              attended: r.attended,
              held: r.held,
              targetPct: 75,
              credits: r.credits,
              gradePoint: r.gradePoint,
              updatedAt: new Date().toISOString(),
            });
          }
          saveAttendanceRecords(activeUid, curr);
        }
        imported++;
      } catch {
        failed++;
      }
      setImportProgress(Math.round(((i + 1) / total) * 100));
    }

    const skipped = previewRows.length - rowsToImport.length;
    setImportDoneSummary({ imported, skipped, failed });
    setIsImporting(false);

    if (imported > 0) {
      playTactileSfx('chime');
      triggerMicroConfetti({ particleCount: 30 });
      showToast(`Imported ${imported} ${config.itemNoun}${imported === 1 ? '' : 's'} successfully!`, 'success');
      triggerRefresh();
      onImported?.(imported);
    } else {
      showToast('No items were imported. Check your column mapping.', 'error');
    }
  };

  return (
    <ThemeModal
      isOpen={isOpen}
      onClose={onClose}
      title={config.title}
      subtitle={config.subtitle}
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Step Indicator + Template Download */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--ff-border-color)]">
          <div className="flex items-center gap-2">
            {[
              { id: 'source', label: '1. Choose Sheet / CSV' },
              { id: 'preview', label: '2. Map Columns & Import' },
            ].map((s) => {
              const active = step === s.id;
              const done = s.id === 'source' && step === 'preview';
              return (
                <div
                  key={s.id}
                  className={`flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg ${
                    active
                      ? 'bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)] font-bold'
                      : done
                      ? 'text-emerald-500 font-semibold'
                      : 'text-[var(--ff-text-muted)]'
                  }`}
                >
                  {done && <Check className="w-3.5 h-3.5" />}
                  <span>{s.label}</span>
                </div>
              );
            })}
          </div>

          <ThemeButton variant="ghost" size="xs" onClick={handleDownloadTemplate}>
            <Download className="w-3.5 h-3.5" />
            <span>Sample CSV Template</span>
          </ThemeButton>
        </div>

        {/* Error Banner */}
        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-400 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* STEP 1: CHOOSE SOURCE */}
        {step === 'source' && (
          <div className="space-y-4">
            {/* Source Switcher */}
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'sheet_hub' as const, label: 'Connected Sheet', icon: FileSpreadsheet },
                { id: 'csv_file' as const, label: 'Upload CSV / TSV', icon: Upload },
                { id: 'paste_url' as const, label: 'Paste / Sheet Link', icon: ClipboardPaste },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = sourceTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setSourceTab(tab.id);
                      setErrorMsg(null);
                      playTactileSfx('tap');
                    }}
                    className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)]'
                        : 'bg-[var(--ff-surface-subtle)] border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Source 1: Connected Google Sheet / Native Sheet */}
            {sourceTab === 'sheet_hub' && (
              <div className="p-4 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-3">
                {loadingConns ? (
                  <div className="py-6 text-center text-xs text-[var(--ff-text-muted)] flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading connected sheets...</span>
                  </div>
                ) : connections.length === 0 ? (
                  <div className="py-6 text-center space-y-2.5">
                    <FileSpreadsheet className="w-8 h-8 mx-auto text-[var(--ff-text-muted)]" />
                    <p className="text-xs font-semibold text-[var(--ff-text-primary)]">
                      No spreadsheets connected in Sheet Sync Hub yet
                    </p>
                    <p className="text-[11px] text-[var(--ff-text-muted)] max-w-md mx-auto">
                      Connect a Google Sheet in Sheet Sync Hub, or switch to Upload CSV / Paste above.
                    </p>
                    <div className="flex items-center justify-center gap-2 pt-1">
                      <ThemeButton
                        variant="secondary"
                        size="xs"
                        onClick={() => {
                          onClose();
                          setCurrentTab('sheet_hub');
                        }}
                      >
                        Open Sheet Sync Hub
                      </ThemeButton>
                      <ThemeButton variant="primary" size="xs" onClick={() => setSourceTab('csv_file')}>
                        Upload CSV Instead
                      </ThemeButton>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-[var(--ff-text-muted)] mb-1">
                          Select Spreadsheet
                        </label>
                        <ThemeSelect
                          value={selectedConnId}
                          onChange={(e) => setSelectedConnId(e.target.value)}
                        >
                          {connections.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.title} {c.isNative ? '(Native)' : '(Google Sheet)'}
                            </option>
                          ))}
                        </ThemeSelect>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[var(--ff-text-muted)] mb-1">
                          Select Tab
                        </label>
                        <ThemeSelect
                          value={selectedTabId}
                          onChange={(e) => setSelectedTabId(e.target.value)}
                          disabled={loadingTabs || tabs.length === 0}
                        >
                          {tabs.length === 0 ? (
                            <option value="">{loadingTabs ? 'Loading tabs...' : 'No tabs found'}</option>
                          ) : (
                            tabs.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.sheetTitle} ({t.rowCount || 0} rows)
                              </option>
                            ))
                          )}
                        </ThemeSelect>
                      </div>
                    </div>

                    <div className="flex justify-end pt-1">
                      <ThemeButton
                        variant="primary"
                        size="sm"
                        onClick={() => void handleLoadFromSheetHub()}
                        loading={loadingTabRows}
                        disabled={!selectedTabId || loadingTabs}
                      >
                        <span>Load Sheet Tab</span>
                        <ArrowRight className="w-4 h-4" />
                      </ThemeButton>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Source 2: Upload CSV / TSV */}
            {sourceTab === 'csv_file' && (
              <div className="p-6 rounded-xl border-2 border-dashed border-[var(--ff-border-strong)] bg-[var(--ff-surface-subtle)] text-center space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt"
                  onChange={(e) => void handleFileUpload(e)}
                  className="hidden"
                />
                <Upload className="w-8 h-8 mx-auto text-[var(--ff-accent-text)]" />
                <div>
                  <p className="text-sm font-bold text-[var(--ff-text-primary)]">
                    Upload a CSV or TSV spreadsheet
                  </p>
                  <p className="text-xs text-[var(--ff-text-muted)] mt-0.5">
                    Expected columns: <span className="font-mono">{config.templateHeaders.join(', ')}</span>
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <ThemeButton
                    variant="primary"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="w-4 h-4" />
                    <span>Choose File (.csv / .tsv)</span>
                  </ThemeButton>
                  <ThemeButton variant="secondary" size="sm" onClick={handleDownloadTemplate}>
                    <Download className="w-4 h-4" />
                    <span>Download Template</span>
                  </ThemeButton>
                </div>
              </div>
            )}

            {/* Source 3: Paste from Google Sheets/Excel or Public Link */}
            {sourceTab === 'paste_url' && (
              <div className="space-y-3">
                <div className="p-3.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-2">
                  <label className="text-xs font-semibold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
                    <span>Public Google Sheet URL (Optional)</span>
                  </label>
                  <div className="flex gap-2">
                    <ThemeInput
                      value={sheetUrlInput}
                      onChange={(e) => setSheetUrlInput(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      className="text-xs"
                    />
                    <ThemeButton
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleFetchPublicSheetUrl()}
                      loading={fetchingUrl}
                      disabled={!sheetUrlInput.trim()}
                    >
                      Fetch
                    </ThemeButton>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-2">
                  <label className="text-xs font-semibold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                    <ClipboardPaste className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
                    <span>Or Paste Rows Directly (⌘C from Google Sheets / Excel → ⌘V here)</span>
                  </label>
                  <ThemeTextarea
                    rows={5}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    placeholder={`${config.templateHeaders.join('\t')}\n${config.templateSampleRows[0].join('\t')}`}
                    className="font-mono text-xs"
                  />
                  <div className="flex justify-end">
                    <ThemeButton
                      variant="primary"
                      size="sm"
                      onClick={handleParsePastedText}
                      disabled={!pastedText.trim()}
                    >
                      <span>Parse Pasted Table</span>
                      <ArrowRight className="w-4 h-4" />
                    </ThemeButton>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 2: COLUMN MAPPING & LIVE PREVIEW */}
        {step === 'preview' && dataset && (
          <div className="space-y-4">
            {/* Source + Dedupe Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <FileSpreadsheet className="w-4 h-4 text-emerald-500 shrink-0" />
                <span className="font-semibold text-[var(--ff-text-primary)] truncate">
                  {dataset.sourceLabel}
                </span>
                <ThemeBadge tone="neutral">{dataset.rows.length} raw rows</ThemeBadge>
              </div>

              <label className="flex items-center gap-2 cursor-pointer select-none font-medium text-[var(--ff-text-secondary)]">
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                  className="rounded accent-[var(--ff-accent)]"
                />
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>Skip duplicates ({duplicateCount})</span>
              </label>
            </div>

            {/* Column Mapping Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
              {config.fields.map((field) => (
                <div key={field.key}>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)] mb-1">
                    {field.label} {field.required && <span className="text-rose-500">*</span>}
                  </label>
                  <ThemeSelect
                    value={mapping[field.key] === null || mapping[field.key] === undefined ? '' : String(mapping[field.key])}
                    onChange={(e) => {
                      const val = e.target.value === '' ? null : Number(e.target.value);
                      setMapping((prev) => ({ ...prev, [field.key]: val }));
                    }}
                    className="text-xs py-1 px-2"
                  >
                    <option value="">— Ignore —</option>
                    {dataset.headers.map((h, idx) => (
                      <option key={`${h}_${idx}`} value={String(idx)}>
                        {h}
                      </option>
                    ))}
                  </ThemeSelect>
                </div>
              ))}
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-card)]">
                <span className="text-[10px] uppercase font-bold text-[var(--ff-text-muted)] block">Valid Parsed</span>
                <span className="text-lg font-bold font-mono text-[var(--ff-text-primary)]">{previewRows.length}</span>
              </div>
              <div className="p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-card)]">
                <span className="text-[10px] uppercase font-bold text-[var(--ff-text-muted)] block">Will Import</span>
                <span className="text-lg font-bold font-mono text-emerald-500">{rowsToImport.length}</span>
              </div>
              <div className="p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-card)]">
                <span className="text-[10px] uppercase font-bold text-[var(--ff-text-muted)] block">Duplicates</span>
                <span className="text-lg font-bold font-mono text-amber-500">{duplicateCount}</span>
              </div>
            </div>

            {/* Preview Table */}
            <div className="border border-[var(--ff-border-color)] rounded-xl overflow-hidden max-h-60 overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[var(--ff-surface-muted)] text-[var(--ff-text-muted)] sticky top-0 border-b border-[var(--ff-border-color)]">
                  <tr>
                    <th className="px-3 py-2 font-semibold">#</th>
                    <th className="px-3 py-2 font-semibold">Item</th>
                    <th className="px-3 py-2 font-semibold">Schedule / Date</th>
                    <th className="px-3 py-2 font-semibold">Details</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ff-border-color)] bg-[var(--ff-surface-card)]">
                  {previewRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-[var(--ff-text-muted)]">
                        No valid rows matched. Adjust the required column mappings above.
                      </td>
                    </tr>
                  ) : (
                    previewRows.slice(0, 60).map((row) => (
                      <tr
                        key={`${row.rowIndex}_${row.dedupeKey}`}
                        className={row.isDuplicate && skipDuplicates ? 'opacity-45' : ''}
                      >
                        <td className="px-3 py-2 font-mono text-[var(--ff-text-muted)]">{row.rowIndex}</td>
                        <td className="px-3 py-2 font-semibold text-[var(--ff-text-primary)]">
                          {target === 'tasks' && (
                            <span className="inline-flex items-center gap-1.5">
                              {(row as ParsedTaskRow).important && (
                                <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />
                              )}
                              <span>{(row as ParsedTaskRow).title}</span>
                            </span>
                          )}
                          {target === 'timeblocks' && (row as ParsedTimeBlockRow).title}
                          {target === 'transactions' && (row as ParsedTransactionRow).description}
                          {target === 'bills' && (row as ParsedBillRow).name}
                          {target === 'subscriptions' && (row as ParsedSubscriptionRow).name}
                          {target === 'envelopes' && (row as ParsedEnvelopeRow).name}
                          {target === 'fitness_logs' && ((row as ParsedFitnessLogRow).notes || 'Fitness / Nutrition Log')}
                          {target === 'study_attendance' && (row as ParsedStudyAttendanceRow).subjectName}
                        </td>
                        <td className="px-3 py-2 font-mono text-[var(--ff-text-secondary)]">
                          {target === 'tasks' && ((row as ParsedTaskRow).dueDate || 'No date')}
                          {target === 'timeblocks' &&
                            `${(row as ParsedTimeBlockRow).date} · ${formatMinutesLabel((row as ParsedTimeBlockRow).startMinute)}–${formatMinutesLabel((row as ParsedTimeBlockRow).endMinute)}`}
                          {target === 'transactions' && (row as ParsedTransactionRow).date}
                          {target === 'bills' && `Due ${(row as ParsedBillRow).dueDate}`}
                          {target === 'subscriptions' && `Renews ${(row as ParsedSubscriptionRow).nextRenewalDate}`}
                          {target === 'envelopes' && todayStr.slice(0, 7)}
                          {target === 'fitness_logs' && (row as ParsedFitnessLogRow).date}
                          {target === 'study_attendance' && `${(row as ParsedStudyAttendanceRow).attended}/${(row as ParsedStudyAttendanceRow).held} classes`}
                        </td>
                        <td className="px-3 py-2 text-[var(--ff-text-secondary)]">
                          {target === 'tasks' &&
                            `${(row as ParsedTaskRow).priority.toUpperCase()} · ${(row as ParsedTaskRow).category}`}
                          {target === 'timeblocks' && (row as ParsedTimeBlockRow).category}
                          {target === 'transactions' && (
                            <span
                              className="font-mono font-bold"
                              style={{
                                color:
                                  (row as ParsedTransactionRow).kind === 'income'
                                    ? 'var(--ff-success)'
                                    : 'var(--ff-text-primary)',
                              }}
                            >
                              {(row as ParsedTransactionRow).kind === 'income' ? '+' : '-'}
                              {formatCurrency((row as ParsedTransactionRow).amountPaise, currency)} ·{' '}
                              {(row as ParsedTransactionRow).categoryName}
                            </span>
                          )}
                          {target === 'bills' && (
                            <span className="font-mono font-bold">
                              {formatCurrency((row as ParsedBillRow).amountPaise, currency)} ·{' '}
                              {(row as ParsedBillRow).categoryName}
                            </span>
                          )}
                          {target === 'subscriptions' && (
                            <span className="font-mono font-bold">
                              {formatCurrency((row as ParsedSubscriptionRow).amountPaise, currency)}/
                              {(row as ParsedSubscriptionRow).billingCycle}
                            </span>
                          )}
                          {target === 'envelopes' && (
                            <span className="font-mono font-bold">
                              {formatCurrency((row as ParsedEnvelopeRow).allocatedPaise, currency)} cap · {(row as ParsedEnvelopeRow).categoryName}
                            </span>
                          )}
                          {target === 'fitness_logs' && (
                            <span className="font-mono">
                              {(row as ParsedFitnessLogRow).weightKg ? `${(row as ParsedFitnessLogRow).weightKg}kg · ` : ''}
                              {(row as ParsedFitnessLogRow).calories} kcal · {(row as ParsedFitnessLogRow).proteinGrams}g P
                            </span>
                          )}
                          {target === 'study_attendance' && (
                            <span className="font-mono font-bold">
                              {(row as ParsedStudyAttendanceRow).credits} cr · GP {(row as ParsedStudyAttendanceRow).gradePoint}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {row.isDuplicate ? (
                            <ThemeBadge tone="warning">
                              {skipDuplicates ? 'Skip (Dup)' : 'Duplicate'}
                            </ThemeBadge>
                          ) : (
                            <ThemeBadge tone="success">Ready</ThemeBadge>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Progress Bar */}
            {isImporting && (
              <div className="p-3 rounded-xl border border-[var(--ff-accent-border)] bg-[var(--ff-accent-soft)] space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>Importing {config.itemNoun}s...</span>
                  <span className="font-mono">{importProgress}%</span>
                </div>
                <ThemeProgressBar value={importProgress} tone="accent" />
              </div>
            )}

            {/* Done Banner */}
            {importDoneSummary && (
              <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 font-semibold text-emerald-500">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Imported {importDoneSummary.imported} {config.itemNoun}
                    {importDoneSummary.imported === 1 ? '' : 's'}
                    {importDoneSummary.skipped > 0 ? ` · ${importDoneSummary.skipped} skipped` : ''}
                    {importDoneSummary.failed > 0 ? ` · ${importDoneSummary.failed} failed` : ''}
                  </span>
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="flex items-center justify-between pt-3 border-t border-[var(--ff-border-color)]">
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() => setStep('source')}
                disabled={isImporting || Boolean(importDoneSummary)}
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Change Source</span>
              </ThemeButton>

              <div className="flex items-center gap-2">
                {!importDoneSummary ? (
                  <>
                    <ThemeButton variant="ghost" size="sm" onClick={onClose} disabled={isImporting}>
                      Cancel
                    </ThemeButton>
                    <ThemeButton
                      variant="primary"
                      size="sm"
                      onClick={() => void handleExecuteImport()}
                      loading={isImporting}
                      disabled={rowsToImport.length === 0 || isImporting}
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>
                        Import {rowsToImport.length} {config.itemNoun}
                        {rowsToImport.length === 1 ? '' : 's'}
                      </span>
                    </ThemeButton>
                  </>
                ) : (
                  <ThemeButton variant="primary" size="sm" onClick={onClose}>
                    <Check className="w-4 h-4" />
                    <span>Done</span>
                  </ThemeButton>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </ThemeModal>
  );
};
