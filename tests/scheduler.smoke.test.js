const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createScheduler() {
  const appJsPath = path.join(__dirname, '..', 'app.js');
  const constraintPath = path.join(__dirname, '..', 'scheduler-constraints.js');
  const source = fs.readFileSync(appJsPath, 'utf8');
  const constraintSource = fs.readFileSync(constraintPath, 'utf8');
  const importSource = fs.readFileSync(path.join(__dirname, '..', 'department-import.js'), 'utf8');

  const context = {
    console,
    setTimeout,
    clearTimeout,
    window: {},
    alert: () => {},
    document: {
      body: {
        classList: {
          contains: () => false
        }
      }
    }
  };

  vm.createContext(context);
  vm.runInContext(constraintSource, context, { filename: constraintPath });
  vm.runInContext(importSource, context, { filename: 'department-import.js' });
  vm.runInContext(source, context, { filename: appJsPath });
  return context.window.scheduler;
}

function slotId(day, time) {
  return `${day} ${time}`;
}

test('runScheduler smoke: no duplicate assignments and no blocked-slot assignments', async () => {
  const scheduler = createScheduler();

  scheduler.setScheduleConfig(
    ['Mon', 'Tue'],
    [],
    {
      Mon: ['09:30', '10:30'],
      Tue: ['09:30', '10:30']
    }
  );

  scheduler.state.instructors = [
    {
      name: 'Doe, Jane',
      course: 'MA 16100',
      sections: 2,
      unavail: [slotId('Mon', '09:30')],
      isMRR: false,
      required: 2,
      pref: 'No preference',
      assignments: []
    },
    {
      name: 'Smith, John',
      course: 'MA 16200',
      sections: 2,
      unavail: [slotId('Tue', '10:30')],
      isMRR: false,
      required: 2,
      pref: 'Yes',
      assignments: []
    },
    {
      name: 'Taylor, Alex',
      course: 'MRR',
      sections: 2,
      unavail: [],
      isMRR: true,
      required: 2,
      pref: 'No',
      assignments: []
    }
  ];

  await scheduler.runScheduler();

  scheduler.state.instructors.forEach((inst) => {
    const unique = new Set(inst.assignments);
    assert.equal(unique.size, inst.assignments.length, `${inst.name} has duplicate slot assignments`);
    inst.assignments.forEach((slot) => {
      assert.equal(inst.unavail.includes(slot), false, `${inst.name} assigned into blocked slot ${slot}`);
    });
  });
});

test('stable instructor IDs keep duplicate names distinct during a manual move', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30', '10:30'] });
  scheduler.state.instructors = [
    { id: 'inst-a', name: 'Lee, Alex', course: 'MA 16100', required: 1, assigned: 1, assignments: ['Mon 09:30'], unavail: [], isMRR: false },
    { id: 'inst-b', name: 'Lee, Alex', course: 'MA 16200', required: 1, assigned: 1, assignments: ['Mon 10:30'], unavail: [], isMRR: false }
  ];
  scheduler.state.schedule = {
    Mon: {
      '09:30': [{ instructorId: 'inst-a', name: 'Lee, Alex', course: 'MA 16100', isMRR: false }],
      '10:30': [{ instructorId: 'inst-b', name: 'Lee, Alex', course: 'MA 16200', isMRR: false }]
    }
  };

  scheduler.moveStaff('inst-a', 'Mon 09:30', 'Mon 10:30');

  assert.equal(scheduler.state.schedule.Mon['09:30'].length, 0);
  assert.deepEqual(
    scheduler.state.schedule.Mon['10:30'].map(entry => entry.instructorId).sort(),
    ['inst-a', 'inst-b']
  );
});

test('feasibility report explains impossible staffing and core coverage before scheduling', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30'] });
  scheduler.state.instructors = [{
    id: 'inst-a', name: 'Parker, Pat', course: 'MA 16100', required: 2,
    assigned: 0, assignments: [], unavail: ['Mon 09:30'], isMRR: false
  }];
  scheduler.setRequiredCourses(['MA 16200']);

  const report = scheduler.getFeasibilityReport();
  assert.equal(report.feasible, false);
  assert.equal(report.issues.some(issue => issue.type === 'insufficient-availability'), true);
  assert.equal(report.issues.some(issue => issue.type === 'unserviceable-core-course'), true);
});

test('setScheduleConfig/getAllSlots: custom day-slot shape is preserved', () => {
  const scheduler = createScheduler();

  scheduler.setScheduleConfig(
    ['Mon', 'Wed', 'Fri'],
    [],
    {
      Mon: ['09:30', '11:30'],
      Wed: ['10:30'],
      Fri: ['08:30', '12:30']
    }
  );

  assert.deepEqual([...scheduler.state.config.days], ['Mon', 'Wed', 'Fri']);
  assert.deepEqual([...scheduler.getSlotsForDay('Mon')], ['09:30', '11:30']);
  assert.deepEqual([...scheduler.getSlotsForDay('Wed')], ['10:30']);
  assert.deepEqual([...scheduler.getSlotsForDay('Fri')], ['08:30', '12:30']);

  const allSlots = [...scheduler.getAllSlots()];
  assert.deepEqual(allSlots, ['08:30', '09:30', '10:30', '11:30', '12:30']);
});

test('moveStaff and swapStaff keep instructor assignments and schedule cells in sync', () => {
  const scheduler = createScheduler();

  scheduler.setScheduleConfig(
    ['Mon'],
    [],
    { Mon: ['09:30', '10:30'] }
  );

  scheduler.state.instructors = [
    {
      name: 'Alpha, Ann',
      course: 'MA 16100',
      sections: 1,
      unavail: [],
      isMRR: false,
      required: 1,
      pref: 'No preference',
      assignments: [slotId('Mon', '09:30')],
      assigned: 1
    },
    {
      name: 'Beta, Bob',
      course: 'MRR',
      sections: 1,
      unavail: [],
      isMRR: true,
      required: 1,
      pref: 'No preference',
      assignments: [slotId('Mon', '10:30')],
      assigned: 1
    }
  ];

  scheduler.state.schedule = {
    Mon: {
      '09:30': [{ name: 'Alpha, Ann', course: 'MA 16100', isMRR: false }],
      '10:30': [{ name: 'Beta, Bob', course: 'MRR', isMRR: true }]
    }
  };
  scheduler.saveHistory();

  scheduler.moveStaff('Alpha, Ann', slotId('Mon', '09:30'), slotId('Mon', '10:30'));
  const alpha = scheduler.state.instructors.find((i) => i.name === 'Alpha, Ann');
  assert(alpha.assignments.includes(slotId('Mon', '10:30')));
  assert.equal(alpha.assignments.includes(slotId('Mon', '09:30')), false);
  assert.equal(
    scheduler.state.schedule.Mon['10:30'].some((s) => s.name === 'Alpha, Ann'),
    true
  );

  // Reset to clean one-person-per-slot state for swap validation.
  alpha.assignments = [slotId('Mon', '09:30')];
  alpha.assigned = 1;
  const beta = scheduler.state.instructors.find((i) => i.name === 'Beta, Bob');
  beta.assignments = [slotId('Mon', '10:30')];
  beta.assigned = 1;
  scheduler.state.schedule = {
    Mon: {
      '09:30': [{ name: 'Alpha, Ann', course: 'MA 16100', isMRR: false }],
      '10:30': [{ name: 'Beta, Bob', course: 'MRR', isMRR: true }]
    }
  };

  scheduler.swapStaff('Alpha, Ann', slotId('Mon', '09:30'), 'Beta, Bob', slotId('Mon', '10:30'));
  assert.equal(
    scheduler.state.schedule.Mon['09:30'].some((s) => s.name === 'Alpha, Ann'),
    false
  );
  assert.equal(
    scheduler.state.schedule.Mon['10:30'].some((s) => s.name === 'Beta, Bob'),
    false
  );
  assert.equal(
    scheduler.state.schedule.Mon['09:30'].some((s) => s.name === 'Beta, Bob'),
    true
  );
  assert.equal(
    scheduler.state.schedule.Mon['10:30'].some((s) => s.name === 'Alpha, Ann'),
    true
  );
});

test('removeStaffFromSlot removes a calendar assignment and Undo restores it', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30'] });
  scheduler.state.instructors = [{
    id: 'inst-remove', name: 'Remove, Riley', course: 'MA 16100', sections: 1,
    unavail: [], isMRR: false, required: 1, pref: 'No preference',
    assignments: [slotId('Mon', '09:30')], assigned: 1
  }];
  scheduler.state.schedule = {
    Mon: {
      '09:30': [{ instructorId: 'inst-remove', name: 'Remove, Riley', course: 'MA 16100', isMRR: false }]
    }
  };
  scheduler.saveHistory();

  assert.equal(scheduler.removeStaffFromSlot('inst-remove', slotId('Mon', '09:30')), true);
  assert.deepEqual([...scheduler.state.instructors[0].assignments], []);
  assert.equal(scheduler.state.instructors[0].assigned, 0);
  assert.equal(scheduler.state.schedule.Mon['09:30'].length, 0);

  scheduler.undo();
  assert.deepEqual([...scheduler.state.instructors[0].assignments], [slotId('Mon', '09:30')]);
  assert.equal(scheduler.state.schedule.Mon['09:30'][0].instructorId, 'inst-remove');
});

