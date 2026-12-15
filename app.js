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
            changeRequests: [],
            changeLog: [],
            baselineSchedule: null,
            baselineAt: null,
            nextInstructorId: 1,
            config: {
                halfHourCourses: ['MA 15800', 'MA 16010', 'MA 16020'],
                potentialCore: ['MA 15300', 'MA 15800', 'MA 16010', 'MA 16020', 'MA 16100', 'MA 16200', 'MA 26100', 'MA 16500', 'MA 16600'],
                customCoreCourses: [],
                selectedCoreCourses: null, // null = auto-detect from data; Array = user explicit selection
                coreCourses: [], // Active required core courses found/selected for coverage
                courseTargets: {}, // Desired coverage count per core course per slot (soft, default 1)
                slotTargetTotal: null, // Desired total staff per slot (soft preference, null = off)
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
            const np = this.normalizeCourse(person.course);
            const isCore = np && (this.state.config.coreCourses || []).some(core => {
                const nc = this.normalizeCourse(core);
                return nc && (np.includes(nc) || nc.includes(np));
            });
            if (isCore && missing.some(m => {
                const nm = this.normalizeCourse(m);
                return nm && (np.includes(nm) || nm.includes(np));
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

        // Soft staffing target for the slot (preference, not a cap): reward
        // filling toward the target, penalize piling past it.
        const slotTarget = Number(this.state.config.slotTargetTotal);
        if (Number.isFinite(slotTarget) && this.state.config.slotTargetTotal != null) {
            if (entries.length < slotTarget) score -= 40;
            else score += 80 * (entries.length - slotTarget + 1);
        }

        // Soft per-person slot preferences (preferred/avoid are distinct
        // from hard unavailability, which is always excluded beforehand).
        if ((person.preferredSlots || []).includes(`${d} ${t}`)) score -= 250;
        if ((person.avoidSlots || []).includes(`${d} ${t}`)) score += 250;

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

    // --- Change requests, assignment plans, baseline diff ---
    // A "plan" is a staged, validated set of assignment changes for a subset of
    // instructors ({ assignmentsByInstructor: { id: [slotId, ...] } }). Plans are
    // previewed first (summarizeAssignmentPlan) and applied atomically
    // (applyAssignmentPlan) so multi-person trades never land half-done.

    createChangeRequest(data = {}) {
        const stamp = Date.now().toString(36);
        let id = data.id || `req-${stamp}`;
        let suffix = 2;
        while ((this.state.changeRequests || []).some(r => r.id === id)) id = `req-${stamp}-${suffix++}`;
        const req = {
            id,
            title: String(data.title || ''),
            type: ['direct', 'cycle', 'group', 'finder'].includes(data.type) ? data.type : 'direct',
            status: ['new', 'reviewing', 'applied', 'rejected'].includes(data.status) ? data.status : 'new',
            participants: Array.isArray(data.participants) ? [...data.participants] : [],
            entries: Array.isArray(data.entries)
                ? data.entries.map(e => ({ instructorId: e && e.instructorId, slotId: e && e.slotId }))
                : [],
            groupTargetCounts: (data.groupTargetCounts && typeof data.groupTargetCounts === 'object')
                ? { ...data.groupTargetCounts } : {},
            preferredSlotsByInstructor: (data.preferredSlotsByInstructor && typeof data.preferredSlotsByInstructor === 'object')
                ? JSON.parse(JSON.stringify(data.preferredSlotsByInstructor)) : {},
            avoidSlotsByInstructor: (data.avoidSlotsByInstructor && typeof data.avoidSlotsByInstructor === 'object')
                ? JSON.parse(JSON.stringify(data.avoidSlotsByInstructor)) : {},
            includeEmpty: !!data.includeEmpty,
            desiredSlots: Array.isArray(data.desiredSlots) ? [...data.desiredSlots] : [],
            groupCurrentSlots: Array.isArray(data.groupCurrentSlots) ? [...data.groupCurrentSlots] : [],
            notes: String(data.notes || ''),
            createdAt: data.createdAt || new Date().toISOString(),
            resolvedAt: data.resolvedAt || null
        };
        if (!Array.isArray(this.state.changeRequests)) this.state.changeRequests = [];
        this.state.changeRequests.push(req);
        return req;
    }

    summarizeAssignmentPlan(assignmentsByInstructor) {
        const affectedIds = Object.keys(assignmentsByInstructor || {});
        const affected = affectedIds
            .map(id => this.findInstructor(id))
            .filter(Boolean);

        const countGaps = scheduleObj => {
            let gaps = 0;
            const gapSlots = [];
            (this.state.config.days || []).forEach(day => {
                this.getSlotsForDay(day).forEach(time => {
                    const entries = (scheduleObj[day] && scheduleObj[day][time]) || [];
                    if (this.getCoverageDeficit(entries) > 0) {
                        gaps++;
                        gapSlots.push(`${day} ${time}`);
                    }
                });
            });
            return { gaps, gapSlots };
        };

        const clone = JSON.parse(JSON.stringify(this.state.schedule || {}));
        affected.forEach(inst => {
            Object.values(clone).forEach(dayObj => {
                Object.values(dayObj || {}).forEach(entries => {
                    const kept = entries.filter(e => !this.entryMatchesInstructor(e, inst));
                    entries.length = 0;
                    entries.push(...kept);
                });
            });
        });
        const invalidSlots = [];
        affected.forEach(inst => {
            (assignmentsByInstructor[inst.id] || []).forEach(slotId => {
                const [d, t] = String(slotId).split(' ');
                if (!clone[d] || !Array.isArray(clone[d][t])) { invalidSlots.push(slotId); return; }
                clone[d][t].push(this.makeScheduleEntry(inst));
            });
        });

        const before = countGaps(this.state.schedule || {});
        const after = countGaps(clone);
        const beforeGapSlots = new Set(before.gapSlots);

        const qualityOn = (scheduleObj, person, slotId, assignmentsList) => {
            const [d, t] = String(slotId).split(' ');
            const entries = (scheduleObj[d] && scheduleObj[d][t]) || [];
            return this.scorePlacement(person, d, t, {
                entries,
                diversityEntries: entries.filter(e => !this.entryMatchesInstructor(e, person)),
                assignments: assignmentsList || [],
                includeCoverage: false
            });
        };

        let qualityBefore = 0;
        let qualityAfter = 0;
        const conflicts = [];
        const hours = affected.map(inst => {
            const beforeList = [...(inst.assignments || [])];
            const afterList = [...(assignmentsByInstructor[inst.id] || [])];
            const union = [...new Set([...beforeList, ...afterList])];
            union.forEach(slotId => {
                if (beforeList.includes(slotId)) qualityBefore += qualityOn(this.state.schedule, inst, slotId, beforeList);
                if (afterList.includes(slotId)) qualityAfter += qualityOn(clone, inst, slotId, afterList);
            });
            afterList.forEach(slotId => {
                if (!beforeList.includes(slotId) && (inst.unavail || []).includes(slotId)) {
                    conflicts.push({ instructorId: inst.id, name: inst.name, slotId });
                }
            });
            return {
                instructorId: inst.id, name: inst.name, course: inst.course,
                before: beforeList.length, after: afterList.length, required: inst.required || 0
            };
        });

        return {
            invalidSlots,
            conflicts,
            hours,
            coverageGapsBefore: before.gaps,
            coverageGapsAfter: after.gaps,
            newGapSlots: after.gapSlots.filter(s => !beforeGapSlots.has(s)),
            qualityBefore,
            qualityAfter,
            qualityDelta: qualityAfter - qualityBefore
        };
    }

    buildAssignmentPlan({ requestId = null, title = '', kind = 'plan', assignmentsByInstructor = {} } = {}) {
        this.lastPlanError = null;
        const affectedIds = Object.keys(assignmentsByInstructor || {});
        if (!affectedIds.length) {
            this.lastPlanError = 'A plan needs at least one instructor.';
            return null;
        }
        const cleanTargets = {};
        for (const id of affectedIds) {
            const inst = this.findInstructor(id);
            if (!inst) { this.lastPlanError = `Unknown instructor "${id}".`; return null; }
            const targets = assignmentsByInstructor[id];
            if (!Array.isArray(targets) || targets.some(t => typeof t !== 'string')) {
                this.lastPlanError = `${inst.name} has an invalid assignment list.`;
                return null;
            }
            if (new Set(targets).size !== targets.length) {
                this.lastPlanError = `${inst.name} would be assigned twice to the same slot.`;
                return null;
            }
            cleanTargets[inst.id] = [...targets];
        }

        const changes = [];
        affectedIds.forEach(id => {
            const inst = this.findInstructor(id);
            const beforeList = inst.assignments || [];
            const afterList = cleanTargets[inst.id];
            beforeList.filter(s => !afterList.includes(s)).forEach(slotId => {
                changes.push({ instructorId: inst.id, name: inst.name, fromSlotId: slotId, toSlotId: null });
            });
            afterList.filter(s => !beforeList.includes(s)).forEach(slotId => {
                changes.push({ instructorId: inst.id, name: inst.name, fromSlotId: null, toSlotId: slotId });
            });
        });

        const metrics = this.summarizeAssignmentPlan(cleanTargets);
        if (metrics.invalidSlots.length) {
            this.lastPlanError = `Unknown slot(s): ${metrics.invalidSlots.join(', ')}.`;
            return null;
        }

        const warnings = [];
        metrics.conflicts.forEach(c => {
            warnings.push({
                type: 'unavailable', severity: 'warning', instructorId: c.instructorId, slotId: c.slotId,
                message: `${c.name} is unavailable at ${c.slotId} — assigning needs an override.`
            });
        });
        metrics.newGapSlots.forEach(slotId => {
            warnings.push({
                type: 'coverage', severity: 'warning', slotId,
                message: `${slotId} would lose required-course cover with no MRR present.`
            });
        });

        return {
            requestId, title, kind,
            assignmentsByInstructor: cleanTargets,
            changes, warnings, metrics,
            createdAt: new Date().toISOString()
        };
    }

    // Direct (2-person) and cyclic (3+-person) trades: entries are ordered
    // [{ instructorId, slotId }]; each person receives the next person's slot.
    buildRotationPlan({ requestId = null, title = '', entries = [] } = {}) {
        this.lastPlanError = null;
        if (!Array.isArray(entries) || entries.length < 2) {
            this.lastPlanError = 'A trade needs at least two assignments.';
            return null;
        }
        const seenPeople = new Set();
        const seenSlots = new Set();
        for (const entry of entries) {
            const inst = entry && this.findInstructor(entry.instructorId);
            if (!inst) { this.lastPlanError = 'Every row of a trade needs a staff member.'; return null; }
            if (seenPeople.has(inst.id)) { this.lastPlanError = `${inst.name} appears twice in this trade.`; return null; }
            seenPeople.add(inst.id);
            if (seenSlots.has(entry.slotId)) { this.lastPlanError = `${entry.slotId} appears twice in this trade.`; return null; }
            seenSlots.add(entry.slotId);
            if (!(inst.assignments || []).includes(entry.slotId)) {
                this.lastPlanError = `${inst.name} is not currently assigned to ${entry.slotId}.`;
                return null;
            }
        }
        const assignmentsByInstructor = {};
        entries.forEach((entry, idx) => {
            const inst = this.findInstructor(entry.instructorId);
            const receivedSlot = entries[(idx + 1) % entries.length].slotId;
            // A trade exchanges only the listed slots: every other current
            // assignment is preserved exactly as-is.
            assignmentsByInstructor[inst.id] = (inst.assignments || []).map(slot =>
                slot === entry.slotId ? receivedSlot : slot);
        });
        const plan = this.buildAssignmentPlan({
            requestId, title,
            kind: entries.length === 2 ? 'direct' : 'cycle',
            assignmentsByInstructor
        });
        if (plan) {
            // Trades should normally stay within one course: warn (don't
            // block) when a receiving instructor and the person whose slot
            // they take share no assigned course.
            const courseTokens = inst => String(inst.course || '')
                .split('/').map(c => this.normalizeCourse(c)).filter(Boolean);
            const sharesCourse = (a, b) => {
                const bTokens = courseTokens(b);
                return courseTokens(a).some(token => bTokens.includes(token));
            };
            const warnedPairs = new Set();
            const isMrrPerson = inst => !!inst.isMRR || courseTokens(inst).includes('MRR');
            entries.forEach((entry, idx) => {
                const receiver = this.findInstructor(entry.instructorId);
                const giverEntry = entries[(idx + 1) % entries.length];
                const giver = this.findInstructor(giverEntry.instructorId);
                const pairKey = [receiver.id, giver.id].sort().join('|');
                if (warnedPairs.has(pairKey)) return;
                warnedPairs.add(pairKey);
                const receiverIsMrr = isMrrPerson(receiver);
                const giverIsMrr = isMrrPerson(giver);
                if (receiverIsMrr !== giverIsMrr) {
                    // MRR staff cover whichever required course a slot is
                    // missing, so a course difference is expected — point
                    // it out informationally instead of warning.
                    const mrrPerson = receiverIsMrr ? receiver : giver;
                    const otherPerson = receiverIsMrr ? giver : receiver;
                    plan.warnings.push({
                        type: 'course-mismatch-mrr', severity: 'info',
                        instructorId: receiver.id, slotId: giverEntry.slotId,
                        message: `${mrrPerson.name} is MRR staff — the course they cover is assigned dynamically per slot, so crossing ${otherPerson.name}'s course (${otherPerson.course || 'no course listed'}) is expected.`
                    });
                } else if (!receiverIsMrr && !sharesCourse(receiver, giver)) {
                    plan.warnings.push({
                        type: 'course-mismatch', severity: 'warning',
                        instructorId: receiver.id, slotId: giverEntry.slotId,
                        message: `${receiver.name} (${receiver.course || 'no course listed'}) and ${giver.name} (${giver.course || 'no course listed'}) are not assigned to the same course — this trade crosses courses.`
                    });
                }
            });
        }
        return plan;
    }

    appendChangeLog(entry) {
        if (!Array.isArray(this.state.changeLog)) this.state.changeLog = [];
        this.state.changeLog.push({
            timestamp: new Date().toISOString(),
            requestId: entry.requestId || null,
            title: entry.title || '',
            kind: entry.kind || 'plan',
            changes: (entry.changes || []).map(c => ({
                instructorId: c.instructorId, name: c.name,
                fromSlotId: c.fromSlotId || null, toSlotId: c.toSlotId || null
            })),
            overrideSlots: entry.overrideSlots || []
        });
    }

    // Apply a prepared plan atomically: validate everything first, take one
    // history snapshot, then rewrite only the affected instructors.
    applyAssignmentPlan(plan, options = {}) {
        this.lastPlanError = null;
        if (!plan || typeof plan !== 'object' || !plan.assignmentsByInstructor) {
            this.lastPlanError = 'No plan to apply.';
            return false;
        }
        const affectedIds = Object.keys(plan.assignmentsByInstructor);
        if (!affectedIds.length) { this.lastPlanError = 'This plan changes nothing.'; return false; }

        const violations = [];
        affectedIds.forEach(id => {
            const inst = this.findInstructor(id);
            if (!inst) { violations.push(`Unknown instructor "${id}".`); return; }
            const targets = plan.assignmentsByInstructor[id];
            if (!Array.isArray(targets)) { violations.push(`${inst.name} has an invalid assignment list.`); return; }
            if (new Set(targets).size !== targets.length) violations.push(`${inst.name} would be double-booked.`);
            targets.forEach(slotId => {
                const [d, t] = String(slotId).split(' ');
                if (!this.state.schedule[d] || !Array.isArray(this.state.schedule[d][t])) {
                    violations.push(`${slotId} is not an active slot.`);
                } else if ((inst.unavail || []).includes(slotId) && !options.allowUnavailable) {
                    violations.push(`${inst.name} is unavailable at ${slotId}.`);
                }
            });
        });
        if (violations.length) {
            this.lastPlanError = violations.slice(0, 5).join(' ');
            return false;
        }

        const overrideSlots = (plan.metrics && plan.metrics.conflicts)
            ? plan.metrics.conflicts.map(c => `${c.name} @ ${c.slotId}`)
            : [];

        this.saveHistory();
        const affected = affectedIds.map(id => this.findInstructor(id)).filter(Boolean);
        affected.forEach(inst => {
            [...(inst.assignments || [])].forEach(slotId => this.unassignFromSlot(inst, slotId));
        });
        affected.forEach(inst => {
            const targets = plan.assignmentsByInstructor[inst.id] || [];
            targets.forEach(slotId => {
                const [d, t] = slotId.split(' ');
                this.state.schedule[d][t].push(this.makeScheduleEntry(inst));
                inst.assignments.push(slotId);
            });
        });
        this.syncInstructorCounts();
        this.state.optimizationCount = 0;
        this.state.activeAssignment = null;
        this.appendChangeLog({
            requestId: plan.requestId, title: plan.title, kind: plan.kind,
            changes: plan.changes || [], overrideSlots
        });
        if (plan.requestId) {
            const linked = (this.state.changeRequests || []).find(r => r.id === plan.requestId);
            if (linked && linked.status !== 'applied') {
                linked.status = 'applied';
                linked.resolvedAt = new Date().toISOString();
            }
        }
        this.render();
        return true;
    }

    // Group reshuffle: rearrange a subset of instructors over a pool of slots
    // (their current slots by default, optionally a requested wish-list pool
    // and/or empty slots). Returns up to three distinct candidate plans,
    // best first, never mutating state.
    generateGroupReshuffle(options = {}) {
        this.lastPlanError = null;
        const participantIds = [...new Set(options.instructorIds || [])];
        const participants = participantIds.map(id => this.findInstructor(id)).filter(Boolean);
        if (!participants.length) {
            this.lastPlanError = 'Select at least one staff member to reshuffle.';
            return { candidates: [], warnings: [] };
        }
        const participantIdSet = new Set(participants.map(p => p.id));
        const avoidById = options.avoidByInstructor || {};
        const preferredById = options.preferredByInstructor || {};
        const targetOf = inst => {
            const raw = options.targetCounts ? Number(options.targetCounts[inst.id]) : NaN;
            const wanted = Number.isFinite(raw) ? Math.trunc(raw) : (inst.assignments || []).length;
            return Math.max(0, wanted);
        };
        const isActiveSlot = slotId => {
            const [d, t] = String(slotId).split(' ');
            return (this.state.config.days || []).includes(d) && this.getSlotsForDay(d).includes(t);
        };

        const pool = new Set();
        const warnings = [];
        const desired = (options.desiredSlots || []).filter(s => typeof s === 'string' && s.trim());
        desired.forEach(s => { if (isActiveSlot(s)) pool.add(s); else warnings.push({ type: 'invalid-slot', severity: 'warning', message: `Wish-list slot "${s}" is not an active slot — ignored.` }); });
        if (!desired.length) {
            participants.forEach(p => (p.assignments || []).forEach(s => pool.add(s)));
        }
        if (options.includeEmpty) {
            (this.state.config.days || []).forEach(d => {
                this.getSlotsForDay(d).forEach(t => {
                    if (!(this.state.schedule[d]?.[t] || []).length) pool.add(`${d} ${t}`);
                });
            });
        }
        const poolList = [...pool];
        const slotParts = slotId => { const [d, t] = slotId.split(' '); return [d, t]; };
        const isFeasible = (inst, slotId) =>
            !(inst.unavail || []).includes(slotId) && !(avoidById[inst.id] || []).includes(slotId);

        const baseEntriesFor = slotId => {
            const [d, t] = slotParts(slotId);
            return ((this.state.schedule[d] && this.state.schedule[d][t]) || [])
                .filter(e => !participantIdSet.has(e.instructorId) && !participants.some(p => this.entryMatchesInstructor(e, p)));
        };

        const buildCandidate = (orderMode, jitter) => {
            const planned = new Map(participants.map(p => [p.id, []]));
            const plannedBySlot = new Map();
            const used = new Set();
            const hash = str => { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0; return h; };
            const jitterFor = (inst, slotId) => jitter ? (hash(`${inst.id}|${slotId}|${orderMode}`) % 1000) / 1000 * jitter : 0;

            const scoreFor = (inst, slotId) => {
                const [d, t] = slotParts(slotId);
                const entries = [...baseEntriesFor(slotId), ...(plannedBySlot.get(slotId) || [])];
                let score = this.scorePlacement(inst, d, t, {
                    entries, assignments: planned.get(inst.id), includeCoverage: true
                });
                if ((preferredById[inst.id] || []).includes(slotId)) score -= 5000;
                if ((inst.preferredSlots || []).includes(slotId)) score -= 250;
                if ((inst.avoidSlots || []).includes(slotId)) score += 250;
                // A reshuffle should actually rearrange: reward moving to a
                // slot the person does not already hold.
                if (!(inst.assignments || []).includes(slotId)) score -= 120;
                return score + jitterFor(inst, slotId);
            };

            const feasibleCount = inst => poolList.filter(s => !used.has(s) && isFeasible(inst, s)).length;
            const ordered = [...participants].sort((a, b) => {
                if (orderMode === 'largest') return targetOf(b) - targetOf(a) || feasibleCount(a) - feasibleCount(b);
                if (orderMode === 'name') return a.name.localeCompare(b.name);
                return feasibleCount(a) - feasibleCount(b) || targetOf(b) - targetOf(a);
            });

            let progress = true;
            while (progress) {
                progress = false;
                for (const inst of ordered) {
                    if (planned.get(inst.id).length >= targetOf(inst)) continue;
                    const optionsFor = poolList
                        .filter(s => !used.has(s) && isFeasible(inst, s))
                        .map(s => ({ slotId: s, score: scoreFor(inst, s) }))
                        .sort((x, y) => x.score - y.score);
                    if (!optionsFor.length) continue;
                    const chosen = optionsFor[0].slotId;
                    planned.get(inst.id).push(chosen);
                    used.add(chosen);
                    if (!plannedBySlot.has(chosen)) plannedBySlot.set(chosen, []);
                    plannedBySlot.get(chosen).push(this.makeScheduleEntry(inst));
                    progress = true;
                }
            }

            // Local improvement: pairwise swaps and moves to unused pool slots.
            const planTotal = () => {
                let total = 0;
                participants.forEach(inst => {
                    (planned.get(inst.id) || []).forEach(slotId => {
                        const [d, t] = slotParts(slotId);
                        const entries = [...baseEntriesFor(slotId),
                            ...participants.filter(p => (planned.get(p.id) || []).includes(slotId)).map(p => this.makeScheduleEntry(p))];
                        total += this.scorePlacement(inst, d, t, {
                            entries,
                            diversityEntries: entries.filter(e => !this.entryMatchesInstructor(e, inst)),
                            assignments: planned.get(inst.id),
                            includeCoverage: false
                        });
                        if ((preferredById[inst.id] || []).includes(slotId)) total -= 5000;
                        if ((inst.preferredSlots || []).includes(slotId)) total -= 250;
                        if ((inst.avoidSlots || []).includes(slotId)) total += 250;
                        if (!(inst.assignments || []).includes(slotId)) total -= 120;
                    });
                });
                return total;
            };

            // Local improvement re-scores the whole plan per tentative move,
            // so only run it for small groups (the common case); large
            // selections rely on the greedy construction alone.
            const totalPlanned = participants.reduce((sum, p) => sum + (planned.get(p.id) || []).length, 0);
            for (let pass = 0; pass < (totalPlanned <= 24 ? 2 : 0); pass++) {
                let improved = false;
                const current = planTotal();
                // Moves to unused pool slots first (matters when the pool is
                // larger than the total target hours, e.g. includeEmpty).
                outerMove:
                for (const inst of participants) {
                    for (const slotId of [...(planned.get(inst.id) || [])]) {
                        const plannedSlots = new Set(participants.flatMap(p => planned.get(p.id) || []));
                        for (const candidate of poolList) {
                            if (plannedSlots.has(candidate) || !isFeasible(inst, candidate)) continue;
                            const list = planned.get(inst.id);
                            const idx = list.indexOf(slotId);
                            if (idx === -1) continue;
                            list[idx] = candidate;
                            if (planTotal() < current - 1e-9) { improved = true; break outerMove; }
                            list[idx] = slotId;
                        }
                    }
                }
                if (improved) continue;
                outer:
                for (let i = 0; i < participants.length; i++) {
                    for (let j = i; j < participants.length; j++) {
                        const a = participants[i];
                        const b = participants[j];
                        for (const slotA of [...(planned.get(a.id) || [])]) {
                            for (const slotB of [...(planned.get(b.id) || [])]) {
                                if (a === b) {
                                    if (slotA >= slotB) continue;
                                } else if (slotA === slotB) continue;
                                if (a !== b && (!isFeasible(a, slotB) || !isFeasible(b, slotA))) continue;
                                const aList = planned.get(a.id);
                                const bList = planned.get(b.id);
                                const ia = aList.indexOf(slotA);
                                const ib = bList.indexOf(slotB);
                                if (ia === -1 || ib === -1) continue;
                                aList[ia] = slotB; bList[ib] = slotA;
                                if (planTotal() < current - 1e-9) { improved = true; break outer; }
                                aList[ia] = slotA; bList[ib] = slotB;
                            }
                        }
                    }
                }
                if (!improved) break;
            }

            const assignmentsByInstructor = {};
            participants.forEach(p => { assignmentsByInstructor[p.id] = [...planned.get(p.id)].sort(); });
            const shortfall = participants
                .filter(p => (planned.get(p.id) || []).length < targetOf(p))
                .map(p => `${p.name} gets ${(planned.get(p.id) || []).length} of ${targetOf(p)} requested hours`);
            return { assignmentsByInstructor, quality: planTotal(), shortfall };
        };

        const variants = [
            { mode: 'constrained', jitter: 0 },
            { mode: 'largest', jitter: 3 },
            { mode: 'name', jitter: 7 }
        ];
        const seen = new Set();
        const candidates = [];
        variants.forEach(variant => {
            const built = buildCandidate(variant.mode, variant.jitter);
            const signature = JSON.stringify(Object.entries(built.assignmentsByInstructor).sort());
            if (seen.has(signature)) return;
            seen.add(signature);
            const plan = this.buildAssignmentPlan({
                requestId: options.requestId || null,
                title: options.title || '',
                kind: 'group',
                assignmentsByInstructor: built.assignmentsByInstructor
            });
            if (!plan) return;
            plan.quality = built.quality;
            plan.shortfall = built.shortfall;
            built.shortfall.forEach(message => {
                plan.warnings.push({ type: 'shortfall', severity: 'warning', message });
            });
            candidates.push(plan);
        });
        candidates.sort((a, b) => a.quality - b.quality || a.shortfall.length - b.shortfall.length);

        if (!candidates.length) {
            this.lastPlanError = 'No feasible reshuffle found for this group and slot pool.';
        }
        return { candidates, warnings };
    }

    // Ranked candidates to fill one slot (for the "fill this slot" finder).
    getFillCandidates(slotId) {
        const clean = String(slotId || '').trim();
        const [d, t] = clean.split(' ');
        if (!this.state.schedule[d] || !Array.isArray(this.state.schedule[d][t])) return null;
        const candidates = (this.state.instructors || [])
            .filter(inst => !(inst.assignments || []).includes(clean))
            .map(inst => ({
                instructorId: inst.id, name: inst.name, course: inst.course, isMRR: !!inst.isMRR,
                required: inst.required || 0, assigned: (inst.assignments || []).length,
                remaining: (inst.required || 0) - (inst.assignments || []).length,
                unavailable: (inst.unavail || []).includes(clean),
                pref: inst.pref || 'No preference',
                score: this.scorePlacement(inst, d, t)
            }))
            .sort((a, b) =>
                (a.unavailable === b.unavailable ? 0 : a.unavailable ? 1 : -1)
                || a.score - b.score
                || b.remaining - a.remaining
                || a.name.localeCompare(b.name));
        return {
            slotId: clean, day: d, time: t,
            occupantCount: this.state.schedule[d][t].length,
            candidates
        };
    }

    setBaselineSchedule() {
        this.state.baselineSchedule = JSON.parse(JSON.stringify(this.state.schedule || {}));
        this.state.baselineAt = new Date().toISOString();
        return this.state.baselineAt;
    }

    diffSchedules(baseline, current) {
        const flatten = scheduleObj => {
            const map = new Map();
            Object.entries(scheduleObj || {}).forEach(([day, times]) => {
                Object.entries(times || {}).forEach(([time, entries]) => {
                    (entries || []).forEach(entry => {
                        const id = entry.instructorId || entry.name;
                        map.set(`${id}|${day} ${time}`, {
                            instructorId: entry.instructorId || null,
                            name: entry.name, course: entry.course, slotId: `${day} ${time}`
                        });
                    });
                });
            });
            return map;
        };
        const before = flatten(baseline);
        const after = flatten(current);
        const added = [];
        const removed = [];
        after.forEach((value, key) => { if (!before.has(key)) added.push(value); });
        before.forEach((value, key) => { if (!after.has(key)) removed.push(value); });

        const byInstructor = list => {
            const grouped = new Map();
            list.forEach(item => {
                const key = item.instructorId || item.name;
                if (!grouped.has(key)) grouped.set(key, []);
                grouped.get(key).push(item);
            });
            grouped.forEach(items => items.sort((a, b) => a.slotId.localeCompare(b.slotId)));
            return grouped;
        };
        const removedBy = byInstructor(removed);
        const addedBy = byInstructor(added);
        const moved = [];
        const addedKept = [];
        const removedKept = [];
        const ids = new Set([...removedBy.keys(), ...addedBy.keys()]);
        ids.forEach(id => {
            const from = removedBy.get(id) || [];
            const to = addedBy.get(id) || [];
            const pairs = Math.min(from.length, to.length);
            for (let i = 0; i < pairs; i++) {
                moved.push({ instructorId: from[i].instructorId, name: from[i].name, fromSlotId: from[i].slotId, toSlotId: to[i].slotId });
            }
            removedKept.push(...from.slice(pairs));
            addedKept.push(...to.slice(pairs));
        });
        const bySlot = (a, b) => String(a.slotId || a.toSlotId).localeCompare(String(b.slotId || b.toSlotId));
        return {
            added: addedKept.sort(bySlot),
            removed: removedKept.sort(bySlot),
            moved: moved.sort((a, b) => a.fromSlotId.localeCompare(b.fromSlotId))
        };
    }


    // Desired coverage count per required course per slot (soft target,
    // default 1). Stored on config so sessions carry it.
    setCourseTarget(course, value) {
        const clean = String(course || '').trim();
        if (!clean) return;
        if (!this.state.config.courseTargets || typeof this.state.config.courseTargets !== 'object') {
            this.state.config.courseTargets = {};
        }
        const n = Math.trunc(Number(value));
        if (!Number.isFinite(n) || n <= 1) delete this.state.config.courseTargets[clean];
        else this.state.config.courseTargets[clean] = Math.min(9, n);
    }

    getCourseTarget(course) {
        const targets = this.state.config.courseTargets || {};
        const n = Number(targets[course]);
        return Number.isFinite(n) && n > 1 ? Math.trunc(n) : 1;
    }

    // Desired total staff per slot (soft preference, not a cap). null = off.
    setSlotTargetTotal(value) {
        if (value === '' || value == null) { this.state.config.slotTargetTotal = null; return; }
        const n = Math.trunc(Number(value));
        this.state.config.slotTargetTotal = Number.isFinite(n) && n >= 0 ? Math.min(99, n) : null;
    }

    // Composite schedule score (the metric shown in the score ribbon),
    // computed from an arbitrary schedule + instructor list so candidate
    // schedules can be scored before being applied. Mirrors the UI formula:
    // Coverage 40%, Completeness 30%, B2B 20%, Balance 10%.
    computeScheduleScore(scheduleObj, instructorsList) {
        const days = this.state.config.days || [];
        const slotsByDay = this.state.config.slotsByDay || {};
        const allSlots = this.getAllSlots();
        const isSlotActive = (day, time) => (((slotsByDay || {})[day]) || this.state.config.slots || []).includes(time);

        let activeSlots = 0;
        let gaps = 0;
        const slotCounts = [];
        allSlots.forEach(t => {
            days.forEach(d => {
                if (!isSlotActive(d, t)) return;
                activeSlots++;
                const entries = (scheduleObj && scheduleObj[d] && scheduleObj[d][t]) || [];
                slotCounts.push(entries.length);
                if (this.getCoverageDeficit(entries) > 0) gaps++;
            });
        });
        const coverageScore = activeSlots ? Math.max(0, Math.round(100 - (gaps / activeSlots) * 100)) : 100;

        const list = instructorsList || this.state.instructors || [];
        const totalStaff = list.length || 1;
        const fullyAssigned = list.filter(i => (i.assignments || []).length === (i.required || 0)).length;
        const assignmentScore = Math.round((fullyAssigned / totalStaff) * 100);

        let b2bTotal = 0;
        let b2bSatisfied = 0;
        const byDaySlots = day => (slotsByDay && slotsByDay[day]) || this.state.config.slots || [];
        list.forEach(inst => {
            const required = inst.required || 0;
            const prefRaw = (inst.pref || '').trim().toLowerCase();
            const wantsB2B = prefRaw.includes('yes');
            const avoidsB2B = prefRaw.includes('no') && !prefRaw.includes('preference');
            if (required <= 1 || !(wantsB2B || avoidsB2B)) return;
            b2bTotal++;
            const daysMap = {};
            (inst.assignments || []).forEach(a => {
                const [d, t] = a.split(' ');
                (daysMap[d] = daysMap[d] || []).push(byDaySlots(d).indexOf(t));
            });
            let hasAdjacent = false;
            Object.values(daysMap).forEach(idxs => {
                idxs.sort((a, b) => a - b);
                for (let i = 0; i < idxs.length - 1; i++) {
                    if (idxs[i + 1] - idxs[i] === 1) hasAdjacent = true;
                }
            });
            if (wantsB2B && hasAdjacent) b2bSatisfied++;
            if (avoidsB2B && !hasAdjacent) b2bSatisfied++;
        });
        const b2bScore = b2bTotal ? Math.round((b2bSatisfied / b2bTotal) * 100) : 100;

        let balanceScore = 100;
        if (slotCounts.length > 0) {
            const avg = slotCounts.reduce((a, b) => a + b, 0) / slotCounts.length;
            const variance = slotCounts.reduce((a, b) => a + (b - avg) ** 2, 0) / slotCounts.length;
            balanceScore = Math.max(0, Math.round(100 - Math.sqrt(variance) * 25));
        }

        const overall = Math.round(
            coverageScore * 0.4 + assignmentScore * 0.3 + b2bScore * 0.2 + balanceScore * 0.1);
        return { overall, coverageScore, assignmentScore, b2bScore, balanceScore, gaps, activeSlots };
    }

    // Find trade chains that get `instructorId` into `desiredSlotId` by giving
    // up `fromSlotId`: a direct swap, a multi-way rotation, or a plain move
    // when the desired slot is empty. Only availability-feasible chains are
    // suggested (no unavailable targets); course-mismatch notes/warnings
    // still come from buildRotationPlan. Returns up to 3 plans, best first.
    findTradeChain(options = {}) {
        this.lastPlanError = null;
        const target = this.findInstructor(options.instructorId);
        const fromSlotId = String(options.fromSlotId || '').trim();
        const desiredSlotId = String(options.desiredSlotId || '').trim();
        if (!target) { this.lastPlanError = 'Pick a staff member first.'; return []; }
        if (!(target.assignments || []).includes(fromSlotId)) {
            this.lastPlanError = `${target.name} is not currently assigned to ${fromSlotId}.`;
            return [];
        }
        const [dd, dt] = desiredSlotId.split(' ');
        if (!this.state.schedule[dd] || !Array.isArray(this.state.schedule[dd][dt])) {
            this.lastPlanError = `${desiredSlotId} is not an active slot.`;
            return [];
        }
        if (fromSlotId === desiredSlotId) { this.lastPlanError = 'That is the slot they already hold.'; return []; }
        if ((target.assignments || []).includes(desiredSlotId)) {
            this.lastPlanError = `${target.name} already holds ${desiredSlotId}.`;
            return [];
        }

        // Empty desired slot: a plain move (all other assignments preserved).
        if (!this.state.schedule[dd][dt].length) {
            const plan = this.buildAssignmentPlan({
                requestId: options.requestId || null,
                title: options.title || '',
                kind: 'move',
                assignmentsByInstructor: {
                    [target.id]: (target.assignments || []).map(s => s === fromSlotId ? desiredSlotId : s)
                }
            });
            if (plan) plan.entries = [{ instructorId: target.id, slotId: fromSlotId }];
            return plan ? [plan] : [];
        }

        const maxPeople = Math.max(2, Math.trunc(Number(options.maxPeople) || 4));
        const maxGivers = maxPeople - 1;
        const canReceive = (inst, slotId) =>
            !!slotId && !(inst.assignments || []).includes(slotId) && !(inst.unavail || []).includes(slotId);
        if (!canReceive(target, desiredSlotId)) {
            this.lastPlanError = `${target.name} is unavailable at ${desiredSlotId}.`;
            return [];
        }

        const initialGivers = [...new Set(
            this.state.schedule[dd][dt].map(e => e.instructorId || e.name)
        )].map(idOrName => this.findInstructor(idOrName)).filter(Boolean);

        const results = [];
        let explored = 0;
        const CAP = 8000;
        const search = (persons, slots) => {
            if (results.length >= 10 || explored++ > CAP) return;
            const giver = persons[persons.length - 1];
            // Termination: the last giver can take the target's traded slot,
            // closing the rotation.
            if (canReceive(giver, fromSlotId)) {
                const entries = persons.map((person, i) => ({ instructorId: person.id, slotId: slots[i] }));
                const plan = this.buildRotationPlan({
                    requestId: options.requestId || null,
                    title: options.title || '',
                    entries
                });
                if (plan) { plan.entries = entries; results.push(plan); }
                if (results.length >= 10) return;
            }
            if (persons.length - 1 >= maxGivers) return;
            for (const next of this.state.instructors || []) {
                if (persons.some(p => p.id === next.id)) continue;
                for (const slotId of next.assignments || []) {
                    if (!canReceive(giver, slotId)) continue;
                    search([...persons, next], [...slots, slotId]);
                    if (results.length >= 10 || explored > CAP) return;
                }
            }
        };
        initialGivers.forEach(giver => search([target, giver], [fromSlotId, desiredSlotId]));

        results.sort((a, b) =>
            ((a.metrics ? a.metrics.qualityDelta : 0) - (b.metrics ? b.metrics.qualityDelta : 0))
            || a.entries.length - b.entries.length);
        if (!results.length) {
            this.lastPlanError = `No trade chain of up to ${maxPeople} people gets ${target.name} into ${desiredSlotId} without unavailable-time assignments.`;
        }
        return results.slice(0, 3);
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
        if (entry.instructorId) return entry.instructorId === instructor.id;
        // Legacy name-only entries: matching by name is only safe when the
        // name is unambiguous. For duplicate names, refuse to match rather
        // than delete the wrong person's entry (hydration IDs most entries;
        // the rest stay clearly orphaned instead of silently corrupting).
        const sameName = (this.state.instructors || []).filter(i => i.name === entry.name);
        return sameName.length === 1 && entry.name === instructor.name;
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

        Object.entries(this.state.schedule || {}).forEach(([day, times]) => {
            Object.entries(times || {}).forEach(([time, entries]) => {
                const slotId = `${day} ${time}`;
                (entries || []).forEach(entry => {
                    if (entry.instructorId) return;
                    const matches = instructorsByName.get(entry.name) || [];
                    if (matches.length === 1) {
                        entry.instructorId = matches[0].id;
                        return;
                    }
                    if (!matches.length) return;
                    // Duplicate display names: disambiguate by course match,
                    // the slot the session says they hold, and MRR flag.
                    // Only a unique top score is trusted.
                    const scored = matches.map(inst => {
                        let score = 0;
                        const instCourse = this.normalizeCourse(inst.course);
                        if (instCourse && instCourse === this.normalizeCourse(entry.course)) score += 2;
                        if ((inst.assignments || []).includes(slotId)) score += 2;
                        if (!!inst.isMRR === !!entry.isMRR) score += 1;
                        return { inst, score };
                    }).sort((a, b) => b.score - a.score);
                    if (scored[0].score > 0 && (scored.length === 1 || scored[0].score > scored[1].score)) {
                        entry.instructorId = scored[0].inst.id;
                    }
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
        this.state.changeRequests = [];
        this.state.changeLog = [];
        this.state.baselineSchedule = null;
        this.state.baselineAt = null;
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

    // Courses (repeated by any shortfall vs. their coverage target) that no
    // *primary* instructor in the slot teaches. MRR coverage is claimed from
    // this list, so it deliberately ignores MRR entries present.
    getMissingCoreForEntries(entries) {
        const coreCourses = this.state.config.coreCourses || [];
        if (!coreCourses.length) return [];

        const primaries = entries.filter(e => !e.isMRR).map(e => e.course);
        // Empty normalized courses must be dropped: ''.includes(x) style
        // substring checks would otherwise let a blank course "cover" all.
        const normPrimaries = primaries.map(p => this.normalizeCourse(p)).filter(Boolean);

        const missing = [];
        coreCourses.forEach(core => {
            const nc = this.normalizeCourse(core);
            if (!nc) return;
            const primaryCount = normPrimaries.filter(np => np.includes(nc) || nc.includes(np)).length;
            const deficit = this.getCourseTarget(core) - primaryCount;
            for (let i = 0; i < deficit; i++) missing.push(core);
        });

        return missing.sort((a, b) =>
            String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
        );
    }

    // Uncovered (course, target) units in a slot after counting both primary
    // instructors and MRR staff (each MRR covers one unit). Zero = the slot
    // meets every course target.
    getCoverageDeficit(entries) {
        const coreCourses = this.state.config.coreCourses || [];
        if (!coreCourses.length) return 0;
        const normPrimaries = entries.filter(e => !e.isMRR)
            .map(e => this.normalizeCourse(e.course)).filter(Boolean);
        const mrrCount = entries.filter(e => e.isMRR).length;
        let deficit = 0;
        coreCourses.forEach(core => {
            const nc = this.normalizeCourse(core);
            if (!nc) return;
            const primaryCount = normPrimaries.filter(np => np.includes(nc) || nc.includes(np)).length;
            deficit += Math.max(0, this.getCourseTarget(core) - (primaryCount + mrrCount));
        });
        return deficit;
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

        const canUse = (person, slotId) => !person.unavail.includes(slotId) && !person.assignments.includes(slotId);

        // Multiple passes so coverage targets above 1 can be met by more
        // than one MRR person in the same slot.
        for (let pass = 0; pass < 3; pass++) {
            const slotsNeedingMRR = [];
            for (const d of this.state.config.days) {
                for (const t of this.getSlotsForDay(d)) {
                    const entries = this.state.schedule[d]?.[t] || [];
                    // Deficit-aware: primary + MRR coverage vs. targets.
                    if (this.getCoverageDeficit(entries) > 0) slotsNeedingMRR.push(`${d} ${t}`);
                }
            }
            if (!slotsNeedingMRR.length) break;
            let placedAny = false;

            for (const slotId of slotsNeedingMRR) {
                let placed = false;

                // 1) Use unassigned MRR capacity first
                const available = mrrStaff
                    .filter(p2 => p2.assigned < p2.required && canUse(p2, slotId))
                    .sort((a, b) => (b.required - b.assigned) - (a.required - a.assigned));

                if (available.length) {
                    this.assignToSlot(available[0], slotId);
                    placed = true;
                    placedAny = true;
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

                        // Only move if the origin slot meets its coverage
                        // targets without this person OR has another MRR.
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
                    placedAny = true;
                }
            }
            if (!placedAny) break;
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
        this.state.changeRequests = [];
        this.state.changeLog = [];
        this.state.baselineSchedule = null;
        this.state.baselineAt = null;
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

            const firstCompatible = firstOverlap > 0 || firstInitialMatch || firstFuzzy
                || !targetFirstClean || !candFirstClean;
            if (lastExact && firstCompatible) {
                score = 100 + totalOverlap * 10;
            } else if (lastFuzzy && firstCompatible) {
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

        this.saveHistory(); // Save initial stable state
        this.setBaselineSchedule();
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
            })),
            changeRequests: JSON.parse(JSON.stringify(this.state.changeRequests || [])),
            changeLog: JSON.parse(JSON.stringify(this.state.changeLog || []))
        };
    }

    restoreSnapshot(snapshot) {
        this.state.schedule = JSON.parse(JSON.stringify(snapshot.schedule));
        if (Array.isArray(snapshot.changeRequests)) {
            this.state.changeRequests = JSON.parse(JSON.stringify(snapshot.changeRequests));
        }
        if (Array.isArray(snapshot.changeLog)) {
            this.state.changeLog = JSON.parse(JSON.stringify(snapshot.changeLog));
        }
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

        // History holds pre-action snapshots (pushed by saveHistory before
        // each mutation, plus the post-generation baseline). Restoring the
        // popped snapshot undoes exactly one action — restoring the new
        // top instead would skip a step after consecutive actions.
        const prev = this.state.history.pop();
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
        if (field === 'preferredSlots' || field === 'avoidSlots') {
            const tokens = Array.isArray(value)
                ? value
                : String(value || '').split(/[,;]+/).map(x => x.trim()).filter(Boolean);
            const slotPattern = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (\d{2}):(\d{2})$/;
            inst[field] = tokens.filter(token => {
                const m = slotPattern.exec(token);
                return m && Number(m[2]) <= 23 && Number(m[3]) <= 59;
            });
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

            const slotTokenOk = token => {
                const m = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (\d{2}):(\d{2})$/.exec(token);
                return !!m && Number(m[2]) <= 23 && Number(m[3]) <= 59;
            };
            const parseSlotColumn = (raw, label) => {
                const toks = raw ? String(raw).split(',').map(x => x.trim()).filter(Boolean) : [];
                const valid = toks.filter(slotTokenOk);
                const bad = toks.filter(x => !slotTokenOk(x));
                if (bad.length) issues.push(`${name}: unrecognized ${label} entries (${bad.join(', ')}) — ignored.`);
                return valid;
            };
            const preferredSlots = parseSlotColumn(row['Preferred Slots'] || row['Preferred'] || '', 'preferred');
            const avoidSlots = parseSlotColumn(row['Avoid Slots'] || row['Avoid'] || '', 'avoid');
            const unavailRaw = row['Total Unavailability'] || row.unavailability || "";
            const tokens = unavailRaw ? String(unavailRaw).split(',').map(x => x.trim()).filter(Boolean) : [];
            const slotPattern = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (\d{2}):(\d{2})$/;
            const tokenOk = x => {
                const m = slotPattern.exec(x);
                return !!m && Number(m[2]) <= 23 && Number(m[3]) <= 59;
            };
            const unavail = tokens.filter(tokenOk);
            const invalidTokens = tokens.filter(x => !tokenOk(x));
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
                preferredSlots,
                avoidSlots,
                pref: this.normalizePref(row['Back-to-Back Preference'] || row.pref || ""),
                assignments: []
            });
        });

        this.state.instructors = instructors;
        this.state.history = [];
        this.state.redoStack = [];
        this.state.changeRequests = [];
        this.state.changeLog = [];
        this.state.baselineSchedule = null;
        this.state.baselineAt = null;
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
        this.state.changeRequests = [];
        this.state.changeLog = [];
        this.state.baselineSchedule = null;
        this.state.baselineAt = null;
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
        this.state.changeRequests = [];
        this.state.changeLog = [];
        this.state.baselineSchedule = null;
        this.state.baselineAt = null;
        this.computeCoreCourses();
        if (this.onPreview) this.onPreview(this.state);
    }

    generateCSV() {
        const headers = ["Instructor", "Course", "Sections", "Back-to-Back Preference", "Total Unavailability", "Preferred Slots", "Avoid Slots"];
        const rows = this.state.instructors.map(inst => [
            inst.name,
            inst.course,
            inst.required,
            inst.pref,
            (inst.unavail || []).join(', '),
            (inst.preferredSlots || []).join(', '),
            (inst.avoidSlots || []).join(', ')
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
        const changeRequests = JSON.parse(JSON.stringify(this.state.changeRequests || []));
        if (options.redactPrivate) {
            changeRequests.forEach(req => { req.notes = ''; });
        }
        const payload = {
            version: "1.0",
            timestamp: new Date().toISOString(),
            autosave: !!options.autosave,
            config: JSON.parse(JSON.stringify(this.state.config)),
            instructors,
            schedule: JSON.parse(JSON.stringify(this.state.schedule)),
            changeRequests,
            changeLog: JSON.parse(JSON.stringify(this.state.changeLog || [])),
            baselineSchedule: this.state.baselineSchedule
                ? JSON.parse(JSON.stringify(this.state.baselineSchedule)) : null,
            baselineAt: this.state.baselineAt || null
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
        if (data.changeRequests !== undefined) {
            if (!Array.isArray(data.changeRequests)) errors.push('Session change requests must be a list.');
            else data.changeRequests.forEach((req, idx) => {
                if (!req || typeof req !== 'object' || Array.isArray(req)) {
                    errors.push(`Change request ${idx + 1} is not an object.`);
                }
            });
        }
        if (data.changeLog !== undefined && !Array.isArray(data.changeLog)) {
            errors.push('Session change log must be a list.');
        }
        if (data.baselineSchedule !== undefined && data.baselineSchedule !== null
            && (typeof data.baselineSchedule !== 'object' || Array.isArray(data.baselineSchedule))) {
            errors.push('Session baseline schedule must be an object keyed by day.');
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
        this.state.changeRequests = [];
        (Array.isArray(data.changeRequests) ? data.changeRequests : []).forEach(raw => {
            this.createChangeRequest(raw && typeof raw === 'object' ? raw : {});
        });
        this.state.changeLog = Array.isArray(data.changeLog)
            ? JSON.parse(JSON.stringify(data.changeLog)) : [];
        if (data.baselineSchedule && typeof data.baselineSchedule === 'object' && !Array.isArray(data.baselineSchedule)) {
            this.state.baselineSchedule = JSON.parse(JSON.stringify(data.baselineSchedule));
            this.state.baselineAt = data.baselineAt || null;
        } else if (this.state.schedule && Object.keys(this.state.schedule).length) {
            this.state.baselineSchedule = JSON.parse(JSON.stringify(this.state.schedule));
            this.state.baselineAt = new Date().toISOString();
        } else {
            this.state.baselineSchedule = null;
            this.state.baselineAt = null;
        }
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
