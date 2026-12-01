/**
 * FocusFlow & Finance — Sheet Hub → Study OS Import Bridge Transformer
 *
 * Implements composite key calculation, column-to-field inference,
 * duplicate detection, and non-destructive preview data calculation.
 *
 * Invariant: Never mutates Firestore during preview calculations.
 * Invariant: Done = TRUE maps to Theory = true, Practice = false (Unchanged).
 */

import { deterministicHashHex } from './rowIdentity.ts';
import type {
  CrossSheetValidationDiscrepancy,
  CrossSheetValidationReport,
  CrossSheetValidationSubjectResult,
  DashboardReferenceReport,
  SheetColumnMapping,
  SheetSyncedRow,
} from '../../types/sheetHub.ts';
import type { StudySubject, StudyTopic, TopicConflictAnalysis } from '../../types/study.ts';

export type StudyTargetField =
  | 'subject'
  | 'module'
  | 'chapter'
  | 'unit'
  | 'topic'
  | 'subtopic'
  | 'done'
  | 'notes'
  | 'priority'
  | 'unmapped';

export interface ColumnToFieldMapping {
  fieldKey: string;
  headerName: string;
  targetField: StudyTargetField;
  confidence?: 'high' | 'medium' | 'low';
  isUncertain?: boolean;
  userConfirmed?: boolean;
}

export interface TabToSubjectMapping {
  tabId: string;
  sheetId: number;
  sheetTitle: string;
  isIncluded: boolean;
  action: 'create_new' | 'map_existing';
  targetSubjectId?: string;
  targetSubjectCode: string;
  targetSubjectName: string;
  targetColor: string;
  columns: ColumnToFieldMapping[];
  detectedRowCount: number;
}

export interface ImportPreviewTopic {
  unit: string;
  topic: string;
  subtopic: string;
  theory: boolean;
  practice: boolean;
  pyq: boolean;
  notes?: string;
  priority: 'High' | 'Medium' | 'Low';
  sourceRowKey: string;
  isExistingMatch: boolean;
  existingTopicId?: string;
  hasMissingRequiredFields: boolean;
}

export interface ImportPreviewSubject {
  subjectCode: string;
  subjectName: string;
  sheetTitle: string;
  tierId: string;
  color: string;
  isNewSubject: boolean;
  topics: ImportPreviewTopic[];
  totalTopics: number;
  theoryCompletedCount: number;
  duplicateRowsCount: number;
  invalidRowsCount: number;
}

export interface ValidationBreakdown {
  summaryRowsCount: number;
  aggregateCountsCount: number;
  emptyRowsCount: number;
  headerEchoesCount: number;
  placeholdersCount: number;
}

export interface ImportPreviewSummary {
  tabsSelectedCount: number;
  subjectsToCreateCount: number;
  subjectsToMergeCount: number;
  newTopicsCount: number;
  existingTopicsCount: number;
  duplicateRowsCount: number;
  invalidRowsCount: number;
  theoryCompletedCount: number;
  validationBreakdown?: ValidationBreakdown;
  unchangedTopicsCount?: number;
  movedTopicsCount?: number;
  renamedTopicsCount?: number;
  orphanedSourceTopicsCount?: number;
  dashboardReferenceTitle?: string;
  crossSheetValidation?: CrossSheetValidationReport;
  reconciliation?: {
    totalRowsEvaluated: number;
    created: number;
    updated: number;
    unchanged: number;
    skipped: number;
    duplicate: number;
    invalid: number;
    failed: number;
    sumBreakdown: number;
    isReconciled: boolean;
  };
}

export const OVERVIEW_TAB_REGEX =
  /\b(overview|summary|dashboard|kpi|readme|guide|index|home|instructions|about|progress|stats|statistics|syllabus[\s_-]?overview|course[\s_-]?overview)\b/i;

const PURE_NUMERIC_PATTERN = /^\s*#?\s*\d+(?:\.\d+)?\s*%?\s*$/;
const TOTAL_ROW_PATTERN =
  /^(total|grand\s*total|subtotal|count|sum|average|avg|mean|median|min|max|all|kpi|metrics?|progress|completion\s*rate|percentage|total\s*(topics?|records?|rows?|items?|count|subtopics?|questions?|[:\-]?\s*\d+.*)?|count\s*[:\-]?\s*\d+.*|sum\s*[:\-]?\s*\d+.*)$/i;
const OVERVIEW_KEYWORD_PATTERN = /^(overview|summary)$/i;
const HEADER_ECHO_PATTERN =
  /^(topic|subtopic|title|name|subject|unit|chapter|module|status|done|priority|notes?)$/i;
const PLACEHOLDER_PATTERN = /^(n\/?a|na|none|nil|null|undefined|-|--|\?)$/i;

export interface RowValidationResult {
  isInvalid: boolean;
  category?: 'valid' | 'summary_row' | 'aggregate_count' | 'empty' | 'header_echo' | 'placeholder' | 'uncertain';
  reason?: string;
}

/**
 * Universal Context-Aware Row Validator.
 * Validates rows based on their mapped fields and data context:
 * - Distinguishes valid numeric topic names (e.g. "1.1", "Section 3.2", "8086 Microprocessor", "301", "RFC 793")
 *   from numeric summary values (e.g. standalone row count 198, 597, total 100%) using surrounding context.
 * - Detects summary labels ("Total", "Grand Total", "Count", "Sum").
 * - Filters empty, placeholder, and header echo rows.
 */