test('importSessionJSON upgrades unambiguous legacy schedule entries with instructor IDs', () => {
  const scheduler = createScheduler();
  const legacySession = {
    instructors: [{
      name: 'Legacy, Lee', course: 'MA 16100', required: 1, assigned: 1,
      assignments: ['Mon 09:30'], unavail: [], isMRR: false
    }],
    schedule: {
      Mon: {
        '09:30': [{ name: 'Legacy, Lee', course: 'MA 16100', isMRR: false }]
      }
    }
  };

  assert.equal(scheduler.importSessionJSON(legacySession), true);
  const instructorId = scheduler.state.instructors[0].id;
  assert.equal(scheduler.state.schedule.Mon['09:30'][0].instructorId, instructorId);
  assert.equal(scheduler.removeStaffFromSlot(instructorId, 'Mon 09:30'), true);
  assert.equal(scheduler.state.schedule.Mon['09:30'].length, 0);
});

test('processSingleFile parses required fields and normalizes preferences', async () => {
  const scheduler = createScheduler();

  const rows = [
    {
      Instructor: 'Gamma, Gia',
      Course: 'MRR / MA 16100',
      Sections: '3',
      'Back-to-Back Preference': 'yes please',
      'Total Unavailability': 'Mon 09:30, Tue 10:30'
    },
    {
      Name: 'Delta, Dan',
      course: 'MA 16200',
      sections: '2',
      pref: 'No preference',
      unavailability: ''
    }
  ];

  await scheduler.processSingleFile(rows);

  assert.equal(scheduler.state.instructors.length, 2);
  assert.equal(scheduler.state.instructors[0].isMRR, true);
  assert.equal(scheduler.state.instructors[0].required, 3);
  assert.equal(scheduler.state.instructors[0].pref, 'Yes');
  assert.deepEqual([...scheduler.state.instructors[0].unavail], ['Mon 09:30', 'Tue 10:30']);

  assert.equal(scheduler.state.instructors[1].isMRR, false);
  assert.equal(scheduler.state.instructors[1].required, 2);
  assert.equal(scheduler.state.instructors[1].pref, 'No preference');
});

test('exportSessionJSON and importSessionJSON serialize and restore schedule state correctly', () => {
  const scheduler = createScheduler();

  scheduler.setScheduleConfig(
    ['Mon', 'Tue'],
    [],
    {
      Mon: ['09:30', '10:30'],
      Tue: ['09:30', '10:30']
    }
  );

  scheduler.state.instructors = [
    {
      name: 'Epsilon, Evan',
      course: 'MA 16100',
      sections: 1,
      unavail: ['Mon 09:30'],
      isMRR: false,
      required: 1,
      pref: 'Yes',
      assignments: ['Mon 10:30']
    }
  ];

  scheduler.state.schedule = {
    Mon: {
      '09:30': [],
      '10:30': [{ name: 'Epsilon, Evan', course: 'MA 16100', isMRR: false }]
    },
    Tue: {
      '09:30': [],
      '10:30': []
    }
  };

  const jsonString = scheduler.exportSessionJSON();
  const parsed = JSON.parse(jsonString);

  assert.equal(parsed.version, '1.0');
  assert.equal(parsed.instructors.length, 1);
  assert.equal(parsed.instructors[0].name, 'Epsilon, Evan');
  assert.equal(parsed.schedule.Mon['10:30'][0].name, 'Epsilon, Evan');

  // Clear state and import
  const scheduler2 = createScheduler();
  const success = scheduler2.importSessionJSON(jsonString);

  assert.equal(success, true);
  assert.equal(scheduler2.state.instructors.length, 1);
  assert.equal(scheduler2.state.instructors[0].name, 'Epsilon, Evan');
  assert.deepEqual([...scheduler2.state.instructors[0].assignments], ['Mon 10:30']);
  assert.equal(scheduler2.state.schedule.Mon['10:30'][0].name, 'Epsilon, Evan');
  assert.deepEqual([...scheduler2.state.config.days], ['Mon', 'Tue']);
});

test('findBestMatch handles fuzzy last name spelling variations and prevents false middle-name matches', () => {
  const scheduler = createScheduler();

  const people = [
    {
      fullName: 'Ashamallah, Kyle',
      lastName: 'ashamallah',
      firstName: 'kyle',
      parts: new Set(['ashamallah', 'kyle'])
    },
    {
      fullName: 'Yandell, Evan',
      lastName: 'yandell',
      firstName: 'evan',
      parts: new Set(['yandell', 'evan'])
    },
    {
      fullName: 'Rehwinkel, Philip F',
      lastName: 'rehwinkel',
      firstName: 'philip',
      parts: new Set(['rehwinkel', 'philip'])
    }
  ];

  // 1. Ashmallah (with 'm') should fuzzy-match Ashamallah (with 'a'), NOT Rehwinkel (who has 'Philip')
  const matchAshamallah = scheduler.findBestMatch('Ashmallah, Kyle Philip', people);
  assert.equal(matchAshamallah ? matchAshamallah.fullName : null, 'Ashamallah, Kyle');

  // 2. Corcoran, James Evan should NOT match Evan Yandell just because of the middle name 'Evan'
  const matchCorcoran = scheduler.findBestMatch('Corcoran, James Evan', people);
  assert.equal(matchCorcoran, null);
});

test('MA 15300 is included in potentialCore and assigns 1 hour per section', () => {
  const scheduler = createScheduler();

  assert(scheduler.state.config.potentialCore.includes('MA 15300'));
  assert.equal(scheduler.calculateRequired('MA 15300', 1), 1);
  assert.equal(scheduler.state.config.halfHourCourses.includes('MA 15300'), false);
});

test('MRR coverage algorithm covers slots missing MA 15300 with MRR staff', async () => {
  const scheduler = createScheduler();

  scheduler.setScheduleConfig(
    ['Mon'],
    [],
    { Mon: ['09:30', '10:30'] }
  );

  scheduler.state.instructors = [
    {
      name: 'Alpha, Alice',
      course: 'MA 15300',
      sections: 1,
      unavail: [slotId('Mon', '10:30')], // Blocked from 10:30, so must be at 09:30
      isMRR: false,
      required: 1,
      pref: 'No preference',
      assignments: []
    },
    {
      name: 'Beta, Bob',
      course: 'MRR',
      sections: 1,
      unavail: [slotId('Mon', '09:30')], // Available at 10:30
      isMRR: true,
      required: 1,
      pref: 'No preference',
      assignments: []
    }
  ];

  await scheduler.runScheduler();

  // Core courses should have detected MA 15300
  assert(scheduler.state.config.coreCourses.includes('MA 15300'));

  // Alice covers 09:30
  const alice = scheduler.state.instructors.find(i => i.name === 'Alpha, Alice');
  assert.deepEqual([...alice.assignments], [slotId('Mon', '09:30')]);

  // Bob (MRR) covers 10:30 (where MA 15300 is missing)
  const bob = scheduler.state.instructors.find(i => i.name === 'Beta, Bob');
  assert.deepEqual([...bob.assignments], [slotId('Mon', '10:30')]);

  // Check that slot 10:30 has Bob as MRR covering MA 15300
  const slot1030 = scheduler.state.schedule.Mon['10:30'];
  assert.equal(slot1030.some(s => s.isMRR), true);
});

test('User can select and add custom required courses to enforce MRR coverage even without primary instructors', async () => {
  const scheduler = createScheduler();

  scheduler.setScheduleConfig(
    ['Mon'],
    [],
    { Mon: ['09:30', '10:30'] }
  );

  // Instructors only teach MA 16100 and MRR (no MA 15300 or STAT 30100 primary instructor)
  scheduler.state.instructors = [
    {
      name: 'Teacher One',
      course: 'MA 16100',
      sections: 2,
      unavail: [],
      isMRR: false,
      required: 2,
      pref: 'No preference',
      assignments: []
    },
    {
      name: 'MRR Staff',
      course: 'MRR',
      sections: 2,
      unavail: [],
      isMRR: true,
      required: 2,
      pref: 'No preference',
      assignments: []
    }
  ];

  // Verify detected courses
  assert.deepEqual([...scheduler.getDetectedCourses()], ['MA 16100']);

  // User adds custom course and selects MA 15300
  scheduler.addRequiredCourse('STAT 30100');
  scheduler.toggleRequiredCourse('MA 15300', true);

  assert(scheduler.state.config.coreCourses.includes('STAT 30100'));
  assert(scheduler.state.config.coreCourses.includes('MA 15300'));

  await scheduler.runScheduler();

  // Primary instructor is in both slots for MA 16100
  // But slots are missing MA 15300 and STAT 30100
  // Scheduler must ensure MRR staff covers them
  const mrr = scheduler.state.instructors.find(i => i.name === 'MRR Staff');
  assert.equal(mrr.assigned, 2);

  // Check that missing core courses in Mon 09:30 includes MA 15300 and STAT 30100
  const entries0930 = scheduler.state.schedule.Mon['09:30'];
  const missing0930 = scheduler.getMissingCoreForEntries(entries0930);
  assert(missing0930.includes('MA 15300'));
  assert(missing0930.includes('STAT 30100'));

  // Test session export/import preserves custom and selected courses
  const sessionJson = scheduler.exportSessionJSON();
  const scheduler2 = createScheduler();
  scheduler2.importSessionJSON(sessionJson);

  assert(scheduler2.state.config.coreCourses.includes('MA 15300'));
  assert(scheduler2.state.config.coreCourses.includes('STAT 30100'));
  assert(scheduler2.state.config.customCoreCourses.includes('STAT 30100'));
});

