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

function isValidHHMM(value) {
    const m = /^(\d{2}):(\d{2})$/.exec(String(value || ''));
    return !!m && Number(m[1]) <= 23 && Number(m[2]) <= 59;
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
                if (!isValidHHMM(newTime)) {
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
    if (!isValidHHMM(value)) {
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
        return false;
    }

    const slotsByDay = {};
    for (const day of dayValues) {
        const slots = selectedByDay[day] || [];
        if (!slots.length) {
            showToast(`Please select at least one slot for ${day}.`, 'error');
            return false;
        }
        slotsByDay[day] = slots;
    }

    const hadSchedule = window.scheduler.state.schedule && Object.keys(window.scheduler.state.schedule).length > 0;
    if (hadSchedule) {
        if (!(await showConfirm('Changing time slots will clear the current schedule. Continue?'))) {
            // Re-sync the editors with the still-applied config (and rebuild
            // the available-slot pool from it) so a cancelled preset/reset
            // never leaves the screen showing unapplied settings.
            const cfg = window.scheduler.state.config;
            DAY_ORDER.forEach(day => { activeSlotsByDay[day] = [...((cfg.slotsByDay || {})[day] || [])]; });
            document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
            loadConfigToUI();
            return false;
        }
    }

    window.scheduler.setScheduleConfig(dayValues, [], slotsByDay);

    if (window.scheduler.state.instructors.length > 0) {
        window.scheduler.onPreview(window.scheduler.state);
    } else {
        backToLanding();
    }
    return true;
}

async function applyPreset(presetType) {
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
    await applySlotConfig();
}

async function resetSlotConfig() {
    const enabledDays = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    const selectedByDay = JSON.parse(JSON.stringify(DEFAULT_SLOTS_BY_DAY));

    for (const day of DAY_ORDER) {
        activeSlotsByDay[day] = [...(DEFAULT_SLOTS_BY_DAY[day] || [])];
    }

    Object.keys(customSlotsByDay).forEach(k => delete customSlotsByDay[k]);
    loadConfigToUI({ enabledDays, selectedByDay });
    const applied = await applySlotConfig();
    if (applied) {
        document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
        const stdBtn = document.getElementById('preset-standard');
        if (stdBtn) stdBtn.classList.add('active');
    }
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
        window.scheduler.state.changeRequests = [];
        window.scheduler.state.changeLog = [];
        window.scheduler.state.baselineSchedule = null;
        window.scheduler.state.baselineAt = null;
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
        const headerCells = firstLine.split(',').map(c => c.trim().toLowerCase().replace(/[^a-z]/g, ''));
        if (headerCells.some(t => ['namelast', 'lastname', 'namefirst', 'firstname', 'last', 'first'].includes(t))) return 'mrr';
    } catch (err) {
        console.warn('Could not read file header', err);
    }
    // Plain-text files in this upload flow are MRR-only staff lists
    // (one name per line), kept that way by hand.
    if (/\.txt$/i.test(file.name || '')) return 'mrr';
    return null;
}