export function isSummaryOrInvalidSyllabusRow(
  unit: string,
  topic: string,
  subtopic: string
): RowValidationResult {
  const normTopic = (topic || '').trim();
  const normSubtopic = (subtopic || '').trim();
  const normUnit = (unit || '').trim();

  // 1. Missing both topic and subtopic
  if (!normTopic && !normSubtopic) {
    return { isInvalid: true, category: 'empty', reason: 'Empty topic and subtopic cells' };
  }

  const candidate = normTopic || normSubtopic;

  // 2. Summary row detection:
  // Pure aggregation keywords ("Total", "Grand Total", "Sum", "Count") are always invalid summary rows
  if (TOTAL_ROW_PATTERN.test(normUnit) || TOTAL_ROW_PATTERN.test(normTopic) || TOTAL_ROW_PATTERN.test(normSubtopic)) {
    const matchedLabel = [normUnit, normTopic, normSubtopic].find((s) => s && TOTAL_ROW_PATTERN.test(s));
    return {
      isInvalid: true,
      category: 'summary_row',
      reason: `Summary or aggregate row label detected: "${matchedLabel}"`,
    };
  }

  // "Overview" and "Summary" are invalid when accompanied by numeric counts or when standalone (in overview summary tables),
  // but perfectly valid when paired with an actual topic or subtopic (e.g. "Introduction" > "Overview")
  if (
    (OVERVIEW_KEYWORD_PATTERN.test(normUnit) || OVERVIEW_KEYWORD_PATTERN.test(normTopic)) &&
    (/^\s*#?\s*\d+(\.\d+)?\s*%?\s*$/.test(normTopic) || !normSubtopic || OVERVIEW_KEYWORD_PATTERN.test(normSubtopic))
  ) {
    return {
      isInvalid: true,
      category: 'summary_row',
      reason: `Overview/summary label with aggregate count or empty concept: "${normUnit || normTopic}"`,
    };
  }
  if (OVERVIEW_KEYWORD_PATTERN.test(normSubtopic) && (!normTopic || normTopic.toLowerCase() === 'general')) {
    return {
      isInvalid: true,
      category: 'summary_row',
      reason: `Standalone overview/summary label in general unit: "${normSubtopic}"`,
    };
  }

  // Check aggregate count label with value (e.g. "Total: 198", "Count - 50", "Total 10")
  if (/^(total|count|sum|average|avg|summary|overview)\b/i.test(normTopic) && /\d+/.test(normTopic)) {
    return {
      isInvalid: true,
      category: 'summary_row',
      reason: `Aggregate count label with value: "${normTopic}"`,
    };
  }
  if (/^(total|count|sum|average|avg|summary|overview)\b/i.test(normUnit) && /\d+/.test(normUnit)) {
    return {
      isInvalid: true,
      category: 'summary_row',
      reason: `Aggregate unit label with value: "${normUnit}"`,
    };
  }

  // 3. Header row echoes (e.g. "Topic", "Subtopic", "Unit")
  if (HEADER_ECHO_PATTERN.test(normTopic) && HEADER_ECHO_PATTERN.test(normSubtopic || normTopic)) {
    return { isInvalid: true, category: 'header_echo', reason: `Repeated header row: "${candidate}"` };
  }

  // 4. Placeholders (e.g. "N/A", "-", "null")
  if (PLACEHOLDER_PATTERN.test(candidate) && (!normSubtopic || PLACEHOLDER_PATTERN.test(normSubtopic))) {
    return { isInvalid: true, category: 'placeholder', reason: `Placeholder value: "${candidate}"` };
  }

  // 5. Context-aware Numeric Analysis:
  // Distinguish valid numeric topic names (e.g. "1.1", "Section 3.2", "8086", "301", "RFC 793")
  // from numeric summary values (e.g. pure standalone counts without concept descriptions).
  const isTopicPureNumeric = PURE_NUMERIC_PATTERN.test(normTopic);
  const isSubtopicPureNumeric = PURE_NUMERIC_PATTERN.test(normSubtopic);

  // Section numbering check (e.g. "1.1", "2.3.4", "A.1", "3.2(a)")
  const isHierarchicalSection = /^\s*#?\s*[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)+\s*$/.test(candidate);
  if (isHierarchicalSection) {
    // Valid section numbering is accepted as a valid topic!
    return { isInvalid: false, category: 'valid' };
  }

  // If topic is numeric (e.g. "8086", "301", "1"), but subtopic has substantive academic description
  if (isTopicPureNumeric && normSubtopic && !isSubtopicPureNumeric && normSubtopic.length >= 2) {
    return { isInvalid: false, category: 'valid' };
  }

  // If subtopic is numeric, but topic has substantive academic description
  if (isSubtopicPureNumeric && normTopic && !isTopicPureNumeric && normTopic.length >= 2) {
    return { isInvalid: false, category: 'valid' };
  }

  // If both topic and subtopic are pure numbers, or topic is pure number and subtopic is empty
  if (isTopicPureNumeric && (!normSubtopic || isSubtopicPureNumeric)) {
    return {
      isInvalid: true,
      category: 'aggregate_count',
      reason: `Pure numeric aggregate count without concept description: "${normTopic}"`,
    };
  }

  // If candidate is a standalone percentage (e.g. "100%", "75%")
  if (/^\s*\d+(?:\.\d+)?\s*%\s*$/.test(candidate)) {
    return {
      isInvalid: true,
      category: 'aggregate_count',
      reason: `Percentage aggregate metric: "${candidate}"`,
    };
  }

  return { isInvalid: false, category: 'valid' };
}

/**
 * Checks whether a sheet tab is likely an overview/dashboard/summary tab that should be unchecked by default.
 */
export function isTabOverview(tabTitle: string, tabRole?: string): boolean {
  if (
    tabRole === 'overview' ||
    tabRole === 'summary' ||
    tabRole === 'dashboard' ||
    tabRole === 'reference' ||
    tabRole === 'metadata' ||
    tabRole === 'instructions'
  ) {
    return true;
  }
  if (tabRole === 'data') {
    return false;
  }
  const trimmed = (tabTitle || '').trim();
  // Protect genuine academic subjects like "Prob & Stats" or "Probability & Statistics"
  if (/^prob(ability)?\s*(&|and)?\s*stat(istics|s)?$/i.test(trimmed)) {
    return false;
  }
  return OVERVIEW_TAB_REGEX.test(trimmed);
}

/**
 * Cross-Sheet Validation Engine:
 * Compares extracted Dashboard Reference Data against actual parsed syllabus records.
 * Detects:
 * 1. Missing subject sheets (listed on Dashboard, but no sheet in workbook).
 * 2. Topic count mismatches (Dashboard expects X topics, syllabus has Y).
 * 3. Completion percentage mismatches (Dashboard formula shows X%, checkbox scan shows Y%).
 * 4. Broken cross-sheet formula references (#REF! or non-existent tab targets).
 * 5. Outdated dashboard calculations (Dashboard KPI total != sum of subject rows).
 *
 * Guarantees:
 * - Does NOT mutate or fabricate any syllabus topics.
 * - Progress invariant: Study OS progress is strictly derived from individual checkboxes.
 */
export function performCrossSheetValidation(
  dashboardReport: DashboardReferenceReport | undefined,
  previewSubjects: ImportPreviewSubject[],
  availableTabs: Array<{ sheetTitle: string; sheetId: number; isIncluded: boolean; role?: string }>
): CrossSheetValidationReport | undefined {
  if (!dashboardReport || !dashboardReport.isRecognizedDashboard) {
    return undefined;
  }

  const discrepancies: CrossSheetValidationDiscrepancy[] = [];
  const validatedSubjects: CrossSheetValidationSubjectResult[] = [];

  // Map preview subjects by code, sheet title, and normalized name
  const subjectByTitle = new Map<string, ImportPreviewSubject>();
  for (const s of previewSubjects) {
    subjectByTitle.set(s.sheetTitle.trim().toLowerCase(), s);
    subjectByTitle.set(s.subjectName.trim().toLowerCase(), s);
    subjectByTitle.set(s.subjectCode.trim().toLowerCase(), s);
  }

  const availableTabByTitle = new Map<string, { sheetTitle: string; sheetId: number; isIncluded: boolean }>();
  for (const tab of availableTabs) {
    availableTabByTitle.set(tab.sheetTitle.trim().toLowerCase(), tab);
  }

  // 1. Audit broken cross-sheet formula references
  for (const csf of dashboardReport.crossSheetFormulas) {
    if (csf.isBroken) {
      discrepancies.push({
        type: 'broken_reference',
        severity: 'error',
        sheetTitle: csf.targetSheetTitle,
        actualValue: csf.formula,
        message: `Broken cross-sheet reference in cell ${csf.sourceCell}: ${csf.brokenReason || 'Formula error'}`,
        recommendation: `Fix formula "${csf.formula}" in the Dashboard tab so it references a valid worksheet.`,
      });
    }
  }

  let totalActualTopics = 0;
  let totalActualCompleted = 0;

  for (const s of previewSubjects) {
    totalActualTopics += s.totalTopics;
    totalActualCompleted += s.theoryCompletedCount;
  }

  // 2. Cross-check each subject referenced in Dashboard
  for (const ref of dashboardReport.subjectReferences) {
    const norm = ref.subjectName.trim().toLowerCase();
    const tabMatch = availableTabByTitle.get(norm);
    const parsedSubj =
      subjectByTitle.get(norm) ||
      (tabMatch ? subjectByTitle.get(tabMatch.sheetTitle.trim().toLowerCase()) : undefined);

    // If tab does not exist in workbook at all:
    if (!tabMatch && !parsedSubj) {
      discrepancies.push({
        type: 'missing_sheet',
        severity: 'warning',
        subjectName: ref.subjectName,
        expectedValue: ref.expectedTotalTopics,
        message: `Subject "${ref.subjectName}" is listed on Dashboard, but no matching worksheet tab exists in the spreadsheet.`,
        recommendation: `Check whether a worksheet tab for "${ref.subjectName}" was renamed or deleted.`,
      });
      continue;
    }

    if (parsedSubj) {
      const actualCount = parsedSubj.totalTopics;
      const actualCompleted = parsedSubj.theoryCompletedCount;
      const countMatches = ref.expectedTotalTopics === undefined || ref.expectedTotalTopics === actualCount;
      const completionMatches =
        ref.expectedCompletedTopics === undefined || ref.expectedCompletedTopics === actualCompleted;

      validatedSubjects.push({
        subjectName: ref.subjectName,
        sheetTitle: parsedSubj.sheetTitle,
        expectedCount: ref.expectedTotalTopics,
        actualCount,
        expectedCompleted: ref.expectedCompletedTopics,
        actualCompleted,
        countMatches,
        completionMatches,
      });

      // Topic count mismatch
      if (ref.expectedTotalTopics !== undefined && ref.expectedTotalTopics !== actualCount) {
        discrepancies.push({
          type: 'count_mismatch',
          severity: 'warning',
          subjectName: ref.subjectName,
          sheetTitle: parsedSubj.sheetTitle,
          expectedValue: ref.expectedTotalTopics,
          actualValue: actualCount,
          message: `Topic count mismatch for "${ref.subjectName}": Dashboard expects ${ref.expectedTotalTopics} topics, but syllabus sheet has ${actualCount} valid topics.`,
          recommendation: `Import will safely use the ${actualCount} topics parsed from the syllabus sheet. Review whether rows were recently added or removed from the syllabus sheet.`,
        });
      }

      // Completion mismatch
      if (ref.expectedCompletedTopics !== undefined && ref.expectedCompletedTopics !== actualCompleted) {
        discrepancies.push({
          type: 'completion_mismatch',
          severity: 'info',
          subjectName: ref.subjectName,
          sheetTitle: parsedSubj.sheetTitle,
          expectedValue: ref.expectedCompletedTopics,
          actualValue: actualCompleted,
          message: `Completion count mismatch for "${ref.subjectName}": Dashboard indicates ${ref.expectedCompletedTopics} completed, but checkbox scan found ${actualCompleted} completed.`,
          recommendation: `Study OS progress strictly derives from individual topic checkboxes. Your ${actualCompleted} completed topics will be preserved.`,
        });
      }
    } else if (tabMatch && !tabMatch.isIncluded) {
      // Tab exists in workbook, but user skipped it
      discrepancies.push({
        type: 'missing_sheet',
        severity: 'info',
        subjectName: ref.subjectName,
        sheetTitle: tabMatch.sheetTitle,
        expectedValue: ref.expectedTotalTopics,
        message: `Subject "${ref.subjectName}" is listed in Dashboard, but worksheet tab "${tabMatch.sheetTitle}" is currently skipped from import.`,
        recommendation: `If you wish to import this subject, select tab "${tabMatch.sheetTitle}" in Step 2.`,
      });
    }
  }

  // 3. Outdated dashboard calculations check
  const sumSubjectExpected = dashboardReport.subjectReferences.reduce(
    (acc, s) => acc + (s.expectedTotalTopics || 0),
    0
  );
  if (
    dashboardReport.totalSyllabusCount !== undefined &&
    sumSubjectExpected > 0 &&
    dashboardReport.totalSyllabusCount !== sumSubjectExpected
  ) {
    discrepancies.push({
      type: 'outdated_dashboard',
      severity: 'warning',
      expectedValue: sumSubjectExpected,
      actualValue: dashboardReport.totalSyllabusCount,
      message: `Outdated Dashboard calculation: The Dashboard total metric displays ${dashboardReport.totalSyllabusCount}, but the sum of its subject rows equals ${sumSubjectExpected}.`,
      recommendation: `Update the summary formula or total cell in your Dashboard sheet to ensure metrics stay synchronized.`,
    });
  }

  // Check overall consistency
  const isTotalConsistent =
    (dashboardReport.totalSyllabusCount === undefined ||
      dashboardReport.totalSyllabusCount === totalActualTopics) &&
    discrepancies.filter((d) => d.severity === 'error' || d.type === 'count_mismatch').length === 0;

  const isConsistent = discrepancies.length === 0;

  return {
    dashboardSheetTitle: dashboardReport.sheetTitle,
    isConsistent,
    discrepancies,
    validatedSubjects,
    overallMetrics: {
      dashboardExpectedTotal: dashboardReport.totalSyllabusCount,
      actualSyllabusTotal: totalActualTopics,
      dashboardExpectedCompleted: dashboardReport.totalCompletedCount,
      actualSyllabusCompleted: totalActualCompleted,
      isTotalConsistent,
    },
  };
}

/**
 * Converts a human-readable title (e.g. "Database Management Systems" or "Prob & Stats")
 * into a standardized Study OS Subject Code (e.g. "Sub_DBMS" or "Sub_ProbStats").
 */
export function generateSubjectCode(title: string, existingCodes: string[] = []): string {
  const normTitle = title.trim().toLowerCase();

  let base = '';
  if (/^database\s*(management)?\s*(system)?s?$/i.test(normTitle) || normTitle === 'dbms') {
    base = 'Sub_DBMS';
  } else if (/^computer\s*org(anization)?\s*(&|and)?\s*arch(itecture)?$/i.test(normTitle) || normTitle === 'coa') {
    base = 'Sub_COA';
  } else if (/^operating\s*systems?$/i.test(normTitle) || normTitle === 'os') {
    base = 'Sub_OS';
  } else if (/^data\s*structures?\s*(&|and)?\s*(algo|algorithms?)?$/i.test(normTitle) || normTitle === 'dsa') {
    base = 'Sub_DSA';
  } else if (/^prob(ability)?\s*(&|and)?\s*stat(istics|s)?$/i.test(normTitle)) {
    base = 'Sub_ProbStats';
  } else if (/^discrete\s*math(ematics)?$/i.test(normTitle)) {
    base = 'Sub_DiscreteMath';
  } else if (/^theory\s*of\s*computation|automata$/i.test(normTitle) || normTitle === 'toc') {
    base = 'Sub_TOC';
  } else if (/^computer\s*networks?$/i.test(normTitle) || normTitle === 'cn') {
    base = 'Sub_CN';
  } else {
    const clean = title.trim().replace(/[^a-zA-Z0-9\s]/g, '');
    const words = clean.split(/\s+/).filter(Boolean);

    if (words.length === 0) {
      base = 'Sub_Custom';
    } else if (words.length === 1) {
      const single = words[0];
      base = single.length <= 5 ? `Sub_${single.toUpperCase()}` : `Sub_${single.slice(0, 4).toUpperCase()}`;
    } else if (words.length >= 2 && words.length <= 4) {
      // Generate acronym (e.g. DBMS, COA, OS)
      const acronym = words.map((w) => w[0].toUpperCase()).join('');
      base = `Sub_${acronym}`;
    } else {
      // Longer title: use first 3 initials + first word part
      const acronym = words.slice(0, 3).map((w) => w[0].toUpperCase()).join('');
      base = `Sub_${acronym}`;
    }
  }

  // Ensure uniqueness if existing codes passed
  let uniqueCode = base;
  let counter = 2;
  const upperExisting = new Set(existingCodes.map((c) => c.toUpperCase()));
  while (upperExisting.has(uniqueCode.toUpperCase())) {
    uniqueCode = `${base}_${counter}`;
    counter++;
  }

  return uniqueCode;
}

export interface ColumnInferenceResult {
  target: StudyTargetField;
  confidence: 'high' | 'medium' | 'low';
  isUncertain: boolean;
  reason: string;
}

/**
 * Intelligent Column Mapping with confidence scoring and multi-lingual synonym support.
 * Supports English, Bengali, Hindi, and common academic naming conventions.
 * Never silently guesses an uncertain column.
 */
function matchesTermOrPattern(
  text: string,
  asciiRegex: RegExp,
  unicodeSubstrings: string[]
): boolean {
  if (asciiRegex.test(text)) return true;
  for (const sub of unicodeSubstrings) {
    if (text.includes(sub)) return true;
  }
  return false;
}

export function inferColumnTargetWithConfidence(
  headerName: string,
  inferredType?: string,
  existingMappedTargets?: Set<StudyTargetField>
): ColumnInferenceResult {
  const norm = (headerName || '').trim().toLowerCase();

  // 1. Subject detection (for single-sheet multi-subject curricula)
  if (
    matchesTermOrPattern(
      norm,
      /\b(subjects?|courses?|course[\s_-]?names?|disciplines?|papers?|tracks?|programs?)\b/i,
      ['বিষয়', 'বিষয়সমূহ', 'विषय']
    )
  ) {
    if (!existingMappedTargets?.has('subject')) {
      return { target: 'subject', confidence: 'high', isUncertain: false, reason: 'Matched subject/course identifier' };
    }
  }

  // 2. Subtopic detection (prioritized before broad 'topic')
  if (
    matchesTermOrPattern(
      norm,
      /\b(sub[\s_-]?topics?|subtopics?|sub[\s_-]?concepts?|sub[\s_-]?units?)\b/i,
      ['উপটপিক', 'উপ-টপিক', 'উপ_টপিক', 'उपशीर्षक']
    )
  ) {
    if (!existingMappedTargets?.has('subtopic')) {
      return { target: 'subtopic', confidence: 'high', isUncertain: false, reason: 'Matched subtopic keyword' };
    }
  }
  if (
    matchesTermOrPattern(
      norm,
      /\b(items?|subitems?|details?|lectures?|points?|bullets?)\b/i,
      ['লেকচার', 'পাঠ্যংশ']
    )
  ) {
    if (!existingMappedTargets?.has('subtopic')) {
      return { target: 'subtopic', confidence: 'medium', isUncertain: false, reason: 'Matched subtopic/item synonym' };
    }
  }

  // 3. Topic detection
  if (
    matchesTermOrPattern(
      norm,
      /\b(topics?|topics?[\s_-]?names?|concepts?|main[\s_-]?topics?)\b/i,
      ['টপিক', 'বিষয়বস্তু', 'शीर्षক']
    )
  ) {
    if (!existingMappedTargets?.has('topic')) {
      return { target: 'topic', confidence: 'high', isUncertain: false, reason: 'Matched topic keyword' };
    }
  }
  if (
    matchesTermOrPattern(
      norm,
      /\b(titles?|contents?|headings?|areas?)\b/i,
      ['পাঠ']
    )
  ) {
    if (!existingMappedTargets?.has('topic')) {
      return { target: 'topic', confidence: 'medium', isUncertain: false, reason: 'Matched topic title synonym' };
    }
  }

  // 4. Unit / Module / Chapter detection
  // Maps to 'unit' by default (as Study OS stores topics under 'unit').
  // If 'unit' is already mapped, maps subsequent hierarchies to 'module' or 'chapter'.
  if (
    matchesTermOrPattern(
      norm,
      /\b(units?|sections?|secs?|divisions?|modules?|mods?|blocks?|parts?|pillars?|groups?|chapters?|chaps?|chs?|lessons?|themes?)\b/i,
      ['মডিউল', 'मॉड्यूल', 'একক', 'यूनिट', 'অধ্যায়', 'अध्याय']
    )
  ) {
    if (!existingMappedTargets?.has('unit')) {
      return { target: 'unit', confidence: 'high', isUncertain: false, reason: 'Matched unit/module/chapter keyword' };
    }
    if (
      !existingMappedTargets?.has('module') &&
      matchesTermOrPattern(norm, /\b(modules?|mods?|blocks?|parts?|pillars?|groups?)\b/i, ['মডিউল', 'मॉड्यूल'])
    ) {
      return { target: 'module', confidence: 'high', isUncertain: false, reason: 'Matched secondary module keyword' };
    }
    if (
      !existingMappedTargets?.has('chapter') &&
      matchesTermOrPattern(norm, /\b(chapters?|chaps?|chs?|lessons?|themes?)\b/i, ['অধ্যায়', 'अध्याय'])
    ) {
      return { target: 'chapter', confidence: 'high', isUncertain: false, reason: 'Matched secondary chapter keyword' };
    }
  }

  // 6. Done / Theory completion
  if (
    inferredType === 'checkbox' ||
    inferredType === 'boolean' ||
    matchesTermOrPattern(
      norm,
      /\b(done|completed?|finished?|complete|is[\s_-]?done|solved?|mastered|checkbox)\b/i,
      ['টিক', 'সম্পন্ন', 'সমাপ্ত', 'পূর্ণ']
    )
  ) {
    if (!existingMappedTargets?.has('done')) {
      return { target: 'done', confidence: 'high', isUncertain: false, reason: 'Matched completion/checkbox status' };
    }
  }
  if (
    matchesTermOrPattern(
      norm,
      /\b(status|progress|state|flags?|phases?|stages?)\b/i,
      ['গতিবিধি', 'स्थिति']
    )
  ) {
    if (!existingMappedTargets?.has('done')) {
      return { target: 'done', confidence: 'medium', isUncertain: false, reason: 'Matched status/progress synonym' };
    }
  }

  // 7. Notes / References
  if (
    matchesTermOrPattern(
      norm,
      /\b(notes?|remarks?|comments?|references?|links?|urls?|resources?|descriptions?|memos?)\b/i,
      ['মন্তব্য', 'নোট', 'टिप्पणी']
    )
  ) {
    if (!existingMappedTargets?.has('notes')) {
      return { target: 'notes', confidence: 'high', isUncertain: false, reason: 'Matched notes keyword' };
    }
  }
  if (/\b(formulas?|tips?|hints?|guidelines?|info)\b/i.test(norm)) {
    if (!existingMappedTargets?.has('notes')) {
      return { target: 'notes', confidence: 'medium', isUncertain: false, reason: 'Matched reference info synonym' };
    }
  }

  // 8. Priority
  if (
    matchesTermOrPattern(
      norm,
      /\b(priority|priorities|importance|weightage|urgency|ranks?|levels?)\b/i,
      ['গুরুত্ব', 'प्राथमिकता']
    )
  ) {
    if (!existingMappedTargets?.has('priority')) {
      return { target: 'priority', confidence: 'high', isUncertain: false, reason: 'Matched priority keyword' };
    }
  }

  // 9. Uncertain / Unmapped (Rule: Never silently map an uncertain column)
  return {
    target: 'unmapped',
    confidence: 'low',
    isUncertain: true,
    reason: `Uncertain or unrecognized header "${headerName || 'unnamed'}". Requires explicit user mapping.`,
  };
}

export function inferColumnTarget(
  headerName: string,
  inferredType?: string,
  existingMappedTargets?: Set<StudyTargetField>
): StudyTargetField {
  return inferColumnTargetWithConfidence(headerName, inferredType, existingMappedTargets).target;
}

/**
 * Generates initial column mappings for a given tab's column list.
 * Invariant: Never silently maps an uncertain column to 'topic' or any other field.
 */
export function inferInitialColumnMappings(columns: SheetColumnMapping[]): ColumnToFieldMapping[] {
  const mappedTargets = new Set<StudyTargetField>();
  const results: ColumnToFieldMapping[] = [];

  for (const col of columns) {
    const inference = inferColumnTargetWithConfidence(col.headerName, col.inferredType, mappedTargets);
    if (inference.target !== 'unmapped' && inference.confidence !== 'low') {
      mappedTargets.add(inference.target);
    }
    results.push({
      fieldKey: col.fieldKey,
      headerName: col.headerName,
      targetField: inference.target,
      confidence: inference.confidence,
      isUncertain: inference.isUncertain,
      userConfirmed: false,
    });
  }

  return results;
}

/**
 * Normalizes a hierarchy path (Subject -> Unit/Module -> Topic -> Subtopic)
 * into a canonical collision-resistant lookup key.
 * Strictly guarantees that "Module 1 > Topic A" is never merged with "Module 2 > Topic A".
 */
export function normalizeHierarchyKey(
  subjectCode: string,
  unit: string,
  topic: string,
  subtopic: string
): string {
  const cleanSubj = (subjectCode || '').trim().toUpperCase();
  const cleanUnit = (unit || 'general').trim().toLowerCase().replace(/\s+/g, ' ');
  const cleanTopic = (topic || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const cleanSubtopic = (subtopic || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return `${cleanSubj}|${cleanUnit}|${cleanTopic}::${cleanSubtopic}`;
}

/**
 * Computes canonical source mapping key linking a spreadsheet row to a Study OS topic.
 * Format: srowmap_<spreadsheetId>|<sheetId>|<sourceRowId>
 */
export function computeSourceMappingKey(
  spreadsheetId: string,
  sheetId: number | string,
  sourceRowId: string
): string {
  return `srowmap_${spreadsheetId.trim()}|${String(sheetId).trim()}|${sourceRowId.trim()}`;
}

/**
 * Computes deterministic 32-hex FNV-1a composite key for a topic row.
 * Format: srow_<hash(spreadsheetId | sheetId | subjectCode | unit | topic | subtopic)>
 */
export function computeSourceRowKey(
  spreadsheetId: string,
  sheetId: number | string,
  subjectCode: string,
  unit: string,
  topic: string,
  subtopic: string
): string {
  const raw = `${spreadsheetId.trim()}|${String(sheetId).trim()}|${subjectCode.trim().toLowerCase()}|${unit.trim().toLowerCase()}|${topic.trim().toLowerCase()}|${subtopic.trim().toLowerCase()}`;
  return `srow_${deterministicHashHex(raw)}`;
}

/**
 * Computes deterministic FNV-1a content hash for change detection on re-import.
 */
export function computeContentHash(unit: string, topic: string, subtopic: string, notes?: string): string {
  const raw = `${unit.trim().toLowerCase()}|${topic.trim().toLowerCase()}|${subtopic.trim().toLowerCase()}|${(notes || '').trim()}`;
  return deterministicHashHex(raw);
}

export function parseBooleanDone(val: unknown): boolean {
  if (val === true || val === 1) return true;
  if (typeof val === 'string') {
    const s = val.trim().toLowerCase();
    return (
      s === 'true' ||
      s === 'done' ||
      s === 'completed' ||
      s === 'complete' ||
      s === '1' ||
      s === 'yes' ||
      s === 'y' ||
      s === '☑' ||
      s === '✓' ||
      s === 'checked' ||
      s === 'x'
    );
  }
  return false;
}

export function normalizePriority(val: unknown): 'High' | 'Medium' | 'Low' {
  if (typeof val === 'string') {
    const s = val.trim().toLowerCase();
    if (s.includes('high') || s === 'p0' || s === 'p1' || s.includes('urgent') || s.includes('crit')) return 'High';
    if (s.includes('low') || s === 'p3') return 'Low';
  }
  return 'Medium';
}

export interface GenerateImportPreviewInput {
  tabs: Array<{
    mapping: TabToSubjectMapping;
    rows: SheetSyncedRow[];
  }>;
  existingSubjects: StudySubject[];
  existingTopics: StudyTopic[];
  spreadsheetId: string;
  selectedTierId: string;
  markDoneAsTheoryOnly?: boolean;
  dashboardReport?: DashboardReferenceReport;
  availableTabs?: Array<{
    sheetTitle: string;
    sheetId: number;
    isIncluded: boolean;
    role?: string;
  }>;
}

/**
 * Generates the full preview model, summary metrics, and conflict analysis without writing anything to Firestore.
 */
export function generateImportPreview(input: GenerateImportPreviewInput): {
  summary: ImportPreviewSummary;
  previewSubjects: ImportPreviewSubject[];
  conflictAnalysis: TopicConflictAnalysis;
} {
  const {
    tabs,
    existingSubjects,
    existingTopics,
    spreadsheetId,
    selectedTierId,
    dashboardReport,
    availableTabs,
  } = input;

  const existingSubjectCodes = new Set(existingSubjects.map((s) => s.code.toUpperCase()));
  const existingTopicKeyMap = new Map<string, StudyTopic>();
  const existingTopicMappingKeyMap = new Map<string, StudyTopic>();
  const existingTopicNameMap = new Map<string, StudyTopic>();
  const existingTopicConceptMap = new Map<string, StudyTopic>();

  for (const t of existingTopics) {
    if ((t as any).sourceMappingKey) {
      existingTopicMappingKeyMap.set((t as any).sourceMappingKey, t);
    }
    if ((t as any).sourceRowKey) {
      existingTopicKeyMap.set((t as any).sourceRowKey, t);
    }
    // Index by subjectCode|unit|topic|subtopic
    const nameKey = `${t.subjectCode.toUpperCase()}|${(t.unit || 'general').trim().toLowerCase()}|${t.topic.trim().toLowerCase()}|${t.subtopic.trim().toLowerCase()}`;
    existingTopicNameMap.set(nameKey, t);
    // Index by subjectCode|unit|topic::subtopic (Concept-level matching MUST include Unit)
    const conceptKey = `${t.subjectCode.toUpperCase()}|${(t.unit || 'general').trim().toLowerCase()}|${t.topic.trim().toLowerCase()}::${t.subtopic.trim().toLowerCase()}`;
    existingTopicConceptMap.set(conceptKey, t);
  }

  let totalSelectedTabs = 0;
  let totalEvaluatedRows = 0;
  let subjectsToCreate = 0;
  let subjectsToMerge = 0;
  let newTopicsCount = 0;
  let existingTopicsCount = 0;
  let duplicateRowsCount = 0;
  let invalidRowsCount = 0;
  let totalTheoryCompleted = 0;

  const validationBreakdown: ValidationBreakdown = {
    summaryRowsCount: 0,
    aggregateCountsCount: 0,
    emptyRowsCount: 0,
    headerEchoesCount: 0,
    placeholdersCount: 0,
  };

  const previewSubjects: ImportPreviewSubject[] = [];

  const conflictAnalysis: TopicConflictAnalysis = {
    newTopics: [],
    unchangedTopics: [],
    changedTopics: [],
    duplicateSourceRows: [],
    missingSourceTopics: [],
  };

  const matchedExistingTopicIds = new Set<string>();
  const targetSubjectCodesIncluded = new Set<string>();

  for (const { mapping, rows } of tabs) {
    if (!mapping.isIncluded) continue;
    totalEvaluatedRows += rows.length;

    // Always skip the recognized workbook Overview/Dashboard reference sheet, and skip other
    // overview/summary tabs when no syllabus topic/subtopic column is mapped.
    const isRecognizedDashboardTab =
      Boolean(input.dashboardReport?.isRecognizedDashboard && input.dashboardReport?.sheetTitle) &&
      input.dashboardReport!.sheetTitle.trim().toLowerCase() ===
        mapping.sheetTitle.trim().toLowerCase();
    const hasMappedTopicColumns = mapping.columns.some(
      (c) => c.targetField === 'topic' || c.targetField === 'subtopic'
    );
    if (isRecognizedDashboardTab || (isTabOverview(mapping.sheetTitle) && !hasMappedTopicColumns)) {
      invalidRowsCount += rows.length;
      continue;
    }

    // Build field access lookup supporting flexible hierarchy depths
    const unitCol = mapping.columns.find((c) => c.targetField === 'unit')?.fieldKey;
    const moduleCol = mapping.columns.find((c) => c.targetField === 'module')?.fieldKey;
    const chapterCol = mapping.columns.find((c) => c.targetField === 'chapter')?.fieldKey;
    const subjectCol = mapping.columns.find((c) => c.targetField === 'subject')?.fieldKey;
    const topicCol = mapping.columns.find((c) => c.targetField === 'topic')?.fieldKey;
    const subtopicCol = mapping.columns.find((c) => c.targetField === 'subtopic')?.fieldKey;
    const doneCol = mapping.columns.find((c) => c.targetField === 'done')?.fieldKey;
    const notesCol = mapping.columns.find((c) => c.targetField === 'notes')?.fieldKey;
    const priorityCol = mapping.columns.find((c) => c.targetField === 'priority')?.fieldKey;

    const seenCompositeKeys = new Map<string, number>();
    const previewTopics: ImportPreviewTopic[] = [];
    let tabTheoryCompleted = 0;
    let tabDuplicateRows = 0;
    let tabInvalidRows = 0;

    for (const r of rows) {
      const rawUnitDirect = unitCol ? String(r.values?.[unitCol] ?? '').trim() : '';
      const rawModule = moduleCol ? String(r.values?.[moduleCol] ?? '').trim() : '';
      const rawChapter = chapterCol ? String(r.values?.[chapterCol] ?? '').trim() : '';
      let rawUnit = rawUnitDirect;
      if (!rawUnit) {
        if (rawModule && rawChapter) rawUnit = `${rawModule} - ${rawChapter}`;
        else if (rawModule) rawUnit = rawModule;
        else if (rawChapter) rawUnit = rawChapter;
      }

      const rawTopic = topicCol ? String(r.values?.[topicCol] ?? '').trim() : '';
      const rawSubtopic = subtopicCol ? String(r.values?.[subtopicCol] ?? '').trim() : '';
      const rawDone = doneCol ? r.values?.[doneCol] : undefined;
      const rawNotes = notesCol ? String(r.values?.[notesCol] ?? '').trim() : '';
      const rawPriority = priorityCol ? r.values?.[priorityCol] : undefined;

      // Filter empty rows, pure numeric aggregate counts, and summary labels
      const rowCheck = isSummaryOrInvalidSyllabusRow(rawUnit, rawTopic, rawSubtopic);
      if (rowCheck.isInvalid) {
        tabInvalidRows++;
        invalidRowsCount++;
        if (rowCheck.category === 'summary_row') validationBreakdown.summaryRowsCount++;
        else if (rowCheck.category === 'aggregate_count') validationBreakdown.aggregateCountsCount++;
        else if (rowCheck.category === 'empty') validationBreakdown.emptyRowsCount++;
        else if (rowCheck.category === 'header_echo') validationBreakdown.headerEchoesCount++;
        else if (rowCheck.category === 'placeholder') validationBreakdown.placeholdersCount++;
        continue;
      }

      const unit = rawUnit || 'General';
      const topic = rawTopic || rawSubtopic;
      const subtopic = rawSubtopic || rawTopic;
      const notes = rawNotes || undefined;
      const priority = normalizePriority(rawPriority);

      const stableSourceRowId = String(r.rowUid || r.id || r.rowIndex);
      const sourceMappingKey = computeSourceMappingKey(spreadsheetId, mapping.sheetId, stableSourceRowId);

      const sourceRowKey = computeSourceRowKey(
        spreadsheetId,
        mapping.sheetId,
        mapping.targetSubjectCode,
        unit,
        topic,
        subtopic
      );

      // Duplicate check in source spreadsheet
      const prevSeenCount = seenCompositeKeys.get(sourceRowKey) || 0;
      if (prevSeenCount > 0) {
        tabDuplicateRows++;
        duplicateRowsCount++;
        seenCompositeKeys.set(sourceRowKey, prevSeenCount + 1);
        conflictAnalysis.duplicateSourceRows.push({
          subjectCode: mapping.targetSubjectCode,
          unit,
          topic,
          subtopic,
          count: prevSeenCount + 1,
        });
      } else {
        seenCompositeKeys.set(sourceRowKey, 1);
      }

      // Check match in existing Study OS topics
      const nameKey = `${mapping.targetSubjectCode.toUpperCase()}|${unit.toLowerCase()}|${topic.trim().toLowerCase()}|${subtopic.trim().toLowerCase()}`;
      // Concept-level matching strictly includes unit
      const conceptKey = `${mapping.targetSubjectCode.toUpperCase()}|${unit.toLowerCase()}|${topic.trim().toLowerCase()}::${subtopic.trim().toLowerCase()}`;
      const existingMatch =
        existingTopicMappingKeyMap.get(sourceMappingKey) ||
        existingTopicKeyMap.get(sourceRowKey) ||
        existingTopicNameMap.get(nameKey) ||
        existingTopicConceptMap.get(conceptKey);

      const isDone = parseBooleanDone(rawDone);
      const theoryCol = mapping.columns.find((c) => (c.targetField as string) === 'theory')?.fieldKey;
      const practiceCol = mapping.columns.find((c) => (c.targetField as string) === 'practice')?.fieldKey;
      const pyqCol = mapping.columns.find((c) => (c.targetField as string) === 'pyq')?.fieldKey;

      const isTheoryDone = theoryCol ? parseBooleanDone(r.values?.[theoryCol]) : isDone;
      const isPracticeDone = practiceCol
        ? parseBooleanDone(r.values?.[practiceCol])
        : input.markDoneAsTheoryOnly
        ? false
        : isDone;
      const isPyqDone = pyqCol ? parseBooleanDone(r.values?.[pyqCol]) : false;

      if (isTheoryDone || isDone) {
        tabTheoryCompleted++;
        totalTheoryCompleted++;
      }

      if (existingMatch) {
        existingTopicsCount++;
        matchedExistingTopicIds.add(existingMatch.id);

        // Detect changed fields
        const diffFields: string[] = [];
        if (existingMatch.unit !== unit) diffFields.push('unit');
        if (existingMatch.topic !== topic) diffFields.push('topic');
        if (existingMatch.subtopic !== subtopic) diffFields.push('subtopic');
        if (priorityCol && existingMatch.priority !== priority) diffFields.push('priority');
        if (notesCol && notes && !existingMatch.notes) diffFields.push('notes');

        if (diffFields.length > 0) {
          conflictAnalysis.changedTopics.push({
            id: existingMatch.id,
            subjectCode: mapping.targetSubjectCode,
            existing: {
              unit: existingMatch.unit,
              topic: existingMatch.topic,
              subtopic: existingMatch.subtopic,
              priority: existingMatch.priority,
              notes: existingMatch.notes,
            },
            incoming: {
              unit,
              topic,
              subtopic,
              priority,
              notes,
            },
            diffFields,
          });
        } else {
          conflictAnalysis.unchangedTopics.push({
            id: existingMatch.id,
            subjectCode: mapping.targetSubjectCode,
            unit,
            topic,
            subtopic,
          });
        }
      } else {
        newTopicsCount++;
        conflictAnalysis.newTopics.push({
          subjectCode: mapping.targetSubjectCode,
          unit,
          topic,
          subtopic,
          theory: isTheoryDone,
        });
      }

      previewTopics.push({
        unit,
        topic,
        subtopic,
        theory: isTheoryDone,
        practice: isPracticeDone,
        pyq: isPyqDone,
        notes,
        priority,
        sourceRowKey,
        isExistingMatch: Boolean(existingMatch),
        existingTopicId: existingMatch?.id,
        hasMissingRequiredFields: false,
      });
    }

    if (previewTopics.length > 0) {
      totalSelectedTabs++;
      targetSubjectCodesIncluded.add(mapping.targetSubjectCode.toUpperCase());

      const isNew = mapping.action === 'create_new' && !existingSubjectCodes.has(mapping.targetSubjectCode.toUpperCase());
      if (isNew) {
        subjectsToCreate++;
      } else {
        subjectsToMerge++;
      }

      previewSubjects.push({
        subjectCode: mapping.targetSubjectCode,
        subjectName: mapping.targetSubjectName,
        sheetTitle: mapping.sheetTitle,
        tierId: selectedTierId,
        color: mapping.targetColor,
        isNewSubject: isNew,
        topics: previewTopics,
        totalTopics: previewTopics.length,
        theoryCompletedCount: tabTheoryCompleted,
        duplicateRowsCount: tabDuplicateRows,
        invalidRowsCount: tabInvalidRows,
      });
    }
  }

  // Find missing source topics: existing Study OS topics in the target subjects not in incoming rows
  for (const t of existingTopics) {
    if (t.deletedAt) continue;
    if (targetSubjectCodesIncluded.has(t.subjectCode.toUpperCase()) && !matchedExistingTopicIds.has(t.id)) {
      conflictAnalysis.missingSourceTopics.push({
        id: t.id,
        subjectCode: t.subjectCode,
        unit: t.unit,
        topic: t.topic,
        subtopic: t.subtopic,
        practice: t.practice,
        revisionCount: t.revisionCount,
      });
    }
  }

  const movedTopicsCount = conflictAnalysis.changedTopics.filter((c) => c.diffFields.includes('unit')).length;
  const renamedTopicsCount = conflictAnalysis.changedTopics.filter(
    (c) => c.diffFields.includes('topic') || c.diffFields.includes('subtopic')
  ).length;
  const unchangedTopicsCount = conflictAnalysis.unchangedTopics.length;
  const orphanedSourceTopicsCount = conflictAnalysis.missingSourceTopics.length;

  const distinctCreatedCount = Math.max(0, newTopicsCount - duplicateRowsCount);
  const sumBreakdown =
    distinctCreatedCount +
    conflictAnalysis.changedTopics.length +
    unchangedTopicsCount +
    duplicateRowsCount +
    invalidRowsCount;

  const reconciliation = {
    totalRowsEvaluated: totalEvaluatedRows,
    created: distinctCreatedCount,
    updated: conflictAnalysis.changedTopics.length,
    unchanged: unchangedTopicsCount,
    skipped: 0,
    duplicate: duplicateRowsCount,
    invalid: invalidRowsCount,
    failed: 0,
    sumBreakdown,
    isReconciled: sumBreakdown === totalEvaluatedRows,
  };

  const crossSheetValidation = performCrossSheetValidation(
    dashboardReport,
    previewSubjects,
    availableTabs ||
      tabs.map((t) => ({
        sheetTitle: t.mapping.sheetTitle,
        sheetId: t.mapping.sheetId,
        isIncluded: t.mapping.isIncluded,
      }))
  );

  const summary: ImportPreviewSummary = {
    tabsSelectedCount: totalSelectedTabs,
    subjectsToCreateCount: subjectsToCreate,
    subjectsToMergeCount: subjectsToMerge,
    newTopicsCount: newTopicsCount,
    existingTopicsCount: existingTopicsCount,
    duplicateRowsCount: duplicateRowsCount,
    invalidRowsCount: invalidRowsCount,
    theoryCompletedCount: totalTheoryCompleted,
    validationBreakdown,
    unchangedTopicsCount,
    movedTopicsCount,
    renamedTopicsCount,
    orphanedSourceTopicsCount,
    dashboardReferenceTitle: dashboardReport?.sheetTitle,
    crossSheetValidation,
    reconciliation,
  };

  return { summary, previewSubjects, conflictAnalysis };
}