test('Missing core courses and MRR coverage lists are sorted in natural numerical order', () => {
  const scheduler = createScheduler();
  scheduler.state.config.coreCourses = ['MA 26100', 'MA 15300', 'MA 16010', 'MA 15800', 'MA 16200'];

  const missing = scheduler.getMissingCoreForEntries([]);
  assert.deepEqual([...missing], ['MA 15300', 'MA 15800', 'MA 16010', 'MA 16200', 'MA 26100']);
});

test('index.html contains single-source letter-landscape print stylesheet used by the exporter', () => {
  const styleCssPath = path.join(__dirname, '..', 'style.css');
  const indexHtmlPath = path.join(__dirname, '..', 'index.html');
  const uiJsPath = path.join(__dirname, '..', 'ui.js');
  const styleSource = fs.readFileSync(styleCssPath, 'utf8');
  const indexSource = fs.readFileSync(indexHtmlPath, 'utf8');
  const uiSource = fs.readFileSync(uiJsPath, 'utf8');

  // The print CSS lives exactly once, in index.html, and style.css must not
  // reintroduce a second copy that can drift.
  assert.match(indexSource, /id="print-css-source"/, 'index.html missing single-source print CSS block');
  assert.equal((indexSource.match(/@media\s+print/gi) || []).length, 1, 'exactly one @media print block expected');
  assert.match(indexSource, /@page\s*\{[^}]*size:\s*letter\s+landscape;/is, 'missing letter landscape @page');
  assert.match(indexSource, /\.staff-name\s*\{[^}]*white-space:\s*normal/is, 'print styles should prevent staff name clipping');
  assert.doesNotMatch(styleSource, /@media\s+print/, 'style.css must not duplicate the print stylesheet');

  // The HTML exporter reuses that block and strips editor-only controls.
  assert.match(uiSource, /print-css-source/, 'exportHTML should embed the single-source print CSS');
  assert.match(uiSource, /function\s+printSchedule\s*\(/, 'missing printSchedule function definition');
  assert.match(uiSource, /querySelectorAll\('\.unassign-button'\).*button\.remove/s, 'export should remove calendar edit controls');
  assert.match(indexSource, /class="[^"]*print-header[^"]*"/, 'index.html missing print-header element');
});

test('setOptimizationPreset applies correct levels for each built-in preset', () => {
  const scheduler = createScheduler();

  // Balanced (default) preset
  scheduler.setOptimizationPreset('balanced');
  assert.equal(scheduler.state.config.weights.preset, 'balanced');
  assert.equal(scheduler.state.config.weights.backToBack, 'high');
  assert.equal(scheduler.state.config.weights.staffingBalance, 'medium');
  assert.equal(scheduler.state.config.weights.courseDiversity, 'medium');
  assert.equal(scheduler.state.config.weights.coreCoverage, 'high');

  // Staff Preference Focus
  scheduler.setOptimizationPreset('staff_preferences');
  assert.equal(scheduler.state.config.weights.backToBack, 'strict');
  assert.equal(scheduler.state.config.weights.staffingBalance, 'low');

  // Even Staffing
  scheduler.setOptimizationPreset('even_staffing');
  assert.equal(scheduler.state.config.weights.staffingBalance, 'high');
  assert.equal(scheduler.state.config.weights.backToBack, 'low');

  // Subject Coverage Focus
  scheduler.setOptimizationPreset('subject_coverage');
  assert.equal(scheduler.state.config.weights.coreCoverage, 'strict');
  assert.equal(scheduler.state.config.weights.courseDiversity, 'high');

  // Unknown preset returns false without modifying weights
  const prevPreset = scheduler.state.config.weights.preset;
  const prevB2B = scheduler.state.config.weights.backToBack;
  const result = scheduler.setOptimizationPreset('nonexistent');
  assert.equal(result, false);
  assert.equal(scheduler.state.config.weights.preset, prevPreset);
  assert.equal(scheduler.state.config.weights.backToBack, prevB2B);
});

test('setOptimizationWeights detects custom preset when combination does not match any named preset', () => {
  const scheduler = createScheduler();

  // Apply a mix that does not match any preset
  scheduler.setOptimizationWeights({ backToBack: 'strict', staffingBalance: 'high', courseDiversity: 'ignore', coreCoverage: 'low' });
  assert.equal(scheduler.state.config.weights.preset, 'custom');

  // Apply the exact balanced combination and verify it is detected
  scheduler.setOptimizationWeights({ backToBack: 'high', staffingBalance: 'medium', courseDiversity: 'medium', coreCoverage: 'high' });
  assert.equal(scheduler.state.config.weights.preset, 'balanced');
});

test('getComputedWeights returns correct numeric values for the balanced preset', () => {
  const scheduler = createScheduler();
  scheduler.setOptimizationPreset('balanced');
  const cw = scheduler.getComputedWeights();

  // Balanced: backToBack=high → yesBonus 100, noPenalty 150; staffingBalance=medium → multiplier 25;
  // courseDiversity=medium → bonus 80; coreCoverage=high → nonMRR 120, mrr 40
  assert.equal(cw.b2bYesBonus, 100);
  assert.equal(cw.b2bNoPenalty, 150);
  assert.equal(cw.balanceMultiplier, 25);
  assert.equal(cw.diversityBonus, 80);
  assert.equal(cw.coverageNonMRRBonus, 120);
  assert.equal(cw.coverageMRRBonus, 40);
});

test('getComputedWeights reflects strict b2b preset values for staff_preferences preset', () => {
  const scheduler = createScheduler();
  scheduler.setOptimizationPreset('staff_preferences');
  const cw = scheduler.getComputedWeights();

  // staff_preferences: backToBack=strict → yesBonus 250, noPenalty 350
  assert.equal(cw.b2bYesBonus, 250);
  assert.equal(cw.b2bNoPenalty, 350);
});

test('exportSessionJSON and importSessionJSON preserve custom optimization weights', () => {
  const scheduler = createScheduler();

  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30'] });
  scheduler.setOptimizationWeights({ backToBack: 'strict', staffingBalance: 'high', courseDiversity: 'ignore', coreCoverage: 'strict' });

  const json = scheduler.exportSessionJSON();
  const parsed = JSON.parse(json);

  // Exported JSON should contain the weights
  assert.ok(parsed.config.weights, 'exported config should have weights');
  assert.equal(parsed.config.weights.backToBack, 'strict');
  assert.equal(parsed.config.weights.coreCoverage, 'strict');

  // Importing into a fresh scheduler should restore the same weights
  const scheduler2 = createScheduler();
  scheduler2.importSessionJSON(json);
  assert.equal(scheduler2.state.config.weights.backToBack, 'strict');
  assert.equal(scheduler2.state.config.weights.staffingBalance, 'high');
  assert.equal(scheduler2.state.config.weights.courseDiversity, 'ignore');
  assert.equal(scheduler2.state.config.weights.coreCoverage, 'strict');
});

test('index.html contains optimization priority UI elements and JS functions', () => {
  const indexHtmlPath = path.join(__dirname, '..', 'index.html');
  const uiJsPath = path.join(__dirname, '..', 'ui.js');
  const source = fs.readFileSync(indexHtmlPath, 'utf8');
  const uiSource = fs.readFileSync(uiJsPath, 'utf8');

  assert.match(source, /id="optimization-priorities"/, 'missing optimization-priorities card');
  assert.match(uiSource, /applyOptimizationPreset\(/, 'missing applyOptimizationPreset function');
  assert.match(uiSource, /setOptWeight\(/, 'missing setOptWeight function');
  assert.match(uiSource, /refreshOptimizationUI\(/, 'missing refreshOptimizationUI function');
  assert.match(source, /id="opt-preset-balanced"/, 'missing Balanced preset button');
  assert.match(source, /id="preview-priorities-summary"/, 'missing preview stage priorities summary');
});


test('undo then redo restores a removed assignment, and a new action clears redo', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30', '10:30'] });
  scheduler.state.instructors = [{
    id: 'inst-r', name: 'Redo, Riley', course: 'MA 16100', sections: 1,
    unavail: [], isMRR: false, required: 1, pref: 'No preference',
    assignments: ['Mon 09:30'], assigned: 1
  }];
  scheduler.state.schedule = {
    Mon: {
      '09:30': [{ instructorId: 'inst-r', name: 'Redo, Riley', course: 'MA 16100', isMRR: false }],
      '10:30': []
    }
  };
  scheduler.saveHistory();

  assert.equal(scheduler.removeStaffFromSlot('inst-r', 'Mon 09:30'), true);
  assert.deepEqual([...scheduler.state.instructors[0].assignments], []);

  scheduler.undo();
  assert.deepEqual([...scheduler.state.instructors[0].assignments], ['Mon 09:30']);

  scheduler.redo();
  assert.deepEqual([...scheduler.state.instructors[0].assignments], []);

  // A fresh action after undo empties the redo stack.
  scheduler.undo();
  assert.equal(scheduler.assignStaffToSlot('inst-r', 'Mon 10:30'), true);
  assert.equal(scheduler.state.redoStack.length, 0);
  scheduler.redo(); // no-op
  assert.deepEqual([...scheduler.state.instructors[0].assignments].sort(), ['Mon 09:30', 'Mon 10:30']);
});

test('getPlacementOptions reports assigned/available/unavailable; assignStaffToSlot enforces override rules', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon', 'Tue'], [], {
    Mon: ['09:30', '10:30'],
    Tue: ['09:30']
  });
  scheduler.state.instructors = [{
    id: 'inst-a', name: 'Place, Pat', course: 'MA 16100', sections: 2,
    unavail: ['Mon 10:30'], isMRR: false, required: 2, pref: 'No preference',
    assignments: ['Mon 09:30'], assigned: 1
  }];
  scheduler.state.schedule = {
    Mon: {
      '09:30': [{ instructorId: 'inst-a', name: 'Place, Pat', course: 'MA 16100', isMRR: false }],
      '10:30': []
    },
    Tue: { '09:30': [] }
  };

  const options = scheduler.getPlacementOptions('inst-a');
  assert.equal(options.instructor.remaining, 1);
  const statusBySlot = Object.fromEntries(options.slots.map(s => [s.slotId, s.status]));
  assert.deepEqual(statusBySlot, {
    'Mon 09:30': 'assigned',
    'Mon 10:30': 'unavailable',
    'Tue 09:30': 'available'
  });
  assert.equal(scheduler.getPlacementOptions('no-such-person'), null);

  // Unavailable without an explicit override is rejected and changes nothing.
  assert.equal(scheduler.assignStaffToSlot('inst-a', 'Mon 10:30'), false);
  assert.deepEqual([...scheduler.state.instructors[0].assignments], ['Mon 09:30']);

  // With override it assigns and keeps both stores + the cached count in sync.
  assert.equal(scheduler.assignStaffToSlot('inst-a', 'Mon 10:30', { allowUnavailable: true }), true);
  assert.deepEqual([...scheduler.state.instructors[0].assignments].sort(), ['Mon 09:30', 'Mon 10:30']);
  assert.equal(scheduler.state.instructors[0].assigned, 2);
  assert.equal(scheduler.state.schedule.Mon['10:30'][0].instructorId, 'inst-a');

  // Duplicates and unknown slots are rejected.
  assert.equal(scheduler.assignStaffToSlot('inst-a', 'Mon 10:30', { allowUnavailable: true }), false);
  assert.equal(scheduler.assignStaffToSlot('inst-a', 'Wed 09:30'), false);
});

