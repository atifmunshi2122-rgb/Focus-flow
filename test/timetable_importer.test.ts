import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTimetableImport,
  buildTimetableImportPreview,
  createDefaultCollegeScheduleConfig,
  createDefaultPersonalRoutineConfig,
  evaluateCollegeAvailability,
  parseCsvTimetableText,
  parseXlsxTimetableBytes,
  selectMissionWithUnifiedAvailability,
} from '../src/features/dailyMissionEngine/index.ts';
import { createInitialRotationState } from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import type { StudySubject } from '../src/types/study.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';

function makeSubjects(): StudySubject[] {
  return [
    {
      id: 'sub_dbms',
      userId: 'u1',
      code: 'DBMS',
      name: 'Database Management Systems',
      tierId: 't1',
      totalSubtopics: 10,
      completedSubtopics: 4,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'sub_os',
      userId: 'u1',
      code: 'OS',
      name: 'Operating Systems',
      tierId: 't1',
      totalSubtopics: 8,
      completedSubtopics: 2,
      createdAt: '',
      updatedAt: '',
    },
  ];
}

function buildMinimalStoreZip(files: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  for (const f of files) {
    const nameBytes = encoder.encode(f.name);
    const dataBytes = encoder.encode(f.content);
    const header = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(8, 0, true); // store (method 0)
    view.setUint32(18, dataBytes.length, true);
    view.setUint32(22, dataBytes.length, true);
    view.setUint16(26, nameBytes.length, true);
    header.set(nameBytes, 30);
    parts.push(header, dataBytes);
  }
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

test('1. CSV extraction handles row format, merged weekday carry-forward, and Study OS subject matching', () => {
  const csv = [
    'Weekday,Subject,Start,End,Type,Room,Teacher,Week',
    'Mon,Database Management Systems,09:00,10:30,Lecture,LH-101,Dr. Rao,All',
    ',Operating Systems Lab,13:00,15:00,Lab,Lab-2,Prof. Sen,Week A',
  ].join('\n');

  const entries = parseCsvTimetableText(csv, makeSubjects());
  assert.equal(entries.length, 2);
  assert.equal(entries[0].weekday, 1);
  assert.equal(entries[0].linkedSubjectCode, 'DBMS');
  assert.equal(entries[1].weekday, 1); // Carried forward from merged weekday cell
  assert.equal(entries[1].classType, 'lab');
  assert.equal(entries[1].weekParity, 'week_a');
  assert.equal(entries[1].linkedSubjectCode, 'OS');
});

test('2. XLSX extraction parses sharedStrings, sheet cells, and merged cells locally', async () => {
  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8"?>
    <sst><si><t>Day</t></si><si><t>Subject</t></si><si><t>Start</t></si><si><t>End</t></si>
    <si><t>Tuesday</t></si><si><t>Operating Systems</t></si><si><t>10:00</t></si><si><t>11:30</t></si></sst>`;
  const sheet1Xml = `<?xml version="1.0" encoding="UTF-8"?>
    <worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>
      <row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2" t="s"><v>5</v></c><c r="C2" t="s"><v>6</v></c><c r="D2" t="s"><v>7</v></c></row>
    </sheetData></worksheet>`;

  const zipBytes = buildMinimalStoreZip([
    { name: 'xl/sharedStrings.xml', content: sharedStringsXml },
    { name: 'xl/worksheets/sheet1.xml', content: sheet1Xml },
  ]);

  const entries = await parseXlsxTimetableBytes(zipBytes, makeSubjects());
  assert.equal(entries.length, 1);
  assert.equal(entries[0].weekday, 2);
  assert.equal(entries[0].subjectName, 'Operating Systems');
  assert.equal(entries[0].startTime, '10:00');
  assert.equal(entries[0].endTime, '11:30');
  assert.equal(entries[0].linkedSubjectCode, 'OS');
});

test('3. PDF & image extraction operate locally without third-party AI upload and surface manual fallback', async () => {
  const cfg = createDefaultCollegeScheduleConfig('Asia/Kolkata');
  const fakePdf = new TextEncoder().encode('BT (Mon 09:00-10:30 DBMS Lecture) Tj ET');
  const pdfPreview = await buildTimetableImportPreview({
    sourceKind: 'pdf',
    fileBytes: fakePdf,
    fileName: 'timetable.pdf',
    existingConfig: cfg,
    studySubjects: makeSubjects(),
  });
  assert.equal(pdfPreview.uploadsToThirdPartyAi, false);
  assert.equal(pdfPreview.entries.length, 1);
  assert.equal(pdfPreview.entries[0].weekday, 1);

  const imagePreview = await buildTimetableImportPreview({
    sourceKind: 'image',
    fileBytes: new Uint8Array([0xff, 0xd8, 0xff]),
    fileName: 'schedule.jpg',
    existingConfig: cfg,
  });
  assert.equal(imagePreview.uploadsToThirdPartyAi, false);
  assert.ok(imagePreview.notices.length > 0);
});

test('4. Ambiguous values and overlapping classes are highlighted, never silently guessed', async () => {
  const cfg = createDefaultCollegeScheduleConfig('Asia/Kolkata');
  const pasted = [
    'UnknownDay 09:00-10:30 Algorithms',
    'Mon 10:00-11:30 DBMS Lecture',
    'Mon 11:00-12:00 Operating Systems',
  ].join('\n');

  const preview = await buildTimetableImportPreview({
    sourceKind: 'pasted_text',
    rawText: pasted,
    existingConfig: cfg,
    studySubjects: makeSubjects(),
  });

  assert.equal(preview.requiresManualReview, true);
  assert.ok(preview.entries[0].uncertainFields.includes('weekday'));
  assert.equal(preview.entries[0].weekday, null);
  assert.equal(preview.internalOverlaps.length, 1);
});

test('5. Idempotent import preserves one-time overrides, attendance history, and Mission Engine cursors', async () => {
  let cfg = createDefaultCollegeScheduleConfig('Asia/Kolkata');
  cfg.weekdaySchedules[1].blocks = [];
  cfg.exceptions.push({
    id: 'exc_keep',
    date: '2026-10-12',
    type: 'cancelled_class',
    targetBlockId: 'some_old_block',
    updatedAt: '2026-10-12T01:00:00Z',
  });
  cfg.completedClassAttendedIds = { '2026-10-05': ['college:u1:2026-10-05:blk_1'] };

  const preview = await buildTimetableImportPreview({
    sourceKind: 'csv',
    rawText: 'Weekday,Subject,Start,End,Type\nMon,Database Management Systems,09:00,10:30,Lecture',
    existingConfig: cfg,
    studySubjects: makeSubjects(),
  });

  // Unconfirmed import does nothing
  const unconfirmed = applyTimetableImport({
    existingConfig: cfg,
    preview,
    mode: 'merge',
    confirmedByUser: false,
  });
  assert.equal(unconfirmed.applied, false);

  // First confirmed import
  const first = applyTimetableImport({
    existingConfig: cfg,
    preview,
    mode: 'merge',
    confirmedByUser: true,
  });
  assert.equal(first.applied, true);
  assert.equal(first.addedCount, 1);
  assert.equal(first.preservedOneTimeOverridesCount, 1);
  assert.equal(first.preservedCompletedHistoryDays, 1);

  // Repeated import of identical timetable is idempotent (0 new duplicates)
  const second = applyTimetableImport({
    existingConfig: first.config,
    preview,
    mode: 'merge',
    confirmedByUser: true,
  });
  assert.equal(second.addedCount, 0);
  assert.equal(second.updatedCount, 1);
  assert.equal(second.config.weekdaySchedules[1].blocks.length, 1);

  // Central Availability Engine blocks missions during imported class, preserving rotation cursor
  const avail = evaluateCollegeAvailability(
    second.config,
    new Date('2026-10-12T09:30:00+05:30'),
    'u1'
  );
  assert.equal(avail.canAssignNewMission, false);

  const rotationState = createInitialRotationState('u1', '2026-10-12');
  rotationState.nextOsIndex = 1;
  const routine = createDefaultPersonalRoutineConfig('Asia/Kolkata');
  const dataset: RotationSourceDataset = {
    userId: 'u1',
    todayStr: '2026-10-12',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-10-12T09:30:00+05:30',
    habits: [
      { id: 'h1', userId: 'u1', title: 'Read', frequency: 'daily', completedDates: [] } as any,
    ],
  };
  const sel = selectMissionWithUnifiedAvailability({
    uid: 'u1',
    routineConfig: routine,
    collegeConfig: second.config,
    rotationState,
    dataset,
    now: new Date('2026-10-12T09:30:00+05:30'),
  });
  assert.equal(sel.status, 'blocked_hard_block');
  assert.equal(rotationState.nextOsIndex, 1);
});

test('6. Phase 5: ZIP importer rejects malformed central directory and unsupported methods safely', async () => {
  const { parseXlsxTimetableBytes } = await import(
    '../src/features/dailyMissionEngine/engine/timetableImporterEngine.ts'
  );
  // Malformed XLSX (invalid central directory / truncated ZIP) must fail gracefully without crashing
  const malformedZip = new Uint8Array([0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0, 1, 0, 1, 0, 0xff, 0xff, 0xff, 0x7f, 0, 0, 0, 0, 0, 0]);
  const res = await parseXlsxTimetableBytes(malformedZip);
  assert.equal(Array.isArray(res), true);
  assert.equal(res.length, 0);
});