// Read the MRR-only list file in either form: a CSV (headered rows) or a
// plain-text list (one name per line, optional trailing hours, handled by
// department-import's parseMrrList). Always returns headered row objects.
async function readMrrFile(file) {
    const Import = window.ShiftHappensImport;
    const defaultHours = (Import && Import.DEFAULT_RULES.mrrOnlyHours) || 10;
    if (!Import || typeof Import.parseMrrList !== 'function') return [];
    const text = await file.text();
    const parsed = await new Promise(res =>
        Papa.parse(text, { header: false, skipEmptyLines: true, complete: res }));
    // parseMrrList handles headered CSV, headerless CSV rows
    // (Last,First,Hours), and plain-text lines uniformly.
    return Import.parseMrrList(parsed.data || [], defaultHours)
        .map(m => ({ name_last: m.last, name_first: m.first, hours: m.hours }));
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
        showToast(`Could not recognize: ${unrecognized.join(', ')}. Expected a Qualtrics survey export, a UniTime offerings export, or an MRR list (.csv or .txt).`, 'error');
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
            if (files.mrr) mrrRows = await readMrrFile(files.mrr);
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
        const [p, mrrRowsLegacy] = await Promise.all([
            parse(files.people[0], true),
            files.mrr ? readMrrFile(files.mrr) : Promise.resolve([])
        ]);
        const mrrData = mrrRowsLegacy.length ? mrrRowsLegacy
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

            <div style="border-top: 1px solid var(--border); padding-top: 12px; display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                <label style="display:flex;flex-direction:column;gap:4px;font-size:0.75rem;font-weight:600;color:var(--text-muted);">Preferred slots (soft)
                    <input type="text" value="${escAttr((inst.preferredSlots || []).join(', '))}" placeholder="Mon 09:30, Tue 10:30"
                        oninput="window.scheduler.updateInstructor(${idx}, 'preferredSlots', this.value)"
                        style="font-size: 0.78rem; padding: 5px 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--card-bg); color: var(--text); font-family: inherit;"
                        title="Slots this person would prefer (scored softly, not required)">
                </label>
                <label style="display:flex;flex-direction:column;gap:4px;font-size:0.75rem;font-weight:600;color:var(--text-muted);">Avoid slots (soft)
                    <input type="text" value="${escAttr((inst.avoidSlots || []).join(', '))}" placeholder="Fri 09:30"
                        oninput="window.scheduler.updateInstructor(${idx}, 'avoidSlots', this.value)"
                        style="font-size: 0.78rem; padding: 5px 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--card-bg); color: var(--text); font-family: inherit;"
                        title="Slots this person would rather avoid (scored softly; use Constraints for hard unavailability)">
                </label>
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
    const slotTargetEl = document.getElementById('slot-target-total');
    if (slotTargetEl) slotTargetEl.value = window.scheduler.state.config.slotTargetTotal ?? '';
    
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
        const bgCol = isSelected ? 'rgba(99, 102, 241, 0.12)' : 'var(--background)';
        const textCol = isSelected ? 'var(--primary)' : 'var(--text)';

        return `
            <div style="display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 8px; border: 1px solid ${borderCol}; background: ${bgCol}; cursor: pointer; transition: all 0.15s ease;" tabindex="0" role="button" aria-pressed="${isSelected}"
                 data-course="${escAttr(course)}" onclick="toggleCourseUI(this.dataset.course)" onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleCourseUI(this.dataset.course); }" title="Click to ${isSelected ? 'uncheck' : 'require'} coverage for ${escAttr(course)}">
                <input type="checkbox" ${isSelected ? 'checked' : ''} style="cursor: pointer; pointer-events: none;" />
                <span style="font-weight: 700; font-size: 0.85rem; color: ${textCol};">${escHtml(course)}</span>
                ${isSelected ? `<input type="number" class="course-target-input" data-course="${escAttr(course)}" min="1" max="9" value="${window.scheduler.getCourseTarget(course)}"
                    aria-label="Desired coverage count per slot for ${escAttr(course)}" title="Desired coverage count per slot (soft target)"
                    onclick="event.stopPropagation()" onchange="setCourseTargetUI(this.dataset.course, this.value)">` : ''}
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
                        claimByEntry.set(entry, claims.length ? `MRR / ${[...new Set(claims)].join(', ')}` : 'MRR/Gen');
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
                    <div class="grid-cell" id="${escAttr(slotId)}" data-slot="${escAttr(slotId)}" title="Click empty space to find staff for this slot" onclick="handleGridCellClick(event, this.dataset.slot)" ondragover="handleDragOver(event)" ondrop="handleDrop(event)">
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
    updateRequestsBadge();
    updateHistoryButtons();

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

function updateHistoryButtons() {
    const undoBtn = document.getElementById('undo-btn');
    if (undoBtn) undoBtn.disabled = (window.scheduler.state.history || []).length <= 1;
    const redoBtn = document.getElementById('redo-btn');
    if (redoBtn) redoBtn.disabled = !(window.scheduler.state.redoStack || []).length;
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


// --- Change requests workspace ---
let selectedRequestId = null;
let editingRequest = null;
let currentPlan = null;
let currentCandidates = [];
let selectedCandidateIndex = 0;
let requestsReturnFocus = null;

function updateRequestsBadge() {
    const badge = document.getElementById('requests-pending-count');
    if (!badge) return;
    const pending = (window.scheduler.state.changeRequests || [])
        .filter(r => r.status === 'new' || r.status === 'reviewing').length;
    badge.textContent = String(pending);
    badge.hidden = pending === 0;
}

function requestParticipantNames(req) {
    return (req.participants || []).map(id => {
        const inst = window.scheduler.findInstructor(id);
        return inst ? inst.name : '(missing staff)';
    });
}

function suggestedRequestTitle(req) {
    if (req.title && req.title.trim()) return req.title.trim();
    const names = requestParticipantNames(req);
    if (req.type === 'group') return `Group reshuffle: ${names.join(', ')}`;
    if (req.type === 'cycle') return `Cycle trade: ${names.join(' → ')}`;
    return names.length >= 2 ? `${names[0]} ↔ ${names[1]}` : 'Untitled request';
}

function openRequestsModal() {
    requestsReturnFocus = document.activeElement;
    const requests = window.scheduler.state.changeRequests || [];
    if (!selectedRequestId || !requests.some(r => r.id === selectedRequestId)) {
        const first = requests.find(r => r.status === 'new' || r.status === 'reviewing') || requests[0] || null;
        selectedRequestId = first ? first.id : null;
        editingRequest = first;
    }
    currentPlan = null;
    currentCandidates = [];
    renderRequestsWorkspace();
    const modal = document.getElementById('requests-modal');
    if (!modal) return;
    modal.style.display = 'flex';
    modal.classList.remove('hidden');
    const search = document.getElementById('requests-search');
    if (search) search.focus();
}

function closeRequestsModal() {
    persistDraftSilent();
    const modal = document.getElementById('requests-modal');
    if (modal) { modal.style.display = 'none'; modal.classList.add('hidden'); }
    if (requestsReturnFocus && requestsReturnFocus.isConnected) requestsReturnFocus.focus();
    requestsReturnFocus = null;
}

function initRequestsWorkspace() {
    const search = document.getElementById('requests-search');
    if (search) {
        search.addEventListener('input', () => renderRequestsList());
    }
    const filter = document.getElementById('requests-status-filter');
    if (filter) {
        filter.addEventListener('change', () => renderRequestsList());
    }
}

function filteredRequests() {
    const queryEl = document.getElementById('requests-search');
    const filterEl = document.getElementById('requests-status-filter');
    const q = queryEl ? queryEl.value.trim().toLowerCase() : '';
    const status = filterEl ? filterEl.value : 'all';
    return (window.scheduler.state.changeRequests || []).filter(req => {
        if (status !== 'all' && req.status !== status) return false;
        if (!q) return true;
        const haystack = [suggestedRequestTitle(req), req.type, req.status,
            requestParticipantNames(req).join(' '), req.notes || '',
            (req.entries || []).map(e => e.slotId || '').join(' '),
            (req.desiredSlots || []).join(' ')].join(' ').toLowerCase();
        return haystack.includes(q);
    });
}

function renderRequestsWorkspace() {
    updateRequestsBadge();
    const baselineNote = document.getElementById('requests-baseline-note');
    if (baselineNote) {
        const at = window.scheduler.state.baselineAt;
        baselineNote.textContent = window.scheduler.state.baselineSchedule
            ? `Baseline set ${at ? new Date(at).toLocaleString() : ''} — “Export changes since baseline” compares against it.`
            : 'No baseline yet — generation sets one automatically; use “Set baseline” to snapshot the current schedule.';
    }
    renderRequestsList();
    renderRequestEditor();
}

function renderRequestsList() {
    const list = document.getElementById('requests-list');
    if (!list) return;
    const items = filteredRequests();
    if (!items.length) {
        list.innerHTML = '<p class="request-empty">No requests match. Create one with “New request”, or import a CSV of requests.</p>';
        return;
    }
    list.innerHTML = items.map(req => {
        const names = requestParticipantNames(req);
        return `<button type="button" class="request-item ${req.id === selectedRequestId ? 'selected' : ''}" data-id="${escAttr(req.id)}" onclick="selectRequest(this.dataset.id)">
            <span class="request-item-title">${escHtml(suggestedRequestTitle(req))}</span>
            <span class="request-chip status-${escAttr(req.status)}">${escHtml(req.status === 'reviewing' ? 'Under review' : req.status)}</span>
            <span class="request-item-meta">${escHtml(req.type)} · ${escHtml(names.join(', '))}</span>
            <span class="request-item-meta">${escHtml(req.createdAt ? new Date(req.createdAt).toLocaleDateString() : '')}</span>
        </button>`;
    }).join('');
}

function selectRequest(id) {
    persistDraftSilent();
    const req = (window.scheduler.state.changeRequests || []).find(r => r.id === id);
    if (!req) return;
    selectedRequestId = id;
    editingRequest = req;
    currentPlan = null;
    currentCandidates = [];
    renderRequestsWorkspace();
}

function invalidateRequestPlan() {
    currentPlan = null;
    currentCandidates = [];
    selectedCandidateIndex = 0;
    const area = document.getElementById('req-preview-area');
    if (area) area.innerHTML = '';
}

function persistDraftSilent() {
    if (!editingRequest) return;
    syncCommonEditorFields();
    if (editingRequest.type === 'group') {
        syncGroupFieldsFromDOM();
        return;
    }
    if (document.querySelector('.req-rotation-row')) {
        editingRequest.entries = readRotationEntries();
        editingRequest.participants = editingRequest.entries.map(e => e.instructorId);
    }
    scheduleAutosave();
}

function firstInstructorsWithAssignments(count, excludeIds = []) {
    const excluded = new Set(excludeIds);
    return [...window.scheduler.state.instructors]
        .filter(inst => (inst.assignments || []).length && !excluded.has(inst.id))
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, count);
}

function defaultEntriesFor(instructorIds) {
    // Pick each person's first assignment that no earlier row already uses,
    // so a fresh trade never starts with the same slot twice.
    const usedSlots = new Set();
    return (instructorIds || []).map(id => {
        const inst = window.scheduler.findInstructor(id);
        const mine = inst ? [...(inst.assignments || [])].sort() : [];
        const slot = mine.find(s => !usedSlots.has(s)) || mine[0] || '';
        if (slot) usedSlots.add(slot);
        return { instructorId: id, slotId: slot };
    });
}

function newChangeRequest(type = 'direct') {
    persistDraftSilent();
    const sch = window.scheduler;
    let data = { type, status: 'new' };
    if (type === 'group') {
        const inst = firstInstructorsWithAssignments(1)[0] || sch.state.instructors[0];
        data.participants = inst ? [inst.id] : [];
        data.groupTargetCounts = inst ? { [inst.id]: (inst.assignments || []).length } : {};
        data.groupCurrentSlots = inst ? [...(inst.assignments || [])] : [];
    } else {
        const picks = firstInstructorsWithAssignments(type === 'cycle' ? 3 : 2);
        data.participants = picks.map(p => p.id);
        data.entries = defaultEntriesFor(data.participants);
    }
    const req = sch.createChangeRequest(data);
    req.title = suggestedRequestTitle(req);
    const statusFilter = document.getElementById('requests-status-filter');
    if (statusFilter) statusFilter.value = 'all';
    selectedRequestId = req.id;
    editingRequest = req;
    currentPlan = null;
    currentCandidates = [];
    renderRequestsWorkspace();
    scheduleAutosave();
    const titleInput = document.getElementById('req-title');
    if (titleInput) { titleInput.focus(); titleInput.select(); }
}

function instructorOptionsHtml(selectedId) {
    const sorted = [...window.scheduler.state.instructors].sort((a, b) => a.name.localeCompare(b.name));
    return sorted.map(inst =>
        `<option value="${escAttr(inst.id)}" ${inst.id === selectedId ? 'selected' : ''}>${escHtml(inst.name)} (${escHtml(inst.course)})</option>`
    ).join('');
}

function assignmentOptionsHtml(instructorId, selectedSlot) {
    const inst = window.scheduler.findInstructor(instructorId);
    if (!inst || !(inst.assignments || []).length) return '<option value="">— no assignments —</option>';
    return [...inst.assignments].sort().map(slot =>
        `<option value="${escAttr(slot)}" ${slot === selectedSlot ? 'selected' : ''}>${escHtml(slot)}</option>`
    ).join('');
}

function rotationRowHtml(entry, idx, canRemove) {
    return `<div class="req-rotation-row" data-row="${idx}">
        <div><label class="req-field-label">Staff
            <select class="req-select req-rot-instructor">${instructorOptionsHtml(entry.instructorId)}</select></label></div>
        <div><label class="req-field-label">Their current slot
            <select class="req-select req-rot-slot">${assignmentOptionsHtml(entry.instructorId, entry.slotId)}</select></label></div>
        <button type="button" class="btn btn-ghost" data-remove-row="${idx}" aria-label="Remove row" ${canRemove ? '' : 'disabled'}><i data-lucide="x"></i></button>
    </div>`;
}

function syncCommonEditorFields() {
    if (!editingRequest) return;
    const titleEl = document.getElementById('req-title');
    const statusEl = document.getElementById('req-status');
    const notesEl = document.getElementById('req-notes');
    if (titleEl) editingRequest.title = titleEl.value;
    if (statusEl) editingRequest.status = statusEl.value;
    if (notesEl) editingRequest.notes = notesEl.value;
}

function readRotationEntries() {
    return [...document.querySelectorAll('.req-rotation-row')].map(row => ({
        instructorId: row.querySelector('.req-rot-instructor')?.value || '',
        slotId: row.querySelector('.req-rot-slot')?.value || ''
    })).filter(e => e.instructorId);
}

function parseSlotListText(text) {
    return String(text || '').split(/[,;]+/).map(s => s.trim()).filter(Boolean);
}

function renderGroupTargets() {
    const host = document.getElementById('req-group-targets');
    const select = document.getElementById('req-group-participants');
    if (!host || !editingRequest) return;
    const ids = select
        ? [...select.selectedOptions].map(o => o.value)
        : (editingRequest.participants || []);
    editingRequest.participants = ids;
    if (!ids.length) {
        host.innerHTML = '<p class="request-empty">Select at least one staff member above.</p>';
        return;
    }
    host.innerHTML = ids.map(id => {
        const inst = window.scheduler.findInstructor(id);
        if (!inst) return '';
        const target = editingRequest.groupTargetCounts && editingRequest.groupTargetCounts[id] !== undefined
            ? editingRequest.groupTargetCounts[id] : (inst.assignments || []).length;
        const preferred = (editingRequest.preferredSlotsByInstructor[id] || []).join(', ');
        const avoid = (editingRequest.avoidSlotsByInstructor[id] || []).join(', ');
        return `<div class="req-group-target-row" data-id="${escAttr(id)}">
            <div><span class="req-field-label">${escHtml(inst.name)}</span>
                <span class="request-item-meta">${escHtml(inst.course)} · now ${(inst.assignments || []).length}h</span></div>
            <div><label class="req-field-label" for="req-target-${escAttr(id)}">Hours</label>
                <input class="req-input req-target-count" id="req-target-${escAttr(id)}" type="number" min="0" step="1" value="${target}"></div>
            <div><label class="req-field-label">Preferred slots (optional)
                <input class="req-input req-preferred" type="text" value="${escAttr(preferred)}" placeholder="Mon 09:30, Tue 10:30"></label></div>
            <div><label class="req-field-label">Avoid slots (optional)
                <input class="req-input req-avoid" type="text" value="${escAttr(avoid)}" placeholder="Fri 09:30"></label></div>
        </div>`;
    }).join('');
    host.querySelectorAll('.req-target-count, .req-preferred, .req-avoid').forEach(input => {
        input.addEventListener('change', syncGroupFieldsFromDOM);
    });
}

function syncGroupFieldsFromDOM() {
    if (!editingRequest) return;
    invalidateRequestPlan();
    const select = document.getElementById('req-group-participants');
    if (select) editingRequest.participants = [...select.selectedOptions].map(o => o.value);
    editingRequest.groupTargetCounts = {};
    editingRequest.preferredSlotsByInstructor = {};
    editingRequest.avoidSlotsByInstructor = {};
    document.querySelectorAll('.req-group-target-row').forEach(row => {
        const id = row.dataset.id;
        const target = Number(row.querySelector('.req-target-count')?.value);
        editingRequest.groupTargetCounts[id] = Number.isFinite(target) ? Math.max(0, Math.trunc(target)) : 0;
        const preferred = parseSlotListText(row.querySelector('.req-preferred')?.value || '');
        if (preferred.length) editingRequest.preferredSlotsByInstructor[id] = preferred;
        const avoid = parseSlotListText(row.querySelector('.req-avoid')?.value || '');
        if (avoid.length) editingRequest.avoidSlotsByInstructor[id] = avoid;
    });
    const includeEl = document.getElementById('req-include-empty');
    if (includeEl) editingRequest.includeEmpty = includeEl.checked;
    const desiredEl = document.getElementById('req-desired-slots');
    if (desiredEl) editingRequest.desiredSlots = parseSlotListText(desiredEl.value);
    scheduleAutosave();
}

function changeRequestType(newType) {
    if (!editingRequest) return;
    syncCommonEditorFields();
    const sch = window.scheduler;
    if (newType === 'group') {
        const ids = editingRequest.entries && editingRequest.entries.length
            ? [...new Set(editingRequest.entries.map(e => e.instructorId).filter(Boolean))]
            : [...(editingRequest.participants || [])];
        editingRequest.participants = ids.length ? ids : (firstInstructorsWithAssignments(1)[0]?.id ? [firstInstructorsWithAssignments(1)[0].id] : []);
        editingRequest.groupTargetCounts = {};
        editingRequest.participants.forEach(id => {
            const inst = sch.findInstructor(id);
            editingRequest.groupTargetCounts[id] = inst ? (inst.assignments || []).length : 0;
        });
    } else {
        let entries = (editingRequest.entries || []).filter(e => e && e.instructorId);
        if (newType === 'direct') entries = entries.slice(0, 2);
        const have = new Set(entries.map(e => e.instructorId));
        const need = newType === 'cycle' ? 3 : 2;
        if (entries.length < need) {
            const pool = [...(editingRequest.participants || []),
                ...firstInstructorsWithAssignments(need + 2).map(i => i.id)];
            for (const id of pool) {
                if (entries.length >= need) break;
                if (!have.has(id)) { entries.push({ instructorId: id, slotId: '' }); have.add(id); }
            }
        }
        if (!entries.length && editingRequest.participants && editingRequest.participants.length) {
            entries = defaultEntriesFor(editingRequest.participants);
        }
        entries = entries.map(e => {
            const inst = sch.findInstructor(e.instructorId);
            if (inst && !(inst.assignments || []).includes(e.slotId)) {
                e = { instructorId: e.instructorId, slotId: [...(inst.assignments || [])].sort()[0] || '' };
            }
            return e;
        });
        // Avoid duplicate default slots when the type switch filled gaps.
        const usedSlots = new Set();
        entries = entries.map(e => {
            if (e.slotId && usedSlots.has(e.slotId)) {
                const inst = sch.findInstructor(e.instructorId);
                const replacement = inst
                    ? [...(inst.assignments || [])].sort().find(s => !usedSlots.has(s))
                    : null;
                if (replacement) e = { instructorId: e.instructorId, slotId: replacement };
            }
            if (e.slotId) usedSlots.add(e.slotId);
            return e;
        });
        editingRequest.entries = entries;
        editingRequest.participants = entries.map(e => e.instructorId);
    }
    editingRequest.type = newType;
    currentPlan = null;
    currentCandidates = [];
    renderRequestsWorkspace();
    persistDraftSilent();
}

function renderRequestEditor() {
    const host = document.getElementById('request-editor');
    if (!host) return;
    const sch = window.scheduler;
    if (!editingRequest) {
        host.innerHTML = '<p class="request-empty">No request selected. Use “New request” to start one, or import a CSV of requests.</p>';
        return;
    }
    const req = editingRequest;
    const statusOptions = [['new', 'New'], ['reviewing', 'Under review'], ['applied', 'Applied'], ['rejected', 'Rejected']]
        .map(([value, label]) => `<option value="${value}" ${req.status === value ? 'selected' : ''}>${label}</option>`).join('');
    const typeOptions = [['direct', 'Direct trade (2 people)'], ['cycle', 'Multi-way cycle (3+ people)'], ['group', 'Group reshuffle (auto-arrange)'], ['finder', 'Find a trade (auto)']]
        .map(([value, label]) => `<option value="${value}" ${req.type === value ? 'selected' : ''}>${label}</option>`).join('');

    let typeSection = '';
    if (req.type === 'group') {
        const selected = new Set(req.participants || []);
        const participantsOptions = [...sch.state.instructors]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map(inst => `<option value="${escAttr(inst.id)}" ${selected.has(inst.id) ? 'selected' : ''}>${escHtml(inst.name)} — ${escHtml(inst.course)}, ${(inst.assignments || []).length}h now</option>`)
            .join('');
        typeSection = `
            <div>
                <label class="req-field-label" for="req-group-participants">Staff in the group (multi-select)</label>
                <p class="request-item-meta">Cmd-click (Mac) or Ctrl-click (Windows) to select several people; Shift-click selects a range.</p>
                <select class="req-select" id="req-group-participants" multiple size="6">${participantsOptions}</select>
            </div>
            <label style="display:flex;gap:8px;align-items:center;font-size:0.85rem;">
                <input type="checkbox" id="req-include-empty" ${req.includeEmpty ? 'checked' : ''}>
                Also use empty slots in the pool
            </label>
            <div>
                <label class="req-field-label" for="req-desired-slots">Wish-list pool (optional, comma-separated slots — overrides “their current slots”)</label>
                <input class="req-input" id="req-desired-slots" type="text" value="${escAttr((req.desiredSlots || []).join(', '))}" placeholder="Tue 10:30, Wed 14:30, Fri 09:30">
            </div>
            <div id="req-group-targets" class="req-group-targets"></div>
            <p class="request-item-meta">Auto-arrange keeps each person’s hours by default (edit above), respects unavailable times, and rewards actually changing slots. “Preferred” slots get a large bonus; “Avoid” slots are excluded.</p>`;
    } else if (req.type === 'finder') {
        const fEntry = (req.entries && req.entries[0]) || {};
        const firstDay = (sch.state.config.days || [])[0] || 'Mon';
        const finderTimes = sch.getSlotsForDay(firstDay);
        typeSection = `
            <p class="request-item-meta">Pick someone and the slot they'd like. The finder searches direct swaps and short chains (each person receives the next person's slot) that land them there without unavailable-time assignments.</p>
            <div class="req-row-2">
                <div><label class="req-field-label" for="req-finder-instructor">Staff member</label>
                    <select class="req-select" id="req-finder-instructor">${instructorOptionsHtml(fEntry.instructorId)}</select></div>
                <div><label class="req-field-label" for="req-finder-slot">Their slot to trade away</label>
                    <select class="req-select" id="req-finder-slot">${assignmentOptionsHtml(fEntry.instructorId, fEntry.slotId)}</select></div>
            </div>
            <div class="req-row-2">
                <div><label class="req-field-label" for="req-finder-day">Desired day</label>
                    <select class="req-select" id="req-finder-day">${(sch.state.config.days || []).map(d => `<option value="${escAttr(d)}" ${d === firstDay ? 'selected' : ''}>${escHtml(d)}</option>`).join('')}</select></div>
                <div><label class="req-field-label" for="req-finder-time">Desired time</label>
                    <select class="req-select" id="req-finder-time">${finderTimes.map(time => `<option value="${escAttr(time)}">${escHtml(time)}</option>`).join('')}</select></div>
            </div>
            <div><label class="req-field-label" for="req-finder-max">Longest chain (people including them)</label>
                <select class="req-select" id="req-finder-max">
                    <option value="2">2 — direct swap only</option>
                    <option value="3" selected>3</option>
                    <option value="4">4</option>
                </select></div>`;
    } else {
        const entries = (req.entries && req.entries.length ? req.entries : defaultEntriesFor(req.participants || []));
        const canRemove = entries.length > 2;
        typeSection = `
            <p class="request-item-meta">Each person receives the next person’s slot (the last wraps around to the first). For a straight pair swap, use Direct with two rows.</p>
            <div id="req-rotation-rows">
                ${entries.map((entry, idx) => rotationRowHtml(
                    { instructorId: entry.instructorId, slotId: entry.slotId }, idx, canRemove)).join('')}
            </div>
            <div>
                <button type="button" class="btn btn-ghost" id="req-add-row-btn"><i data-lucide="plus"></i> Add person to cycle</button>
            </div>`;
    }

    host.innerHTML = `
        <div class="req-row-2">
            <div><label class="req-field-label" for="req-title">Title</label>
                <input class="req-input" id="req-title" type="text" value="${escAttr(req.title || '')}" placeholder="${escAttr(suggestedRequestTitle(req))}"></div>
            <div><label class="req-field-label" for="req-status">Status</label>
                <select class="req-select" id="req-status">${statusOptions}</select></div>
        </div>
        <div class="req-row-2">
            <div><label class="req-field-label" for="req-type">Type</label>
                <select class="req-select" id="req-type">${typeOptions}</select></div>
            <div><label class="req-field-label">&nbsp;</label>
                <button type="button" class="btn btn-ghost" id="req-delete-btn" style="color: var(--danger);"><i data-lucide="trash-2"></i> Delete request</button></div>
        </div>
        ${typeSection}
        <div><label class="req-field-label" for="req-notes">Notes (their words, decisions, follow-ups)</label>
            <textarea class="req-textarea" id="req-notes" rows="3">${escHtml(req.notes || '')}</textarea></div>
        <div class="req-actions">
            <button type="button" class="btn btn-primary" id="req-preview-btn"><i data-lucide="eye"></i> Preview plan</button>
            <span class="request-item-meta">Created ${escHtml(req.createdAt ? new Date(req.createdAt).toLocaleString() : '')}${req.resolvedAt ? ` · resolved ${escHtml(new Date(req.resolvedAt).toLocaleString())}` : ''}</span>
        </div>
        <div id="req-preview-area"></div>`;

    // Bind editor events.
    const titleEl = document.getElementById('req-title');
    if (titleEl) titleEl.addEventListener('input', () => { editingRequest.title = titleEl.value; renderRequestsList(); });
    const statusEl = document.getElementById('req-status');
    if (statusEl) statusEl.addEventListener('change', () => {
        editingRequest.status = statusEl.value;
        if (statusEl.value === 'applied' || statusEl.value === 'rejected') editingRequest.resolvedAt = new Date().toISOString();
        persistDraftSilent();
        renderRequestsList();
        updateRequestsBadge();
    });
    const notesEl = document.getElementById('req-notes');
    if (notesEl) notesEl.addEventListener('input', () => { editingRequest.notes = notesEl.value; });
    const typeEl = document.getElementById('req-type');
    if (typeEl) typeEl.addEventListener('change', () => changeRequestType(typeEl.value));
    const deleteBtn = document.getElementById('req-delete-btn');
    if (deleteBtn) deleteBtn.addEventListener('click', deleteCurrentRequest);
    const previewBtn = document.getElementById('req-preview-btn');
    if (previewBtn) previewBtn.addEventListener('click', previewCurrentRequestPlan);

    if (req.type === 'group') {
        const participantsEl = document.getElementById('req-group-participants');
        if (participantsEl) participantsEl.addEventListener('change', () => {
            syncGroupFieldsFromDOM();
            renderGroupTargets();
        });
        const includeEl = document.getElementById('req-include-empty');
        if (includeEl) includeEl.addEventListener('change', syncGroupFieldsFromDOM);
        const desiredEl = document.getElementById('req-desired-slots');
        if (desiredEl) desiredEl.addEventListener('change', syncGroupFieldsFromDOM);
        renderGroupTargets();
    } else if (req.type === 'finder') {
        const finderInst = document.getElementById('req-finder-instructor');
        const finderSlot = document.getElementById('req-finder-slot');
        const finderDay = document.getElementById('req-finder-day');
        const finderTime = document.getElementById('req-finder-time');
        if (finderInst) finderInst.addEventListener('change', () => {
            if (finderSlot) finderSlot.innerHTML = assignmentOptionsHtml(finderInst.value, '');
            invalidateRequestPlan();
        });
        if (finderDay) finderDay.addEventListener('change', () => {
            if (finderTime) finderTime.innerHTML = sch.getSlotsForDay(finderDay.value).map(time => `<option value="${escAttr(time)}">${escHtml(time)}</option>`).join('');
            invalidateRequestPlan();
        });
        [finderSlot, finderTime].forEach(sel => { if (sel) sel.addEventListener('change', invalidateRequestPlan); });
    } else {
        const rowsHost = document.getElementById('req-rotation-rows');
        if (rowsHost) {
            rowsHost.addEventListener('change', ev => {
                const row = ev.target.closest('.req-rotation-row');
                if (!row) return;
                if (ev.target.classList.contains('req-rot-instructor')) {
                    const slotSelect = row.querySelector('.req-rot-slot');
                    if (slotSelect) slotSelect.innerHTML = assignmentOptionsHtml(ev.target.value, '');
                }
                invalidateRequestPlan();
            });
            rowsHost.addEventListener('click', ev => {
                const btn = ev.target.closest('[data-remove-row]');
                if (!btn) return;
                btn.closest('.req-rotation-row')?.remove();
                currentPlan = null;
                const area = document.getElementById('req-preview-area');
                if (area) area.innerHTML = '';
            });
        }
        const addBtn = document.getElementById('req-add-row-btn');
        if (addBtn) addBtn.addEventListener('click', () => {
            const rows = document.querySelectorAll('.req-rotation-row');
            const used = new Set(readRotationEntries().map(e => e.instructorId));
            const next = firstInstructorsWithAssignments(1, [...used])[0];
            const entry = next
                ? { instructorId: next.id, slotId: [...(next.assignments || [])].sort()[0] || '' }
                : { instructorId: '', slotId: '' };
            const holder = document.getElementById('req-rotation-rows');
            if (holder) {
                holder.insertAdjacentHTML('beforeend', rotationRowHtml(entry, rows.length, true));
                refreshIcons();
            }
        });
    }
    refreshIcons();
    renderPlanPreview();
}

async function deleteCurrentRequest() {
    if (!editingRequest) return;
    const ok = await showConfirm(`Delete “${suggestedRequestTitle(editingRequest)}”? This cannot be undone (your schedule itself is not changed).`, 'Delete request');
    if (!ok) return;
    const sch = window.scheduler;
    sch.state.changeRequests = (sch.state.changeRequests || []).filter(r => r.id !== editingRequest.id);
    const next = (sch.state.changeRequests || []).find(r => r.status === 'new' || r.status === 'reviewing') || sch.state.changeRequests[0] || null;
    selectedRequestId = next ? next.id : null;
    editingRequest = next;
    currentPlan = null;
    currentCandidates = [];
    scheduleAutosave();
    renderRequestsWorkspace();
    showToast('Request deleted.', 'success');
}

function previewCurrentRequestPlan() {
    if (!editingRequest) return;
    syncCommonEditorFields();
    const sch = window.scheduler;
    let candidates = [];
    if (editingRequest.type === 'group') {
        syncGroupFieldsFromDOM();
        const result = sch.generateGroupReshuffle({
            requestId: editingRequest.id,
            title: editingRequest.title,
            instructorIds: editingRequest.participants,
            targetCounts: editingRequest.groupTargetCounts,
            includeEmpty: editingRequest.includeEmpty,
            desiredSlots: editingRequest.desiredSlots,
            preferredByInstructor: editingRequest.preferredSlotsByInstructor,
            avoidByInstructor: editingRequest.avoidSlotsByInstructor
        });
        candidates = result.candidates;
        if (result.warnings && result.warnings.length && candidates.length) {
            candidates[0].warnings = [...(result.warnings || []), ...candidates[0].warnings];
        }
    } else if (editingRequest.type === 'finder') {
        const instructorId = document.getElementById('req-finder-instructor')?.value || '';
        const fromSlotId = document.getElementById('req-finder-slot')?.value || '';
        const desiredSlotId = `${document.getElementById('req-finder-day')?.value || ''} ${document.getElementById('req-finder-time')?.value || ''}`.trim();
        const maxPeople = Number(document.getElementById('req-finder-max')?.value || 3);
        candidates = sch.findTradeChain({
            instructorId, fromSlotId, desiredSlotId, maxPeople,
            requestId: editingRequest.id, title: editingRequest.title
        });
        if (candidates.length && candidates[0].entries) {
            editingRequest.entries = candidates[0].entries;
            editingRequest.participants = [...new Set(candidates[0].entries.map(e => e.instructorId))];
        }
    } else {
        const entries = readRotationEntries();
        editingRequest.entries = entries;
        editingRequest.participants = entries.map(e => e.instructorId);
        const plan = sch.buildRotationPlan({ requestId: editingRequest.id, title: editingRequest.title, entries });
        if (plan) candidates = [plan];
    }
    if (!candidates.length) {
        showToast(sch.lastPlanError || 'No feasible plan for this request.', 'error');
        currentPlan = null;
        renderPlanPreview();
        return;
    }
    candidates.sort((a, b) => (a.quality ?? 0) - (b.quality ?? 0));
    // Persist first: syncing the editor invalidates any previous plan, so
    // the freshly generated candidates must be stored afterwards.
    persistDraftSilent();
    currentCandidates = candidates;
    selectedCandidateIndex = 0;
    currentPlan = candidates[0];
    renderPlanPreview();
}

function renderPlanPreview() {
    const host = document.getElementById('req-preview-area');
    if (!host) return;
    if (!currentPlan || !editingRequest) { host.innerHTML = ''; return; }
    const sch = window.scheduler;
    const plan = currentPlan;
    const metrics = plan.metrics || {};
    const candidateSelect = currentCandidates.length > 1
        ? `<div style="margin-bottom:10px;"><label class="req-field-label" for="req-candidate-select">Candidate arrangement</label>
           <select class="req-select" id="req-candidate-select">${currentCandidates.map((c, i) =>
            `<option value="${i}" ${i === selectedCandidateIndex ? 'selected' : ''}>Option ${i + 1} (quality ${Math.round(c.quality ?? c.metrics?.qualityAfter ?? 0)})</option>`).join('')}</select></div>`
        : '';

    const rows = (metrics.hours || []).map(h => {
        const inst = sch.findInstructor(h.instructorId);
        const beforeSlots = inst ? [...(inst.assignments || [])].sort().join(', ') : '—';
        const afterSlots = [...(plan.assignmentsByInstructor[h.instructorId] || [])].sort().join(', ') || '(none)';
        return `<tr><td>${escHtml(h.name)}</td><td>${escHtml(beforeSlots)}</td><td>${escHtml(afterSlots)}</td><td>${h.before} → ${h.after} (req ${h.required})</td></tr>`;
    }).join('');

    const warnings = (plan.warnings || []).map(w => w.severity === 'info'
        ? `<div class="req-note">ℹ ${escHtml(w.message)}</div>`
        : `<div class="req-warning">⚠ ${escHtml(w.message)}</div>`).join('');

    host.innerHTML = `
        <div class="req-preview">
            <strong>Preview — nothing changes until you apply</strong>
            ${candidateSelect}
            <p class="request-item-meta" style="margin-top:8px;">
                Assignment quality ${Math.round(metrics.qualityBefore ?? 0)} → ${Math.round(metrics.qualityAfter ?? 0)}
                (${(metrics.qualityDelta ?? 0) <= 0 ? 'improves' : 'worsens'} by ${Math.abs(Math.round(metrics.qualityDelta ?? 0))}) ·
                Coverage gaps ${metrics.coverageGapsBefore ?? '?'} → ${metrics.coverageGapsAfter ?? '?'} ·
                Unavailable overrides: ${(metrics.conflicts || []).length}
                ${plan.shortfall && plan.shortfall.length ? `<br>Shortfall: ${escHtml(plan.shortfall.join('; '))}` : ''}
            </p>
            <table class="req-preview-table">
                <thead><tr><th>Staff</th><th>Before</th><th>After</th><th>Hours</th></tr></thead>
                <tbody>${rows}</tbody>
            </table>
            ${warnings}
            <div class="req-actions" style="margin-top:12px;">
                <button type="button" class="btn btn-primary" id="req-apply-btn"><i data-lucide="check"></i> Apply plan</button>
                <button type="button" class="btn btn-ghost" id="req-discard-btn">Discard preview</button>
            </div>
        </div>`;

    const candidateEl = document.getElementById('req-candidate-select');
    if (candidateEl) candidateEl.addEventListener('change', () => {
        selectedCandidateIndex = Number(candidateEl.value) || 0;
        currentPlan = currentCandidates[selectedCandidateIndex];
        if (currentPlan && currentPlan.entries) {
            editingRequest.entries = currentPlan.entries;
            editingRequest.participants = [...new Set(currentPlan.entries.map(e => e.instructorId))];
        }
        renderPlanPreview();
    });
    const applyBtn = document.getElementById('req-apply-btn');
    if (applyBtn) applyBtn.addEventListener('click', applyCurrentPlan);
    const discardBtn = document.getElementById('req-discard-btn');
    if (discardBtn) discardBtn.addEventListener('click', () => {
        currentPlan = null;
        currentCandidates = [];
        renderPlanPreview();
    });
    refreshIcons();
}

async function applyCurrentPlan() {
    if (!currentPlan || !editingRequest) return;
    const sch = window.scheduler;
    const conflicts = (currentPlan.metrics && currentPlan.metrics.conflicts) || [];
    if (conflicts.length) {
        const list = conflicts.map(c => `${c.name} @ ${c.slotId}`).join('; ');
        const ok = await showConfirm(
            `This plan assigns ${conflicts.length} unavailable slot(s): ${list}. Apply anyway as overrides?`,
            'Unavailable overrides');
        if (!ok) return;
    }
    if (!sch.applyAssignmentPlan(currentPlan, { allowUnavailable: conflicts.length > 0 })) {
        showToast(sch.lastPlanError || 'This plan could not be applied.', 'error');
        return;
    }
    if (editingRequest.type === 'finder') editingRequest.type = currentPlan.kind || 'cycle';
    editingRequest.status = 'applied';
    editingRequest.resolvedAt = new Date().toISOString();
    if (!editingRequest.title.trim()) editingRequest.title = suggestedRequestTitle(editingRequest);
    currentPlan = null;
    currentCandidates = [];
    scheduleAutosave();
    renderRequestsWorkspace();
    showToast(`Applied: ${suggestedRequestTitle(editingRequest)}`, 'success');
}

function downloadTextFile(filename, text, type = 'text/plain;charset=utf-8;') {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

function csvCell(value) {
    return `"${String(value == null ? '' : value).replace(/"/g, '""')}"`;
}