test('feasibility report flags slots a required course cannot cover', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30'] });
  scheduler.state.instructors = [{
    id: 'inst-a', name: 'Only, Teacher', course: 'MA 16100', sections: 1,
    unavail: ['Mon 09:30'], isMRR: false, required: 1, pref: 'No preference',
    assignments: [], assigned: 0
  }];
  scheduler.setRequiredCourses(['MA 16100']);

  const report = scheduler.getFeasibilityReport();
  assert.equal(report.feasible, false);
  const uncoverable = report.issues.find(issue => issue.type === 'uncoverable-slots');
  assert.ok(uncoverable, 'expected an uncoverable-slots issue');
  assert.equal(uncoverable.course, 'MA 16100');
  assert.deepEqual([...uncoverable.slots], ['Mon 09:30']);
});

test('importSessionJSON rejects malformed sessions without touching current state', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30'] });
  scheduler.state.instructors = [{
    id: 'inst-a', name: 'Keep, Me', course: 'MA 16100', sections: 1,
    unavail: [], isMRR: false, required: 1, pref: 'Yes', assignments: [], assigned: 0
  }];
  const before = JSON.stringify(scheduler.state.instructors);

  assert.equal(scheduler.importSessionJSON('not json at all'), false);
  assert.equal(scheduler.importSessionJSON({
    version: '9.9',
    instructors: [{ course: 'MA 16100' }],
    schedule: { Mon: { '09:30': 'nope' } }
  }), false);
  assert.match(scheduler.lastImportError, /Unsupported session version/);
  assert.equal(JSON.stringify(scheduler.state.instructors), before);
});

test('exportSessionJSON can redact private fields for autosave', () => {
  const scheduler = createScheduler();
  scheduler.state.instructors = [{
    id: 'inst-a', name: 'Private, Pat', course: 'MRR', sections: 2,
    unavail: [], isMRR: true, required: 2, pref: 'Yes', assignments: [],
    email: 'pat@example.edu', notes: 'survey note', puid: '001234567'
  }];

  const redacted = JSON.parse(scheduler.exportSessionJSON({ redactPrivate: true, autosave: true }));
  assert.equal(redacted.autosave, true);
  assert.equal(redacted.instructors[0].email, undefined);
  assert.equal(redacted.instructors[0].notes, undefined);
  assert.equal(redacted.instructors[0].puid, undefined);
  assert.equal(redacted.instructors[0].name, 'Private, Pat');

  const full = JSON.parse(scheduler.exportSessionJSON());
  assert.equal(full.instructors[0].email, 'pat@example.edu');
  assert.equal(full.autosave, false);
});

test('processSingleFile reports skipped rows and invalid tokens instead of failing silently', async () => {
  const scheduler = createScheduler();
  await scheduler.processSingleFile([
    {
      Instructor: 'Good, Gail', Course: 'MA 16100', Sections: '1',
      'Back-to-Back Preference': 'Yes', 'Total Unavailability': 'Mon 09:30'
    },
    { Course: 'MA 16100', Sections: '1' },
    {
      Instructor: 'Bad, Tokens', Course: 'MRR', Sections: 'x',
      'Total Unavailability': 'Mon 09:30, Someday'
    }
  ]);

  assert.deepEqual([...scheduler.state.instructors.map(i => i.name)], ['Good, Gail', 'Bad, Tokens']);
  const issues = scheduler.state.importReport.singleFileIssues;
  assert.ok(issues.some(message => message.includes('missing instructor name')));
  assert.ok(issues.some(message => message.includes('Someday')));
  assert.ok(issues.some(message => message.includes('invalid Sections')));
  const bad = scheduler.state.instructors.find(i => i.name === 'Bad, Tokens');
  assert.equal(bad.required, 0);
  assert.deepEqual([...bad.unavail], ['Mon 09:30']);
});

test('relocateImprovements moves an assignment next to a back-to-back partner', async () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30', '10:30', '11:30'] });
  scheduler.setRequiredCourses([]);
  scheduler.state.instructors = [{
    id: 'inst-a', name: 'Pair, Pat', course: 'MA 16100', sections: 2,
    unavail: [], isMRR: false, required: 2, pref: 'Yes',
    assignments: ['Mon 09:30', 'Mon 11:30'], assigned: 2
  }];
  const entry = { instructorId: 'inst-a', name: 'Pair, Pat', course: 'MA 16100', isMRR: false };
  scheduler.state.schedule = {
    Mon: { '09:30': [{ ...entry }], '10:30': [], '11:30': [{ ...entry }] }
  };

  await scheduler.relocateImprovements();

  // One endpoint moves into the middle slot, leaving a back-to-back pair.
  const slots = ['09:30', '10:30', '11:30'];
  const assigned = [...scheduler.state.instructors[0].assignments].sort();
  assert.equal(assigned.length, 2);
  assert.ok(assigned.includes('Mon 10:30'), `expected the middle slot to be assigned, got ${assigned}`);
  const [first, second] = assigned.map(s => slots.indexOf(s.split(' ')[1]));
  assert.equal(Math.abs(second - first), 1, 'assignments should now be back-to-back');
  assert.equal(scheduler.state.schedule.Mon['10:30'].length, 1);
  assert.equal(
    scheduler.state.schedule.Mon['09:30'].length + scheduler.state.schedule.Mon['11:30'].length, 1);
});

