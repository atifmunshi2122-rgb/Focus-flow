import React, { useMemo, useRef, useState } from 'react';
import { Upload, CheckCircle2, AlertTriangle, Sparkles } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { formatCurrency } from '../../lib/currency.ts';
import {
  DEFAULT_CATEGORIZATION_RULES,
  parseBankStatementCsv,
  type ParsedCsvExpenseRow,
} from '../../lib/csvExpenseImporter.ts';
import type { ExpenseCategory, ExpenseTransaction } from '../../types/index.ts';
import { ThemeButton, ThemeModal } from '../ui/ThemePrimitives.tsx';

interface CsvExpenseImporterModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: ExpenseCategory[];
  existingExpenses: ExpenseTransaction[];
  onImported: () => void;
}

export const CsvExpenseImporterModal: React.FC<CsvExpenseImporterModalProps> = ({
  isOpen,
  onClose,
  categories,
  existingExpenses,
  onImported,
}) => {
  const { currency, showToast } = useApp();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [rows, setRows] = useState<ParsedCsvExpenseRow[]>([]);
  const [selectedMap, setSelectedMap] = useState<Record<number, boolean>>({});
  const [categoryOverrides, setCategoryOverrides] = useState<Record<number, string>>({});
  const [importing, setImporting] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFileName(file.name);
    const text = await file.text();
    const parsed = parseBankStatementCsv(text, categories, existingExpenses, DEFAULT_CATEGORIZATION_RULES);
    setRows(parsed);
    const initialSel: Record<number, boolean> = {};
    const initialCats: Record<number, string> = {};
    for (const r of parsed) {
      initialSel[r.rowIndex] = !r.isDuplicate;
      initialCats[r.rowIndex] = r.suggestedCategoryId;
    }
    setSelectedMap(initialSel);
    setCategoryOverrides(initialCats);
    if (parsed.length === 0) {
      showToast('No valid expense rows found. Expected columns: Date, Description, Amount/Debit', 'error');
    }
  };

  const selectedRows = useMemo(
    () => rows.filter((r) => selectedMap[r.rowIndex]),
    [rows, selectedMap]
  );

  const duplicateCount = useMemo(
    () => rows.filter((r) => r.isDuplicate).length,
    [rows]
  );

  const handleImport = async () => {
    if (selectedRows.length === 0 || importing) return;
    setImporting(true);
    let count = 0;
    try {
      for (const r of selectedRows) {
        await api.createExpense({
          type: 'variable',
          categoryId: categoryOverrides[r.rowIndex] || r.suggestedCategoryId,
          amountPaise: r.amountPaise,
          date: r.date,
          description: r.description,
          paymentMethod: r.paymentMethod,
          notes: fileName ? `Imported from ${fileName}` : 'Imported from CSV',
        });
        count++;
      }
      showToast(`Imported ${count} expense${count === 1 ? '' : 's'} cleanly!`, 'success');
      setRows([]);
      setFileName(null);
      onImported();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : `Imported ${count} rows before an error occurred`, 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <ThemeModal
      isOpen={isOpen}
      onClose={onClose}
      title="Import Bank / UPI Statement CSV"
      subtitle="Deterministic keyword auto-categorizer with duplicate transaction guard"
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="p-4 rounded-xl border border-dashed border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs text-[var(--ff-text-secondary)]">
            <div className="font-semibold text-[var(--ff-text-primary)] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
              <span>{fileName ? `Loaded: ${fileName}` : 'Upload Bank or UPI CSV Export'}</span>
            </div>
            <p className="text-[11px] text-[var(--ff-text-muted)] mt-0.5">
              Columns detected automatically: Date, Description/Narration, Debit/Amount. Swiggy, Zomato, Uber, Jio, Amazon, etc. are auto-categorized.
            </p>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.txt"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
          <ThemeButton variant="primary" size="sm" onClick={() => fileRef.current?.click()}>
            <Upload className="w-3.5 h-3.5 mr-1.5" />
            Choose CSV
          </ThemeButton>
        </div>

        {rows.length > 0 && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[var(--ff-text-secondary)]">
                Found <strong>{rows.length}</strong> transactions ·{' '}
                <strong className="text-emerald-400">{selectedRows.length} selected</strong>
                {duplicateCount > 0 && (
                  <span className="text-amber-400 ml-1">({duplicateCount} duplicates auto-skipped)</span>
                )}
              </span>
              <span className="font-mono font-bold text-[var(--ff-danger)]">
                Total: {formatCurrency(selectedRows.reduce((s, r) => s + r.amountPaise, 0), currency)}
              </span>
            </div>

            <div className="max-h-72 overflow-y-auto rounded-xl border border-[var(--ff-border-color)] divide-y divide-[var(--ff-border-color)]/60">
              {rows.map((r) => (
                <div
                  key={r.rowIndex}
                  className={`p-2.5 flex items-center justify-between gap-3 text-xs ${
                    r.isDuplicate ? 'bg-amber-500/5 opacity-75' : 'bg-[var(--ff-surface-card)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedMap[r.rowIndex])}
                      onChange={(e) =>
                        setSelectedMap((prev) => ({ ...prev, [r.rowIndex]: e.target.checked }))
                      }
                      className="rounded accent-[var(--ff-accent)]"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-[var(--ff-text-primary)] truncate">
                          {r.description}
                        </span>
                        {r.isDuplicate && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 shrink-0">
                            <AlertTriangle className="w-2.5 h-2.5" /> Duplicate
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-[var(--ff-text-muted)]">{r.date}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      value={categoryOverrides[r.rowIndex] || r.suggestedCategoryId}
                      onChange={(e) =>
                        setCategoryOverrides((prev) => ({ ...prev, [r.rowIndex]: e.target.value }))
                      }
                      className="px-2 py-1 text-[11px] rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <span className="font-mono font-bold text-[var(--ff-danger)] w-20 text-right">
                      {formatCurrency(r.amountPaise, currency)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-[var(--ff-border-color)]">
          <ThemeButton variant="ghost" size="sm" onClick={onClose} disabled={importing}>
            Cancel
          </ThemeButton>
          <ThemeButton
            variant="primary"
            size="sm"
            loading={importing}
            loadingText="Importing..."
            disabled={selectedRows.length === 0}
            onClick={() => void handleImport()}
          >
            <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
            Import {selectedRows.length} Expense{selectedRows.length === 1 ? '' : 's'}
          </ThemeButton>
        </div>
      </div>
    </ThemeModal>
  );
};