function exportRequestsCSV() {
    const sch = window.scheduler;
    const requests = sch.state.changeRequests || [];
    if (!requests.length) { showToast('There are no requests to export yet.', 'warning'); return; }
    const header = ['ID', 'Title', 'Type', 'Status', 'Participants', 'CurrentSlots', 'DesiredSlots',
        'IncludeEmpty', 'TargetCounts', 'Notes', 'CreatedAt', 'ResolvedAt'];
    const rows = requests.map(req => {
        const currentSlots = req.type === 'group'
            ? (req.groupCurrentSlots && req.groupCurrentSlots.length
                ? [...req.groupCurrentSlots]
                : (req.participants || []).flatMap(id => {
                    const inst = sch.findInstructor(id);
                    return inst ? [...(inst.assignments || [])] : [];
                })).join(';')
            : (req.entries || []).map(e => e.slotId || '').join(';');
        const desiredSlots = (req.desiredSlots || []).join(';')
            || (req.type === 'group' ? '' : (req.entries || []).map(e => e.slotId || '').join(';'));
        return [
            req.id, suggestedRequestTitle(req), req.type, req.status,
            requestParticipantNames(req).join(';'), currentSlots, desiredSlots,
            req.includeEmpty ? 'yes' : 'no',
            req.type === 'group' ? JSON.stringify(req.groupTargetCounts || {}) : '',
            req.notes || '', req.createdAt || '', req.resolvedAt || ''
        ];
    });
    const text = [header, ...rows].map(row => row.map(csvCell).join(',')).join('\n');
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`change_requests_${stamp}.csv`, text, 'text/csv;charset=utf-8;');
    showToast(`Exported ${requests.length} request(s).`, 'success');
}

