import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuickCommand, parseUpiSmsText } from '../src/lib/quickCommandParser.ts';
import { filterTimetableEventsForDate, parseIcsTimetable } from '../src/lib/icsTimetableParser.ts';
import { formatLatexMathText } from '../src/lib/mathFormulaRenderer.ts';
import { isTabVisibleInWorkspaceMode } from '../src/lib/workspaceModes.ts';
import { DEFAULT_LOCAL_RULES, evaluateLocalRules } from '../src/lib/localRuleEngine.ts';

describe('Zero-AI Power Features Suite', () => {
  it('parses shorthand expense, income, and task commands deterministically', () => {
    const exp = parseQuickCommand('-180 food biryani', 'Asia/Kolkata');
    assert.equal(exp?.kind, 'expense');
    if (exp?.kind === 'expense') {
      assert.equal(exp.amountRupees, 180);
      assert.equal(exp.amountPaise, 18000);
      assert.equal(exp.categoryHint, 'Food & Dining');
      assert.equal(exp.description, 'biryani');
    }

    const inc = parseQuickCommand('+5000 allowance', 'Asia/Kolkata');
    assert.equal(inc?.kind, 'income');
    if (inc?.kind === 'income') {
      assert.equal(inc.amountRupees, 5000);
      assert.equal(inc.amountPaise, 500000);
      assert.equal(inc.sourceName, 'allowance');
    }

    const task = parseQuickCommand('t: DBMS lab tomorrow 10am !high', 'Asia/Kolkata');
    assert.equal(task?.kind, 'task');
    if (task?.kind === 'task') {
      assert.equal(task.priority, 'high');
      assert.equal(task.timeLabel, '10am');
      assert.match(task.title, /DBMS lab/i);
    }
  });

  it('parses UPI and bank debit/credit SMS alerts accurately', () => {
    const debit = parseUpiSmsText(
      'Rs. 245.50 debited from A/c **4321 on 06-12-2026 to Swiggy via UPI Ref 987654321',
      'Asia/Kolkata'
    );
    assert.equal(debit?.kind, 'expense');
    if (debit?.kind === 'expense') {
      assert.equal(debit.amountRupees, 245.5);
      assert.equal(debit.date, '2026-12-06');
      assert.equal(debit.description, 'Swiggy');
      assert.equal(debit.paymentMethod, 'upi_bank');
    }

    const credit = parseUpiSmsText(
      'INR 5,000.00 credited to A/c **4321 on 05-12-2026 from Monthly Allowance via UPI',
      'Asia/Kolkata'
    );
    assert.equal(credit?.kind, 'income');
    if (credit?.kind === 'income') {
      assert.equal(credit.amountRupees, 5000);
      assert.equal(credit.date, '2026-12-05');
      assert.equal(credit.sourceName, 'Monthly Allowance');
    }
  });

  it('parses .ics college timetable events and filters by weekday', () => {
    const sampleIcs = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'SUMMARY:DBMS Lecture',
      'DTSTART:20261207T100000',
      'DTEND:20261207T110000',
      'RRULE:FREQ=WEEKLY;BYDAY=MO,WE',
      'LOCATION:LH-3',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const events = parseIcsTimetable(sampleIcs);
    assert.equal(events.length, 1);
    assert.equal(events[0].startTime, '10:00');
    assert.equal(events[0].endTime, '11:00');
    // 2026-12-07 is Monday
    assert.equal(filterTimetableEventsForDate(events, '2026-12-07').length, 1);
    // 2026-12-08 is Tuesday
    assert.equal(filterTimetableEventsForDate(events, '2026-12-08').length, 0);
  });

  it('renders LaTeX math symbols and fractions deterministically', () => {
    const rendered = formatLatexMathText('$$\\sigma^2 = \\frac{1}{n}\\sum x_i^2$$');
    assert.match(rendered, /σ²/);
    assert.match(rendered, /∑/);
    assert.match(rendered, /\(1\)\/\(n\)/);
  });

  it('filters tabs per Workspace Mode and evaluates Local IFTTT Rules', () => {
    assert.equal(isTabVisibleInWorkspaceMode('study', 'exam'), true);
    assert.equal(isTabVisibleInWorkspaceMode('vaults', 'exam'), false);
    assert.equal(isTabVisibleInWorkspaceMode('vaults', 'finance'), true);

    const triggered = evaluateLocalRules(DEFAULT_LOCAL_RULES, {
      completedPomodorosToday: 4,
      maxEnvelopeUsagePct: 90,
      maxEnvelopeName: 'Food',
      distractionMinutesToday: 60,
    });
    assert.equal(triggered.length, 3);
    assert.equal(triggered[0].actionType, 'habit_auto_check_prompt');
    assert.equal(triggered[1].actionType, 'impulse_cooling_alert');
    assert.equal(triggered[2].actionType, 'guilt_jar_penalty');
  });
});
