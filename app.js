const OPTIMIZATION_PRESETS = {
    balanced: {
        id: 'balanced',
        name: 'Balanced',
        badge: 'Recommended',
        description: 'Balances staff back-to-back preferences, room load balance, course variety, and required core coverage.',
        backToBack: 'high',
        staffingBalance: 'medium',
        courseDiversity: 'medium',
        coreCoverage: 'high'
    },
    staff_preferences: {
        id: 'staff_preferences',
        name: 'Staff Preference Focus',
        badge: 'Staff First',
        description: 'Strongly prioritizes honoring consecutive/spaced shift preferences over equal room load distribution.',
        backToBack: 'strict',
        staffingBalance: 'low',
        courseDiversity: 'low',
        coreCoverage: 'medium'
    },
    even_staffing: {
        id: 'even_staffing',
        name: 'Even Room Load',
        badge: 'Even Distribution',
        description: 'Strictly equalizes instructor headcount across all operating hours, giving lower weight to back-to-back preferences.',
        backToBack: 'low',
        staffingBalance: 'high',
        courseDiversity: 'medium',
        coreCoverage: 'medium'
    },
    subject_coverage: {
        id: 'subject_coverage',
        name: 'Subject Coverage Focus',
        badge: 'Coverage First',
        description: 'Maximizes room subject diversity and ensures every required core course is staffed in every single time slot.',
        backToBack: 'medium',
        staffingBalance: 'medium',
        courseDiversity: 'high',
        coreCoverage: 'strict'
    }
};

const WEIGHT_SCALES = {
    backToBack: {
        ignore: { yesBonus: 0, noPenalty: 0, label: 'Ignore', description: 'Disregards consecutive shift requests' },
        low: { yesBonus: 30, noPenalty: 40, label: 'Flexible', description: 'Minor preference for consecutive/spaced shifts' },
        medium: { yesBonus: 60, noPenalty: 90, label: 'Balanced', description: 'Moderate priority for consecutive/spaced shifts' },
        high: { yesBonus: 100, noPenalty: 150, label: 'High Priority (Default)', description: 'Strong priority for consecutive/spaced shifts' },
        strict: { yesBonus: 250, noPenalty: 350, label: 'Strict', description: 'Maximum priority to honor consecutive/spaced requests' }
    },
    staffingBalance: {
        low: { multiplier: 10, label: 'Flexible', description: 'Allows uneven headcount if other priorities benefit' },
        medium: { multiplier: 25, label: 'Balanced (Default)', description: 'Balances staffing load across all operating hours' },
        high: { multiplier: 60, label: 'Strictly Even', description: 'Strictly equalizes instructor count across all slots' }
    },
    courseDiversity: {
        ignore: { bonus: 0, label: 'Ignore', description: 'Allows stacking same courses in same slot' },
        low: { bonus: 40, label: 'Low', description: 'Slight preference for course variety' },
        medium: { bonus: 80, label: 'Encourage Variety (Default)', description: 'Strongly encourages different courses in room' },
        high: { bonus: 140, label: 'Strict Variety', description: 'Maximum effort to diversify courses in each room' }
    },
    coreCoverage: {
        low: { nonMRR: 60, mrr: 20, label: 'Flexible', description: 'Basic effort to cover required core courses' },
        medium: { nonMRR: 80, mrr: 30, label: 'Standard', description: 'Solid priority for core course coverage' },
        high: { nonMRR: 120, mrr: 40, label: 'High Priority (Default)', description: 'Strong priority to cover core courses in every slot' },
        strict: { nonMRR: 200, mrr: 80, label: 'Strict Coverage', description: 'Maximum priority to fill all core subjects' }
    }
};

class ShiftHappensScheduler {
    constructor() {
        this.state = {
            instructors: [], // Combined list of MRR && Primary instructors
            schedule: {},    // { day: { time: [staff] } }
            history: [],
            redoStack: [],
            nextInstructorId: 1,
            config: {
                halfHourCourses: ['MA 15800', 'MA 16010', 'MA 16020'],
                potentialCore: ['MA 15300', 'MA 15800', 'MA 16010', 'MA 16020', 'MA 16100', 'MA 16200', 'MA 26100', 'MA 16500', 'MA 16600'],
                customCoreCourses: [],
                selectedCoreCourses: null, // null = auto-detect from data; Array = user explicit selection
                coreCourses: [], // Active required core courses found/selected for coverage
                weights: {
                    preset: 'balanced',
                    backToBack: 'high',
                    staffingBalance: 'medium',
                    courseDiversity: 'medium',
                    coreCoverage: 'high'
                },
                days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
                slots: ["09:30", "10:30", "11:30", "12:30", "13:30", "14:30", "15:30", "16:30"],
                slotsByDay: {
                    Mon: ["09:30", "10:30", "11:30", "12:30", "13:30", "14:30", "15:30", "16:30"],
                    Tue: ["09:30", "10:30", "11:30", "12:30", "13:30", "14:30", "15:30", "16:30"],
                    Wed: ["09:30", "10:30", "11:30", "12:30", "13:30", "14:30", "15:30", "16:30"],
                    Thu: ["09:30", "10:30", "11:30", "12:30", "13:30", "14:30", "15:30", "16:30"],
                    Fri: ["09:30", "10:30", "11:30", "12:30"]
                }
            }
        };
        this.dayRank = { 'Mon': 1, 'Tue': 2, 'Wed': 3, 'Thu': 4, 'Fri': 5 };
    }

    // --- Optimization Strategy & Weight Management ---
    getWeightPresets() {
        return OPTIMIZATION_PRESETS;
    }

    getWeightScales() {
        return WEIGHT_SCALES;
    }

    setOptimizationPreset(presetId) {
        const preset = OPTIMIZATION_PRESETS[presetId];
        if (!preset) return false;
        this.state.config.weights = {
            preset: preset.id,
            backToBack: preset.backToBack,
            staffingBalance: preset.staffingBalance,
            courseDiversity: preset.courseDiversity,
            coreCoverage: preset.coreCoverage
        };
        return true;
    }

    setOptimizationWeights(weights = {}) {
        const current = this.state.config.weights || {
            preset: 'balanced',
            backToBack: 'high',
            staffingBalance: 'medium',
            courseDiversity: 'medium',
            coreCoverage: 'high'
        };

        const updated = {
            ...current,
            ...weights
        };

        // Determine if matches a known preset or is custom
        let matchedPreset = 'custom';
        for (const [id, p] of Object.entries(OPTIMIZATION_PRESETS)) {
            if (
                p.backToBack === updated.backToBack &&
                p.staffingBalance === updated.staffingBalance &&
                p.courseDiversity === updated.courseDiversity &&
                p.coreCoverage === updated.coreCoverage
            ) {
                matchedPreset = id;
                break;
            }
        }
        updated.preset = weights.preset || matchedPreset;
        this.state.config.weights = updated;
        return this.state.config.weights;
    }

    getComputedWeights() {
        const w = (this.state.config && this.state.config.weights) || {};
        const b2bLevel = w.backToBack || 'high';
        const balLevel = w.staffingBalance || 'medium';
        const divLevel = w.courseDiversity || 'medium';
        const covLevel = w.coreCoverage || 'high';

        const b2b = (WEIGHT_SCALES.backToBack[b2bLevel] || WEIGHT_SCALES.backToBack.high);
        const bal = (WEIGHT_SCALES.staffingBalance[balLevel] || WEIGHT_SCALES.staffingBalance.medium);
        const div = (WEIGHT_SCALES.courseDiversity[divLevel] || WEIGHT_SCALES.courseDiversity.medium);
        const cov = (WEIGHT_SCALES.coreCoverage[covLevel] || WEIGHT_SCALES.coreCoverage.high);

        return {
            balanceMultiplier: bal.multiplier,
            diversityBonus: div.bonus,
            coverageNonMRRBonus: cov.nonMRR,
            coverageMRRBonus: cov.mrr,
            b2bYesBonus: b2b.yesBonus,
            b2bNoPenalty: b2b.noPenalty
        };
    }

    syncInstructorCounts() {
        (this.state.instructors || []).forEach(inst => {
            inst.assignments = Array.isArray(inst.assignments) ? inst.assignments : [];
            inst.assigned = inst.assignments.length;
        });
    }

