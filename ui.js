/* Shift Happens UI controller.
 * Extracted from index.html so page structure and behavior can evolve separately.
 * Load order (see index.html): vendor libs, scheduler-constraints.js,
 * department-import.js, app.js, scheduler-ui.js, then this file.
 * This script expects the DOM in index.html to exist (it is loaded at the end of <body>)
 * and publishes the handler functions referenced by inline onclick/on* attributes.
 */

// UI Handler integration for app.js

// ---- Shared UI helpers (icons, escaping, toasts, dialogs, storage, theme) ----
function refreshIcons(root) {
    try {
        if (typeof lucide === 'undefined' || !lucide || typeof lucide.createIcons !== 'function') return;
        if (root && typeof root === 'object') {
            try { lucide.createIcons({ root }); return; } catch (e) { /* fall through to full scan */ }
        }
        lucide.createIcons();
    } catch (e) { /* Icons are decorative; never let them break the app. */ }
}

function escHtml(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escAttr(value) {
    return escHtml(value).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function showToast(message, type = 'info') {
    const region = document.getElementById('toast-region');
    if (!region) return;
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    if (type === 'error') toast.setAttribute('role', 'alert');
    const msg = document.createElement('span');
    msg.className = 'toast-message';
    msg.textContent = message;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'btn btn-ghost toast-close';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Dismiss message');
    close.onclick = () => toast.remove();
    toast.append(msg, close);
    region.appendChild(toast);
    setTimeout(() => { if (toast.isConnected) toast.remove(); }, 7000);
}

let confirmResolve = null;
let confirmReturnFocus = null;
function showChoiceDialog(options = {}) {
    const { title = 'Please confirm', message = '', buttons = [{ label: 'OK', value: true, primary: true }] } = options;
    return new Promise(resolve => {
        const modal = document.getElementById('confirm-modal');
        const titleEl = document.getElementById('confirm-modal-title');
        const msgEl = document.getElementById('confirm-modal-message');
        const btnWrap = document.getElementById('confirm-modal-buttons');
        if (!modal || !btnWrap) { resolve(false); return; }
        confirmResolve = resolve;
        confirmReturnFocus = document.activeElement;
        if (titleEl) titleEl.textContent = title;
        if (msgEl) msgEl.textContent = message;
        btnWrap.innerHTML = '';
        buttons.forEach(btn => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn ' + (btn.primary ? 'btn-primary' : 'btn-ghost');
            b.textContent = btn.label;
            b.onclick = () => closeChoiceDialog(btn.value);
            btnWrap.appendChild(b);
        });
        modal.style.display = 'flex';
        modal.classList.remove('hidden');
        const first = btnWrap.querySelector('button');
        if (first) first.focus();
    });
}
function closeChoiceDialog(value) {
    const modal = document.getElementById('confirm-modal');
    if (modal) { modal.style.display = 'none'; modal.classList.add('hidden'); }
    if (confirmResolve) { const resolve = confirmResolve; confirmResolve = null; resolve(value); }
    if (confirmReturnFocus && typeof confirmReturnFocus.focus === 'function') confirmReturnFocus.focus();
}
async function showConfirm(message, title = 'Please confirm') {
    return showChoiceDialog({
        title, message,
        buttons: [{ label: 'Cancel', value: false }, { label: 'Confirm', value: true, primary: true }]
    });
}

function trapDialogTab(event, modalEl) {
    if (event.key !== 'Tab' || !modalEl) return;
    const focusables = Array.from(modalEl.querySelectorAll(
        'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
    ));
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
    }
}

const AUTOSAVE_KEY = 'shiftHappensDraft.v1';
const THEME_KEY = 'shiftHappensTheme';
function storageGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
function storageSet(key, value) { try { localStorage.setItem(key, value); return true; } catch (e) { return false; } }
function storageRemove(key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } }

function applyTheme(theme) {
    const t = theme === 'dark' ? 'dark' : 'light';
    document.body.setAttribute('data-theme', t);
    document.documentElement.setAttribute('data-theme', t);
    const iconName = t === 'dark' ? 'moon' : 'sun';
    ['theme-icon', 'theme-icon-landing'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.setAttribute('data-lucide', iconName);
    });
    refreshIcons();
}
function initTheme() {
    let theme = storageGet(THEME_KEY);
    if (theme !== 'dark' && theme !== 'light') {
        try {
            theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        } catch (e) { theme = 'light'; }
    }
    applyTheme(theme);
}

let optimizationBannerShown = false;
// people holds every survey file (fall has two: continuing TAs + TA screening).
const files = { people: [], mrr: null, teaching: null };
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');
const startBtn = document.getElementById('start-btn');
const makeScheduleBtn = document.getElementById('make-schedule-btn');

refreshIcons();


const DEFAULT_SLOTS_BY_DAY = {
    Mon: ['09:30', '10:30', '11:30', '12:30', '13:30', '14:30', '15:30', '16:30'],
    Tue: ['09:30', '10:30', '11:30', '12:30', '13:30', '14:30', '15:30', '16:30'],
    Wed: ['09:30', '10:30', '11:30', '12:30', '13:30', '14:30', '15:30', '16:30'],
    Thu: ['09:30', '10:30', '11:30', '12:30', '13:30', '14:30', '15:30', '16:30'],
    Fri: ['09:30', '10:30', '11:30', '12:30'],
    Sat: [],
    Sun: []
};
const DAY_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const customSlotsByDay = {};
const activeSlotsByDay = JSON.parse(JSON.stringify(DEFAULT_SLOTS_BY_DAY));

function collectUIConfig() {
    const enabledDays = new Set();
    const selectedByDay = {};

    document.querySelectorAll('.day-row').forEach(row => {
        const day = row.getAttribute('data-day');
        const enabled = row.querySelector('.day-enable')?.checked;
        if (enabled) enabledDays.add(day);

        const checked = Array.from(row.querySelectorAll('.day-slot'))
            .filter(cb => cb.checked)
            .map(cb => cb.value);
        selectedByDay[day] = checked;
    });

    return { enabledDays, selectedByDay };
}

function renderDayRow(day, enabled, selectedSlots, availableSlots) {
    const row = document.createElement('div');
    row.className = 'day-row';
    row.setAttribute('data-day', day);
    row.style.cssText = 'display: grid; grid-template-columns: 100px 1fr; gap: 12px; align-items: start;';

    const left = document.createElement('div');
    left.style.cssText = 'display: flex; flex-direction: column; gap: 4px;';
    left.innerHTML = `
        <label style="display:flex; align-items:center; gap:8px; font-weight: 600;">
            <input type="checkbox" class="day-enable" data-day="${day}"> ${day}
        </label>
        <button class="btn btn-ghost copy-all-btn" style="padding: 2px 4px; font-size: 0.65rem; border: 1px solid var(--border); border-radius: 4px; display: inline-flex; align-items: center; gap: 4px; margin-top: 4px; cursor: pointer; width: fit-content;" title="Copy this day's slots to all other days">
            <i data-lucide="copy" style="width: 10px; height: 10px;"></i> Copy to all
        </button>
    `;
    const enableCheckbox = left.querySelector('.day-enable');
    enableCheckbox.checked = enabled;

    const copyBtn = left.querySelector('.copy-all-btn');
    copyBtn.addEventListener('click', (e) => {
        e.preventDefault();
        copyDayToAll(day);
    });

    const right = document.createElement('div');
    right.style.cssText = 'display: flex; flex-direction: column; gap: 8px;';

    const options = document.createElement('div');
    options.style.cssText = 'display: flex; flex-wrap: wrap; gap: 8px;';

    availableSlots.forEach(slot => {
        const label = document.createElement('label');
        label.style.cssText = 'display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border: 1px solid var(--border); border-radius: 999px; background: var(--card-bg); font-size: 0.8rem; position: relative; cursor: pointer;';

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'day-slot';
        cb.setAttribute('data-day', day);
        cb.value = slot;
        cb.checked = selectedSlots.includes(slot);

        const span = document.createElement('span');
        span.textContent = slot;
        span.style.cursor = 'pointer';
        span.title = 'Click to edit time';

        span.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();

            const input = document.createElement('input');
            input.type = 'text';
            input.value = slot;
            input.style.cssText = 'width: 45px; border: none; background: transparent; font-size: 0.8rem; outline: none; padding: 0; color: var(--text); text-align: center; font-family: inherit; font-weight: 500;';

            const finishEdit = () => {
                const newTime = input.value.trim();
                if (newTime === slot) {
                    input.replaceWith(span);
                    return;
                }
                if (!/^\d{2}:\d{2}$/.test(newTime)) {
                    showToast('Please enter a valid time in HH:MM format.', 'error');
                    input.focus();
                    return;
                }
                updateSlot(day, slot, newTime, cb.checked);
            };

            input.addEventListener('blur', finishEdit);
            input.addEventListener('keydown', (ke) => {
                if (ke.key === 'Enter') {
                    input.blur();
                } else if (ke.key === 'Escape') {
                    input.value = slot;
                    input.blur();
                }
            });

            span.replaceWith(input);
            input.focus();
            input.select();
        });

        label.appendChild(cb);
        label.appendChild(span);
        options.appendChild(label);
    });

    const addRow = document.createElement('div');
    addRow.style.cssText = 'display: flex; gap: 8px; align-items: center;';
    addRow.innerHTML = `<input class="time-add-input" data-day="${day}" type="text" aria-label="Custom time for ${day}" placeholder="HH:MM" style="width: 90px; padding: 6px; border: 1px solid var(--border); border-radius: 6px; background: var(--card-bg); color: var(--text);">` +
        `<button class="btn btn-ghost" style="padding: 6px 10px;" onclick="addCustomTime('${day}')">Add</button>`;

    right.appendChild(options);
    const setEnabledState = (isEnabled) => {
        options.querySelectorAll('input.day-slot').forEach(cb => { cb.disabled = !isEnabled; });
        const input = addRow.querySelector('.time-add-input');
        const button = addRow.querySelector('button');
        if (input) input.disabled = !isEnabled;
        if (button) button.disabled = !isEnabled;
        if (copyBtn) copyBtn.disabled = !isEnabled;
        right.style.opacity = isEnabled ? '1' : '0.5';
    };
    setEnabledState(enableCheckbox.checked);
    enableCheckbox.addEventListener('change', () => setEnabledState(enableCheckbox.checked));

    right.appendChild(addRow);

    row.appendChild(left);
    row.appendChild(right);
    return row;
}

function loadConfigToUI(override) {
    const state = window.scheduler.state;
    const days = state.config.days || Object.keys(DEFAULT_SLOTS_BY_DAY);
    const slotsByDay = state.config.slotsByDay || {};

    const enabledDays = override?.enabledDays || new Set(days);
    const selectedByDay = override?.selectedByDay || slotsByDay;

    const container = document.getElementById('schedule-days');
    if (!container) return;
    container.innerHTML = '';

    DAY_ORDER.forEach(day => {
        const isEnabled = enabledDays.has(day);
        const selected = selectedByDay[day] || slotsByDay[day] || DEFAULT_SLOTS_BY_DAY[day] || [];

        const available = Array.from(new Set([
            ...(activeSlotsByDay[day] || []),
            ...selected
        ])).sort();

        activeSlotsByDay[day] = [...available];

        const row = renderDayRow(day, isEnabled, selected, available);
        container.appendChild(row);
    });

    if (typeof lucide !== 'undefined') {
        refreshIcons();
    }
}

function addCustomTime(day) {
    const input = document.querySelector(`.time-add-input[data-day="${day}"]`);
    const value = String(input?.value || '').trim();
    if (!/^\d{2}:\d{2}$/.test(value)) {
        showToast('Please enter a valid time in HH:MM (24-hour) format.', 'error');
        return;
    }

    const { enabledDays, selectedByDay } = collectUIConfig();
    customSlotsByDay[day] = customSlotsByDay[day] || [];
    if (!customSlotsByDay[day].includes(value)) customSlotsByDay[day].push(value);

    if (!activeSlotsByDay[day]) activeSlotsByDay[day] = [];
    if (!activeSlotsByDay[day].includes(value)) activeSlotsByDay[day].push(value);

    selectedByDay[day] = Array.from(new Set([...(selectedByDay[day] || []), value]));

    loadConfigToUI({ enabledDays, selectedByDay });
}