function handleRequestsImport(inputEl) {
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (inputEl) inputEl.value = '';
    if (!file) return;
    const sch = window.scheduler;
    const rowValue = (row, names) => {
        const keys = row ? Object.keys(row) : [];
        const normalized = keys.map(k => k.toLowerCase().replace(/[^a-z]/g, ''));
        for (const name of names) {
            const idx = normalized.indexOf(name);
            if (idx !== -1) return String(row[keys[idx]] ?? '').trim();
        }
        for (const name of names) {
            const idx = normalized.findIndex(k => k.includes(name));
            if (idx !== -1) return String(row[keys[idx]] ?? '').trim();
        }
        return '';
    };
    const resolveParticipant = token => {
        const wanted = token.trim();
        if (!wanted) return null;
        return (sch.state.instructors || []).find(inst =>
            inst.id === wanted || String(inst.name || '').toLowerCase() === wanted.toLowerCase());
    };

    Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: results => {
            let imported = 0;
            let skipped = 0;
            (results.data || []).forEach(row => {
                if (!row || Object.values(row).every(v => String(v ?? '').trim() === '')) return;
                const participantTokens = rowValue(row, ['participants', 'instructors', 'requesters', 'requester', 'staff'])
                    .split(';').map(s => s.trim()).filter(Boolean);
                const participants = [];
                let unknown = false;
                participantTokens.forEach(token => {
                    const inst = resolveParticipant(token);
                    if (inst) { if (!participants.includes(inst.id)) participants.push(inst.id); }
                    else unknown = true;
                });
                const typeRaw = rowValue(row, ['type', 'requesttype']).toLowerCase();
                const type = typeRaw.includes('group') || typeRaw.includes('reshuffle') ? 'group'
                    : typeRaw.includes('cycle') ? 'cycle'
                    : typeRaw.includes('direct') || typeRaw.includes('pair') || typeRaw.includes('trade') || typeRaw.includes('swap') ? 'direct'
                    : 'direct';
                if (unknown || !participants.length || (type !== 'group' && participants.length < 2)) {
                    skipped++;
                    return;
                }
                const currentSlots = rowValue(row, ['currentslots', 'fromslots', 'assignments', 'slots'])
                    .split(';').map(s => s.trim()).filter(Boolean);
                const desiredSlots = rowValue(row, ['desiredslots', 'toslots', 'wantedslots', 'preferredslots'])
                    .split(';').map(s => s.trim()).filter(Boolean);
                const includeEmpty = /^(yes|true|1)$/i.test(rowValue(row, ['includeempty', 'includeemptyslots']));
                const statusRaw = rowValue(row, ['status']).toLowerCase();
                const status = ['applied', 'rejected', 'reviewing', 'new'].includes(statusRaw) ? statusRaw : 'new';
                const targetCounts = {};
                if (type === 'group') {
                    participants.forEach(id => {
                        const inst = sch.findInstructor(id);
                        targetCounts[id] = inst ? (inst.assignments || []).length : 0;
                    });
                }
                const req = sch.createChangeRequest({
                    groupCurrentSlots: type === 'group'
                        ? participants.flatMap(id => {
                            const inst = sch.findInstructor(id);
                            return inst ? [...(inst.assignments || [])] : [];
                        }) : [],
                    title: rowValue(row, ['title', 'subject']),
                    type, status,
                    participants,
                    entries: type === 'group' ? [] : participants.map((id, i) => ({
                        instructorId: id, slotId: currentSlots[i] || ''
                    })),
                    groupTargetCounts: targetCounts,
                    includeEmpty,
                    desiredSlots,
                    notes: rowValue(row, ['notes', 'note', 'reason', 'details'])
                });
                if (!req.title) req.title = suggestedRequestTitle(req);
                imported++;
            });
            if (imported) {
                const firstImported = sch.state.changeRequests[sch.state.changeRequests.length - imported];
                if (firstImported) { selectedRequestId = firstImported.id; editingRequest = firstImported; }
                currentPlan = null;
                currentCandidates = [];
            }
            scheduleAutosave();
            renderRequestsWorkspace();
            showToast(`Imported ${imported} request(s)${skipped ? `; skipped ${skipped} row(s) with unknown staff or too few participants` : ''}.`,
                imported ? 'success' : 'warning');
        },
        error: err => showToast(`Could not read that CSV: ${err.message}`, 'error')
    });
}