    prefersReducedMotion() {
        try {
            return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
                && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        } catch (e) {
            return false;
        }
    }

    // Single scoring implementation shared by initial assignment, fill-under-assigned,
    // swap optimization, relocation, and quality checks. `options.entries` overrides the
    // destination slot's current entries; `options.diversityEntries` overrides the entries
    // considered for course diversity (used when the person is already in the slot);
    // `options.includeCoverage === false` skips the core-coverage term.
    scorePlacement(person, d, t, options = {}) {
        const schedule = this.state.schedule;
        const weights = this.getComputedWeights();
        const entries = options.entries || (schedule[d] && schedule[d][t]) || [];
        const assignments = options.assignments || person.assignments || [];
        let score = (entries.length ** 2) * weights.balanceMultiplier;

        const diversityEntries = options.diversityEntries || entries;
        if (weights.diversityBonus > 0 && !diversityEntries.some(e => e.course === person.course)) {
            score -= weights.diversityBonus;
        }

        if (options.includeCoverage !== false && !person.isMRR
            && (weights.coverageNonMRRBonus > 0 || weights.coverageMRRBonus > 0)) {
            const missing = this.getMissingCoreForEntries(entries);
            const hasMRR = entries.some(e => e.isMRR);
            const isCore = (this.state.config.coreCourses || []).some(core => {
                const nc = this.normalizeCourse(core);
                const np = this.normalizeCourse(person.course);
                return np.includes(nc) || nc.includes(np);
            });
            if (isCore && missing.some(m => {
                const nm = this.normalizeCourse(m);
                const np = this.normalizeCourse(person.course);
                return np.includes(nm) || nm.includes(np);
            })) {
                score -= hasMRR ? weights.coverageMRRBonus : weights.coverageNonMRRBonus;
            }
        }

        const slotsForDay = this.getSlotsForDay(d);
        const tIdx = slotsForDay.indexOf(t);
        const hasAdjacent = assignments.some(a => {
            const [ad, at] = a.split(' ');
            if (ad !== d || at === t) return false;
            const atIdx = slotsForDay.indexOf(at);
            return Math.abs(tIdx - atIdx) === 1;
        });
        if (person.pref === 'Yes' && hasAdjacent && weights.b2bYesBonus > 0) score -= weights.b2bYesBonus;
        else if (person.pref === 'No' && hasAdjacent && weights.b2bNoPenalty > 0) score += weights.b2bNoPenalty;

        return score;
    }

    // Placement options for one instructor across every active slot, for the
    // click-to-assign popup. Status is 'assigned', 'available', or 'unavailable'.
    getPlacementOptions(instructorId) {
        const person = this.findInstructor(instructorId);
        if (!person) return null;
        const slots = [];
        (this.state.config.days || []).forEach(day => {
            this.getSlotsForDay(day).forEach(time => {
                const slotId = `${day} ${time}`;
                const status = (person.assignments || []).includes(slotId) ? 'assigned'
                    : (person.unavail || []).includes(slotId) ? 'unavailable' : 'available';
                slots.push({ slotId, day, time, status });
            });
        });
        return {
            instructor: {
                id: person.id,
                name: person.name,
                course: person.course,
                isMRR: !!person.isMRR,
                required: person.required || 0,
                assigned: (person.assignments || []).length,
                remaining: (person.required || 0) - (person.assignments || []).length
            },
            slots
        };
    }

    // Add a new assignment (used by the placement popup and roster drags).
    // Unavailable slots require an explicit override; duplicates are rejected.
    assignStaffToSlot(instructorId, slotId, options = {}) {
        const person = this.findInstructor(instructorId);
        if (!person) return false;
        const clean = String(slotId || '').trim();
        const [d, t] = clean.split(' ');
        if (!this.state.schedule[d] || !Array.isArray(this.state.schedule[d][t])) return false;
        if ((person.assignments || []).includes(clean)) return false;
        if ((person.unavail || []).includes(clean) && !options.allowUnavailable) return false;
        this.saveHistory();
        this.state.schedule[d][t].push(this.makeScheduleEntry(person));
        if (!Array.isArray(person.assignments)) person.assignments = [];
        person.assignments.push(clean);
        this.syncInstructorCounts();
        this.state.optimizationCount = 0;
        this.state.activeAssignment = null;
        this.render();
        return true;
    }

    getFeasibilityReport() {
        if (!window.ShiftHappensConstraints) {
            return { feasible: true, issues: [], totalSlots: 0, availableByInstructor: new Map() };
        }
        return window.ShiftHappensConstraints.analyze(
            this.state,
            day => this.getSlotsForDay(day),
            course => this.normalizeCourse(course)
        );
    }

    // --- Helpers ---
    ensureInstructorIds() {
        const used = new Set();
        let next = Number(this.state.nextInstructorId) || 1;
        (this.state.instructors || []).forEach(inst => {
            if (inst.id && !used.has(inst.id)) {
                used.add(inst.id);
                return;
            }
            while (used.has(`inst-${next}`)) next++;
            inst.id = `inst-${next++}`;
            used.add(inst.id);
        });
        this.state.nextInstructorId = next;
    }

    findInstructor(identifier) {
        return (this.state.instructors || []).find(inst => inst.id === identifier) ||
            (this.state.instructors || []).find(inst => inst.name === identifier);
    }

    entryMatchesInstructor(entry, instructor) {
        return entry.instructorId ? entry.instructorId === instructor.id : entry.name === instructor.name;
    }

    makeScheduleEntry(instructor) {
        return {
            instructorId: instructor.id,
            name: instructor.name,
            course: instructor.course,
            isMRR: instructor.isMRR
        };
    }

    hydrateLegacyScheduleEntries() {
        const instructorsByName = new Map();
        (this.state.instructors || []).forEach(instructor => {
            const matches = instructorsByName.get(instructor.name) || [];
            matches.push(instructor);
            instructorsByName.set(instructor.name, matches);
        });

        Object.values(this.state.schedule || {}).forEach(day => {
            Object.values(day || {}).forEach(entries => {
                (entries || []).forEach(entry => {
                    if (entry.instructorId) return;
                    const matches = instructorsByName.get(entry.name) || [];
                    // Legacy sessions identify entries by name. Upgrade only when
                    // that name is unambiguous; duplicate legacy names remain safe.
                    if (matches.length === 1) entry.instructorId = matches[0].id;
                });
            });
        });
    }

    getRowValue(row, candidates) {
        if (!row || Array.isArray(row)) return "";
        const keys = Object.keys(row);
        const lower = keys.map(k => k.toLowerCase());
        for (const cand of candidates) {
            const idx = lower.findIndex(k => k.includes(cand));
            if (idx !== -1) {
                const key = keys[idx];
                const val = row[key];
                if (val !== undefined && val !== null) return String(val).trim();
            }
        }
        return "";
    }

    normalizePref(pref) {
        const v = String(pref || '').trim().toLowerCase();
        if (!v) return "No preference";
        if (v.includes('yes')) return "Yes";
        if (v.includes('no') && !v.includes('preference')) return "No";
        return "No preference";
    }

    parseName(name) {
        const raw = String(name || '').trim();
        if (!raw) return { first: "", last: "", full: "" };
        if (raw.includes(',')) {
            const parts = raw.split(',');
            const last = (parts[0] || "").trim();
            const first = (parts[1] || "").trim();
            return { first, last, full: `${last}${first ? ', ' + first : ''}`.trim() };
        }
        const parts = raw.split(/\s+/).filter(Boolean);
        if (parts.length === 1) {
            return { first: "", last: parts[0], full: parts[0] };
        }
        const last = parts[parts.length - 1];
        const first = parts.slice(0, -1).join(' ');
        return { first, last, full: `${last}, ${first}` };
    }