function threePersonRotationFixture(scheduler) {
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30', '10:30', '11:30'] });
  scheduler.setRequiredCourses(['MA 16100']);
  const mk = (id, name, slot, unavail = []) => ({
    id, name, course: 'MA 16100', sections: 1, unavail, isMRR: false,
    required: 1, pref: 'No preference', assignments: [slot], assigned: 1
  });
  scheduler.state.instructors = [
    mk('a', 'Aaa, Ann', 'Mon 09:30'),
    mk('b', 'Bbb, Bob', 'Mon 10:30'),
    mk('c', 'Ccc, Cat', 'Mon 11:30')
  ];
  const entry = id => scheduler.state.instructors.find(i => i.id === id);
  scheduler.state.schedule = {
    Mon: {
      '09:30': [{ instructorId: 'a', name: entry('a').name, course: 'MA 16100', isMRR: false }],
      '10:30': [{ instructorId: 'b', name: entry('b').name, course: 'MA 16100', isMRR: false }],
      '11:30': [{ instructorId: 'c', name: entry('c').name, course: 'MA 16100', isMRR: false }]
    }
  };
  scheduler.saveHistory(); // mirrors the initial snapshot runScheduler saves
  return scheduler.state.instructors;
}

test('buildRotationPlan builds a 3-way cycle and applyAssignmentPlan lands it atomically with a log entry', () => {
  const scheduler = createScheduler();
  threePersonRotationFixture(scheduler);

  const plan = scheduler.buildRotationPlan({
    requestId: 'req-cycle',
    title: 'Cycle trade',
    entries: [
      { instructorId: 'a', slotId: 'Mon 09:30' },
      { instructorId: 'b', slotId: 'Mon 10:30' },
      { instructorId: 'c', slotId: 'Mon 11:30' }
    ]
  });
  assert.ok(plan, scheduler.lastPlanError || 'expected a plan');
  assert.deepEqual(
    Object.fromEntries(Object.entries(plan.assignmentsByInstructor).map(([k, v]) => [k, [...v]])),
    { a: ['Mon 10:30'], b: ['Mon 11:30'], c: ['Mon 09:30'] });
  assert.equal(plan.metrics.coverageGapsBefore, 0);
  assert.equal(plan.metrics.coverageGapsAfter, 0);
  assert.equal(plan.metrics.conflicts.length, 0);
  assert.equal(plan.warnings.filter(w => w.type === 'course-mismatch').length, 0,
    'same-course cycle should not warn');

  assert.equal(scheduler.applyAssignmentPlan(plan), true);
  assert.deepEqual(scheduler.state.instructors.map(i => [...i.assignments]), [
    ['Mon 10:30'], ['Mon 11:30'], ['Mon 09:30']
  ]);
  assert.equal(scheduler.state.schedule.Mon['09:30'][0].instructorId, 'c');
  assert.equal(scheduler.state.changeLog.length, 1);
  assert.equal(scheduler.state.changeLog[0].requestId, 'req-cycle');
  assert.equal(scheduler.state.changeLog[0].kind, 'cycle');

  scheduler.undo();
  assert.deepEqual(scheduler.state.instructors.map(i => [...i.assignments]), [
    ['Mon 09:30'], ['Mon 10:30'], ['Mon 11:30']
  ]);
});

test('buildRotationPlan validates rows; applyAssignmentPlan rejects unavailable targets atomically', () => {
  const scheduler = createScheduler();
  const [a] = threePersonRotationFixture(scheduler);
  a.unavail = ['Mon 10:30'];

  assert.equal(scheduler.buildRotationPlan({ entries: [{ instructorId: 'a', slotId: 'Mon 09:30' }] }), null);
  assert.match(scheduler.lastPlanError, /at least two/);
  assert.equal(scheduler.buildRotationPlan({
    entries: [
      { instructorId: 'a', slotId: 'Mon 09:30' },
      { instructorId: 'a', slotId: 'Mon 10:30' }
    ]
  }), null);
  assert.match(scheduler.lastPlanError, /appears twice/);
  assert.equal(scheduler.buildRotationPlan({
    entries: [
      { instructorId: 'a', slotId: 'Mon 11:30' },
      { instructorId: 'b', slotId: 'Mon 10:30' }
    ]
  }), null);
  assert.match(scheduler.lastPlanError, /not currently assigned/);

  const plan = scheduler.buildRotationPlan({
    entries: [
      { instructorId: 'a', slotId: 'Mon 09:30' },
      { instructorId: 'b', slotId: 'Mon 10:30' }
    ]
  });
  assert.ok(plan);
  assert.equal(plan.metrics.conflicts.length, 1);
  const assignmentsBefore = JSON.stringify(scheduler.state.instructors.map(i => i.assignments));
  const historyBefore = scheduler.state.history.length;
  assert.equal(scheduler.applyAssignmentPlan(plan), false);
  assert.match(scheduler.lastPlanError, /unavailable/);
  assert.equal(JSON.stringify(scheduler.state.instructors.map(i => i.assignments)), assignmentsBefore);
  assert.equal(scheduler.state.history.length, historyBefore);

  assert.equal(scheduler.applyAssignmentPlan(plan, { allowUnavailable: true }), true);
  assert.deepEqual([...a.assignments], ['Mon 10:30']);
});

test('generateGroupReshuffle rearranges a group within its slot pool respecting blocks', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30', '10:30', '11:30'] });
  scheduler.setRequiredCourses([]);
  const mk = (id, name, slot, unavail) => ({
    id, name, course: 'MA 16100', sections: 1, unavail, isMRR: false,
    required: 1, pref: 'No preference', assignments: [slot], assigned: 1
  });
  scheduler.state.instructors = [
    mk('a', 'Aaa, Ann', 'Mon 09:30', ['Mon 10:30']),
    mk('b', 'Bbb, Bob', 'Mon 10:30', ['Mon 11:30']),
    mk('c', 'Ccc, Cat', 'Mon 11:30', ['Mon 09:30'])
  ];
  const entry = (id, name) => ({ instructorId: id, name, course: 'MA 16100', isMRR: false });
  scheduler.state.schedule = {
    Mon: {
      '09:30': [entry('a', 'Aaa, Ann')],
      '10:30': [entry('b', 'Bbb, Bob')],
      '11:30': [entry('c', 'Ccc, Cat')]
    }
  };

  const result = scheduler.generateGroupReshuffle({ instructorIds: ['a', 'b', 'c'] });
  assert.ok(result.candidates.length >= 1, scheduler.lastPlanError || 'expected candidates');
  const best = result.candidates[0];
  assert.deepEqual(
    Object.fromEntries(Object.entries(best.assignmentsByInstructor).map(([k, v]) => [k, [...v]])),
    { a: ['Mon 11:30'], b: ['Mon 09:30'], c: ['Mon 10:30'] });
  assert.equal(scheduler.applyAssignmentPlan(best), true);
  assert.deepEqual(
    Object.fromEntries(scheduler.state.instructors.map(i => [i.id, [...i.assignments]])),
    { a: ['Mon 11:30'], b: ['Mon 09:30'], c: ['Mon 10:30'] });
});

test('generateGroupReshuffle can use empty slots to meet higher target counts', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30', '10:30', '11:30', '12:30'] });
  scheduler.setRequiredCourses([]);
  scheduler.state.instructors = [
    {
      id: 'a', name: 'Aaa, Ann', course: 'MA 16100', sections: 1, unavail: ['Mon 11:30'],
      isMRR: false, required: 2, pref: 'No preference', assignments: ['Mon 09:30'], assigned: 1
    },
    {
      id: 'b', name: 'Bbb, Bob', course: 'MRR', sections: 1, unavail: [],
      isMRR: true, required: 1, pref: 'No preference', assignments: ['Mon 10:30'], assigned: 1
    }
  ];
  scheduler.state.schedule = {
    Mon: {
      '09:30': [{ instructorId: 'a', name: 'Aaa, Ann', course: 'MA 16100', isMRR: false }],
      '10:30': [{ instructorId: 'b', name: 'Bbb, Bob', course: 'MRR', isMRR: true }],
      '11:30': [], '12:30': []
    }
  };

  const result = scheduler.generateGroupReshuffle({
    instructorIds: ['a', 'b'], includeEmpty: true, targetCounts: { a: 2, b: 1 }
  });
  assert.ok(result.candidates.length >= 1, scheduler.lastPlanError || 'expected candidates');
  const plan = result.candidates[0];
  assert.equal(plan.assignmentsByInstructor.a.length, 2);
  assert.equal(plan.assignmentsByInstructor.b.length, 1);
  assert.equal(plan.assignmentsByInstructor.a.includes('Mon 11:30'), false);
  const allSlots = [...plan.assignmentsByInstructor.a, ...plan.assignmentsByInstructor.b];
  assert.equal(new Set(allSlots).size, 3);
});