function setBaselineFromUI() {
    const sch = window.scheduler;
    if (!sch.state.schedule || !Object.keys(sch.state.schedule).length) {
        showToast('Generate a schedule first, then set it as the baseline.', 'warning');
        return;
    }
    sch.setBaselineSchedule();
    scheduleAutosave();
    renderRequestsWorkspace();
    showToast('Baseline updated to the current schedule.', 'success');
}

function exportBaselineDiff() {
    const sch = window.scheduler;
    if (!sch.state.baselineSchedule) {
        showToast('No baseline set yet. Generate a schedule (sets one automatically) or use “Set baseline”.', 'warning');
        return;
    }
    const diff = sch.diffSchedules(sch.state.baselineSchedule, sch.state.schedule);
    const lines = [
        'Shift Happens — schedule changes since baseline',
        `Generated: ${new Date().toLocaleString()}`,
        `Baseline set: ${sch.state.baselineAt ? new Date(sch.state.baselineAt).toLocaleString() : '(unknown)'}`,
        '',
        `Summary: ${diff.moved.length} moved, ${diff.added.length} added, ${diff.removed.length} removed`,
        ''
    ];
    if (diff.moved.length) {
        lines.push('Moved:');
        diff.moved.forEach(m => lines.push(`- ${m.name}: ${m.fromSlotId} -> ${m.toSlotId}`));
        lines.push('');
    }
    if (diff.added.length) {
        lines.push('Added:');
        diff.added.forEach(a => lines.push(`- ${a.name} (${a.course}): ${a.slotId}`));
        lines.push('');
    }
    if (diff.removed.length) {
        lines.push('Removed:');
        diff.removed.forEach(r => lines.push(`- ${r.name} (${r.course}): ${r.slotId}`));
        lines.push('');
    }
    if (!diff.moved.length && !diff.added.length && !diff.removed.length) {
        lines.push('No changes since the baseline.');
    }
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`schedule_changes_${stamp}.txt`, lines.join('\n'));
    showToast('Exported changes since baseline.', 'success');
}