    extractNameFromRow(row, fallbackIndexFirst = 2, fallbackIndexLast = 1) {
        if (Array.isArray(row)) {
            const first = row[fallbackIndexFirst] || "";
            const last = row[fallbackIndexLast] || "";
            const combined = `${last}${first ? ', ' + first : ''}`.trim();
            const parsed = this.parseName(combined);
            return parsed.full ? parsed : { first: String(first || ""), last: String(last || ""), full: combined };
        }
        const first = this.getRowValue(row, ['first', 'given']);
        const last = this.getRowValue(row, ['last', 'surname', 'family']);
        if (first || last) {
            const full = `${last}${first ? ', ' + first : ''}`.trim();
            return { first, last, full };
        }
        const name = this.getRowValue(row, ['name']);
        return this.parseName(name);
    }
    cleanNameParts(name) {
        if (!name) return new Set();
        const clean = String(name)
            .replace(/\(instr\)/gi, "")
            .replace(/[^a-zA-Z\s,]/g, ' ')
            .toLowerCase()
            .replace(/,/g, ' ');
        return new Set(clean.split(/\s+/).filter(p => p.length > 1));
    }

    normalizeCourse(c) {
        if (!c) return "";
        // Remove all spaces && special chars, convert to upper
        // "MA 16100" -> "MA16100", "MA 161" -> "MA161"
        return String(c).replace(/[\s\-_]/g, '').toUpperCase();
    }

    convert24h(timeStr) {
        if (!timeStr) return "";
        const match = timeStr.toLowerCase().match(/(\d+):(\d+)(a|p)/);
        if (!match) return timeStr;
        let h = parseInt(match[1]);
        const m = match[2];
        const ampm = match[3];
        if (ampm === 'p' && h !== 12) h += 12;
        else if (ampm === 'a' && h === 12) h = 0;
        return `${h.toString().padStart(2, '0')}:${m}`;
    }

    parseDays(daysStr) {
        const res = [];
        let str = daysStr;
        if (str.includes('TTh')) {
            res.push('Tue', 'Thu');
            str = str.replace('TTh', '');
        }
        if (str.includes('Th')) {
            res.push('Thu');
            str = str.replace('Th', '');
        }
        const dayMap = { 'M': 'Mon', 'T': 'Tue', 'W': 'Wed', 'F': 'Fri' };
        for (const char of str) {
            if (dayMap[char]) res.push(dayMap[char]);
        }
        return [...new Set(res)];
    }

    getSlotsForDay(day) {
        const byDay = this.state.config.slotsByDay || {};
        const list = byDay[day];
        if (Array.isArray(list) && list.length) return list;
        return this.state.config.slots || [];
    }

    getAllSlots() {
        const set = new Set();
        (this.state.config.days || []).forEach(d => {
            this.getSlotsForDay(d).forEach(s => set.add(s));
        });
        return Array.from(set).sort();
    }

    setScheduleConfig(days, slots, slotsByDay) {
        const dayOrder = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        const cleanDays = Array.from(new Set((days || []).map(d => String(d).trim()).filter(Boolean)))
            .sort((a, b) => dayOrder.indexOf(a) - dayOrder.indexOf(b));

        let cleanSlots = Array.from(new Set((slots || []).map(s => String(s).trim()).filter(Boolean)))
            .sort();

        const cleanSlotsByDay = {};
        if (slotsByDay) {
            Object.entries(slotsByDay).forEach(([day, list]) => {
                const cleaned = Array.from(new Set((list || []).map(s => String(s).trim()).filter(Boolean))).sort();
                if (cleaned.length) cleanSlotsByDay[day] = cleaned;
                cleaned.forEach(s => cleanSlots.push(s));
            });
            cleanSlots = Array.from(new Set(cleanSlots)).sort();
        }

        if (cleanDays.length) this.state.config.days = cleanDays;
        if (cleanSlots.length) this.state.config.slots = cleanSlots;
        if (slotsByDay) this.state.config.slotsByDay = cleanSlotsByDay;

        // Clear derived schedule artifacts when config changes
        this.state.schedule = {};
        this.state.history = [];
        this.state.redoStack = [];
        this.state.activeAssignment = null;
        this.state.optimizationCount = 0;
    }


    getDetectedCourses() {
        const detected = new Set();
        (this.state.instructors || []).forEach(inst => {
            const c = String(inst.course || '').trim();
            if (c && !inst.isMRR && !c.toUpperCase().startsWith('MRR')) {
                detected.add(c);
            }
        });
        return Array.from(detected).sort((a, b) =>
            String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
        );
    }

    getAvailableCourses() {
        const all = new Set();
        (this.state.config.potentialCore || []).forEach(c => all.add(String(c).trim()));
        (this.state.config.customCoreCourses || []).forEach(c => all.add(String(c).trim()));
        this.getDetectedCourses().forEach(c => all.add(c));
        return Array.from(all).filter(Boolean).sort((a, b) =>
            String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
        );
    }

    setRequiredCourses(courses) {
        if (courses === null || courses === undefined) {
            this.state.config.selectedCoreCourses = null;
        } else {
            const list = Array.isArray(courses) ? courses : [courses];
            this.state.config.selectedCoreCourses = Array.from(
                new Set(list.map(c => String(c || '').trim()).filter(Boolean))
            );
        }
        this.computeCoreCourses();
    }

    addRequiredCourse(course) {
        const clean = String(course || '').trim();
        if (!clean) return;
        if (!this.state.config.customCoreCourses) this.state.config.customCoreCourses = [];
        if (!this.state.config.customCoreCourses.includes(clean)) {
            this.state.config.customCoreCourses.push(clean);
        }

        const currentRequired = this.state.config.selectedCoreCourses !== null
            ? [...this.state.config.selectedCoreCourses]
            : this.getAutoDetectedCoreCourses();

        if (!currentRequired.includes(clean)) {
            currentRequired.push(clean);
        }
        this.state.config.selectedCoreCourses = Array.from(new Set(currentRequired));
        this.computeCoreCourses();
    }

    removeRequiredCourse(course) {
        const clean = String(course || '').trim();
        if (!clean) return;
        if (this.state.config.customCoreCourses) {
            this.state.config.customCoreCourses = this.state.config.customCoreCourses.filter(c => c !== clean);
        }
        if (this.state.config.selectedCoreCourses !== null) {
            this.state.config.selectedCoreCourses = this.state.config.selectedCoreCourses.filter(c => c !== clean);
        }
        this.computeCoreCourses();
    }

    toggleRequiredCourse(course, isSelected) {
        const clean = String(course || '').trim();
        if (!clean) return;
        let currentRequired = this.state.config.selectedCoreCourses !== null
            ? [...this.state.config.selectedCoreCourses]
            : this.getAutoDetectedCoreCourses();

        if (isSelected) {
            if (!currentRequired.includes(clean)) currentRequired.push(clean);
        } else {
            currentRequired = currentRequired.filter(c => c !== clean);
        }
        this.state.config.selectedCoreCourses = Array.from(new Set(currentRequired));
        this.computeCoreCourses();
    }

    getAutoDetectedCoreCourses() {
        const detected = this.getDetectedCourses();
        const auto = [];
        (this.state.config.potentialCore || []).forEach(core => {
            const normCore = this.normalizeCourse(core);
            if (detected.some(d => {
                const normD = this.normalizeCourse(d);
                return normD.includes(normCore) || normCore.includes(normD);
            })) {
                auto.push(core);
            }
        });
        detected.forEach(d => {
            if (!auto.some(a => this.normalizeCourse(a) === this.normalizeCourse(d))) {
                auto.push(d);
            }
        });
        return Array.from(new Set(auto)).sort((a, b) =>
            String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
        );
    }

    computeCoreCourses() {
        if (Array.isArray(this.state.config.selectedCoreCourses)) {
            this.state.config.coreCourses = [...this.state.config.selectedCoreCourses].sort((a, b) =>
                String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
            );
        } else {
            this.state.config.coreCourses = this.getAutoDetectedCoreCourses();
        }
    }

    getMissingCoreForEntries(entries) {
        const coreCourses = this.state.config.coreCourses || [];
        if (!coreCourses.length) return [];

        const primaries = entries.filter(e => !e.isMRR).map(e => e.course);
        const normPrimaries = primaries.map(p => this.normalizeCourse(p));

        const missing = coreCourses.filter(core => {
            const nc = this.normalizeCourse(core);
            return !normPrimaries.some(np => np.includes(nc) || nc.includes(np));
        });

        return missing.sort((a, b) =>
            String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
        );
    }

    slotNeedsMRR(d, t) {
        const entries = this.state.schedule[d]?.[t] || [];
        const missing = this.getMissingCoreForEntries(entries);
        const hasMRR = entries.some(e => e.isMRR);
        return missing.length > 0 && !hasMRR;
    }