test('getFillCandidates ranks available staff ahead of unavailable and excludes occupants', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30', '10:30'] });
  scheduler.setRequiredCourses([]);
  scheduler.state.instructors = [
    {
      id: 'a', name: 'Avail, Ann', course: 'MA 16100', sections: 1, unavail: [],
      isMRR: false, required: 2, pref: 'No preference', assignments: ['Mon 10:30'], assigned: 1
    },
    {
      id: 'b', name: 'Blocked, Bob', course: 'MRR', sections: 2, unavail: ['Mon 09:30'],
      isMRR: true, required: 2, pref: 'No preference', assignments: [], assigned: 0
    },
    {
      id: 'c', name: 'Current, Cat', course: 'MA 16200', sections: 1, unavail: [],
      isMRR: false, required: 1, pref: 'No preference', assignments: ['Mon 09:30'], assigned: 1
    }
  ];
  scheduler.state.schedule = {
    Mon: {
      '09:30': [{ instructorId: 'c', name: 'Current, Cat', course: 'MA 16200', isMRR: false }],
      '10:30': [{ instructorId: 'a', name: 'Avail, Ann', course: 'MA 16100', isMRR: false }]
    }
  };

  const fill = scheduler.getFillCandidates('Mon 09:30');
  assert.equal(fill.occupantCount, 1);
  assert.deepEqual(fill.candidates.map(c => c.instructorId), ['a', 'b']);
  assert.equal(fill.candidates[0].unavailable, false);
  assert.equal(fill.candidates[1].unavailable, true);
  assert.equal(Number.isFinite(fill.candidates[0].score), true);
  assert.equal(scheduler.getFillCandidates('Fri 09:30'), null);
});

test('diffSchedules pairs moved assignments and setBaselineSchedule snapshots state', () => {
  const scheduler = createScheduler();
  const entry = (instructorId, name) => ({ instructorId, name, course: 'MA 16100', isMRR: false });
  const baseline = {
    Mon: {
      '09:30': [entry('a', 'Aaa, Ann')],
      '10:30': [entry('b', 'Bbb, Bob')]
    }
  };
  const current = {
    Mon: {
      '09:30': [],
      '10:30': [entry('a', 'Aaa, Ann')],
      '11:30': [entry('c', 'Ccc, Cat')]
    }
  };
  const diff = scheduler.diffSchedules(baseline, current);
  assert.deepEqual([...diff.moved.map(m => `${m.name}|${m.fromSlotId}|${m.toSlotId}`)], [
    'Aaa, Ann|Mon 09:30|Mon 10:30'
  ]);
  assert.deepEqual([...diff.added.map(x => x.name)], ['Ccc, Cat']);
  assert.deepEqual([...diff.removed.map(x => x.name)], ['Bbb, Bob']);

  scheduler.state.schedule = JSON.parse(JSON.stringify(baseline));
  const at = scheduler.setBaselineSchedule();
  assert.ok(at);
  assert.equal(JSON.stringify(scheduler.state.baselineSchedule), JSON.stringify(baseline));
});

test('sessions round-trip change requests, change log, and baseline; legacy sessions default them', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30', '10:30'] });
  scheduler.state.instructors = [
    {
      id: 'a', name: 'Aaa, Ann', course: 'MA 16100', sections: 1, unavail: [],
      isMRR: false, required: 1, pref: 'Yes', assignments: ['Mon 09:30'], assigned: 1
    },
    {
      id: 'b', name: 'Bbb, Bob', course: 'MRR', sections: 1, unavail: [],
      isMRR: true, required: 1, pref: 'No preference', assignments: ['Mon 10:30'], assigned: 1
    }
  ];
  scheduler.state.schedule = {
    Mon: {
      '09:30': [{ instructorId: 'a', name: 'Aaa, Ann', course: 'MA 16100', isMRR: false }],
      '10:30': [{ instructorId: 'b', name: 'Bbb, Bob', course: 'MRR', isMRR: true }]
    }
  };
  const req = scheduler.createChangeRequest({
    title: 'Ann swaps with Bob', type: 'direct', status: 'applied',
    participants: ['a', 'b'],
    entries: [
      { instructorId: 'a', slotId: 'Mon 09:30' },
      { instructorId: 'b', slotId: 'Mon 10:30' }
    ],
    notes: 'agreed by email'
  });
  scheduler.appendChangeLog({
    requestId: req.id, title: req.title, kind: 'direct',
    changes: [{ instructorId: 'a', name: 'Aaa, Ann', fromSlotId: 'Mon 09:30', toSlotId: 'Mon 10:30' }]
  });
  scheduler.setBaselineSchedule();

  const json = scheduler.exportSessionJSON();
  const restored = createScheduler();
  assert.equal(restored.importSessionJSON(json), true);
  assert.equal(restored.state.changeRequests.length, 1);
  assert.equal(restored.state.changeRequests[0].id, req.id);
  assert.equal(restored.state.changeRequests[0].title, 'Ann swaps with Bob');
  assert.equal(restored.state.changeRequests[0].notes, 'agreed by email');
  assert.equal(restored.state.changeLog.length, 1);
  assert.equal(restored.state.baselineSchedule.Mon['09:30'][0].instructorId, 'a');

  const legacy = createScheduler();
  assert.equal(legacy.importSessionJSON({
    instructors: [{
      name: 'Legacy, Lee', course: 'MA 16100', required: 1, assigned: 1,
      assignments: ['Mon 09:30'], unavail: [], isMRR: false
    }],
    schedule: { Mon: { '09:30': [{ name: 'Legacy, Lee', course: 'MA 16100', isMRR: false }] } }
  }), true);
  assert.deepEqual([...legacy.state.changeRequests], []);
  assert.ok(legacy.state.baselineSchedule, 'legacy import should baseline the loaded schedule');
});

test('direct trade swaps only the listed slots and preserves other assignments; cross-course trades warn', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon', 'Tue'], [], {
    Mon: ['09:30', '10:30', '11:30'],
    Tue: ['09:30']
  });
  scheduler.setRequiredCourses([]);
  scheduler.state.instructors = [
    {
      id: 'a', name: 'Aaa, Ann', course: 'MA 16100', sections: 2, unavail: [],
      isMRR: false, required: 2, pref: 'No preference',
      assignments: ['Mon 09:30', 'Mon 11:30'], assigned: 2
    },
    {
      id: 'b', name: 'Bbb, Bob', course: 'MA 16200', sections: 2, unavail: [],
      isMRR: false, required: 2, pref: 'No preference',
      assignments: ['Mon 10:30', 'Tue 09:30'], assigned: 2
    }
  ];
  const entry = (id, name, course) => ({ instructorId: id, name, course, isMRR: false });
  scheduler.state.schedule = {
    Mon: {
      '09:30': [entry('a', 'Aaa, Ann', 'MA 16100')],
      '10:30': [entry('b', 'Bbb, Bob', 'MA 16200')],
      '11:30': [entry('a', 'Aaa, Ann', 'MA 16100')]
    },
    Tue: { '09:30': [entry('b', 'Bbb, Bob', 'MA 16200')] }
  };
  scheduler.saveHistory();

  const plan = scheduler.buildRotationPlan({
    entries: [
      { instructorId: 'a', slotId: 'Mon 09:30' },
      { instructorId: 'b', slotId: 'Mon 10:30' }
    ]
  });
  assert.ok(plan, scheduler.lastPlanError || 'expected a plan');
  // Only the traded slots change; Mon 11:30 (Ann) and Tue 09:30 (Bob) survive.
  assert.deepEqual(
    Object.fromEntries(Object.entries(plan.assignmentsByInstructor).map(([k, v]) => [k, [...v].sort()])),
    { a: ['Mon 10:30', 'Mon 11:30'], b: ['Mon 09:30', 'Tue 09:30'] });
  assert.deepEqual([...plan.metrics.hours.map(h => [h.before, h.after])], [[2, 2], [2, 2]]);
  // Different courses (MA 16100 vs MA 16200) must surface a warning, once.
  const courseWarnings = plan.warnings.filter(w => w.type === 'course-mismatch');
  assert.equal(courseWarnings.length, 1);
  assert.match(courseWarnings[0].message, /not assigned to the same course/);

  assert.equal(scheduler.applyAssignmentPlan(plan), true);
  const byId = Object.fromEntries(scheduler.state.instructors.map(i => [i.id, [...i.assignments].sort()]));
  assert.deepEqual(byId, { a: ['Mon 10:30', 'Mon 11:30'], b: ['Mon 09:30', 'Tue 09:30'] });
  assert.equal(scheduler.state.schedule.Mon['11:30'].length, 1);
  assert.equal(scheduler.state.schedule.Tue['09:30'].length, 1);
});