// --- Fill-this-slot finder ---
let fillReturnFocus = null;

function handleGridCellClick(event, slotId) {
    if (Date.now() - lastDragEndAt < 250) return;
    if (event.target.closest('.staff-card')) return;
    openFillSlotModal(slotId);
}

function openFillSlotModal(slotId) {
    const data = window.scheduler.getFillCandidates(slotId);
    if (!data) { showToast('That slot is not active in the current schedule.', 'error'); return; }
    fillReturnFocus = document.activeElement;
    renderFillModal(data);
    const modal = document.getElementById('fill-modal');
    if (!modal) return;
    modal.style.display = 'flex';
    modal.classList.remove('hidden');
    const closeBtn = modal.querySelector('.modal-close');
    if (closeBtn) closeBtn.focus();
}

function renderFillModal(data) {
    if (!data) return;
    const titleEl = document.getElementById('fill-modal-title');
    const summaryEl = document.getElementById('fill-modal-summary');
    const listEl = document.getElementById('fill-candidate-list');
    if (!listEl) return;
    const available = data.candidates.filter(c => !c.unavailable).length;
    if (titleEl) titleEl.textContent = `Fill ${data.slotId}`;
    if (summaryEl) {
        summaryEl.textContent = `${data.occupantCount} assigned · ${available} available · ${data.candidates.length - available} unavailable (override)`;
    }
    listEl.innerHTML = '';
    if (!data.candidates.length) {
        const empty = document.createElement('p');
        empty.className = 'request-empty';
        empty.textContent = 'Everyone is already assigned to this slot.';
        listEl.appendChild(empty);
        return;
    }
    data.candidates.forEach(candidate => {
        const row = document.createElement('div');
        row.className = 'fill-candidate-row' + (candidate.unavailable ? ' is-unavailable' : '');
        const main = document.createElement('div');
        main.className = 'fill-candidate-main';
        const nameLine = document.createElement('div');
        const nameStrong = document.createElement('strong');
        nameStrong.textContent = candidate.name;
        nameLine.appendChild(nameStrong);
        const meta = document.createElement('div');
        meta.className = 'fill-candidate-meta';
        meta.textContent = `${candidate.course} · ${candidate.assigned}/${candidate.required}h`
            + `${candidate.remaining > 0 ? ` · needs ${candidate.remaining}h` : ''}`
            + ` · B2B: ${candidate.pref}`
            + `${candidate.unavailable ? ' · unavailable at this time' : ''}`;
        main.append(nameLine, meta);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn ' + (candidate.unavailable ? 'btn-ghost' : 'btn-primary');
        btn.textContent = candidate.unavailable ? 'Override + assign' : 'Assign';
        btn.setAttribute('aria-label', candidate.unavailable
            ? `Assign ${candidate.name} to ${data.slotId} as an unavailable override`
            : `Assign ${candidate.name} to ${data.slotId}`);
        btn.addEventListener('click', async () => {
            if (candidate.unavailable) {
                const ok = await showConfirm(
                    `${candidate.name} is unavailable at ${data.slotId}. Assign anyway as an override?`,
                    'Unavailable time');
                if (!ok) return;
            }
            const done = window.scheduler.assignStaffToSlot(candidate.instructorId, data.slotId,
                { allowUnavailable: candidate.unavailable });
            if (done) {
                showToast(`Assigned ${candidate.name} to ${data.slotId}.`, 'success');
                renderFillModal(window.scheduler.getFillCandidates(data.slotId));
            } else {
                showToast('That assignment could not be made.', 'error');
            }
        });
        row.append(main, btn);
        listEl.appendChild(row);
    });
}