    assignToSlot(person, slotId) {
        const [d, t] = slotId.split(' ');
        if (!this.state.schedule[d] || !this.state.schedule[d][t]) return false;
        if (person.assignments.includes(slotId)) return false;
        if (person.unavail.includes(slotId)) return false;
        this.state.schedule[d][t].push(this.makeScheduleEntry(person));
        person.assignments.push(slotId);
        person.assigned = person.assignments.length;
        return true;
    }

    unassignFromSlot(person, slotId) {
        const [d, t] = slotId.split(' ');
        if (!this.state.schedule[d] || !this.state.schedule[d][t]) return false;
        this.state.schedule[d][t] = this.state.schedule[d][t].filter(s => !this.entryMatchesInstructor(s, person));
        person.assignments = person.assignments.filter(a => a !== slotId);
        person.assigned = person.assignments.length;
        return true;
    }



    fillUnderAssigned() {
        const { days } = this.state.config;
        const schedule = this.state.schedule;
        const weights = this.getComputedWeights();

        const getScore = (person, d, t) => this.scorePlacement(person, d, t);

        let progress = true;
        while (progress) {
            progress = false;
            const under = this.state.instructors.filter(p => p.assigned < p.required);
            if (!under.length) break;

            for (const person of under) {
                const possible = [];
                for (const d of days) {
                    for (const t of this.getSlotsForDay(d)) {
                        const slotId = `${d} ${t}`;
                        if (person.unavail.includes(slotId) || person.assignments.includes(slotId)) continue;
                        possible.push({ d, t, score: getScore(person, d, t) });
                    }
                }

                if (possible.length) {
                    possible.sort((a, b) => a.score - b.score);
                    const best = possible[0];
                    schedule[best.d][best.t].push(this.makeScheduleEntry(person));
                    person.assignments.push(`${best.d} ${best.t}`);
                    person.assigned = person.assignments.length;
                    progress = true;
                }
            }
        }
    }
    ensureCoverageWithMRR() {
        const coreCourses = this.state.config.coreCourses || [];
        if (!coreCourses.length) return;

        const mrrStaff = this.state.instructors.filter(i => i.isMRR);
        if (!mrrStaff.length) return;

        const slotsNeedingMRR = [];
        for (const d of this.state.config.days) {
            for (const t of this.getSlotsForDay(d)) {
                const entries = this.state.schedule[d]?.[t] || [];
                const missing = this.getMissingCoreForEntries(entries);
                const hasMRR = entries.some(e => e.isMRR);
                if (missing.length > 0 && !hasMRR) slotsNeedingMRR.push(`${d} ${t}`);
            }
        }

        const canUse = (person, slotId) => !person.unavail.includes(slotId) && !person.assignments.includes(slotId);

        for (const slotId of slotsNeedingMRR) {
            let placed = false;

            // 1) Use unassigned MRR capacity first
            const available = mrrStaff
                .filter(p => p.assigned < p.required && canUse(p, slotId))
                .sort((a, b) => (b.required - b.assigned) - (a.required - a.assigned));

            if (available.length) {
                this.assignToSlot(available[0], slotId);
                placed = true;
            }

            if (placed) continue;

            // 2) Move an existing MRR from a slot that doesn't need them
            let bestMove = null;
            for (const mrr of mrrStaff) {
                for (const fromSlot of mrr.assignments) {
                    if (fromSlot === slotId) continue;

                    const [fd, ft] = fromSlot.split(' ');
                    const entries = this.state.schedule[fd]?.[ft] || [];
                    const missing = this.getMissingCoreForEntries(entries);
                    const hasOtherMRR = entries.filter(e => e.isMRR).length > 1;

                    // Only move if the origin slot has no missing core courses OR has another MRR to cover
                    if (missing.length === 0 || hasOtherMRR) {
                        if (canUse(mrr, slotId)) {
                            bestMove = { mrr, fromSlot };
                            break;
                        }
                    }
                }
                if (bestMove) break;
            }

            if (bestMove) {
                this.unassignFromSlot(bestMove.mrr, bestMove.fromSlot);
                this.assignToSlot(bestMove.mrr, slotId);
            }
        }
    }

    // --- Data Processing (Merges instr.py && mrr.py logic) ---
    async processFiles(peopleData, mrrData, teachingData) {
        // 1. Process People Survey
        const peopleRecords = peopleData.map(row => {
            const nameParts = this.extractNameFromRow(row);
            const fullName = nameParts.full || `${nameParts.last}, ${nameParts.first}`.trim();

            // Robust preference detection
            let pref = "No preference";
            if (row && !Array.isArray(row)) {
                const prefCol = Object.keys(row).find(k => {
                    const key = k.toLowerCase();
                    return key.includes('prefer') || key.includes('b2b') || key.includes('back');
                });
                pref = this.normalizePref(prefCol ? row[prefCol] : "");
            }

            const constraints = new Set();
            if (row && !Array.isArray(row)) {
                Object.keys(row).forEach(col => {
                    const match = col.match(/- (\d+):(\d+)(am|pm)-\d+:\d+(am|pm) - (\w+)/);
                    // Any mark counts: respondents type "X", "x", "XX", even "1".
                    if (match && String(row[col] || '').trim() !== '') {
                        let h = parseInt(match[1]);
                        const m = match[2];
                        const ampm = match[3];
                        const day = match[5].substring(0, 3);
                        if (ampm === 'pm' && h !== 12) h += 12;
                        constraints.add(`${day} ${h.toString().padStart(2, '0')}:${m}`);
                    }
                });
            }

            return {
                lastName: (nameParts.last || "").trim().toLowerCase(),
                parts: this.cleanNameParts(fullName),
                pref,
                constraints
            };
        });

        // 2. Process Teaching Data
        const instructorData = {};
        let currentCourse = "";
        teachingData.forEach(row => {
            // teachingData should be Array of Arrays if parsed with header: false
            const vals = Array.isArray(row) ? row : Object.values(row);

            const courseCell = vals.find(v => String(v || "").trim().match(/^MA\s*\d+/i));
            if (courseCell) currentCourse = String(courseCell).trim();

            const instrCell = vals.find(v => String(v || "").includes("(Instr)"));
            const timeCell = vals.find(v => /\d{1,2}:\d{2}\s*[ap]m?-\d{1,2}:\d{2}\s*[ap]m?/i.test(String(v || ""))) || vals[3];

            if (instrCell) {
                const times = [];
                const Import = (typeof window !== 'undefined') && window.ShiftHappensImport;
                if (timeCell && Import) {
                    // Block every hourly slot the class overlaps (75-minute TTh classes span two).
                    Import.blockedSlots(Import.parseMeeting(timeCell)).forEach(t => times.push(t));
                } else if (timeCell) {
                    const parts = String(timeCell).trim().split(' ');
                    if (parts.length >= 2) {
                        const daysRaw = parts[0];
                        const tRange = parts[1];
                        const time24 = this.convert24h(tRange.split('-')[0]);
                        this.parseDays(daysRaw).forEach(d => times.push(`${d} ${time24}`));
                    }
                }
                // Co-taught sections list one "(Instr)" per line (e.g. coordinator + TA).
                String(instrCell).split(/\n+/).map(n => n.replace(/\(Instr\)/gi, "").trim()).filter(Boolean).forEach(name => {
                    if (!instructorData[name]) instructorData[name] = { course: currentCourse, sections: 0, teachingTimes: new Set() };
                    instructorData[name].sections += 1;
                    times.forEach(t => instructorData[name].teachingTimes.add(t));
                });
            }
        });

        // 3. Match && Create Final Instructor List
        const finalInstructors = [];

        // Add Teaching Instructors
        Object.keys(instructorData).forEach(instName => {
            const data = instructorData[instName];
            const match = this.findBestMatch(instName, peopleRecords);
            const totalUnavail = new Set([...data.teachingTimes, ...(match ? match.constraints : [])]);

            finalInstructors.push({
                name: instName,
                course: data.course,
                sections: data.sections,
                unavail: Array.from(totalUnavail),
                isMRR: false,
                required: this.calculateRequired(data.course, data.sections),
                pref: match ? match.pref : "No preference",
                assignments: []
            });
        });

        // Add MRR Staff
        mrrData.forEach(row => {
            const first = this.getRowValue(row, ['first', 'given']) || (row && row.name_first) || (row && row.first) || "";
            const last = this.getRowValue(row, ['last', 'surname', 'family']) || (row && row.name_last) || (row && row.last) || "";
            let name = "";
            if (first || last) {
                name = `${last}${first ? ', ' + first : ''}`.trim();
            } else {
                const parsed = this.parseName(this.getRowValue(row, ['name']));
                name = parsed.full || "Unknown";
            }

            const hoursRaw =
                this.getRowValue(row, ['hours', 'mrr']) ||
                (row && row['Number of hours working in MRR']) ||
                (row && row.hours) ||
                (row && row.Hours) ||
                "";
            const hours = Math.max(0, parseInt(hoursRaw, 10) || 0);
            const match = this.findBestMatch(name, peopleRecords);

            finalInstructors.push({
                name: name,
                course: 'MRR',
                sections: hours,
                unavail: match ? Array.from(match.constraints) : [],
                isMRR: true,
                required: hours,
                pref: match ? match.pref : "No preference",
                assignments: []
            });
        });

        this.state.history = []; // Clear history on new generation
        this.state.redoStack = [];
        this.state.importReport = null;
        this.state.instructors = finalInstructors;
        this.ensureInstructorIds();
        this.computeCoreCourses();

        // Notify UI that data is ready for preview
        if (this.onPreview) this.onPreview(this.state);
        // this.runScheduler(); // Removed to allow preview first
    }

