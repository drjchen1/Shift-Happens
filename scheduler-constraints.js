/* Constraint analysis is intentionally separate from the UI and scheduling engine.
 * It provides user-facing feasibility explanations without making preferences hard blocks. */
(function attachConstraintTools(global) {
    function analyze(state, getSlotsForDay, normalizeCourse) {
        const issues = [];
        const days = state.config.days || [];
        const allSlotIds = days.flatMap(day => getSlotsForDay(day).map(time => `${day} ${time}`));
        const availableByInstructor = new Map();

        (state.instructors || []).forEach(instructor => {
            const available = allSlotIds.filter(slot => !(instructor.unavail || []).includes(slot));
            availableByInstructor.set(instructor.id, available);
            if (Number(instructor.required || 0) > available.length) {
                issues.push({
                    type: 'insufficient-availability',
                    instructorId: instructor.id,
                    name: instructor.name,
                    required: Number(instructor.required || 0),
                    available: available.length,
                    message: `${instructor.name} needs ${instructor.required} hours but is available for only ${available.length}.`
                });
            }
        });

        const coreCourses = state.config.coreCourses || [];
        coreCourses.forEach(course => {
            const normalizedCourse = normalizeCourse(course);
            const qualified = (state.instructors || []).filter(instructor => {
                if (instructor.isMRR) return true;
                const instCourse = normalizeCourse(instructor.course);
                // '' would substring-match every course; blank means unqualified.
                return !!instCourse && !!normalizedCourse
                    && (instCourse.includes(normalizedCourse) || normalizedCourse.includes(instCourse));
            });
            if (!qualified.length && allSlotIds.length) {
                issues.push({
                    type: 'unserviceable-core-course',
                    course,
                    message: `${course} is required for every slot, but no instructor or MRR staff can cover it.`
                });
            } else if (qualified.length && allSlotIds.length) {
                const uncoverableSlots = allSlotIds.filter(slotId =>
                    !qualified.some(instructor => !(instructor.unavail || []).includes(slotId)));
                if (uncoverableSlots.length) {
                    issues.push({
                        type: 'uncoverable-slots',
                        course,
                        slots: uncoverableSlots,
                        message: `${course} cannot be covered in ${uncoverableSlots.length} slot(s) `
                            + `(${uncoverableSlots.slice(0, 5).join(', ')}${uncoverableSlots.length > 5 ? ', …' : ''}) `
                            + `— no qualified instructor or MRR staff is available then.`
                    });
                }
            }
        });

        const hardBlocks = issues.filter(issue => ['insufficient-availability', 'unserviceable-core-course', 'uncoverable-slots'].includes(issue.type));
        return {
            generatedAt: new Date().toISOString(),
            totalSlots: allSlotIds.length,
            feasible: hardBlocks.length === 0,
            issues,
            availableByInstructor
        };
    }

    global.ShiftHappensConstraints = { analyze };
})(window);