function closeFillModal() {
    const modal = document.getElementById('fill-modal');
    if (modal) { modal.style.display = 'none'; modal.classList.add('hidden'); }
    if (fillReturnFocus && fillReturnFocus.isConnected) fillReturnFocus.focus();
    fillReturnFocus = null;
}


// --- Staffing targets (soft preferences) ---
function setCourseTargetUI(course, value) {
    window.scheduler.setCourseTarget(course, value);
    scheduleAutosave();
}
function setSlotTargetTotalUI(value) {
    window.scheduler.setSlotTargetTotal(value);
    scheduleAutosave();
}

// --- Candidate schedules ---
let candidateSchedules = [];
let candidateAppliedIndex = -1;
let generatingCandidates = false;

async function generateCandidateSchedulesUI() {
    if (generatingCandidates) return;
    const sch = window.scheduler;
    if (!sch.state.instructors.length) {
        showToast('Load a roster first, then generate candidates.', 'error');
        return;
    }
    generatingCandidates = true;
    const candBtn = document.getElementById('generate-candidates-btn');
    const mainBtn = document.getElementById('make-schedule-btn');
    const candBtnHtml = candBtn ? candBtn.innerHTML : '';
    const mainBtnHtml = mainBtn ? mainBtn.innerHTML : '';
    if (candBtn) { candBtn.disabled = true; candBtn.innerHTML = '<span>Generating candidates…</span>'; }
    if (mainBtn) mainBtn.disabled = true;
    try {
        const presets = [
            { id: 'balanced', label: 'Balanced' },
            { id: 'staff_preferences', label: 'Staff preference focus' },
            { id: 'subject_coverage', label: 'Subject coverage focus' }
        ];
        candidateSchedules = [];
        for (const preset of presets) {
            sch.setOptimizationPreset(preset.id);
            await sch.runScheduler();
            candidateSchedules.push({
                preset: preset.id,
                label: preset.label,
                schedule: JSON.parse(JSON.stringify(sch.state.schedule)),
                instructors: JSON.parse(JSON.stringify(sch.state.instructors)),
                score: sch.computeScheduleScore(sch.state.schedule, sch.state.instructors)
            });
        }
        let bestIdx = 0;
        candidateSchedules.forEach((cand, i) => {
            if (cand.score.overall > candidateSchedules[bestIdx].score.overall) bestIdx = i;
        });
        applyCandidateSchedule(candidateSchedules[bestIdx]);
        candidateAppliedIndex = bestIdx;
        openCandidatesModal();
        showToast('Three candidate schedules generated — pick a starting point.', 'success');
    } catch (err) {
        console.error(err);
        showToast(`Candidate generation failed: ${err.message}`, 'error');
    } finally {
        generatingCandidates = false;
        if (candBtn) { candBtn.disabled = false; candBtn.innerHTML = candBtnHtml; }
        if (mainBtn) { mainBtn.disabled = false; mainBtn.innerHTML = mainBtnHtml; }
        refreshIcons();
    }
}