    levenshtein(a, b) {
        const Import = (typeof window !== 'undefined') && window.ShiftHappensImport;
        if (!Import || typeof Import.levenshtein !== 'function') {
            throw new Error('department-import.js must be loaded before app.js');
        }
        return Import.levenshtein(a, b);
    }

    findBestMatch(name, people) {
        if (!name || !Array.isArray(people) || people.length === 0) return null;

        const targetParsed = this.parseName(name);
        const targetLastClean = String(targetParsed.last || '').replace(/\(instr\)/gi, '').replace(/[^a-zA-Z]/g, '').toLowerCase();
        const targetFirstClean = String(targetParsed.first || '').replace(/\(instr\)/gi, '').replace(/[^a-zA-Z]/g, '').toLowerCase();
        const targetFirstTokens = this.cleanNameParts(targetParsed.first);
        const targetTokens = this.cleanNameParts(name);

        if (!targetLastClean && targetTokens.size === 0) return null;

        let bestMatch = null;
        let bestScore = -1;

        for (const p of people) {
            const candName = p.name || `${p.lastName || ''}, ${p.firstName || ''}`;
            const candParsed = this.parseName(candName);
            const candLastClean = String(candParsed.last || p.lastName || '').replace(/\(instr\)/gi, '').replace(/[^a-zA-Z]/g, '').toLowerCase();
            const candFirstClean = String(candParsed.first || p.firstName || '').replace(/\(instr\)/gi, '').replace(/[^a-zA-Z]/g, '').toLowerCase();
            const candFirstTokens = this.cleanNameParts(candParsed.first);
            const candTokens = p.parts || this.cleanNameParts(candName);

            // 1. Exact or normalized last name match (e.g., "de_alba" vs "dealba")
            const lastExact = (targetLastClean && candLastClean && targetLastClean === candLastClean) ||
                (targetLastClean.length >= 4 && candLastClean.length >= 4 && (targetLastClean.includes(candLastClean) || candLastClean.includes(targetLastClean)));

            // 2. Fuzzy last name match (e.g. "ashmallah" vs "ashamallah" -> dist 1)
            const lastDist = (targetLastClean && candLastClean) ? this.levenshtein(targetLastClean, candLastClean) : 99;
            const lastFuzzy = lastDist <= 2 && (Math.min(targetLastClean.length, candLastClean.length) >= 4);

            // Token overlap checks
            const firstOverlap = [...targetFirstTokens].filter(t => candFirstTokens.has(t)).length;
            const firstInitialMatch = targetFirstClean && candFirstClean && (targetFirstClean[0] === candFirstClean[0]);
            const firstFuzzy = targetFirstClean && candFirstClean && (this.levenshtein(targetFirstClean, candFirstClean) <= 2);

            const totalOverlap = [...targetTokens].filter(t => candTokens.has(t)).length;

            let score = -1;

            if (lastExact) {
                score = 100 + totalOverlap * 10;
            } else if (lastFuzzy && (firstOverlap > 0 || firstInitialMatch || firstFuzzy || !targetFirstClean || !candFirstClean)) {
                score = 70 - lastDist * 10 + totalOverlap * 10;
            } else if (targetTokens.size >= 2 && totalOverlap === targetTokens.size && targetTokens.size === candTokens.size) {
                // Reversed first/last name exact token set match (e.g. "Idowu, Kabir" vs "Kabir, Idowu")
                score = 90;
            }

            if (score > bestScore && score >= 50) {
                bestScore = score;
                bestMatch = p;
            }
        }

        return bestMatch;
    }

    calculateRequired(course, sections) {
        const s = Number(sections);
        if (!Number.isFinite(s)) return 0;
        if (this.state.config.halfHourCourses.includes(course)) {
            return Math.floor(s * 0.5);
        }
        return Math.trunc(s);
    }

    // --- Scheduler Engine (scheduler2.py logic) ---
    async runScheduler() {
        const { days, slots } = this.state.config;
        const schedule = {};
        days.forEach(d => {
            schedule[d] = {};
            this.getSlotsForDay(d).forEach(t => {
                schedule[d][t] = [];
            });
        });

        this.ensureInstructorIds();
        // Initialize assignment tracking on the actual state objects
        this.state.instructors.forEach(inst => {
            inst.assigned = 0;
            inst.assignments = [];
        });

        this.state.schedule = schedule;
        this.computeCoreCourses();
        const feasibility = this.getFeasibilityReport();
        this.state.feasibilityReport = {
            ...feasibility,
            availableByInstructor: undefined
        };
        // Assign the most constrained people first, then break ties by hours required.
        const staffQueue = [...this.state.instructors].sort((a, b) => {
            const aAvailable = (feasibility.availableByInstructor.get(a.id) || []).length;
            const bAvailable = (feasibility.availableByInstructor.get(b.id) || []).length;
            return aAvailable - bAvailable || b.required - a.required || a.name.localeCompare(b.name);
        });

        const maxReq = Math.max(...staffQueue.map(s => s.required), 0);
        const weights = this.getComputedWeights();
        for (let round = 0; round < maxReq; round++) {
            for (const person of staffQueue) {
                if (person.assigned >= person.required) continue;

                const possible = [];
                Object.keys(schedule).forEach(d => {
                    Object.keys(schedule[d]).forEach(t => {
                        const slotId = `${d} ${t}`;
                        if (person.unavail.includes(slotId) || person.assignments.includes(slotId)) return;

                        let score = this.scorePlacement(person, d, t);

                        possible.push({ score, d, t });
                    });
                });

                if (possible.length > 0) {
                    possible.sort((a, b) => a.score - b.score);
                    const best = possible[0];
                    schedule[best.d][best.t].push(this.makeScheduleEntry(person));
                    person.assigned++;
                    person.assignments.push(`${best.d} ${best.t}`);

                    // Progressive rendering with focus (Only in Full View)
                    const isFullView = document.body.classList.contains('full-view-mode');
                    if (isFullView) {
                        this.state.activeAssignment = { d: best.d, t: best.t, name: person.name };
                        this.render();
                        if (!this.prefersReducedMotion()) await new Promise(r => setTimeout(r, 60)); // "Eye candy" delay (slightly longer for focus)
                    }
                }
            }
        }

        // Ensure last highlight is visible before optimization
        if (document.body.classList.contains('full-view-mode') && !this.prefersReducedMotion()) {
            await new Promise(r => setTimeout(r, 400));
        }

        this.state.activeAssignment = null;
        this.state.optimizationCount = 0;

        this.ensureCoverageWithMRR();
        this.fillUnderAssigned();
        await this.optimizeSchedule();
        await this.relocateImprovements();

        console.log("Detected Core Courses:", this.state.config.coreCourses);
        this.saveHistory(); // Save initial stable state
        this.state.optimizationCount = 0;
        this.state.activeAssignment = null;
        this.render();
    }