test('trades involving MRR staff get an informational dynamic-course note instead of a mismatch warning', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon', 'Tue', 'Wed'], [], {
    Mon: ['09:30', '10:30', '11:30'],
    Tue: ['09:30'],
    Wed: ['09:30']
  });
  scheduler.setRequiredCourses([]);
  scheduler.state.instructors = [
    {
      id: 'a', name: 'Aaa, Ann', course: 'MA 16100', sections: 2, unavail: [],
      isMRR: false, required: 2, pref: 'No preference',
      assignments: ['Mon 09:30', 'Mon 11:30'], assigned: 2
    },
    {
      id: 'b', name: 'Bbb, Bob', course: 'MRR', sections: 2, unavail: [],
      isMRR: true, required: 2, pref: 'No preference',
      assignments: ['Mon 10:30', 'Tue 09:30'], assigned: 2
    },
    {
      id: 'c', name: 'Ccc, Cat', course: 'MRR', sections: 1, unavail: [],
      isMRR: true, required: 1, pref: 'No preference',
      assignments: ['Wed 09:30'], assigned: 1
    }
  ];
  const entry = (id, name, course, isMRR) => ({ instructorId: id, name, course, isMRR });
  scheduler.state.schedule = {
    Mon: {
      '09:30': [entry('a', 'Aaa, Ann', 'MA 16100', false)],
      '10:30': [entry('b', 'Bbb, Bob', 'MRR', true)],
      '11:30': [entry('a', 'Aaa, Ann', 'MA 16100', false)]
    },
    Tue: { '09:30': [entry('b', 'Bbb, Bob', 'MRR', true)] },
    Wed: { '09:30': [entry('c', 'Ccc, Cat', 'MRR', true)] }
  };
  scheduler.saveHistory();

  const plan = scheduler.buildRotationPlan({
    entries: [
      { instructorId: 'a', slotId: 'Mon 09:30' },
      { instructorId: 'b', slotId: 'Mon 10:30' }
    ]
  });
  assert.ok(plan, scheduler.lastPlanError || 'expected a plan');
  assert.equal(plan.warnings.filter(w => w.type === 'course-mismatch').length, 0);
  const mrrNotes = plan.warnings.filter(w => w.type === 'course-mismatch-mrr');
  assert.equal(mrrNotes.length, 1);
  assert.equal(mrrNotes[0].severity, 'info');
  assert.match(mrrNotes[0].message, /Bbb, Bob is MRR staff/);
  assert.match(mrrNotes[0].message, /assigned dynamically per slot/);

  // MRR ↔ MRR trades raise neither a warning nor a note.
  const mrrPairPlan = scheduler.buildRotationPlan({
    entries: [
      { instructorId: 'b', slotId: 'Mon 10:30' },
      { instructorId: 'c', slotId: 'Wed 09:30' }
    ]
  });
  assert.ok(mrrPairPlan, scheduler.lastPlanError || 'expected a plan');
  assert.equal(mrrPairPlan.warnings.filter(w => w.type.startsWith('course-mismatch')).length, 0);

  assert.equal(scheduler.applyAssignmentPlan(plan), true);
  assert.deepEqual([...scheduler.state.instructors[0].assignments].sort(), ['Mon 10:30', 'Mon 11:30']);
  assert.deepEqual([...scheduler.state.instructors[1].assignments].sort(), ['Mon 09:30', 'Tue 09:30']);
});

test('a blank course covers nothing: missing-core and feasibility treat it as unqualified everywhere', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30'] });
  scheduler.state.config.coreCourses = ['MA 16100', 'MA 16200'];
  const missing = scheduler.getMissingCoreForEntries([{ name: 'Blank, B', course: '', isMRR: false }]);
  assert.deepEqual([...missing], ['MA 16100', 'MA 16200']);

  scheduler.state.instructors = [{
    id: 'x', name: 'Blank, B', course: '', sections: 0, unavail: [], isMRR: false,
    required: 0, pref: 'No preference', assignments: [], assigned: 0
  }];
  const report = scheduler.getFeasibilityReport();
  assert.equal(report.issues.filter(i => i.type === 'unserviceable-core-course').length, 2);
});

test('legacy duplicate-name entries are disambiguated by course/held slot and survive re-save', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30'] });
  const ok = scheduler.importSessionJSON({
    instructors: [
      { name: 'Lee, Alex', course: 'MA 16100', required: 1, assigned: 1, assignments: ['Mon 09:30'], unavail: [], isMRR: false },
      { name: 'Lee, Alex', course: 'MA 16200', required: 1, assigned: 1, assignments: ['Mon 09:30'], unavail: [], isMRR: false }
    ],
    schedule: {
      Mon: {
        '09:30': [
          { name: 'Lee, Alex', course: 'MA 16100', isMRR: false },
          { name: 'Lee, Alex', course: 'MA 16200', isMRR: false }
        ]
      }
    }
  });
  assert.equal(ok, true);
  const [lee1, lee2] = scheduler.state.instructors;
  assert.deepEqual([...scheduler.state.schedule.Mon['09:30'].map(e => e.instructorId)], [lee1.id, lee2.id]);

  const resaved = JSON.parse(scheduler.exportSessionJSON());
  assert.deepEqual([...resaved.schedule.Mon['09:30'].map(e => e.instructorId)], [lee1.id, lee2.id],
    're-saved sessions keep the disambiguated IDs');

  // Removing one Lee from the shared slot leaves the other Lee intact.
  assert.equal(scheduler.removeStaffFromSlot(lee1.id, 'Mon 09:30'), true);
  assert.deepEqual([...scheduler.state.schedule.Mon['09:30'].map(e => e.instructorId)], [lee2.id]);
  assert.deepEqual([...lee2.assignments], ['Mon 09:30']);
  assert.deepEqual([...lee1.assignments], []);
});

test('legacy findBestMatch no longer matches on last name alone when first names disagree', () => {
  const scheduler = createScheduler();
  const people = [{
    fullName: 'Lee, Alex', lastName: 'lee', firstName: 'alex',
    parts: new Set(['lee', 'alex'])
  }];
  assert.equal(scheduler.findBestMatch('Lee, Jordan', people), null);
  assert.equal(scheduler.findBestMatch('Lee, Alex', people), people[0]);
});

test('undoing an applied plan reverts the linked request status and change log', () => {
  const scheduler = createScheduler();
  threePersonRotationFixture(scheduler);
  const req = scheduler.createChangeRequest({
    type: 'direct', status: 'reviewing', participants: ['a', 'b'],
    entries: [
      { instructorId: 'a', slotId: 'Mon 09:30' },
      { instructorId: 'b', slotId: 'Mon 10:30' }
    ]
  });
  const plan = scheduler.buildRotationPlan({
    requestId: req.id,
    entries: [
      { instructorId: 'a', slotId: 'Mon 09:30' },
      { instructorId: 'b', slotId: 'Mon 10:30' }
    ]
  });
  assert.ok(plan, scheduler.lastPlanError || 'expected a plan');
  assert.equal(scheduler.applyAssignmentPlan(plan), true);
  assert.equal(scheduler.state.changeRequests[0].status, 'applied');
  assert.equal(scheduler.state.changeLog.length, 1);

  scheduler.undo();
  assert.equal(scheduler.state.changeRequests[0].status, 'reviewing');
  assert.equal(scheduler.state.changeLog.length, 0);

  scheduler.redo();
  assert.equal(scheduler.state.changeRequests[0].status, 'applied');
  assert.equal(scheduler.state.changeLog.length, 1);
});

test('processSingleFile rejects out-of-range times in unavailability tokens', async () => {
  const scheduler = createScheduler();
  await scheduler.processSingleFile([{
    Instructor: 'Clock, Casey', Course: 'MA 16100', Sections: '1',
    'Total Unavailability': 'Mon 09:30, Tue 99:99, Wed 10:60'
  }]);
  const casey = scheduler.state.instructors.find(i => i.name === 'Clock, Casey');
  assert.deepEqual([...casey.unavail], ['Mon 09:30']);
  assert.ok(scheduler.state.importReport.singleFileIssues
    .some(m => m.includes('Tue 99:99') && m.includes('Wed 10:60')));
});

test('undo steps back exactly one action at a time across consecutive moves', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30', '10:30', '11:30'] });
  scheduler.state.instructors = [{
    id: 'inst-a', name: 'Step, Sally', course: 'MA 16100', sections: 1,
    unavail: [], isMRR: false, required: 1, pref: 'No preference',
    assignments: ['Mon 09:30'], assigned: 1
  }];
  scheduler.state.schedule = {
    Mon: {
      '09:30': [{ instructorId: 'inst-a', name: 'Step, Sally', course: 'MA 16100', isMRR: false }],
      '10:30': [], '11:30': []
    }
  };
  scheduler.saveHistory(); // mirrors the post-generation baseline

  scheduler.moveStaff('inst-a', 'Mon 09:30', 'Mon 10:30');
  scheduler.moveStaff('inst-a', 'Mon 10:30', 'Mon 11:30');
  assert.deepEqual([...scheduler.state.instructors[0].assignments], ['Mon 11:30']);

  scheduler.undo();
  assert.deepEqual([...scheduler.state.instructors[0].assignments], ['Mon 10:30'],
    'first undo returns to the intermediate slot, not the start');
  scheduler.undo();
  assert.deepEqual([...scheduler.state.instructors[0].assignments], ['Mon 09:30']);
  scheduler.redo();
  assert.deepEqual([...scheduler.state.instructors[0].assignments], ['Mon 10:30']);
});