function applyCandidateSchedule(candidate) {
    const sch = window.scheduler;
    sch.state.instructors = JSON.parse(JSON.stringify(candidate.instructors));
    sch.state.schedule = JSON.parse(JSON.stringify(candidate.schedule));
    sch.syncInstructorCounts();
    sch.setOptimizationPreset(candidate.preset);
    sch.computeCoreCourses();
    sch.state.history = [];
    sch.state.redoStack = [];
    sch.saveHistory();
    sch.setBaselineSchedule();
    sch.render();
}

function renderCandidatesList() {
    const host = document.getElementById('candidates-list');
    if (!host) return;
    host.innerHTML = candidateSchedules.map((cand, idx) => {
        const isCurrent = idx === candidateAppliedIndex;
        const s = cand.score;
        return `<div class="candidate-card ${isCurrent ? 'is-current' : ''}">
            <div class="candidate-score">${s.overall}<span class="score-max">/100</span></div>
            <div class="candidate-main">
                <strong>${escHtml(cand.label)}</strong>
                <div class="request-item-meta">Coverage ${s.coverageScore}% · Assigned ${s.assignmentScore}% · B2B ${s.b2bScore}% · Balance ${s.balanceScore}% · Gaps ${s.gaps}</div>
            </div>
            <button type="button" class="btn ${isCurrent ? 'btn-ghost' : 'btn-primary'} candidate-use-btn" data-idx="${idx}"
                ${isCurrent ? 'disabled' : ''} onclick="applyCandidateByIndex(this.dataset.idx)">
                ${isCurrent ? 'Current schedule' : 'Use this schedule'}
            </button>
        </div>`;
    }).join('');
}

function openCandidatesModal() {
    renderCandidatesList();
    const modal = document.getElementById('candidates-modal');
    if (!modal) return;
    modal.style.display = 'flex';
    modal.classList.remove('hidden');
    const closeBtn = modal.querySelector('.modal-close');
    if (closeBtn) closeBtn.focus();
}

function closeCandidatesModal() {
    const modal = document.getElementById('candidates-modal');
    if (modal) { modal.style.display = 'none'; modal.classList.add('hidden'); }
}

function applyCandidateByIndex(idx) {
    const candidate = candidateSchedules[Number(idx)];
    if (!candidate) return;
    applyCandidateSchedule(candidate);
    candidateAppliedIndex = Number(idx);
    renderCandidatesList();
    showToast(`Loaded the ${candidate.label} candidate schedule.`, 'success');
}

// --- Post-generation rebalance (creates a group reshuffle request) ---
let rebalanceReturnFocus = null;

function openRebalanceModal() {
    rebalanceReturnFocus = document.activeElement;
    const host = document.getElementById('rebalance-people');
    if (host) {
        host.innerHTML = [...window.scheduler.state.instructors]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map(inst => `<div class="rebalance-row">
                <label class="rebalance-check">
                    <input type="checkbox" class="rebalance-person" value="${escAttr(inst.id)}" checked>
                    <span>${escHtml(inst.name)} <span class="request-item-meta">${escHtml(inst.course)} · ${(inst.assignments || []).length}h now</span></span>
                </label>
                <input type="number" class="req-input rebalance-target" data-id="${escAttr(inst.id)}"
                    value="${(inst.assignments || []).length}" min="0" step="1"
                    aria-label="Target hours for ${escAttr(inst.name)}">
            </div>`).join('');
    }
    const includeEl = document.getElementById('rebalance-include-empty');
    if (includeEl) includeEl.checked = false;
    const modal = document.getElementById('rebalance-modal');
    if (!modal) return;
    modal.style.display = 'flex';
    modal.classList.remove('hidden');
    const closeBtn = modal.querySelector('.modal-close');
    if (closeBtn) closeBtn.focus();
}

function closeRebalanceModal() {
    const modal = document.getElementById('rebalance-modal');
    if (modal) { modal.style.display = 'none'; modal.classList.add('hidden'); }
    if (rebalanceReturnFocus && rebalanceReturnFocus.isConnected) rebalanceReturnFocus.focus();
    rebalanceReturnFocus = null;
}

function reviewRebalance() {
    const sch = window.scheduler;
    const ids = [...document.querySelectorAll('.rebalance-person:checked')].map(el => el.value);
    if (!ids.length) {
        showToast('Select at least one staff member to rebalance.', 'error');
        return;
    }
    const targetCounts = {};
    document.querySelectorAll('.rebalance-target').forEach(input => {
        if (ids.includes(input.dataset.id)) {
            const n = Math.trunc(Number(input.value));
            targetCounts[input.dataset.id] = Number.isFinite(n) ? Math.max(0, n) : 0;
        }
    });
    const includeEmpty = !!document.getElementById('rebalance-include-empty')?.checked;
    const names = ids.map(id => sch.findInstructor(id)?.name || id);
    const req = sch.createChangeRequest({
        type: 'group',
        title: `Rebalance: ${names.join(', ')}`,
        participants: ids,
        groupTargetCounts: targetCounts,
        includeEmpty,
        groupCurrentSlots: ids.flatMap(id => {
            const inst = sch.findInstructor(id);
            return inst ? [...(inst.assignments || [])] : [];
        })
    });
    closeRebalanceModal();
    selectedRequestId = req.id;
    editingRequest = req;
    currentPlan = null;
    currentCandidates = [];
    openRequestsModal();
    previewCurrentRequestPlan();
    const area = document.getElementById('req-preview-area');
    if (area) area.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

    const { overall, coverageScore, assignmentScore, b2bScore, balanceScore, gaps } =
        window.scheduler.computeScheduleScore(state.schedule, state.instructors);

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
            const missing = [...new Set(window.scheduler.getMissingCoreForEntries(entries))];
            if (window.scheduler.getCoverageDeficit(entries) > 0) {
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
        if (!state.instructors || !state.instructors.length) { storageRemove(AUTOSAVE_KEY); refreshAutosaveRestoreUI(); return; }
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
            const requestsModal = document.getElementById('requests-modal');
            const fillModal = document.getElementById('fill-modal');
            if (isVisible(requestsModal)) { closeRequestsModal(); return; }
            if (isVisible(fillModal)) { closeFillModal(); return; }
            const candidatesModal = document.getElementById('candidates-modal');
            const rebalanceModal = document.getElementById('rebalance-modal');
            if (isVisible(candidatesModal)) { closeCandidatesModal(); return; }
            if (isVisible(rebalanceModal)) { closeRebalanceModal(); return; }
            if (isVisible(assignModal)) { closeAssignModal(); return; }
            if (isVisible(swapModal)) { closeSwapModal(); }
            return;
        }
        const requestsModal = document.getElementById('requests-modal');
        const fillModal = document.getElementById('fill-modal');
        if (isVisible(confirmModal)) trapDialogTab(ev, confirmModal);
        else if (isVisible(requestsModal)) trapDialogTab(ev, requestsModal);
        else if (isVisible(fillModal)) trapDialogTab(ev, fillModal);
        else if (isVisible(document.getElementById('candidates-modal'))) trapDialogTab(ev, document.getElementById('candidates-modal'));
        else if (isVisible(document.getElementById('rebalance-modal'))) trapDialogTab(ev, document.getElementById('rebalance-modal'));
        else if (isVisible(assignModal)) trapDialogTab(ev, assignModal);
        else if (isVisible(swapModal)) trapDialogTab(ev, swapModal);
    });
}

initTheme();
initDepartmentRulesUI();
initRosterSearch();
initKeyboardSupport();
initRequestsWorkspace();
refreshAutosaveRestoreUI();

// Initialize application in landing stage with sidebar hidden
setAppStage('landing');