    snapshotState() {
        return {
            schedule: JSON.parse(JSON.stringify(this.state.schedule)),
            instructors: this.state.instructors.map(i => ({
                id: i.id,
                name: i.name,
                assigned: (i.assignments || []).length,
                assignments: [...(i.assignments || [])]
            }))
        };
    }

    restoreSnapshot(snapshot) {
        this.state.schedule = JSON.parse(JSON.stringify(snapshot.schedule));
        (snapshot.instructors || []).forEach(saved => {
            const inst = this.findInstructor(saved.id || saved.name);
            if (inst) {
                inst.assignments = [...(saved.assignments || [])];
                inst.assigned = inst.assignments.length;
            }
        });
        this.state.optimizationCount = 0;
        this.state.activeAssignment = null;
        this.render();
    }

    saveHistory() {
        this.state.history.push(this.snapshotState());
        if (this.state.history.length > 50) this.state.history.shift();
        // A new action invalidates anything that was undone.
        this.state.redoStack = [];
    }

    undo() {
        if (this.state.history.length <= 1) {
            return;
        }

        // Remember the state being left so redo() can return to it.
        if (!Array.isArray(this.state.redoStack)) this.state.redoStack = [];
        this.state.redoStack.push(this.snapshotState());

        this.state.history.pop(); // Remove current
        const prev = this.state.history[this.state.history.length - 1]; // Get previous
        this.restoreSnapshot(prev);
    }

    redo() {
        if (!Array.isArray(this.state.redoStack) || !this.state.redoStack.length) return;
        const future = this.state.redoStack.pop();
        this.state.history.push(this.snapshotState());
        if (this.state.history.length > 50) this.state.history.shift();
        this.restoreSnapshot(future);
    }

    moveStaff(instructorId, oldSlotId, newSlotId) {
        if (oldSlotId === newSlotId) return;

        const instructor = this.findInstructor(instructorId);
        if (!instructor) return;

        // Ensure IDs are clean
        const cleanOldId = oldSlotId ? oldSlotId.trim() : null;
        const cleanNewId = newSlotId ? newSlotId.trim() : null;

        // Prevent double booking programmatically
        if (cleanNewId && instructor.assignments.includes(cleanNewId)) {
            return;
        }

        this.saveHistory(); // Save BEFORE moving

        // 1. Remove from old slot
        if (cleanOldId) {
            const [oldD, oldT] = cleanOldId.split(' ');
            if (this.state.schedule[oldD]?.[oldT]) {
                this.state.schedule[oldD][oldT] = this.state.schedule[oldD][oldT].filter(s => !this.entryMatchesInstructor(s, instructor));
                instructor.assignments = instructor.assignments
                    .map(id => id.trim())
                    .filter(id => id !== cleanOldId);
                instructor.assigned = instructor.assignments.length;
            }
        }

        // 2. Add to new slot
        if (cleanNewId) {
            const [newD, newT] = cleanNewId.split(' ');
            if (this.state.schedule[newD]?.[newT]) {
                this.state.schedule[newD][newT].push(this.makeScheduleEntry(instructor));
                instructor.assignments.push(cleanNewId);
                instructor.assigned = instructor.assignments.length;
            }
        }

        this.render();
    }

    removeStaffFromSlot(instructorId, slotId) {
        const instructor = this.findInstructor(instructorId);
        const cleanSlotId = slotId ? slotId.trim() : '';
        if (!instructor || !cleanSlotId) return false;

        const hasAssignment = (instructor.assignments || []).some(id => id.trim() === cleanSlotId);
        if (!hasAssignment) return false;

        const [day, time] = cleanSlotId.split(' ');
        if (!this.state.schedule[day]?.[time]) return false;

        this.saveHistory();
        this.unassignFromSlot(instructor, cleanSlotId);
        this.state.optimizationCount = 0;
        this.state.activeAssignment = null;
        this.render();
        return true;
    }

    updateInstructor(index, field, value) {
        const inst = this.state.instructors[index];
        if (!inst) return;
        if (field === 'required') {
            const num = Number(value);
            inst.required = Number.isFinite(num) ? Math.max(0, num) : 0;
            return;
        }
        if (field === 'course') {
            inst.course = value;
            const courseNorm = String(value || '').trim().toUpperCase();
            inst.isMRR = courseNorm === 'MRR' || courseNorm.startsWith('MRR/');
            return;
        }
        if (field === 'pref') {
            inst.pref = this.normalizePref(value);
            return;
        }
        inst[field] = value;
    }

    swapStaff(instructorIdA, oldSlotId, instructorIdB, newSlotId) {
        // Validation checks
        if (!instructorIdA || !instructorIdB || !oldSlotId || !newSlotId) return;
        if (oldSlotId === newSlotId) return; // Same slot

        const instA = this.findInstructor(instructorIdA);
        const instB = this.findInstructor(instructorIdB);
        if (!instA || !instB) return;

        const cleanOldId = oldSlotId.trim();
        const cleanNewId = newSlotId.trim();

        // 1. Save history before any changes
        this.saveHistory();

        // 2. Remove A from old slot && B from new slot
        const [oldD, oldT] = cleanOldId.split(' ');
        if (this.state.schedule[oldD]?.[oldT]) {
            this.state.schedule[oldD][oldT] = this.state.schedule[oldD][oldT].filter(s => !this.entryMatchesInstructor(s, instA));
            instA.assignments = instA.assignments.filter(id => id.trim() !== cleanOldId);
        }

        const [newD, newT] = cleanNewId.split(' ');
        if (this.state.schedule[newD]?.[newT]) {
            this.state.schedule[newD][newT] = this.state.schedule[newD][newT].filter(s => !this.entryMatchesInstructor(s, instB));
            instB.assignments = instB.assignments.filter(id => id.trim() !== cleanNewId);
        }

        // 3. Add A to new slot
        if (this.state.schedule[newD]?.[newT]) {
            this.state.schedule[newD][newT].push(this.makeScheduleEntry(instA));
            instA.assignments.push(cleanNewId);
        }

        // 4. Add B to old slot
        if (this.state.schedule[oldD]?.[oldT]) {
            this.state.schedule[oldD][oldT].push(this.makeScheduleEntry(instB));
            instB.assignments.push(cleanOldId);
        }

        // 5. Update assigned count for both
        instA.assigned = instA.assignments.length;
        instB.assigned = instB.assignments.length;

        this.state.optimizationCount = 0;
        this.state.activeAssignment = null;
        this.render();
    }

    addConstraint(index, slot) {
        const inst = this.state.instructors[index];
        if (inst && !inst.unavail.includes(slot)) {
            inst.unavail.push(slot);
        }
    }

    removeConstraint(index, slot) {
        const inst = this.state.instructors[index];
        if (inst) {
            inst.unavail = inst.unavail.filter(s => s !== slot);
        }
    }

    addInstructor() {
        this.state.instructors.push({
            id: null,
            name: "New Instructor",
            course: "MRR",
            sections: 1,
            unavail: [],
            isMRR: true,
            required: 1,
            pref: "No preference",
            assignments: []
        });
        this.ensureInstructorIds();
        if (this.onPreview) this.onPreview(this.state);
    }

    deleteInstructor(index) {
        if (this.state.instructors[index]) {
            this.state.instructors.splice(index, 1);
            if (this.onPreview) this.onPreview(this.state);
        }
    }

    // --- New Entry Point Logic ---