function updateSlot(day, oldTime, newTime, isChecked) {
    const { enabledDays, selectedByDay } = collectUIConfig();

    if (!activeSlotsByDay[day]) {
        activeSlotsByDay[day] = [];
    }

    const activeIdx = activeSlotsByDay[day].indexOf(oldTime);
    if (activeIdx !== -1) {
        if (activeSlotsByDay[day].includes(newTime)) {
            activeSlotsByDay[day].splice(activeIdx, 1);
        } else {
            activeSlotsByDay[day][activeIdx] = newTime;
        }
    }
    activeSlotsByDay[day].sort();

    if (selectedByDay[day]) {
        const selectedIdx = selectedByDay[day].indexOf(oldTime);
        if (selectedIdx !== -1) {
            if (isChecked) {
                if (selectedByDay[day].includes(newTime)) {
                    selectedByDay[day].splice(selectedIdx, 1);
                } else {
                    selectedByDay[day][selectedIdx] = newTime;
                }
            } else {
                selectedByDay[day].splice(selectedIdx, 1);
            }
        } else if (isChecked) {
            if (!selectedByDay[day].includes(newTime)) {
                selectedByDay[day].push(newTime);
            }
        }
        selectedByDay[day].sort();
    }

    if (customSlotsByDay[day]) {
        const customIdx = customSlotsByDay[day].indexOf(oldTime);
        if (customIdx !== -1) {
            if (customSlotsByDay[day].includes(newTime)) {
                customSlotsByDay[day].splice(customIdx, 1);
            } else {
                customSlotsByDay[day][customIdx] = newTime;
            }
        }
    }

    loadConfigToUI({ enabledDays, selectedByDay });
}

function copyDayToAll(sourceDay) {
    const { enabledDays, selectedByDay } = collectUIConfig();

    const sourceSlots = [...(activeSlotsByDay[sourceDay] || [])];
    const sourceSelected = [...(selectedByDay[sourceDay] || [])];

    DAY_ORDER.forEach(day => {
        if (day !== sourceDay) {
            activeSlotsByDay[day] = [...sourceSlots];
            selectedByDay[day] = [...sourceSelected];
        }
    });

    loadConfigToUI({ enabledDays, selectedByDay });
}

async function applySlotConfig() {
    const { enabledDays, selectedByDay } = collectUIConfig();
    const dayValues = Array.from(enabledDays).sort((a, b) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b));

    if (!dayValues.length) {
        showToast('Please select at least one day.', 'error');
        return;
    }

    const slotsByDay = {};
    for (const day of dayValues) {
        const slots = selectedByDay[day] || [];
        if (!slots.length) {
            showToast(`Please select at least one slot for ${day}.`, 'error');
            return;
        }
        slotsByDay[day] = slots;
    }

    const hadSchedule = window.scheduler.state.schedule && Object.keys(window.scheduler.state.schedule).length > 0;
    if (hadSchedule) {
        if (!(await showConfirm('Changing time slots will clear the current schedule. Continue?'))) return;
    }

    window.scheduler.setScheduleConfig(dayValues, [], slotsByDay);

    if (window.scheduler.state.instructors.length > 0) {
        window.scheduler.onPreview(window.scheduler.state);
    } else {
        backToLanding();
    }
}

function applyPreset(presetType) {
    document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
    const clickedBtn = document.getElementById(`preset-${presetType}`);
    if (clickedBtn) clickedBtn.classList.add('active');

    const allStandardSlots = ['09:30', '10:30', '11:30', '12:30', '13:30', '14:30', '15:30', '16:30'];
    const fridaySlots = ['09:30', '10:30', '11:30', '12:30'];

    if (presetType === 'standard') {
        activeSlotsByDay.Mon = [...allStandardSlots];
        activeSlotsByDay.Tue = [...allStandardSlots];
        activeSlotsByDay.Wed = [...allStandardSlots];
        activeSlotsByDay.Thu = [...allStandardSlots];
        activeSlotsByDay.Fri = [...fridaySlots];
        activeSlotsByDay.Sat = [];
        activeSlotsByDay.Sun = [];
        loadConfigToUI({
            enabledDays: new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']),
            selectedByDay: activeSlotsByDay
        });
    } else if (presetType === 'full_weekdays') {
        activeSlotsByDay.Mon = [...allStandardSlots];
        activeSlotsByDay.Tue = [...allStandardSlots];
        activeSlotsByDay.Wed = [...allStandardSlots];
        activeSlotsByDay.Thu = [...allStandardSlots];
        activeSlotsByDay.Fri = [...allStandardSlots];
        activeSlotsByDay.Sat = [];
        activeSlotsByDay.Sun = [];
        loadConfigToUI({
            enabledDays: new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']),
            selectedByDay: activeSlotsByDay
        });
    } else if (presetType === 'full_week') {
        DAY_ORDER.forEach(d => {
            activeSlotsByDay[d] = [...allStandardSlots];
        });
        loadConfigToUI({
            enabledDays: new Set([...DAY_ORDER]),
            selectedByDay: activeSlotsByDay
        });
    }
    applySlotConfig();
}

function resetSlotConfig() {
    const enabledDays = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    const selectedByDay = JSON.parse(JSON.stringify(DEFAULT_SLOTS_BY_DAY));

    for (const day of DAY_ORDER) {
        activeSlotsByDay[day] = [...(DEFAULT_SLOTS_BY_DAY[day] || [])];
    }

    Object.keys(customSlotsByDay).forEach(k => delete customSlotsByDay[k]);
    loadConfigToUI({ enabledDays, selectedByDay });
    applySlotConfig();
    document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
    const stdBtn = document.getElementById('preset-standard');
    if (stdBtn) stdBtn.classList.add('active');
}

loadConfigToUI();

// --- Optimization Priority Functions ---

const DIM_TO_OPTIONS_ID = {
    backToBack: 'b2b-options',
    staffingBalance: 'balance-options',
    courseDiversity: 'diversity-options',
    coreCoverage: 'coverage-options'
};

function applyOptimizationPreset(presetId) {
    window.scheduler.setOptimizationPreset(presetId);
    refreshOptimizationUI();
}

function setOptWeight(dimension, level) {
    window.scheduler.setOptimizationWeights({ [dimension]: level });
    refreshOptimizationUI();
}