test('course coverage targets raise the missing count and MRR claims fill the deficit', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30'] });
  scheduler.state.config.coreCourses = ['MA 16100'];
  const primary = [{ name: 'P, Pat', course: 'MA 16100', isMRR: false }];
  const mrr = { name: 'M, Meg', course: 'MRR', isMRR: true };

  assert.deepEqual([...scheduler.getMissingCoreForEntries(primary)], []);
  assert.deepEqual([...scheduler.getMissingCoreForEntries([])], ['MA 16100']);

  scheduler.setCourseTarget('MA 16100', 2);
  assert.deepEqual([...scheduler.getMissingCoreForEntries(primary)], ['MA 16100'],
    'one primary is one short of a target of 2');
  assert.deepEqual([...scheduler.getMissingCoreForEntries([])], ['MA 16100', 'MA 16100']);
  assert.deepEqual([...scheduler.getMissingCoreForEntries([...primary, mrr])], ['MA 16100'],
    'MRR covers one unit in claims list only via primary deficit');
  assert.equal(scheduler.getCoverageDeficit([...primary, mrr]), 0);
  assert.equal(scheduler.getCoverageDeficit(primary), 1);
  assert.equal(scheduler.getCoverageDeficit([]), 2);

  scheduler.setCourseTarget('MA 16100', 1);
  assert.deepEqual([...scheduler.getMissingCoreForEntries(primary)], []);
});

test('slot staffing target and soft slot preferences shift placement scores', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30', '10:30', '11:30'] });
  scheduler.setRequiredCourses([]);
  scheduler.state.instructors = [{
    id: 'a', name: 'Pref, Pat', course: 'MA 16100', sections: 1, unavail: [],
    isMRR: false, required: 1, pref: 'No preference',
    preferredSlots: ['Mon 10:30'], avoidSlots: ['Mon 11:30'],
    assignments: [], assigned: 0
  }];
  scheduler.state.schedule = { Mon: { '09:30': [{ instructorId: 'x', name: 'X, X', course: 'MA 16200', isMRR: false }], '10:30': [], '11:30': [] } };
  const person = scheduler.state.instructors[0];

  const base09 = scheduler.scorePlacement(person, 'Mon', '09:30'); // occupied: balance 25, diversity -80
  const base10 = scheduler.scorePlacement(person, 'Mon', '10:30'); // empty + preferred
  const base11 = scheduler.scorePlacement(person, 'Mon', '11:30'); // empty + avoided
  assert.equal(base09, -55);
  assert.equal(base11 - base10, 500, 'preferred (-250) vs avoided (+250) differ by exactly 500');

  scheduler.setSlotTargetTotal(1);
  assert.equal(scheduler.scorePlacement(person, 'Mon', '09:30'), base09 + 80,
    'at-target slot: +80 over-target penalty step');
  assert.equal(scheduler.scorePlacement(person, 'Mon', '10:30'), base10 - 40,
    'below-target slot: -40 fill bonus (plus the preferred bonus already in base10)');
});

test('processSingleFile parses Preferred/Avoid columns with validation', async () => {
  const scheduler = createScheduler();
  await scheduler.processSingleFile([{
    Instructor: 'Pref, Pat', Course: 'MA 16100', Sections: '1',
    'Preferred Slots': 'Mon 09:30, Tue 99:99', 'Avoid Slots': 'Fri 12:30'
  }]);
  const pat = scheduler.state.instructors.find(i => i.name === 'Pref, Pat');
  assert.deepEqual([...pat.preferredSlots], ['Mon 09:30']);
  assert.deepEqual([...pat.avoidSlots], ['Fri 12:30']);
  assert.ok(scheduler.state.importReport.singleFileIssues.some(m => m.includes('Tue 99:99')));
});

function tradeFinderFixture(scheduler) {
  scheduler.setScheduleConfig(['Mon', 'Tue'], [], {
    Mon: ['09:30', '10:30', '11:30'],
    Tue: ['09:30']
  });
  scheduler.setRequiredCourses([]);
  const mk = (id, name, slots, unavail = []) => ({
    id, name, course: 'MA 16100', sections: slots.length, unavail, isMRR: false,
    required: slots.length, pref: 'No preference', assignments: [...slots], assigned: slots.length
  });
  scheduler.state.instructors = [
    mk('a', 'Aaa, Ann', ['Mon 09:30', 'Mon 11:30']),
    mk('b', 'Bbb, Bob', ['Mon 10:30'], ['Mon 09:30']),
    mk('c', 'Ccc, Cat', ['Tue 09:30'])
  ];
  const entry = (id, name) => ({ instructorId: id, name, course: 'MA 16100', isMRR: false });
  scheduler.state.schedule = {
    Mon: {
      '09:30': [entry('a', 'Aaa, Ann')],
      '10:30': [entry('b', 'Bbb, Bob')],
      '11:30': [entry('a', 'Aaa, Ann')]
    },
    Tue: { '09:30': [entry('c', 'Ccc, Cat')] }
  };
  scheduler.saveHistory();
  return scheduler.state.instructors;
}

test('findTradeChain finds a 3-person rotation when a direct swap is blocked', () => {
  const scheduler = createScheduler();
  tradeFinderFixture(scheduler);
  // Ann wants Bob's Mon 10:30; Bob is unavailable at Ann's Mon 09:30, so a
  // direct swap is infeasible. Bob can take Cat's Tue 09:30, Cat can take
  // Ann's Mon 09:30: Ann <- Bob <- Cat <- Ann.
  const plans = scheduler.findTradeChain({
    instructorId: 'a', fromSlotId: 'Mon 09:30', desiredSlotId: 'Mon 10:30', maxPeople: 3
  });
  assert.ok(plans.length >= 1, scheduler.lastPlanError || 'expected a chain');
  const plan = plans[0];
  assert.deepEqual(
    Object.fromEntries(Object.entries(plan.assignmentsByInstructor).map(([k, v]) => [k, [...v].sort()])),
    {
      a: ['Mon 10:30', 'Mon 11:30'], // traded slot exchanged, other preserved
      b: ['Tue 09:30'],
      c: ['Mon 09:30']
    });
  assert.equal(plan.metrics.conflicts.length, 0);
});

test('findTradeChain returns a move for an empty desired slot and nothing when impossible', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30', '10:30', '11:30'] });
  scheduler.setRequiredCourses([]);
  scheduler.state.instructors = [{
    id: 'a', name: 'Aaa, Ann', course: 'MA 16100', sections: 1, unavail: [],
    isMRR: false, required: 1, pref: 'No preference', assignments: ['Mon 09:30'], assigned: 1
  }];
  scheduler.state.schedule = { Mon: { '09:30': [{ instructorId: 'a', name: 'Aaa, Ann', course: 'MA 16100', isMRR: false }], '10:30': [], '11:30': [] } };

  const movePlans = scheduler.findTradeChain({ instructorId: 'a', fromSlotId: 'Mon 09:30', desiredSlotId: 'Mon 10:30' });
  assert.equal(movePlans.length, 1);
  assert.equal(movePlans[0].kind, 'move');
  assert.deepEqual([...movePlans[0].assignmentsByInstructor.a], ['Mon 10:30']);

  // Bob holds the desired slot and cannot take Ann's slot; nobody else exists.
  scheduler.state.instructors.push({
    id: 'b', name: 'Bbb, Bob', course: 'MA 16100', sections: 1, unavail: ['Mon 09:30'],
    isMRR: false, required: 1, pref: 'No preference', assignments: ['Mon 11:30'], assigned: 1
  });
  scheduler.state.schedule.Mon['11:30'] = [{ instructorId: 'b', name: 'Bbb, Bob', course: 'MA 16100', isMRR: false }];
  const none = scheduler.findTradeChain({ instructorId: 'a', fromSlotId: 'Mon 09:30', desiredSlotId: 'Mon 11:30', maxPeople: 2 });
  assert.deepEqual([...none], []);
  assert.match(scheduler.lastPlanError, /No trade chain/);
});

test('computeScheduleScore scores a perfectly covered single-slot schedule at 100', () => {
  const scheduler = createScheduler();
  scheduler.setScheduleConfig(['Mon'], [], { Mon: ['09:30'] });
  scheduler.setRequiredCourses(['MA 16100']);
  const inst = [{
    id: 'a', name: 'Aaa, Ann', course: 'MA 16100', sections: 1, unavail: [],
    isMRR: false, required: 1, pref: 'No preference', assignments: ['Mon 09:30'], assigned: 1
  }];
  const schedule = { Mon: { '09:30': [{ instructorId: 'a', name: 'Aaa, Ann', course: 'MA 16100', isMRR: false }] } };
  const score = scheduler.computeScheduleScore(schedule, inst);
  assert.deepEqual({ ...score }, {
    overall: 100, coverageScore: 100, assignmentScore: 100,
    b2bScore: 100, balanceScore: 100, gaps: 0, activeSlots: 1
  });
});