    async processSingleFile(data) {
        const issues = [];
        const instructors = [];
        (data || []).forEach((row, idx) => {
            const rowLabel = `Row ${idx + 2}`;
            if (!row || typeof row !== 'object') {
                issues.push(`${rowLabel}: not a data row — skipped.`);
                return;
            }
            if (Object.values(row).every(v => String(v == null ? '' : v).trim() === '')) return;

            const name = row.Instructor || row.Name || row.name || "";
            if (!String(name).trim()) {
                issues.push(`${rowLabel}: missing instructor name — skipped.`);
                return;
            }

            const sectionsRaw = row.Sections !== undefined ? row.Sections : row.sections;
            const sectionsNum = Number(sectionsRaw);
            const sectionsOk = sectionsRaw !== undefined && sectionsRaw !== '' && Number.isFinite(sectionsNum);
            if (sectionsRaw !== undefined && sectionsRaw !== '' && !sectionsOk) {
                issues.push(`${name}: invalid Sections value "${sectionsRaw}" — treated as 0.`);
            }

            const unavailRaw = row['Total Unavailability'] || row.unavailability || "";
            const tokens = unavailRaw ? String(unavailRaw).split(',').map(x => x.trim()).filter(Boolean) : [];
            const slotPattern = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{2}:\d{2}$/;
            const unavail = tokens.filter(x => slotPattern.test(x));
            const invalidTokens = tokens.filter(x => !slotPattern.test(x));
            if (invalidTokens.length) {
                issues.push(`${name}: unrecognized unavailability entries (${invalidTokens.join(', ')}) — ignored.`);
            }

            instructors.push({
                name: name,
                course: row.Course || row.course || "",
                sections: sectionsOk ? sectionsNum : 0,
                unavail,
                isMRR: String(row.Course || row.course || '').trim().toUpperCase().startsWith('MRR'),
                required: sectionsOk ? sectionsNum : 0,
                pref: this.normalizePref(row['Back-to-Back Preference'] || row.pref || ""),
                assignments: []
            });
        });

        this.state.instructors = instructors;
        this.state.history = [];
        this.state.redoStack = [];
        this.state.lastImportIssues = issues;
        this.state.importReport = issues.length ? {
            surveyResponses: 0, surveyPeople: 0, sectionsRead: 0,
            included: [], mrrOnly: [], skippedNotInSurvey: [], skippedLTL: [],
            skippedUndergrad: [], teachingNoSurvey: [], fuzzyMatches: [],
            ambiguousMatches: [], sectionsWithoutInstructor: [], mrrNotInSurvey: [],
            unreadableAvailability: [], duplicateResponses: [], singleFileIssues: issues
        } : null;
        this.ensureInstructorIds();
        this.syncInstructorCounts();
        this.computeCoreCourses();
        if (this.onPreview) this.onPreview(this.state);
    }

    // Roster built by department-import.js from the raw Qualtrics + UniTime exports.
    loadImportedRoster(instructors, report) {
        this.state.instructors = (instructors || []).map(inst => ({
            assignments: [],
            unavail: [],
            pref: 'No preference',
            ...inst,
            id: null
        }));
        this.state.importReport = report || null;
        this.state.history = [];
        this.state.redoStack = [];
        this.ensureInstructorIds();
        this.syncInstructorCounts();
        this.computeCoreCourses();
        if (this.onPreview) this.onPreview(this.state);
    }

    startFromEmpty() {
        this.state.importReport = null;
        this.state.instructors = [];
        this.state.history = [];
        this.state.redoStack = [];
        this.computeCoreCourses();
        if (this.onPreview) this.onPreview(this.state);
    }

    generateCSV() {
        const headers = ["Instructor", "Course", "Sections", "Back-to-Back Preference", "Total Unavailability"];
        const rows = this.state.instructors.map(inst => [
            inst.name,
            inst.course,
            inst.required,
            inst.pref,
            (inst.unavail || []).join(', ')
        ]);

        const quote = cell => `"${String(cell == null ? '' : cell).replace(/"/g, '""')}"`;
        return [headers, ...rows].map(row => row.map(quote).join(',')).join('\n');
    }

    exportSessionJSON(options = {}) {
        const instructors = JSON.parse(JSON.stringify(this.state.instructors || []));
        if (options.redactPrivate) {
            instructors.forEach(inst => {
                delete inst.email;
                delete inst.notes;
                delete inst.puid;
                delete inst.phone;
            });
        }
        const payload = {
            version: "1.0",
            timestamp: new Date().toISOString(),
            autosave: !!options.autosave,
            config: JSON.parse(JSON.stringify(this.state.config)),
            instructors,
            schedule: JSON.parse(JSON.stringify(this.state.schedule))
        };
        return JSON.stringify(payload, null, 2);
    }