function refreshOptimizationUI() {
    const w = window.scheduler.state.config.weights || {};
    const presets = window.scheduler.getWeightPresets ? window.scheduler.getWeightPresets() : {};
    const scales = window.scheduler.getWeightScales ? window.scheduler.getWeightScales() : {};
    const presetId = w.preset || 'balanced';
    const preset = presets[presetId];

    // Update strategy preset button active state
    document.querySelectorAll('#opt-strategy-group .preset-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    const activeStratBtn = document.getElementById(`opt-preset-${presetId}`);
    if (activeStratBtn) activeStratBtn.classList.add('active');

    // Update badge label
    const badge = document.getElementById('opt-preset-badge');
    if (badge) {
        if (presetId === 'custom') {
            badge.textContent = 'Custom';
            badge.style.background = 'rgba(236,72,153,0.15)';
            badge.style.color = 'var(--accent)';
        } else {
            badge.textContent = preset ? preset.name : 'Balanced';
            badge.style.background = 'rgba(99,102,241,0.12)';
            badge.style.color = 'var(--primary)';
        }
    }

    // Update description
    const desc = document.getElementById('opt-preset-desc');
    if (desc) {
        if (presetId === 'custom') {
            desc.textContent = 'Custom combination of scheduling priorities.';
        } else if (preset) {
            desc.textContent = preset.description;
        }
    }

    // Update individual pill active states
    for (const [dim, optionsId] of Object.entries(DIM_TO_OPTIONS_ID)) {
        const container = document.getElementById(optionsId);
        if (!container) continue;
        const currentVal = w[dim];
        container.querySelectorAll('.priority-pill').forEach(pill => {
            if (pill.dataset.val === currentVal) {
                pill.classList.add('active');
            } else {
                pill.classList.remove('active');
            }
        });
    }

    // Update preview stage summary
    const previewBadge = document.getElementById('preview-opt-badge');
    if (previewBadge) {
        previewBadge.textContent = presetId === 'custom' ? 'Custom' : (preset ? preset.name : 'Balanced');
    }

    const previewChips = document.getElementById('preview-priorities-chips');
    if (previewChips && scales) {
        const chips = [];
        const dims = [
            { key: 'backToBack', label: 'Back-to-Back', scale: scales.backToBack },
            { key: 'staffingBalance', label: 'Room Load', scale: scales.staffingBalance },
            { key: 'courseDiversity', label: 'Diversity', scale: scales.courseDiversity },
            { key: 'coreCoverage', label: 'Coverage', scale: scales.coreCoverage }
        ];
        dims.forEach(({ key, label, scale }) => {
            const val = w[key];
            const entry = scale && scale[val];
            if (entry) {
                chips.push(`<span style="font-size: 0.75rem; color: var(--text-muted); padding: 2px 8px; border-radius: 999px; background: var(--card-bg); border: 1px solid var(--border);">${label}: <strong style="color: var(--text);">${entry.label.replace(' (Default)', '')}</strong></span>`);
            }
        });
        previewChips.innerHTML = chips.join('');
    }

    if (typeof lucide !== 'undefined') refreshIcons();
}

// Initialize UI from scheduler default weights on page load
refreshOptimizationUI();

function setAppStage(stage) {
    const landing = document.getElementById('landing-stage');
    const upload = document.getElementById('upload-stage');
    const single = document.getElementById('single-upload-stage');
    const preview = document.getElementById('preview-stage');
    const schedule = document.getElementById('schedule-stage');

    const landingNav = document.getElementById('nav-landing-actions');
    const scheduleNav = document.getElementById('nav-schedule-actions');

    if (stage === 'preview') {
        const setup = document.getElementById('schedule-setup');
        const scheduleConfig = document.getElementById('schedule-config');
        const priorities = document.getElementById('optimization-priorities');
        const courseCoverage = document.getElementById('course-coverage-panel');
        if (setup) {
            [scheduleConfig, priorities, courseCoverage].forEach(control => {
                if (control) {
                    control.classList.remove('setup-controls-hidden');
                    setup.appendChild(control);
                }
            });
        }
    }

    if (landing) landing.style.display = 'none';
    if (upload) upload.style.display = 'none';
    if (single) single.style.display = 'none';
    if (preview) preview.style.display = 'none';
    if (schedule) schedule.style.display = 'none';

    if (stage === 'schedule') {
        if (schedule) schedule.style.display = 'block';
        if (landingNav) landingNav.style.display = 'none';
        if (scheduleNav) scheduleNav.style.display = 'flex';
        document.body.classList.remove('sidebar-hidden');
    } else {
        if (stage === 'landing' && landing) landing.style.display = 'block';
        if (stage === 'upload' && upload) upload.style.display = 'block';
        if (stage === 'single-upload' && single) single.style.display = 'block';
        if (stage === 'preview' && preview) preview.style.display = 'block';

        if (landingNav) landingNav.style.display = 'flex';
        if (scheduleNav) scheduleNav.style.display = 'none';
        document.body.classList.add('sidebar-hidden');
    }
    refreshIcons();
}

async function resetToLanding() {
    if (!(await showConfirm('Return to the start screen? This will clear the current schedule and uploaded data.'))) return;
    clearAutosaveDraft();
    files.people = [];
    files.mrr = null;
    files.teaching = null;
    updateFileList();
    setAppStage('landing');
    const alertArea = document.getElementById('schedule-alerts');
    if (alertArea) alertArea.innerHTML = '';
    if (window.scheduler) {
        window.scheduler.state.schedule = {};
        window.scheduler.state.history = [];
        window.scheduler.state.redoStack = [];
        window.scheduler.state.activeAssignment = null;
        window.scheduler.state.optimizationCount = 0;
        window.scheduler.state.instructors.forEach(inst => {
            inst.assigned = 0;
            inst.assignments = [];
        });
    }
}

// --- Navigation ---
function showTripleUpload() {
    setAppStage('upload');
}

function showSingleUpload() {
    const title = document.getElementById('single-upload-title');
    const action = document.getElementById('single-upload-action');
    const description = document.getElementById('single-upload-description');
    if (title) title.textContent = 'Upload a roster CSV';
    if (action) action.textContent = 'Click or drag to upload your consolidated CSV';
    if (description) description.textContent = 'Include instructors, courses, required hours, preferences, and unavailability.';
    setAppStage('single-upload');
}

function showSessionUpload() {
    const title = document.getElementById('single-upload-title');
    const action = document.getElementById('single-upload-action');
    const description = document.getElementById('single-upload-description');
    if (title) title.textContent = 'Load a saved session';
    if (action) action.textContent = 'Click or drag to upload your saved schedule (.json)';
    if (description) description.textContent = 'Resume a prior schedule with its roster, setup choices, and manual edits.';
    setAppStage('single-upload');
}

function backToLanding() {
    setAppStage('landing');
}

function startManual() {
    window.scheduler.startFromEmpty();
}

function backToUpload() {
    backToLanding();
}

// --- File Upload Logic ---
if (dropzone) {
    dropzone.onclick = () => fileInput.click();
    fileInput.onchange = (e) => handleFiles(e.target.files);
    dropzone.ondragover = (e) => { e.preventDefault(); dropzone.classList.add('dragover'); };
    dropzone.ondragleave = () => dropzone.classList.remove('dragover');
    dropzone.ondrop = (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        handleFiles(e.dataTransfer.files);
    };
}

// Single file upload logic (Supports .json session state or .csv input data)
function handleSingleFileInput(file) {
    if (!file) return;
    const name = (file.name || "").toLowerCase();
    if (name.endsWith('.json')) {
        const reader = new FileReader();
        reader.onload = (e) => {
            if (!window.scheduler.importSessionJSON(e.target.result)) {
                showToast(window.scheduler.lastImportError || 'This session file could not be loaded.', 'error');
            }
        };
        reader.readAsText(file);
    } else {
        const reader = new FileReader();
        reader.onload = (e) => {
            const text = (e.target.result || "").trim();
            if (text.startsWith('{')) {
                if (window.scheduler.importSessionJSON(text)) return;
                showToast(window.scheduler.lastImportError || 'This session file could not be loaded.', 'error');
                return;
            }
            Papa.parse(file, {
                header: true,
                skipEmptyLines: true,
                complete: (results) => {
                    window.scheduler.processSingleFile(results.data);
                }
            });
        };
        reader.readAsText(file);
    }
}

const singleFileInput = document.getElementById('single-file-input');
if (singleFileInput) {
    singleFileInput.onchange = (e) => {
        handleSingleFileInput(e.target.files[0]);
    };
    // A repeated upload may use the same file; clear the old selection first
    // so the browser emits a fresh change event.
    singleFileInput.onclick = (e) => e.stopPropagation();
}

// Drag and drop for single file
const singleDropzone = document.getElementById('single-dropzone');
if (singleDropzone) {
    singleDropzone.onclick = (e) => {
        // The hidden input's synthetic click bubbles to this element.
        // Ignore that event to avoid reopening the picker recursively.
        if (e.target === singleFileInput) return;
        if (singleFileInput) {
            singleFileInput.value = '';
            singleFileInput.click();
        }
    };
    singleDropzone.ondragover = (e) => { e.preventDefault(); singleDropzone.classList.add('dragover'); };
    singleDropzone.ondragleave = () => singleDropzone.classList.remove('dragover');
    singleDropzone.ondrop = (e) => {
        e.preventDefault();
        singleDropzone.classList.remove('dragover');
        handleSingleFileInput(e.dataTransfer.files[0]);
    };
}

async function sniffFileType(file) {
    // Recognize the raw department exports by their contents.
    try {
        const head = await file.slice(0, 20000).text();
        const firstLine = head.split(/\r?\n/, 1)[0];
        if (/(^|,)"?ResponseId"?(,|$)/.test(firstLine) || /(^|,)"?Q1_\d+(_\d+)?"?(,|$)/.test(firstLine)) return 'people';
        if (/Offered Courses/i.test(head.slice(0, 200)) || (/External Id/.test(head) && /\(Instr\)/.test(head))) return 'teaching';
        if (/name_last|hours working in mrr/i.test(firstLine)) return 'mrr';
    } catch (err) {
        console.warn('Could not read file header', err);
    }
    return null;
}

function detectFileTypeByName(filename) {
    const lower = String(filename || '').toLowerCase().trim();
    const base = lower.replace(/\.[^.]+$/, '');
    const tokens = base.split(/[^a-z0-9]+/).filter(Boolean);
    const matches = [];
    if (tokens.includes('people') || tokens.includes('survey')) matches.push('people');
    if (tokens.includes('mrr')) matches.push('mrr');
    if (['teaching', 'teach', 'section', 'sections', 'offerings', 'offering'].some(t => tokens.includes(t))) matches.push('teaching');
    return matches.length === 1 ? matches[0] : null;
}

async function handleFiles(fileList) {
    const unrecognized = [];
    for (const file of Array.from(fileList)) {
        const type = (await sniffFileType(file)) || detectFileTypeByName(file.name);
        if (!type) {
            unrecognized.push(file.name);
            continue;
        }
        if (type === 'people') {
            if (!files.people.some(f => f.name === file.name && f.size === file.size)) files.people.push(file);
        } else {
            files[type] = file;
        }
    }
    updateFileList();
    if (unrecognized.length) {
        showToast(`Could not recognize: ${unrecognized.join(', ')}. Expected a Qualtrics survey export, a UniTime offerings export, or an MRR list.`, 'error');
    }
}

function updateFileList() {
    const list = document.getElementById('file-list');
    if (!list) return;
    list.innerHTML = '';
    const rows = [
        ['Survey(s) (Qualtrics)', files.people.length ? files.people.map(f => f.name).join(', ') : null, true],
        ['Offerings (UniTime)', files.teaching ? files.teaching.name : null, true],
        ['MRR-only TAs', files.mrr ? files.mrr.name : null, false]
    ];
    const esc = escHtml;
    rows.forEach(([label, value, required]) => {
        const item = document.createElement('div');
        item.className = 'file-row';
        const done = Boolean(value);
        const status = done
            ? value.split(', ').map(n => `<span class="file-row-name">${esc(n)}</span>`).join('')
            : `<span class="file-row-missing">${required ? 'missing' : 'optional \u2014 or paste names below'}</span>`;
        item.innerHTML = `<i data-lucide="${done ? 'check-circle' : 'circle'}" class="file-row-icon" style="color: ${done ? 'var(--success)' : 'var(--border)'}"></i>
            <div class="file-row-body"><strong>${label}</strong>${status}</div>`;
        list.appendChild(item);
    });
    refreshIcons();
    refreshStartButton();
}

function refreshStartButton() {
    if (!startBtn) return;
    const pasted = (document.getElementById('mrr-paste')?.value || '').trim();
    const missing = [];
    if (!files.people.length) missing.push('a Qualtrics survey export');
    if (!files.teaching) missing.push('the UniTime offerings export');
    startBtn.disabled = missing.length > 0;
    const hint = document.getElementById('start-hint');
    if (hint) {
        hint.textContent = missing.length
            ? `Still needed: ${missing.join(' and ')}.`
            : (files.mrr || pasted ? '' : 'No MRR-only TAs entered \u2014 you can still continue and add them on the next screen.');
    }
}
document.getElementById('mrr-paste')?.addEventListener('input', refreshStartButton);
updateFileList();

if (startBtn) {
    startBtn.onclick = async () => {
      try {
        const parse = (file, hasHeader) => new Promise(res => Papa.parse(file, { header: hasHeader, skipEmptyLines: true, complete: res }));
        const surveyRaw = await Promise.all(files.people.map(f => parse(f, false)));
        const teachingRaw = await parse(files.teaching, false);
        const pasted = (document.getElementById('mrr-paste')?.value || '').trim();
        const Import = window.ShiftHappensImport;

        const isRawExport = Import && surveyRaw.every(r => Import.isQualtricsExport(r.data));
        if (isRawExport) {
            // Department path: untouched Qualtrics + UniTime exports.
            let mrrRows = [];
            if (files.mrr) mrrRows = (await parse(files.mrr, true)).data;
            const mrrFromFile = Import.parseMrrList(mrrRows, Import.DEFAULT_RULES.mrrOnlyHours);
            const mrrText = [
                ...mrrFromFile.map(m => `${m.last}, ${m.first} ${m.hours}`),
                pasted
            ].filter(Boolean).join('\n');
            try {
                const result = Import.buildRoster({
                    surveys: surveyRaw.map(r => r.data),
                    surveyNames: files.people.map(f => f.name),
                    offerings: teachingRaw.data,
                    mrr: mrrText,
                            rules: collectDepartmentRules()
                });
                window.scheduler.loadImportedRoster(result.instructors, result.report);
            } catch (err) {
                console.error(err);
                showToast(`Import failed: ${err.message}`, 'error');
            }
            return;
        }

        // Legacy path: hand-prepared people.csv / mrr.csv / teaching.csv.
        const [p, m] = await Promise.all([
            parse(files.people[0], true),
            files.mrr ? parse(files.mrr, true) : Promise.resolve({ data: [] })
        ]);
        const mrrData = m.data.length ? m.data
            : (Import ? Import.parseMrrList(pasted, 10).map(x => ({ name_last: x.last, name_first: x.first, hours: x.hours })) : []);
        window.scheduler.processFiles(p.data, mrrData, teachingRaw.data);
      } catch (err) {
        console.error(err);
        showToast(`Could not build the roster: ${err.message}`, 'error');
      }
    };
}

if (makeScheduleBtn) {
    makeScheduleBtn.onclick = async () => {
        setAppStage('schedule');
        makeScheduleBtn.disabled = true;
        makeScheduleBtn.innerHTML = '<i data-lucide="loader-2" class="animate-spin"></i><span>Generating...</span>';
        refreshIcons();

        optimizationBannerShown = false;

        await window.scheduler.runScheduler();

        makeScheduleBtn.disabled = false;
        makeScheduleBtn.innerHTML = '<i data-lucide="calendar"></i><span>Make Schedule</span>';
        refreshIcons();
    };
}

function downloadSample() {
    const content = window.scheduler.generateCSV();
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", "mrr_scheduler_input.csv");
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

function saveSession() {
    const content = window.scheduler.exportSessionJSON();
    const blob = new Blob([content], { type: 'application/json;charset=utf-8;' });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    const now = new Date();
    const localDateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    link.setAttribute("href", url);
    link.setAttribute("download", `shift_happens_session_${localDateStamp}.json`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

window.scheduler.onImportSession = (state) => {
    setAppStage('schedule');

    if (typeof loadConfigToUI === 'function') {
        loadConfigToUI();
    }
    if (typeof refreshOptimizationUI === 'function') {
        refreshOptimizationUI();
    }
};

// --- Preview Logic ---
window.scheduler.onPreview = (state) => {
    setAppStage('preview');

    if (window.ShiftHappensUI && window.ShiftHappensUI.renderImportReport) {
        window.ShiftHappensUI.renderImportReport(state.importReport);
    }
    const escapeText = value => String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const list = document.getElementById('preview-list');
    list.innerHTML = state.instructors.map((inst, idx) => `
        <div class="preview-item" style="background: var(--background); padding: 16px; border-radius: 12px; border: 1px solid ${inst.importWarning ? 'var(--warning)' : 'var(--border)'}; display: flex; flex-direction: column; gap: 12px;">
            ${inst.importWarning ? `<div style="font-size: 0.78rem; color: #92400e; background: #fffbeb; border-radius: 6px; padding: 4px 8px;">&#9888; ${escapeText(inst.importWarning)}</div>` : ''}
            ${inst.notes ? `<div style="font-size: 0.78rem; color: var(--text-muted);"><strong>Survey note:</strong> ${escapeText(inst.notes)}</div>` : ''}
            <div style="display: flex; gap: 12px; align-items: center;">
                <input type="text" value="${escAttr(inst.name)}" id="inst-name-${idx}" aria-label="Instructor name"
                       style="background: transparent; border: none; font-weight: 800; font-size: 1rem; color: var(--text); border-bottom: 2px solid transparent; flex: 1; transition: border-color 0.2s;"
                       onfocus="this.style.borderColor='var(--primary)'" 
                       onblur="this.style.borderColor='transparent'" 
                       oninput="window.scheduler.updateInstructor(${idx}, 'name', this.value)"
                       title="Click to edit Name">
                
                <div style="display: flex; align-items: center; gap: 4px; background: ${inst.isMRR ? 'var(--success)' : 'var(--accent)'}22; padding: 4px 10px; border-radius: 6px;">
                    <i data-lucide="${inst.isMRR ? 'shield' : 'book-open'}" style="width: 14px; height: 14px; color: ${inst.isMRR ? 'var(--success)' : 'var(--accent)'};"></i>
                    <input type="text" value="${escAttr(inst.course)}" aria-label="Course" 
                           style="background: transparent; border: none; font-size: 0.8rem; font-weight: 800; color: ${inst.isMRR ? 'var(--success)' : 'var(--accent)'}; width: 85px; text-transform: uppercase;"
                           oninput="window.scheduler.updateInstructor(${idx}, 'course', this.value)"
                           title="Edit Course">
                </div>

                <div style="display: flex; align-items: center; gap: 4px; font-size: 0.85rem; color: var(--text-muted);">
                    <i data-lucide="clock" style="width: 14px; height: 14px;"></i>
                    <input type="number" value="${inst.required}" aria-label="Required hours" 
                           style="background: transparent; border: none; font-size: 0.85rem; width: 35px; color: var(--text-muted); font-weight: 600;"
                           oninput="window.scheduler.updateInstructor(${idx}, 'required', this.value)"
                           title="Edit Required Hours">
                    <span>hrs</span>
                </div>

                <button class="btn btn-ghost" style="padding: 4px; color: var(--danger);" onclick="deleteInstructorUI(${idx})" title="Delete Instructor" aria-label="Delete instructor">
                    <i data-lucide="trash-2" style="width: 18px; height: 18px;"></i>
                </button>
            </div>

            <div style="border-top: 1px solid var(--border); padding-top: 12px; display: flex; align-items: center; gap: 8px;">
                <i data-lucide="repeat-2" style="width: 14px; height: 14px; color: var(--text-muted); flex-shrink: 0;"></i>
                <span style="font-size: 0.75rem; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em; white-space: nowrap;">Back-to-Back</span>
                <select onchange="window.scheduler.updateInstructor(${idx}, 'pref', this.value)"
                        style="font-size: 0.75rem; background: var(--card-bg); border: 1px solid var(--border); border-radius: 6px; color: var(--text); padding: 3px 6px; cursor: pointer;">
                    <option value="No preference" ${(inst.pref || '').toLowerCase().includes('no preference') || !(inst.pref || '').trim() ? 'selected' : ''}>No preference</option>
                    <option value="Yes"           ${(inst.pref || '').toLowerCase().includes('yes') ? 'selected' : ''}>Yes – prefer B2B</option>
                    <option value="No"            ${(inst.pref || '').toLowerCase().includes('no') && !(inst.pref || '').toLowerCase().includes('preference') ? 'selected' : ''}>No – spread out</option>
                </select>
            </div>

            <div style="border-top: 1px solid var(--border); padding-top: 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                    <span style="font-size: 0.75rem; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em;">Constraints</span>
                    <div style="display: flex; gap: 4px;">
                        <select id="add-day-${idx}" style="font-size: 0.75rem; background: var(--card-bg); border: 1px solid var(--border); border-radius: 4px; color: var(--text);">
                            ${state.config.days.map(d => `<option value="${escAttr(d)}">${escHtml(d)}</option>`).join('')}
                        </select>
                        <select id="add-time-${idx}" style="font-size: 0.75rem; background: var(--card-bg); border: 1px solid var(--border); border-radius: 4px; color: var(--text);">
                            ${state.config.slots.map(s => `<option value="${escAttr(s)}">${escHtml(s)}</option>`).join('')}
                        </select>
                        <button class="btn btn-ghost" style="padding: 2px 6px; border: 1px solid var(--border);" onclick="addConstraintUI(${idx})">
                            <i data-lucide="plus" style="width: 12px; height: 12px;"></i>
                        </button>
                    </div>
                </div>
                <div id="constraints-${idx}" style="display: flex; flex-wrap: wrap; gap: 6px;">
                    ${inst.unavail.length === 0 ? '<span style="font-size: 0.75rem; color: var(--text-muted); italic;">No constraints</span>' : inst.unavail.sort().map(slot => `
                        <div class="btn btn-ghost" style="font-size: 0.7rem; padding: 2px 8px; background: var(--danger)11; border: 1px solid var(--danger)33; color: var(--danger); border-radius: 12px; gap: 4px;">
                            ${escHtml(slot)}
                            <i data-lucide="x" class="remove-constraint-btn" style="width: 10px; height: 10px; cursor: pointer;" data-idx="${idx}" data-slot="${escAttr(slot)}" role="button" tabindex="0" aria-label="Remove constraint ${escAttr(slot)}"></i>
                        </div>
                    `).join('')}
                </div>
            </div>
        </div>
    `).join('');
    list.querySelectorAll('.remove-constraint-btn').forEach(el => {
        const activate = () => removeConstraintUI(Number(el.dataset.idx), el.dataset.slot);
        el.addEventListener('click', activate);
        el.addEventListener('keydown', ev => {
            if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); activate(); }
        });
    });
    renderCourseCoverageUI();
    refreshIcons();
    scheduleAutosave();
};

function renderCourseCoverageUI() {
    const container = document.getElementById('course-chips-container');
    if (!container) return;
    
    const scheduler = window.scheduler;
    const available = scheduler.getAvailableCourses ? scheduler.getAvailableCourses() : [];
    const detected = scheduler.getDetectedCourses ? scheduler.getDetectedCourses() : [];
    const activeCore = (scheduler.state && scheduler.state.config && scheduler.state.config.coreCourses) || [];
    const customCourses = (scheduler.state && scheduler.state.config && scheduler.state.config.customCoreCourses) || [];

    container.innerHTML = available.map(course => {
        const isSelected = activeCore.some(c => scheduler.normalizeCourse(c) === scheduler.normalizeCourse(course));
        const isDetected = detected.some(d => scheduler.normalizeCourse(d) === scheduler.normalizeCourse(course));
        const isCustom = customCourses.includes(course);

        const borderCol = isSelected ? 'var(--primary)' : 'var(--border)';
        const bgCol = isSelected ? 'rgba(99, 102, 241, 0.12)' : 'var(--bg)';
        const textCol = isSelected ? 'var(--primary)' : 'var(--text)';

        return `
            <div style="display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 8px; border: 1px solid ${borderCol}; background: ${bgCol}; cursor: pointer; transition: all 0.15s ease;" tabindex="0" role="button" aria-pressed="${isSelected}"
                 data-course="${escAttr(course)}" onclick="toggleCourseUI(this.dataset.course)" onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleCourseUI(this.dataset.course); }" title="Click to ${isSelected ? 'uncheck' : 'require'} coverage for ${escAttr(course)}">
                <input type="checkbox" ${isSelected ? 'checked' : ''} style="cursor: pointer; pointer-events: none;" />
                <span style="font-weight: 700; font-size: 0.85rem; color: ${textCol};">${escHtml(course)}</span>
                ${isDetected ? '<span style="font-size: 0.65rem; background: var(--border); padding: 1px 5px; border-radius: 4px; color: var(--text-muted); font-weight: 600;">Taught</span>' : ''}
                ${isCustom ? `
                    <button type="button" class="btn btn-ghost" style="padding: 0; margin-left: 2px; color: var(--danger); width: 14px; height: 14px; display: inline-flex; align-items: center; justify-content: center; font-size: 14px; line-height: 1;"
                            data-course="${escAttr(course)}" onclick="event.stopPropagation(); removeCustomCourseUI(this.dataset.course)" title="Delete custom course">
                        &times;
                    </button>
                ` : ''}
            </div>
        `;
    }).join('');

    if (typeof lucide !== 'undefined') refreshIcons();
}

function toggleCourseUI(course) {
    const scheduler = window.scheduler;
    const activeCore = scheduler.state.config.coreCourses || [];
    const currentlySelected = activeCore.some(c => scheduler.normalizeCourse(c) === scheduler.normalizeCourse(course));
    scheduler.toggleRequiredCourse(course, !currentlySelected);
    renderCourseCoverageUI();
}

function selectAllCoursesUI(selectAll) {
    const scheduler = window.scheduler;
    if (selectAll) {
        scheduler.setRequiredCourses(scheduler.getAvailableCourses());
    } else {
        scheduler.setRequiredCourses([]);
    }
    renderCourseCoverageUI();
}

function selectDetectedCoursesUI() {
    const scheduler = window.scheduler;
    scheduler.setRequiredCourses(null); // resets to auto-detected
    renderCourseCoverageUI();
}

function addCustomCourseUI() {
    const input = document.getElementById('new-course-input');
    if (!input) return;
    const courseName = String(input.value || '').trim();
    if (!courseName) return;
    window.scheduler.addRequiredCourse(courseName);
    input.value = '';
    renderCourseCoverageUI();
}

function removeCustomCourseUI(course) {
    window.scheduler.removeRequiredCourse(course);
    renderCourseCoverageUI();
}

function addConstraintUI(idx) {
    const day = document.getElementById(`add-day-${idx}`).value;
    const time = document.getElementById(`add-time-${idx}`).value;
    const slot = `${day} ${time}`;
    window.scheduler.addConstraint(idx, slot);
    window.scheduler.onPreview(window.scheduler.state); // Re-render preview
}

function removeConstraintUI(idx, slot) {
    window.scheduler.removeConstraint(idx, slot);
    window.scheduler.onPreview(window.scheduler.state); // Re-render preview
}

function addInstructorUI() {
    window.scheduler.addInstructor();

    // Scroll to bottom and focus new input
    const list = document.getElementById('preview-list');
    list.scrollTop = list.scrollHeight;

    const newIdx = window.scheduler.state.instructors.length - 1;
    setTimeout(() => {
        const input = document.getElementById(`inst-name-${newIdx}`);
        if (input) {
            input.focus();
            input.select();
        }
    }, 50);
}

async function deleteInstructorUI(idx) {
    if (await showConfirm('Are you sure you want to remove this instructor?')) {
        window.scheduler.deleteInstructor(idx);
    }
}

// --- Full View Logic ---
function toggleFullView() {
    const body = document.body;
    const isFull = body.classList.toggle('full-view-mode');
    const icon = document.getElementById('fullview-icon');
    if (icon) icon.setAttribute('data-lucide', isFull ? 'minimize' : 'maximize');
    const btn = document.getElementById('btn-fullview');
    if (btn) btn.classList.toggle('active', isFull);
    refreshIcons();

    // Re-render to adjust grid layout if needed
    if (window.scheduler.state.schedule && Object.keys(window.scheduler.state.schedule).length > 0) {
        window.scheduler.render();
    }
}

function toggleSidebar() {
    document.body.classList.toggle('sidebar-hidden');
    refreshIcons();
}

// --- Theme Logic ---
function toggleTheme() {
    const current = document.body.getAttribute('data-theme') || 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    storageSet(THEME_KEY, next);
}

// --- Scheduler UI Integration ---

let rosterFilterQuery = '';

function renderRoster(state) {
    const roster = document.getElementById('sidebar-roster');
    if (!roster) return;
    const slotsByDay = state.config.slotsByDay || {};
    const query = (rosterFilterQuery || '').trim().toLowerCase();
    const rosterList = [...state.instructors]
        .sort((a, b) => a.name.localeCompare(b.name))
        .filter(inst => !query
            || String(inst.name || '').toLowerCase().includes(query)
            || String(inst.course || '').toLowerCase().includes(query));

    if (query && !rosterList.length) {
        roster.innerHTML = `<p style="color: var(--text-muted); font-size: 0.85rem;">No staff match \u201c${escHtml(rosterFilterQuery)}\u201d.</p>`;
        return;
    }

    roster.innerHTML = rosterList.map(inst => {
        const assignments = inst.assignments || [];
        const required = inst.required || 0;
        const assigned = assignments.length;
        const remaining = required - assigned;
        const prefRaw = (inst.pref || "").trim().toLowerCase();

        // 1. Back-to-Back Status
        let btBMarkup = "";
        const isB2Byes = prefRaw.includes("yes");
        const isB2Bno = prefRaw.includes("no") && !prefRaw.includes("preference");

        if (required > 1 && (isB2Byes || isB2Bno)) {
            const daysMap = {};
            assignments.forEach(a => {
                const [d, t] = a.split(' ');
                const slotsForDay = slotsByDay[d] || window.scheduler.state.config.slots;
                (daysMap[d] = daysMap[d] || []).push(slotsForDay.indexOf(t));
            });

            let hasAdjacent = false;
            Object.values(daysMap).forEach(idxs => {
                idxs.sort((a, b) => a - b);
                for (let i = 0; i < idxs.length - 1; i++) {
                    if (idxs[i + 1] - idxs[i] === 1) hasAdjacent = true;
                }
            });

            if (isB2Byes) {
                btBMarkup = hasAdjacent ? '<span style="font-size: 10px; color: #10b981;">\u2728 Got B2B!</span>' : '<span style="font-size: 10px; color: var(--danger);">\u274c No B2B</span>';
            } else {
                btBMarkup = !hasAdjacent ? '<span style="font-size: 10px; color: #10b981;">\u2728 Spaced out!</span>' : '<span style="font-size: 10px; color: var(--danger);">\u274c Got B2B</span>';
            }
        }

        // 2. Conflict Tooltip
        let conflictMarkup = "";
        if ((inst.unavail || []).length > 0) {
            const grouped = {};
            inst.unavail.forEach(u => {
                const pts = u.split(' ');
                if (pts[0] && pts[1]) (grouped[pts[0]] = grouped[pts[0]] || []).push(pts[1]);
            });
            const tooltip = Object.entries(grouped).map(([d, times]) => `${d}: ${[...times].sort().join(', ')} `).join('\n');
            conflictMarkup = `<span style="font-size: 10px; color: var(--danger); border-bottom: 1px dotted var(--danger); cursor: help;" title="Conflicts:\n${escAttr(tooltip)}">\u26a0\ufe0f Conflicts</span> `;
        }

        // 3. Assignment Tooltip
        const assignGrouped = {};
        assignments.forEach(a => {
            const pts = a.split(' ');
            (assignGrouped[pts[0]] = assignGrouped[pts[0]] || []).push(pts[1]);
        });
        const assignTooltip = Object.entries(assignGrouped).map(([d, times]) => `${d}: ${[...times].sort().join(', ')} `).join('\n');
        const assignMarkup = `<span style="font-size: 10px; color: var(--primary); border-bottom: 1px dotted var(--primary); cursor: help;" title="Scheduled:\n${escAttr(assignTooltip || 'None')}">\ud83d\udcc5 Slots</span> `;

        const assignButton = remaining > 0
            ? `<button type="button" class="btn btn-ghost assign-hours-btn" onclick="event.stopPropagation(); openAssignModal(this.closest('.staff-card').dataset.id, this)">Assign hours (${remaining}h left)</button>`
            : '';

        return `
        <div class="staff-card" draggable="true" tabindex="0"
            title="Click to assign hours for ${escAttr(inst.name)}"
            aria-label="Assign hours for ${escAttr(inst.name)}"
            onclick="handleRosterCardClick(event)" onkeydown="handleRosterCardKey(event)"
            ondragstart="handleDragStart(event)"
            onmouseenter="highlightStaff(this.dataset.id)" onmouseleave="clearHighlights()"
            data-id="${escAttr(inst.id || '')}" data-name="${escAttr(inst.name)}" data-course="${escAttr(inst.course)}" data-mrr="${inst.isMRR}">
            <div class="flex-between">
                <span class="course-badge">${escHtml(inst.course)}</span>
                <span style="font-size: 10px; opacity: 0.7;">${assigned}/${required}h</span>
            </div>
            <strong style="color: var(--text);">${escHtml(inst.name)}</strong>
            <div style="margin-top: 4px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                ${btBMarkup}
                ${assignMarkup}
                ${conflictMarkup}
            </div>
            ${assignButton}
        </div>
        `;
    }).join('');
}

window.scheduler.onRender = (state) => {
    const grid = document.getElementById('main-grid');
    const hasSchedule = state.schedule && Object.keys(state.schedule).length > 0;
    if (hasSchedule) {
        setAppStage('schedule');
    }
    const roster = document.getElementById('sidebar-roster');
    const { days, slots, coreCourses, slotsByDay } = state.config;

    const allSlots = window.scheduler.getAllSlots ? window.scheduler.getAllSlots() : (slots || []);
    const isSlotActive = (day, time) => {
        const list = (slotsByDay && slotsByDay[day]) || slots || [];
        return list.includes(time);
    };

    renderRoster(state);

    // Build Grid Template (single string assignment; MRR claim labels are
    // derived from scheduler state here, not by scanning the DOM afterwards)
    grid.style.gridTemplateColumns = `80px repeat(${days.length}, 1fr)`;
    let gridHtml = '<div class="grid-header">Time</div>' + days.map(d => `<div class="grid-header"> ${escHtml(d)}</div> `).join('');

    allSlots.forEach(t => {
        gridHtml += `<div class="grid-time"> ${escHtml(t)}</div> `;
        days.forEach(d => {
            const isActive = isSlotActive(d, t);
            if (!isActive) {
                gridHtml += `<div class="grid-cell" style="background: var(--border); opacity: 0.3;"></div> `;
            } else {
                const slotId = `${d} ${t}`;
                const entries = state.schedule[d]?.[t] || [];
                const isFullView = document.body.classList.contains('full-view-mode');

                const missing = (coreCourses && coreCourses.length && window.scheduler.getMissingCoreForEntries)
                    ? window.scheduler.getMissingCoreForEntries(entries) : [];
                const mrrEntries = entries.filter(e => e.isMRR);
                const claimByEntry = new Map();
                if (mrrEntries.length) {
                    const share = mrrEntries.length ? Math.ceil(missing.length / mrrEntries.length) : 0;
                    mrrEntries.forEach((entry, i) => {
                        const claims = share ? missing.slice(i * share, (i + 1) * share) : [];
                        claimByEntry.set(entry, claims.length ? `MRR / ${claims.join(', ')}` : 'MRR/Gen');
                    });
                }

                const cellHtml = entries.map(entry => {
                    const inferredInstructor = entry.instructorId
                        ? window.scheduler.findInstructor(entry.instructorId)
                        : state.instructors.find(instructor => instructor.name === entry.name);
                    const instructorId = entry.instructorId || inferredInstructor?.id || '';
                    let displayName = entry.name;
                    if (isFullView) {
                        const parts = String(entry.name).split(',');
                        if (parts.length > 1) {
                            const last = parts[0].trim();
                            const firstParts = parts[1].trim().split(/\s+/);
                            const initials = firstParts.map(part => (part[0] || '').toUpperCase() + '.').join(' ');
                            displayName = `${last}, ${initials}`;
                        }
                    }

                    const isActive = state.activeAssignment &&
                        state.activeAssignment.d === d &&
                        state.activeAssignment.t === t &&
                        state.activeAssignment.name === entry.name;
                    const hasConflict = !!inferredInstructor
                        && (inferredInstructor.unavail || []).includes(slotId);
                    const badgeText = entry.isMRR ? (claimByEntry.get(entry) || entry.course) : entry.course;

                    return `
                        <div class="staff-card ${isActive ? 'active-placement' : ''}" draggable="true" tabindex="0"
                             aria-label="${escAttr(entry.name)} at ${escAttr(slotId)}${hasConflict ? ' (unavailable override)' : ''}"
                             ondragstart="handleDragStart(event)"
                             onclick="scrollToRosterStaff(this.dataset.id)"
                             onkeydown="handleGridCardKey(event)"
                             onmouseenter="highlightStaff(this.dataset.id)" onmouseleave="clearHighlights()"
                             data-id="${escAttr(instructorId || '')}" data-slot="${escAttr(slotId)}" data-name="${escAttr(entry.name)}" data-course="${escAttr(entry.course)}" data-mrr="${entry.isMRR}">
                            <div class="staff-card-header">
                                <span class="course-badge">${escHtml(badgeText)}</span>${hasConflict ? '<span class="conflict-badge" title="Assigned during unavailable time (manual override)">\u26a0 conflict</span>' : ''}
                                <span class="staff-name">${escHtml(displayName)}</span>
                            </div>
                            <button class="unassign-button" type="button" title="Remove ${escAttr(entry.name)} from ${escAttr(slotId)}" aria-label="Remove ${escAttr(entry.name)} from ${escAttr(slotId)}"
                                onclick="unassignStaffFromSlot(this.parentElement.dataset.id, this.parentElement.dataset.slot, event)">
                                <i data-lucide="x"></i>
                            </button>
                        </div>
                    `;
                }).join('');
                gridHtml += `
                    <div class="grid-cell" id="${escAttr(slotId)}" ondragover="handleDragOver(event)" ondrop="handleDrop(event)">
                        ${cellHtml}
                    </div>
                `;
            }
        });
    });
    grid.innerHTML = gridHtml;

    renderScheduleSummary(state);
    window.ShiftHappensUI.renderFeasibilityReport(state);
    refreshGaps(state);
    refreshHoursWarnings(state);
    scheduleAutosave();

    // Optimization Feedback
    if (!optimizationBannerShown && state.optimizationCount > 0) {
        const alerts = document.getElementById('schedule-alerts');
        if (alerts) {
            const isDone = !state.activeAssignment;
            const alertId = 'opt-alert';
            let alert = document.getElementById(alertId);
            if (!alert) {
                alert = document.createElement('div');
                alert.id = alertId;
                alert.className = 'glass-card animate-fade-in';
                alert.style.cssText = 'background: var(--success)22; border: 1px solid var(--success)44; padding: 12px 20px; display: flex; align-items: center; gap: 12px; margin-bottom: 20px;';
                alerts.prepend(alert);
            }
            alert.innerHTML = `
                <i data-lucide="sparkles" style="color: var(--success); width: 20px; height: 20px;"></i>
                <div style="flex: 1;">
                    <strong style="color: var(--success); display: block; font-size: 0.9rem;">${isDone ? 'Optimization Complete' : 'Optimizing Schedule...'}</strong>
                    <p style="font-size: 0.75rem; color: var(--text-muted);">${state.optimizationCount} assignments improved for better course balance and preferences.</p>
                </div>
            `;
            refreshIcons();

            if (isDone) {
                optimizationBannerShown = true;
                setTimeout(() => {
                    const finalAlert = document.getElementById(alertId);
                    if (finalAlert) finalAlert.classList.replace('animate-fade-in', 'animate-fade-out');
                    setTimeout(() => finalAlert?.remove(), 400);
                }, 4000);
            }
        }
    }
    refreshIcons();
};

// --- Undo ---
function undo() {
    window.scheduler.undo();
}

function redo() {
    window.scheduler.redo();
}

function unassignStaffFromSlot(instructorId, slotId, event) {
    if (event) event.stopPropagation();
    if (!window.scheduler.removeStaffFromSlot(instructorId, slotId)) {
        showToast('This assignment could not be removed. Please reload the session and try again.', 'error');
    }
}

// --- Drag & Drop ---
let draggingItem = null;
let lastDragEndAt = 0;
function handleDragStart(e) {
    draggingItem = e.target;
    e.target.classList.add('dragging');

    // Highlight unavailability
    const instructorId = e.target.dataset.id;
    const staff = window.scheduler.findInstructor(instructorId);
    if (staff) {
        staff.unavail.forEach(id => {
            const cell = document.getElementById(id);
            if (cell) cell.classList.add('unavail-highlight');
        });
    }
}

function handleDragOver(e) {
    e.preventDefault();
}

async function handleDrop(e) {
    e.preventDefault();
    const cell = e.target.closest('.grid-cell');
    const targetStaffCard = e.target.closest('.staff-card');

    if (cell && draggingItem) {
        const instructorId = draggingItem.dataset.id;
        const staff = window.scheduler.findInstructor(instructorId);
        const name = staff?.name || draggingItem.dataset.name;
        const oldId = draggingItem.parentElement.id;
        const fromRoster = !draggingItem.dataset.slot;
        const newId = cell.id;

        if (oldId === newId) {
            cleanupDrag();
            return;
        }

        // Swap Logic
        if (!fromRoster && targetStaffCard && targetStaffCard !== draggingItem) {
            const targetId = targetStaffCard.dataset.id;
            const targetStaff = window.scheduler.findInstructor(targetId);
            const targetName = targetStaff?.name || targetStaffCard.dataset.name;

            if (targetStaff) {
                // Check if either person is unavailable in their proposed new slots
                if (staff && staff.unavail.includes(newId)) {
                    if (!(await showConfirm(`${name} is unavailable at ${newId}. Proceed with swap?`))) {
                        cleanupDrag();
                        return;
                    }
                }
                if (targetStaff && targetStaff.unavail.includes(oldId)) {
                    if (!(await showConfirm(`${targetName} is unavailable at ${oldId}. Proceed with swap?`))) {
                        cleanupDrag();
                        return;
                    }
                }

                window.scheduler.swapStaff(instructorId, oldId, targetId, newId);
                cleanupDrag();
                return;
            }
        }

        if (staff && staff.unavail.includes(cell.id)) {
            if (!(await showConfirm(`${name} is unavailable at ${cell.id}. Proceed?`))) {
                cleanupDrag();
                return;
            }
        }

        if (staff && staff.assignments && staff.assignments.includes(newId)) {
            showToast(`${name} is already assigned to ${newId}. Cannot assign the same person twice to the same slot.`, 'error');
            cleanupDrag();
            return;
        }

        // Update state via the scheduler engine. Roster drags add a new
        // assignment; grid drags move the existing one.
        if (fromRoster) {
            const allowUnavailable = !!(staff && staff.unavail.includes(newId));
            if (!window.scheduler.assignStaffToSlot(instructorId, newId, { allowUnavailable })) {
                showToast(`${name} could not be assigned to ${newId}.`, 'error');
            }
        } else {
            window.scheduler.moveStaff(instructorId, oldId, newId);
        }
    }
    cleanupDrag();
}


// --- Click-to-assign placement popup ---
// Clicking a roster staff card (or its "Assign hours" button) opens a window
// listing every active slot for that instructor: available slots can be filled
// with one click, unavailable slots are shown and can be overridden after a
// confirmation, and already-assigned slots are marked.
let assignInstructorId = null;
let assignReturnFocus = null;

function openAssignModal(instructorId, openerEl) {
    const data = window.scheduler.getPlacementOptions(instructorId);
    if (!data) { showToast('Could not find that staff member.', 'error'); return; }
    assignInstructorId = data.instructor.id;
    assignReturnFocus = openerEl || document.activeElement;
    renderAssignModal(data);
    const modal = document.getElementById('assign-modal');
    if (!modal) return;
    modal.style.display = 'flex';
    modal.classList.remove('hidden');
    const closeBtn = modal.querySelector('.modal-close');
    if (closeBtn) closeBtn.focus();
}

function renderAssignModal(data) {
    if (!data) return;
    const inst = data.instructor;
    const titleEl = document.getElementById('assign-modal-title');
    const summaryEl = document.getElementById('assign-modal-summary');
    const noteEl = document.getElementById('assign-modal-note');
    const listEl = document.getElementById('assign-slot-list');
    if (!listEl) return;

    if (titleEl) titleEl.textContent = `Assign hours — ${inst.name}`;
    if (summaryEl) {
        let tail;
        if (inst.remaining > 0) tail = `${inst.remaining}h still needed — click a slot to assign it.`;
        else if (inst.remaining === 0) tail = 'All required hours are assigned.';
        else tail = `Over-assigned by ${Math.abs(inst.remaining)}h — further assignments add more hours.`;
        summaryEl.textContent = `${inst.course} · Assigned ${inst.assigned} of ${inst.required}h · ${tail}`;
    }
    if (noteEl) {
        noteEl.textContent = 'Unavailable slots are this person\u2019s blocked or teaching times. '
            + 'Clicking one asks you to confirm an override; overrides stay marked with a warning on the calendar.';
    }

    listEl.innerHTML = '';
    const byDay = new Map();
    data.slots.forEach(slot => {
        if (!byDay.has(slot.day)) byDay.set(slot.day, []);
        byDay.get(slot.day).push(slot);
    });

    byDay.forEach((slots, day) => {
        const section = document.createElement('div');
        section.className = 'assign-day';
        const heading = document.createElement('h3');
        heading.textContent = day;
        const row = document.createElement('div');
        row.className = 'assign-day-slots';

        slots.forEach(slot => {
            if (slot.status === 'assigned') {
                const chip = document.createElement('span');
                chip.className = 'assign-chip assign-chip-assigned';
                chip.textContent = `${slot.time} · Assigned`;
                row.appendChild(chip);
                return;
            }
            const btn = document.createElement('button');
            btn.type = 'button';
            const unavailable = slot.status === 'unavailable';
            btn.className = 'assign-chip ' + (unavailable ? 'assign-chip-unavailable' : 'assign-chip-available');
            btn.textContent = unavailable ? `${slot.time} · Unavailable` : slot.time;
            btn.setAttribute('aria-label', unavailable
                ? `${slot.slotId} — unavailable, click to override and assign`
                : `${slot.slotId} — available, click to assign`);
            btn.addEventListener('click', async () => {
                if (unavailable) {
                    const ok = await showConfirm(
                        `${inst.name} is unavailable at ${slot.slotId} (blocked or teaching that time). Assign anyway as an override?`,
                        'Unavailable time');
                    if (!ok) return;
                }
                const done = window.scheduler.assignStaffToSlot(inst.id, slot.slotId, { allowUnavailable: unavailable });
                if (done) {
                    renderAssignModal(window.scheduler.getPlacementOptions(inst.id));
                    showToast(`Assigned ${inst.name} to ${slot.slotId}.`, 'success');
                } else {
                    showToast(`Could not assign ${inst.name} to ${slot.slotId}.`, 'error');
                }
            });
            row.appendChild(btn);
        });

        section.append(heading, row);
        listEl.appendChild(section);
    });
}

function closeAssignModal() {
    const modal = document.getElementById('assign-modal');
    if (modal) { modal.style.display = 'none'; modal.classList.add('hidden'); }
    const targetId = assignInstructorId;
    assignInstructorId = null;
    const opener = assignReturnFocus;
    assignReturnFocus = null;
    if (opener && opener.isConnected && typeof opener.focus === 'function') { opener.focus(); return; }
    if (targetId) {
        const cards = document.querySelectorAll('#sidebar-roster .staff-card');
        for (const card of cards) {
            if (card.dataset.id === targetId) { card.focus(); break; }
        }
    }
}

function handleRosterCardClick(event) {
    if (Date.now() - lastDragEndAt < 250) return; // was a drag, not a click
    const card = event.currentTarget;
    if (card) openAssignModal(card.dataset.id, card);
}

function handleRosterCardKey(event) {
    if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handleRosterCardClick(event);
    }
}

function handleGridCardKey(event) {
    if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        scrollToRosterStaff(event.currentTarget.dataset.id);
    }
}

// --- Manual Swap Logic ---
function openSwapModal() {
    const modal = document.getElementById('swap-modal');
    const staffSelectA = document.getElementById('swap-staff-a');
    const staffSelectB = document.getElementById('swap-staff-b');

    if (!staffSelectA || !staffSelectB || !window.scheduler.state.instructors.length) {
        showToast('No schedule generated yet.', 'error');
        return;
    }

    // Populate staff dropdowns
    const optionsHtml = '<option value="">Select Staff...</option>' +
        window.scheduler.state.instructors
            .filter(i => i.assignments && i.assignments.length > 0)
            .sort((a, b) => a.name.localeCompare(b.name))
            .map(i => `<option value="${escAttr(i.id)}">${escHtml(i.name)}</option>`)
            .join('');

    staffSelectA.innerHTML = optionsHtml;
    staffSelectB.innerHTML = optionsHtml;

    // Reset slots
    document.getElementById('swap-slot-a').innerHTML = '<option value="">Select assignment to swap...</option>';
    document.getElementById('swap-slot-b').innerHTML = '<option value="">Select assignment to swap...</option>';

    modal.style.display = 'flex';
    modal.classList.remove('hidden');
    if (staffSelectA) staffSelectA.focus();
}

function closeSwapModal() {
    const modal = document.getElementById('swap-modal');
    modal.style.display = 'none';
    modal.classList.add('hidden');
}

function populateSwapSlots(which) {
    const instructorId = document.getElementById(`swap-staff-${which}`).value;
    const slotSelect = document.getElementById(`swap-slot-${which}`);

    if (!instructorId) {
        slotSelect.innerHTML = '<option value="">Select assignment to swap...</option>';
        return;
    }

    const staff = window.scheduler.findInstructor(instructorId);
    if (!staff || !staff.assignments.length) {
        slotSelect.innerHTML = '<option value="">No assignments</option>';
        return;
    }

    slotSelect.innerHTML = staff.assignments
        .sort()
        .map(slot => `<option value="${escAttr(slot)}">${escHtml(slot)}</option>`)
        .join('');
}

async function executeManualSwap() {
    const instructorIdA = document.getElementById('swap-staff-a').value;
    const slotA = document.getElementById('swap-slot-a').value;
    const instructorIdB = document.getElementById('swap-staff-b').value;
    const slotB = document.getElementById('swap-slot-b').value;

    if (!instructorIdA || !slotA || !instructorIdB || !slotB) {
        showToast('Please select Staff and Assignments for both A and B.', 'error');
        return;
    }

    if (instructorIdA === instructorIdB) {
        showToast('Cannot swap a staff member with themselves.', 'error');
        return;
    }

    const staffA = window.scheduler.findInstructor(instructorIdA);
    const staffB = window.scheduler.findInstructor(instructorIdB);

    // Constraint checks
    if (staffA.unavail.includes(slotB)) {
        if (!(await showConfirm(`${staffA.name} is unavailable at ${slotB}. Proceed?`))) return;
    }
    if (staffB.unavail.includes(slotA)) {
        if (!(await showConfirm(`${staffB.name} is unavailable at ${slotA}. Proceed?`))) return;
    }

    window.scheduler.swapStaff(instructorIdA, slotA, instructorIdB, slotB);
    closeSwapModal();
}

function cleanupDrag() {
    lastDragEndAt = Date.now();
    if (draggingItem) draggingItem.classList.remove('dragging');
    clearHighlights();
    draggingItem = null;
}

function clearHighlights() {
    document.querySelectorAll('.unavail-highlight').forEach(el => el.classList.remove('unavail-highlight'));
    document.querySelectorAll('.assignment-highlight').forEach(el => el.classList.remove('assignment-highlight'));
}

function highlightStaff(instructorId) {
    clearHighlights();
    const staff = window.scheduler.findInstructor(instructorId);
    if (!staff) return;

    // Highlight all instances of this staff member in the grid (Assignments)
    document.querySelectorAll(`.staff-card[data-id="${instructorId}"]`).forEach(card => {
        card.classList.add('assignment-highlight');
    });

    // Highlight constraints in red
    staff.unavail.forEach(id => {
        const cell = document.getElementById(id);
        if (cell) cell.classList.add('unavail-highlight');
    });
}

function scrollToRosterStaff(instructorId) {
    if (!instructorId) return;
    if (document.body.classList.contains('sidebar-hidden')) {
        document.body.classList.remove('sidebar-hidden');
        if (typeof lucide !== 'undefined') refreshIcons();
    }
    const roster = document.getElementById('sidebar-roster');
    if (!roster) return;

    const cards = Array.from(roster.querySelectorAll('.staff-card'));
    const targetCard = cards.find(card => card.dataset.id === instructorId);
    if (targetCard) {
        targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        highlightStaff(instructorId);
    }
}

const normalizeCourse = c => window.scheduler.normalizeCourse(c);

function renderScheduleSummary(state) {
    const alertArea = document.getElementById('schedule-alerts');
    if (!alertArea) return;

    const { days, slots, slotsByDay, coreCourses } = state.config;
    const allSlots = window.scheduler.getAllSlots ? window.scheduler.getAllSlots() : (slots || []);
    const isSlotActive = (day, time) => {
        const list = (slotsByDay && slotsByDay[day]) || slots || [];
        return list.includes(time);
    };

    // Coverage gaps (missing core with no MRR)
    let activeSlots = 0;
    let gaps = 0;
    const slotCounts = [];

    allSlots.forEach(t => {
        days.forEach(d => {
            if (!isSlotActive(d, t)) return;
            activeSlots++;
            const entries = state.schedule[d]?.[t] || [];
            slotCounts.push(entries.length);

            if (coreCourses && coreCourses.length) {
                const primaries = entries.filter(e => e.dataset ? e.dataset.mrr === 'false' : !e.isMRR).map(e => e.dataset ? e.dataset.course : e.course);
                const normPrimaries = primaries.map(p => normalizeCourse(p));
                const missing = coreCourses.filter(c => {
                    const nc = normalizeCourse(c);
                    return !normPrimaries.some(np => np.includes(nc) || nc.includes(np));
                });
                const hasMRR = entries.some(e => e.dataset ? e.dataset.mrr === 'true' : e.isMRR);
                if (missing.length > 0 && !hasMRR) gaps++;
            }
        });
    });

    const coverageScore = activeSlots ? Math.max(0, Math.round(100 - (gaps / activeSlots) * 100)) : 100;

    // Assignment completeness
    const totalStaff = state.instructors.length || 1;
    const fullyAssigned = state.instructors.filter(i => ((i.assignments || []).length) === (i.required || 0)).length;
    const assignmentScore = Math.round((fullyAssigned / totalStaff) * 100);

    // B2B satisfaction
    let b2bTotal = 0;
    let b2bSatisfied = 0;
    const byDaySlots = (day) => (slotsByDay && slotsByDay[day]) || slots || [];

    state.instructors.forEach(inst => {
        const required = inst.required || 0;
        const prefRaw = (inst.pref || "").trim().toLowerCase();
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

    // Balance score (lower stddev = better)
    let balanceScore = 100;
    if (slotCounts.length > 0) {
        const avg = slotCounts.reduce((a, b) => a + b, 0) / slotCounts.length;
        const variance = slotCounts.reduce((a, b) => a + (b - avg) ** 2, 0) / slotCounts.length;
        const stddev = Math.sqrt(variance);
        balanceScore = Math.max(0, Math.round(100 - stddev * 25));
    }

    const overall = Math.round(
        coverageScore * 0.4 +
        assignmentScore * 0.3 +
        b2bScore * 0.2 +
        balanceScore * 0.1
    );

    let summary = document.getElementById('schedule-summary');
    if (!summary) {
        summary = document.createElement('div');
        summary.id = 'schedule-summary';
        summary.className = 'glass-card score-ribbon';
        alertArea.prepend(summary);
    }

    const scoreClass = overall >= 90 ? 'score-high' : (overall >= 75 ? 'score-mid' : 'score-low');
    summary.innerHTML = `
        <div class="score-main">
            <span class="score-label">Schedule Score</span>
            <span class="score-value ${scoreClass}">${overall}<span class="score-max">/100</span></span>
        </div>
        <div class="score-divider"></div>
        <div class="score-metrics">
            <div class="metric-pill ${gaps === 0 ? 'metric-good' : 'metric-warn'}" title="Required course coverage across all active slots">
                <i data-lucide="${gaps === 0 ? 'shield-check' : 'alert-triangle'}"></i>
                <span><strong>${coverageScore}%</strong> Coverage ${gaps > 0 ? `(${gaps} gaps)` : ''}</span>
            </div>
            <div class="metric-pill ${assignmentScore === 100 ? 'metric-good' : 'metric-warn'}" title="Staff with 100% required hours met">
                <i data-lucide="users"></i>
                <span><strong>${assignmentScore}%</strong> Assigned</span>
            </div>
            <div class="metric-pill ${b2bScore >= 80 ? 'metric-good' : 'metric-neutral'}" title="Back-to-Back teaching preferences fulfilled">
                <i data-lucide="repeat-2"></i>
                <span><strong>${b2bScore}%</strong> B2B</span>
            </div>
            <div class="metric-pill ${balanceScore >= 80 ? 'metric-good' : 'metric-neutral'}" title="Even distribution of staff load across the week">
                <i data-lucide="scale"></i>
                <span><strong>${balanceScore}%</strong> Balance</span>
            </div>
        </div>
    `;
    refreshIcons();
}

function refreshGaps(state) {
    const gapArea = document.getElementById('gap-indicators');
    const alertArea = document.getElementById('schedule-alerts');
    if (!gapArea || !alertArea) return;

    gapArea.innerHTML = '';
    alertArea.querySelectorAll('.gap-alert').forEach(a => a.remove());

    let totalGaps = 0;
    const gapDetails = [];
    (state.config.days || []).forEach(day => {
        (window.scheduler.getSlotsForDay(day) || []).forEach(time => {
            const entries = state.schedule[day]?.[time] || [];
            const missing = window.scheduler.getMissingCoreForEntries(entries);
            const hasMRR = entries.some(e => e.isMRR);
            if (missing.length > 0 && !hasMRR) {
                totalGaps++;
                const label = `${day} ${time}`;
                gapDetails.push(`${label} (Missing: ${missing.join(', ')})`);
                if (totalGaps < 8) {
                    const gap = document.createElement('div');
                    gap.className = 'gap-indicator';
                    gap.textContent = `${label}: Missing ${missing.join(', ')} `;
                    gapArea.appendChild(gap);
                }
            }
        });
    });

    if (totalGaps > 0) {
        const alert = document.createElement('div');
        alert.className = 'gap-alert';
        alert.style.cssText = 'background: #fef2f2; border: 1px solid #f87171; color: #b91c1c; padding: 12px 16px; border-radius: 8px; font-weight: 500; font-size: 0.9rem; display: flex; align-items: flex-start; gap: 12px;';
        const icon = document.createElement('i');
        icon.setAttribute('data-lucide', 'alert-triangle');
        icon.style.cssText = 'width: 20px; height: 20px; flex-shrink: 0; margin-top: 2px;';
        const body = document.createElement('div');
        const heading = document.createElement('div');
        heading.style.cssText = 'font-weight: 700; margin-bottom: 4px;';
        heading.textContent = `Coverage Gaps Detected (${totalGaps})`;
        const details = document.createElement('div');
        details.style.cssText = 'font-size: 0.8rem; opacity: 0.9;';
        details.textContent = gapDetails.slice(0, 5).join(' \u2022 ')
            + (gapDetails.length > 5 ? `... and ${gapDetails.length - 5} more.` : '');
        body.append(heading, details);
        alert.append(icon, body);
        alertArea.appendChild(alert);
    }
}

function refreshHoursWarnings(state) {
    const alertArea = document.getElementById('schedule-alerts');
    if (!alertArea) return;

    // Clear previous hours alerts
    const existingAlerts = alertArea.querySelectorAll('.hours-alert');
    existingAlerts.forEach(a => a.remove());

    const missingHoursStaff = state.instructors.filter(inst => {
        const assigned = (inst.assignments || []).length;
        const required = inst.required || 0;
        return assigned < required;
    });

    const overAssignedStaff = state.instructors.filter(inst => {
        const assigned = (inst.assignments || []).length;
        const required = inst.required || 0;
        return assigned > required;
    });

    if (missingHoursStaff.length > 0) {
        const alert = document.createElement('div');
        alert.className = 'hours-alert';
        alert.style.cssText = 'background: #fffbeb; border: 1px solid #fbbf24; color: #b45309; padding: 12px 16px; border-radius: 8px; font-weight: 500; font-size: 0.9rem; display: flex; align-items: flex-start; gap: 12px;';
        const details = missingHoursStaff.map(s => `${s.name} (${(s.assignments || []).length}/${s.required})`).join(', ');
        alert.innerHTML = `
            <i data-lucide="clock" style="width: 20px; height: 20px; flex-shrink: 0; margin-top: 2px;"></i>
            <div>
                <div style="font-weight: 700; margin-bottom: 4px;">Incomplete Assignments (${missingHoursStaff.length} staff)</div>
                <div style="font-size: 0.8rem; opacity: 0.9;">The following staff need more hours: ${escHtml(details)}</div>
            </div>
        `;
        alertArea.appendChild(alert);
    }

    if (overAssignedStaff.length > 0) {
        const alert = document.createElement('div');
        alert.className = 'hours-alert';
        alert.style.cssText = 'background: #fef2f2; border: 1px solid #f87171; color: #b91c1c; padding: 12px 16px; border-radius: 8px; font-weight: 500; font-size: 0.9rem; display: flex; align-items: flex-start; gap: 12px;';
        const details = overAssignedStaff.map(s => `${s.name} (${(s.assignments || []).length}/${s.required})`).join(', ');
        alert.innerHTML = `
            <i data-lucide="alert-circle" style="width: 20px; height: 20px; flex-shrink: 0; margin-top: 2px;"></i>
            <div>
                <div style="font-weight: 700; margin-bottom: 4px;">Over-Assigned Staff (${overAssignedStaff.length} staff)</div>
                <div style="font-size: 0.8rem; opacity: 0.9;">The following staff have too many hours: ${escHtml(details)}</div>
            </div>
        `;
        alertArea.appendChild(alert);
    }
}

function printSchedule() {
    const hasSchedule = window.scheduler.state.schedule && Object.keys(window.scheduler.state.schedule).length > 0;
    if (!hasSchedule) {
        showToast('Please make or load a schedule first before printing.', 'error');
        return;
    }
    const printMeta = document.getElementById('print-timestamp');
    if (printMeta) {
        printMeta.innerText = `Generated on ${new Date().toLocaleDateString()}`;
    }
    window.print();
}

async function exportHTML() {
    const isFullMode = document.body.classList.contains('full-view-mode');
    const exportFull = await showChoiceDialog({
        title: 'Export schedule',
        message: 'Export the compact Full View layout, or the Normal View?',
        buttons: [
            { label: 'Normal View', value: false },
            { label: 'Full View', value: true, primary: true }
        ]
    });

    const gridHTML = document.getElementById('main-grid').innerHTML;
    const theme = document.body.getAttribute('data-theme') || 'light';
    const dayCount = (window.scheduler.state?.config?.days || []).length || 5;
    const rowCount = (window.scheduler.getAllSlots ? window.scheduler.getAllSlots().length : (window.scheduler.state?.config?.slots || []).length) || 8;

    let inlinedCSS = `:root {
    --primary: #6366f1;
    --primary-hover: #4f46e5;
    --background: #f8fafc;
    --card-bg: rgba(255, 255, 255, 0.8);
    --text: #1e293b;
    --text-muted: #64748b;
    --border: #e2e8f0;
    --accent: #ec4899;
    --success: #10b981;
    --warning: #f59e0b;
    --danger: #ef4444;
    --sidebar-width: 320px;
    --glass: rgba(255, 255, 255, 0.7);
    --glass-border: rgba(255, 255, 255, 0.3);
    --shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1);
    --radius: 12px;
}
[data-theme="dark"] {
    --background: #0f172a;
    --card-bg: rgba(30, 41, 59, 0.8);
    --text: #f1f5f9;
    --text-muted: #94a3b8;
    --border: #334155;
    --glass: rgba(15, 23, 42, 0.7);
    --glass-border: rgba(255, 255, 255, 0.1);
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
    font-family: 'Inter', system-ui, -apple-system, sans-serif;
    background-color: var(--background);
    color: var(--text);
    line-height: 1.5;
    padding: 24px;
    overflow: auto;
    height: auto;
}
.schedule-grid {
    display: grid !important;
    grid-template-columns: 80px repeat(${dayCount}, 1fr);
    gap: 1px;
    background: var(--border);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
    margin: 0 auto;
    max-width: 1400px;
}
.grid-header {
    background: var(--primary);
    color: white;
    padding: 12px;
    font-weight: 600;
    text-align: center;
}
.grid-time {
    background: var(--background);
    padding: 12px;
    font-weight: 500;
    text-align: center;
    display: flex;
    align-items: center;
    justify-content: center;
    border-bottom: 1px solid var(--border);
}
.grid-cell {
    background: var(--card-bg);
    min-height: 120px;
    padding: 8px;
}
.staff-card {
    background: var(--glass);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 8px;
    margin-bottom: 8px;
    font-size: 13px;
    display: flex;
    flex-direction: column;
    gap: 4px;
}
.course-badge {
    font-size: 10px;
    font-weight: 800;
    text-transform: uppercase;
    color: var(--accent);
}
.staff-name {
    font-weight: 700;
    white-space: normal;
    overflow: visible;
    text-overflow: clip;
    overflow-wrap: anywhere;
    line-height: 1.25;
}
.unassign-button { display: none !important; }
.flex-between {
    display: flex;
    justify-content: space-between;
    align-items: center;
}
div[style*="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;"] {
    display: flex !important;
}

.print-only { display: none; }
`;

    if (exportFull) {
        inlinedCSS += `
body.full-view-mode { padding: 8px; height: 100vh; overflow: hidden; }
.full-view-mode .schedule-grid {
    height: 100%;
    max-width: none;
    grid-template-rows: 32px repeat(${rowCount}, 1fr);
}
.full-view-mode .grid-header { padding: 2px; font-size: 11px; }
.full-view-mode .grid-time { padding: 2px; font-size: 10px; }
.full-view-mode .grid-cell {
    min-height: 0;
    padding: 2px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    gap: 1px;
}
.full-view-mode .staff-card {
    padding: 1px 2px;
    margin-bottom: 0;
    font-size: 9px;
    flex: 1;
    min-height: 0;
    justify-content: center;
    display: flex;
    flex-direction: column;
}
.full-view-mode .staff-card-header {
    display: flex;
    align-items: center;
    gap: 2px;
    width: 100%;
}
.full-view-mode .course-badge { font-size: 7px; flex-shrink: 0; }
.full-view-mode .staff-name {
    font-size: 9px;
    font-weight: 700;
    line-height: 1.15;
    white-space: normal;
    overflow: visible;
    text-overflow: clip;
    overflow-wrap: anywhere;
}
.full-view-mode .staff-card strong { display: none; }
.full-view-mode .staff-card div:not(.staff-card-header) { display: none !important; }
`;
    }

    const printCssEl = document.getElementById('print-css-source');
    inlinedCSS += printCssEl ? printCssEl.textContent : '';

    // The interactive editor includes remove controls. An exported schedule is
    // read-only, so remove editor-only UI and retain full staff names.
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = gridHTML;
    tempDiv.querySelectorAll('.unassign-button').forEach(button => button.remove());
    const finalGridHTML = tempDiv.innerHTML;

    const content = `<!DOCTYPE html>
<html lang="en" data-theme="${theme}">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Shift Happens Export - ${new Date().toLocaleDateString()}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;800&display=swap" rel="stylesheet">
    <style>${inlinedCSS}</style>
</head>
<body class="${exportFull ? 'full-view-mode' : ''}">
    <div class="schedule-grid" id="main-grid">
${finalGridHTML}
    </div>
</body>
</html>`;

    const blob = new Blob([content], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const now = new Date();
    const localDateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    a.href = url;
    a.download = `Shift_Happens_${exportFull ? 'Full_' : ''}${localDateStamp}.html`;
    a.click();
    URL.revokeObjectURL(url);
}

let heatmapActive = false;
function toggleHeatmap() {
    heatmapActive = !heatmapActive;
    const btn = document.getElementById('btn-heatmap');
    if (btn) btn.classList.toggle('active', heatmapActive);
    const state = window.scheduler.state;
    const totalStaff = state.instructors.length;

    if (!totalStaff) return;

    document.querySelectorAll('.grid-cell[id]').forEach(cell => {
        cell.className = 'grid-cell'; // Reset
        cell.removeAttribute('title');
        if (!heatmapActive) return;

        const unavailCount = state.instructors.filter(i => i.unavail.includes(cell.id)).length;
        const ratio = (totalStaff - unavailCount) / totalStaff;
        const score = Math.floor(ratio * 4); // 0-4
        cell.classList.add(`heatmap-${score}`);
        cell.title = `Staffing depth: ${totalStaff - unavailCount} of ${totalStaff} available`;
    });
}


// --- Autosave (redacted, this-browser-only, opt-out) ---
let autosaveTimer = null;
function autosaveEnabled() {
    const toggle = document.getElementById('autosave-toggle');
    return !toggle || toggle.checked;
}
function scheduleAutosave() {
    if (!autosaveEnabled()) return;
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(saveAutosaveDraft, 600);
}
function saveAutosaveDraft() {
    try {
        const state = window.scheduler.state;
        if (!state.instructors || !state.instructors.length) return;
        const text = window.scheduler.exportSessionJSON({ redactPrivate: true, autosave: true });
        if (storageSet(AUTOSAVE_KEY, text)) refreshAutosaveRestoreUI();
    } catch (e) { /* storage may be unavailable (private mode, file://) */ }
}
function refreshAutosaveRestoreUI() {
    const wrap = document.getElementById('autosave-restore');
    const when = document.getElementById('autosave-when');
    if (!wrap) return;
    const raw = storageGet(AUTOSAVE_KEY);
    if (!raw) { wrap.hidden = true; return; }
    wrap.hidden = false;
    try {
        const data = JSON.parse(raw);
        if (when && data.timestamp) when.textContent = `Saved ${new Date(data.timestamp).toLocaleString()}`;
    } catch (e) { wrap.hidden = true; }
}
function clearAutosaveDraft() {
    storageRemove(AUTOSAVE_KEY);
    refreshAutosaveRestoreUI();
}
function restoreAutosaveDraft() {
    const raw = storageGet(AUTOSAVE_KEY);
    if (!raw) { showToast('No autosaved draft found on this device.', 'warning'); return; }
    if (window.scheduler.importSessionJSON(raw)) {
        showToast('Autosaved draft restored.', 'success');
    } else {
        showToast(window.scheduler.lastImportError || 'Autosaved draft could not be restored.', 'error');
    }
}

// --- Sample schedule: load directly, fall back to download ---
async function loadSampleSchedule() {
    try {
        const response = await fetch('sample_math_practice.csv');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const text = await response.text();
        if (typeof Papa === 'undefined') throw new Error('CSV parser unavailable');
        const results = await new Promise(resolve => Papa.parse(text, { header: true, skipEmptyLines: true, complete: resolve }));
        window.scheduler.processSingleFile(results.data);
        showToast('Sample schedule loaded — review the roster, then generate.', 'success');
    } catch (err) {
        console.warn('Could not load sample directly; downloading instead.', err);
        const link = document.createElement('a');
        link.href = 'sample_math_practice.csv';
        link.download = 'sample_math_practice.csv';
        document.body.appendChild(link);
        link.click();
        link.remove();
        showToast('Could not load the sample directly (this can happen when opening the page from disk). It was downloaded instead — use \u201cUpload a roster\u201d and select it.', 'warning');
    }
}

// --- Department-rules editor (advanced) ---
function initDepartmentRulesUI() {
    const host = document.getElementById('rule-course-hours');
    if (!host) return;
    const defaults = (window.ShiftHappensImport && window.ShiftHappensImport.DEFAULT_RULES
        && window.ShiftHappensImport.DEFAULT_RULES.hoursPerSection) || {
        'MA 15300': 0.5, 'MA 15800': 0.5, 'MA 16010': 0.5, 'MA 16020': 0.5,
        'MA 16100': 1, 'MA 16200': 1, 'MA 16500': 1, 'MA 16600': 1, 'MA 26100': 1
    };
    host.innerHTML = '';
    Object.entries(defaults).forEach(([course, hours]) => {
        const label = document.createElement('label');
        const caption = document.createElement('span');
        caption.textContent = `${course} hours / section`;
        const input = document.createElement('input');
        input.type = 'number';
        input.min = '0';
        input.step = '0.5';
        input.value = hours;
        input.dataset.course = course;
        input.setAttribute('aria-label', `${course} hours per section`);
        label.append(caption, input);
        host.appendChild(label);
    });
}
function collectDepartmentRules() {
    const numberValue = (id, fallback) => {
        const el = document.getElementById(id);
        const value = el ? Number(el.value) : NaN;
        return Number.isFinite(value) ? value : fallback;
    };
    const hoursPerSection = {};
    document.querySelectorAll('#rule-course-hours input[data-course]').forEach(input => {
        const value = Number(input.value);
        if (Number.isFinite(value) && value >= 0) hoursPerSection[input.dataset.course] = value;
    });
    const roundingEl = document.getElementById('rule-rounding');
    const includeEl = document.getElementById('rule-include-no-survey');
    const excludeEl = document.getElementById('rule-exclude-ltl');
    return {
        mrrOnlyHours: numberValue('rule-mrr-only-hours', 10),
        rounding: roundingEl ? roundingEl.value : 'up',
        taSectionMaxLimit: numberValue('rule-ta-max', 50),
        coordinatorMinSections: numberValue('rule-coordinator-min', 3),
        includeTeachingWithoutSurvey: includeEl ? includeEl.checked : true,
        excludeLTL: excludeEl ? excludeEl.checked : true,
        hoursPerSection
    };
}

// --- Roster filter + keyboard support ---
function initRosterSearch() {
    const input = document.getElementById('roster-search-input');
    if (!input) return;
    input.addEventListener('input', () => {
        rosterFilterQuery = input.value;
        renderRoster(window.scheduler.state);
    });
}

function initKeyboardSupport() {
    document.querySelectorAll('.option-card').forEach(card => {
        card.addEventListener('keydown', ev => {
            if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); card.click(); }
        });
    });

    const autosaveToggle = document.getElementById('autosave-toggle');
    if (autosaveToggle) {
        autosaveToggle.addEventListener('change', () => {
            if (!autosaveToggle.checked) clearAutosaveDraft();
            else scheduleAutosave();
        });
    }

    document.addEventListener('keydown', ev => {
        const confirmModal = document.getElementById('confirm-modal');
        const assignModal = document.getElementById('assign-modal');
        const swapModal = document.getElementById('swap-modal');
        const isVisible = m => !!m && m.style.display !== 'none' && !m.classList.contains('hidden');

        if (ev.key === 'Escape') {
            if (isVisible(confirmModal)) { closeChoiceDialog(false); return; }
            if (isVisible(assignModal)) { closeAssignModal(); return; }
            if (isVisible(swapModal)) { closeSwapModal(); }
            return;
        }
        if (isVisible(confirmModal)) trapDialogTab(ev, confirmModal);
        else if (isVisible(assignModal)) trapDialogTab(ev, assignModal);
        else if (isVisible(swapModal)) trapDialogTab(ev, swapModal);
    });
}

initTheme();
initDepartmentRulesUI();
initRosterSearch();
initKeyboardSupport();
refreshAutosaveRestoreUI();

// Initialize application in landing stage with sidebar hidden
setAppStage('landing');