    // Structural validation for session files, run before any state is touched so a
    // malformed or hand-edited file cannot leave the scheduler half-restored.
    validateSessionData(data) {
        const errors = [];
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            return ['Session file must contain a JSON object.'];
        }
        if (data.version !== undefined && data.version !== '1.0') {
            errors.push(`Unsupported session version "${data.version}" (expected 1.0).`);
        }
        if (data.config !== undefined && (typeof data.config !== 'object' || data.config === null || Array.isArray(data.config))) {
            errors.push('Session config must be an object.');
        }
        if (data.instructors !== undefined && !Array.isArray(data.instructors)) {
            errors.push('Session instructors must be a list.');
        }
        (Array.isArray(data.instructors) ? data.instructors : []).forEach((inst, idx) => {
            const label = inst && typeof inst.name === 'string' && inst.name.trim() ? inst.name : `Instructor ${idx + 1}`;
            if (!inst || typeof inst !== 'object' || Array.isArray(inst)) {
                errors.push(`Instructor ${idx + 1} is not an object.`);
                return;
            }
            if (typeof inst.name !== 'string' || !inst.name.trim()) {
                errors.push(`Instructor ${idx + 1} is missing a name.`);
            }
            if (inst.required !== undefined && (!Number.isFinite(Number(inst.required)) || Number(inst.required) < 0)) {
                errors.push(`${label} has an invalid required-hours value.`);
            }
            ['unavail', 'assignments'].forEach(field => {
                if (inst[field] !== undefined
                    && (!Array.isArray(inst[field]) || inst[field].some(v => typeof v !== 'string'))) {
                    errors.push(`${label} has an invalid ${field} list.`);
                }
            });
        });
        if (data.schedule !== undefined) {
            if (typeof data.schedule !== 'object' || data.schedule === null || Array.isArray(data.schedule)) {
                errors.push('Session schedule must be an object keyed by day.');
            } else {
                Object.entries(data.schedule).forEach(([day, times]) => {
                    if (typeof times !== 'object' || times === null || Array.isArray(times)) {
                        errors.push(`Schedule day "${day}" must be an object keyed by time.`);
                        return;
                    }
                    Object.entries(times).forEach(([time, entries]) => {
                        if (!Array.isArray(entries)) {
                            errors.push(`Schedule ${day} ${time} must be a list of assignments.`);
                        } else if (entries.some(e => !e || typeof e !== 'object' || typeof e.name !== 'string')) {
                            errors.push(`Schedule ${day} ${time} contains an assignment without a name.`);
                        }
                    });
                });
            }
        }
        return errors;
    }

    importSessionJSON(jsonData) {
        let data = jsonData;
        if (typeof jsonData === 'string') {
            try {
                data = JSON.parse(jsonData);
            } catch (err) {
                console.error("Invalid JSON session data", err);
                this.lastImportError = 'Failed to parse the session file as JSON.';
                return false;
            }
        }

        const errors = this.validateSessionData(data);
        if (errors.length) {
            this.lastImportError = errors.slice(0, 5).join(' ')
                + (errors.length > 5 ? ` (+${errors.length - 5} more problems)` : '');
            return false;
        }
        this.lastImportError = null;

        if (data.config) {
            const savedConfig = JSON.parse(JSON.stringify(data.config));
            const mergedPotential = Array.from(new Set([
                ...(this.state.config.potentialCore || []),
                ...(savedConfig.potentialCore || [])
            ]));
            const mergedCustom = Array.from(new Set([
                ...(this.state.config.customCoreCourses || []),
                ...(savedConfig.customCoreCourses || [])
            ]));
            if (savedConfig.weights) {
                this.state.config.weights = {
                    ...this.state.config.weights,
                    ...savedConfig.weights
                };
            }
            this.state.config = {
                ...this.state.config,
                ...savedConfig,
                weights: this.state.config.weights,
                potentialCore: mergedPotential,
                customCoreCourses: mergedCustom,
                selectedCoreCourses: Array.isArray(savedConfig.selectedCoreCourses)
                    ? savedConfig.selectedCoreCourses
                    : (Array.isArray(savedConfig.coreCourses) && savedConfig.coreCourses.length > 0 ? savedConfig.coreCourses : this.state.config.selectedCoreCourses)
            };
        }

        if (Array.isArray(data.instructors)) {
            this.state.instructors = data.instructors.map(inst => ({
                ...inst,
                unavail: Array.isArray(inst.unavail) ? [...inst.unavail] : [],
                assignments: Array.isArray(inst.assignments) ? [...inst.assignments] : [],
                required: Number.isFinite(Number(inst.required)) ? Number(inst.required) : 0,
                pref: this.normalizePref(inst.pref),
                isMRR: typeof inst.isMRR === 'boolean'
                    ? inst.isMRR
                    : String(inst.course || '').trim().toUpperCase().startsWith('MRR')
            }));
        } else {
            this.state.instructors = [];
        }

        this.ensureInstructorIds();

        if (data.schedule && typeof data.schedule === 'object') {
            this.state.schedule = JSON.parse(JSON.stringify(data.schedule));
        } else {
            this.state.schedule = {};
        }

        this.hydrateLegacyScheduleEntries();
        this.syncInstructorCounts();
        this.state.importReport = null;
        this.state.history = [];
        this.state.redoStack = [];
        this.computeCoreCourses();
        this.saveHistory();

        if (this.onImportSession) {
            this.onImportSession(this.state);
        }

        if (this.onRender) {
            this.onRender(this.state);
        }
        return true;
    }

    // --- UI Rendering ---
    async optimizeSchedule() {
        const { slots } = this.state.config;
        const isFullView = document.body.classList.contains('full-view-mode');
        let improved = true;
        let iterations = 0;
        const maxIterations = 2; // Limit passes to prevent infinite loops || long waits
        let totalSwaps = 0;

        while (improved && iterations < maxIterations) {
            improved = false;
            iterations++;

            for (let i = 0; i < this.state.instructors.length; i++) {
                for (let j = i + 1; j < this.state.instructors.length; j++) {
                    const instA = this.state.instructors[i];
                    const instB = this.state.instructors[j];

                    for (let aIdx = 0; aIdx < instA.assignments.length; aIdx++) {
                        for (let bIdx = 0; bIdx < instB.assignments.length; bIdx++) {
                            const slotA = instA.assignments[aIdx];
                            const slotB = instB.assignments[bIdx];

                            if (slotA === slotB) continue;

                            const [dA, tA] = slotA.split(' ');
                            const [dB, tB] = slotB.split(' ');

                            // Check constraints
                            if (instA.unavail.includes(slotB) || instB.unavail.includes(slotA)) continue;
                            if (instA.assignments.includes(slotB) || instB.assignments.includes(slotA)) continue;

                            // Calculate scores
                            const scoreCurrent = this.getAssignmentQuality(instA, dA, tA) + this.getAssignmentQuality(instB, dB, tB);

                            // Temporary swap for scoring
                            const instA_assignments_orig = [...instA.assignments];
                            const instB_assignments_orig = [...instB.assignments];
                            instA.assignments[aIdx] = slotB;
                            instB.assignments[bIdx] = slotA;

                            // coverage guard: avoid creating gaps without MRR
                            const slotAEntries = this.state.schedule[dA][tA].filter(s => !this.entryMatchesInstructor(s, instA)).concat([this.makeScheduleEntry(instB)]);
                            const slotBEntries = this.state.schedule[dB][tB].filter(s => !this.entryMatchesInstructor(s, instB)).concat([this.makeScheduleEntry(instA)]);
                            const missingA = this.getMissingCoreForEntries(slotAEntries);
                            const missingB = this.getMissingCoreForEntries(slotBEntries);
                            const hasMRRA = slotAEntries.some(e => e.isMRR);
                            const hasMRRB = slotBEntries.some(e => e.isMRR);
                            const coverageOk = !(missingA.length > 0 && !hasMRRA) && !(missingB.length > 0 && !hasMRRB);

                            const scoreSwapped = this.getAssignmentQuality(instA, dB, tB) + this.getAssignmentQuality(instB, dA, tA);

                            if (coverageOk && scoreSwapped < scoreCurrent) {
                                // Keep swap - update state schedule array as well
                                this.state.schedule[dA][tA] = this.state.schedule[dA][tA].filter(s => !this.entryMatchesInstructor(s, instA));
                                this.state.schedule[dA][tA].push(this.makeScheduleEntry(instB));

                                this.state.schedule[dB][tB] = this.state.schedule[dB][tB].filter(s => !this.entryMatchesInstructor(s, instB));
                                this.state.schedule[dB][tB].push(this.makeScheduleEntry(instA));

                                improved = true;
                                totalSwaps++;

                                if (isFullView) {
                                    this.state.activeAssignment = { d: dB, t: tB, name: instA.name };
                                    this.state.optimizationCount = totalSwaps;
                                    this.render();
                                    if (!this.prefersReducedMotion()) await new Promise(r => setTimeout(r, 40));
                                }
                            } else {
                                // Revert
                                instA.assignments = instA_assignments_orig;
                                instB.assignments = instB_assignments_orig;
                            }
                        }
                    }
                }
            }
        }
        this.state.activeAssignment = null;
        this.state.optimizationCount = totalSwaps;
        this.render();
    }

    // Local search: try moving a single existing assignment to a better slot
    // (where a pairwise swap is not needed). Moves that would leave a slot with
    // missing required courses and no MRR cover are rejected. Bounded to two
    // passes; each accepted move strictly improves the shared placement score.
    async relocateImprovements() {
        const isFullView = typeof document !== 'undefined' && document.body
            && document.body.classList && document.body.classList.contains('full-view-mode');
        const reduced = this.prefersReducedMotion();
        let improved = true;
        let passes = 0;
        let totalMoves = 0;

        while (improved && passes < 2) {
            improved = false;
            passes++;

            for (const person of this.state.instructors) {
                for (const slotId of [...(person.assignments || [])]) {
                    const [d, t] = slotId.split(' ');
                    if (!this.state.schedule[d] || !this.state.schedule[d][t]) continue;
                    const currentEntries = this.state.schedule[d][t];
                    const currentScore = this.getAssignmentQuality(person, d, t);

                    const originEntries = currentEntries.filter(e => !this.entryMatchesInstructor(e, person));
                    const originMissing = this.getMissingCoreForEntries(originEntries);
                    const originBlocked = originMissing.length > 0 && !originEntries.some(e => e.isMRR);

                    let best = null;
                    for (const nd of this.state.config.days) {
                        for (const nt of this.getSlotsForDay(nd)) {
                            const target = `${nd} ${nt}`;
                            if (target === slotId) continue;
                            if ((person.unavail || []).includes(target)) continue;
                            if ((person.assignments || []).includes(target)) continue;
                            const candScore = this.getAssignmentQuality(person, nd, nt);
                            if (candScore < currentScore && (!best || candScore < best.score)) {
                                best = { d: nd, t: nt, score: candScore };
                            }
                        }
                    }
                    if (!best || originBlocked) continue;

                    this.unassignFromSlot(person, slotId);
                    this.state.schedule[best.d][best.t].push(this.makeScheduleEntry(person));
                    person.assignments.push(`${best.d} ${best.t}`);
                    this.syncInstructorCounts();
                    improved = true;
                    totalMoves++;

                    if (isFullView) {
                        this.state.activeAssignment = { d: best.d, t: best.t, name: person.name };
                        this.render();
                        if (!reduced) await new Promise(r => setTimeout(r, 40));
                    }
                }
            }
        }

        this.state.optimizationCount = (this.state.optimizationCount || 0) + totalMoves;
        this.state.activeAssignment = null;
    }

    getAssignmentQuality(person, d, t) {
        const entries = (this.state.schedule[d] && this.state.schedule[d][t]) || [];
        return this.scorePlacement(person, d, t, {
            entries,
            diversityEntries: entries.filter(e => !this.entryMatchesInstructor(e, person)),
            // Swap/relocation evaluation guards core coverage explicitly
            // (see optimizeSchedule/relocateImprovements), so the expensive
            // coverage term is only scored during greedy assignment.
            includeCoverage: false
        });
    }

    render() {
        // This will be overridden by the UI handler to update the DOM
        if (this.onRender) this.onRender(this.state);
    }
}

// Global instance
window.scheduler = new ShiftHappensScheduler();
