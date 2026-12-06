// shared.js - Shared utilities: safe storage, theme toggle, data backup, PR detection, modal focus trap & notices
// Include this on ALL pages BEFORE page-specific scripts.

// ================== SAFE STORAGE HELPERS ==================
let _storageBlockedWarned = false;

function isStorageAvailable() {
  try {
    const probeKey = "__deadryx_storage_test__";
    localStorage.setItem(probeKey, "1");
    localStorage.removeItem(probeKey);
    return true;
  } catch {
    return false;
  }
}

function safeStorageGet(key, fallback = null) {
  try {
    const val = localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch {
    return fallback;
  }
}

function safeStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    if (!_storageBlockedWarned) {
      _storageBlockedWarned = true;
      if (typeof showToast === "function") {
        showToast("Browser storage is full or disabled. Changes may not save offline.", "warning", 6000);
      }
    }
    return false;
  }
}

function safeStorageRemove(key) {
  try {
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

window.isStorageAvailable = isStorageAvailable;
window.safeStorageGet = safeStorageGet;
window.safeStorageSet = safeStorageSet;
window.safeStorageRemove = safeStorageRemove;

// ================== LOCAL DATE & SANITIZATION HELPERS ==================
function getLocalDateStr(dateInput = new Date()) {
  const d = (dateInput instanceof Date) ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
window.getLocalDateStr = getLocalDateStr;

const FORBIDDEN_JSON_KEYS = new Set(["__proto__", "constructor", "prototype"]);
window.FORBIDDEN_JSON_KEYS = FORBIDDEN_JSON_KEYS;

function sanitizeParsedJson(val) {
  if (val === null || typeof val !== "object") return val;
  if (Array.isArray(val)) return val.map(sanitizeParsedJson);
  const clean = {};
  Object.keys(val).forEach(k => {
    if (!FORBIDDEN_JSON_KEYS.has(k)) {
      clean[k] = sanitizeParsedJson(val[k]);
    }
  });
  return clean;
}
window.sanitizeParsedJson = sanitizeParsedJson;

function sanitizeCsvCell(cell) {
  let str = String(cell ?? "");
  // Neutralize spreadsheet formula prefixes (=, +, -, @, tab, carriage return)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
window.sanitizeCsvCell = sanitizeCsvCell;

// ================== SHARED TARGET DEADLINE HELPERS ==================
function isValidCalendarYMD(y, m, d) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}
window.isValidCalendarYMD = isValidCalendarYMD;

function formatTargetDeadline(stored) {
  if (!stored) return "";
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  if (/^\d{4}-\d{2}-\d{2}$/.test(stored)) {
    const [y, m, d] = stored.split("-");
    const mi = parseInt(m, 10) - 1;
    if (months[mi]) return parseInt(d, 10) + " " + months[mi] + " " + y;
  }
  if (/^\d{4}-\d{2}$/.test(stored)) {
    const [y, m] = stored.split("-");
    const mi = parseInt(m, 10) - 1;
    if (months[mi]) return "1 " + months[mi] + " " + y;
  }
  return stored;
}
window.formatTargetDeadline = formatTargetDeadline;

function parseTargetDeadline(text) {
  if (!text) return "";
  const t = String(text).trim();
  if (!t) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    const [y, m, d] = t.split("-").map(Number);
    return isValidCalendarYMD(y, m, d) ? t : null;
  }
  if (/^\d{4}-\d{2}$/.test(t)) {
    const [y, m] = t.split("-").map(Number);
    return isValidCalendarYMD(y, m, 1) ? `${t}-01` : null;
  }
  const dmy = t.match(/^(\d{1,2})[\-\/](\d{1,2})[\-\/](\d{4})$/);
  if (dmy) {
    const day = parseInt(dmy[1], 10);
    const mon = parseInt(dmy[2], 10);
    const yr = parseInt(dmy[3], 10);
    return isValidCalendarYMD(yr, mon, day)
      ? `${yr}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`
      : null;
  }
  const months = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
  const parts = t.replace(",", "").toLowerCase().split(/\s+/);
  if (parts.length === 3) {
    const day = parseInt(parts[0], 10);
    const mi = months.indexOf(parts[1].substring(0, 3));
    const yr = parseInt(parts[2], 10);
    if (/^\d{4}$/.test(parts[2]) && mi >= 0 && isValidCalendarYMD(yr, mi + 1, day)) {
      return `${yr}-${String(mi + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return null;
}
window.parseTargetDeadline = parseTargetDeadline;

function getExerciseMaxWeight(historicalLog, exName, viewMode = "lifetime") {
  if (!historicalLog || typeof historicalLog !== "object" || !exName) return 0;
  const cleanTarget = String(exName).trim().toLowerCase();
  const currentYear = new Date().getFullYear();
  let maxWeight = 0;

  Object.keys(historicalLog).forEach(date => {
    if (viewMode === "thisYear") {
      const yr = /^\d{4}/.test(date) ? parseInt(date.slice(0, 4), 10) : new Date(date).getFullYear();
      if (yr !== currentYear) return;
    }
    const dayData = historicalLog[date];
    if (!dayData || typeof dayData !== "object") return;
    const matchKey = Object.keys(dayData).find(k => k.trim().toLowerCase() === cleanTarget);
    if (!matchKey || !dayData[matchKey] || typeof dayData[matchKey] !== "object") return;
    const sets = dayData[matchKey];
    Object.keys(sets).forEach(setKey => {
      const entry = sets[setKey];
      if (!entry || typeof entry !== "object") return;
      const w = parseFloat(entry.weight || "0");
      if (Number.isFinite(w) && w > maxWeight) maxWeight = w;
    });
  });

  return maxWeight;
}
window.getExerciseMaxWeight = getExerciseMaxWeight;

function evaluateExerciseTargetStatus(targetRecord, maxWeight = 0, todayStr = getLocalDateStr()) {
  if (!targetRecord || typeof targetRecord !== "object") {
    return { hasTarget: false, achieved: false, deadlineReached: false, locked: false, deadlineIso: "" };
  }
  const weight = parseFloat(targetRecord.weight ?? targetRecord.targetWeight);
  const hasTarget = Number.isFinite(weight) && weight > 0;
  const rawDeadline = targetRecord.deadline || targetRecord.setDate || "";
  const parsedDeadline = rawDeadline ? parseTargetDeadline(rawDeadline) : "";
  const deadlineIso = parsedDeadline || "";

  if (!hasTarget) {
    return { hasTarget: false, achieved: false, deadlineReached: false, locked: false, deadlineIso };
  }

  const isMarkedCompleted = String(targetRecord.status || "").toUpperCase() === "COMPLETED";
  const achieved = isMarkedCompleted || (Number.isFinite(maxWeight) && maxWeight >= weight);
  const deadlineReached = Boolean(!achieved && deadlineIso && todayStr && todayStr >= deadlineIso);
  const locked = Boolean(!achieved && !deadlineReached);

  return { hasTarget, achieved, deadlineReached, locked, deadlineIso, weight };
}
window.evaluateExerciseTargetStatus = evaluateExerciseTargetStatus;

// ================== THEME TOGGLE ==================
const THEME_KEY = "deadryx-theme-v1";

function loadTheme() {
  return safeStorageGet(THEME_KEY, "dark") || "dark";
}

function applyTheme(theme) {
  const safeTheme = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", safeTheme);
  safeStorageSet(THEME_KEY, safeTheme);
  document.querySelectorAll(".theme-toggle-btn").forEach(btn => {
    btn.innerHTML = safeTheme === "dark"
      ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>`
      : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`;
    btn.setAttribute("aria-label", safeTheme === "dark" ? "Switch to light mode" : "Switch to dark mode");
    btn.setAttribute("title", safeTheme === "dark" ? "Switch to light mode" : "Switch to dark mode");
  });
}

function toggleTheme() {
  const current = loadTheme();
  applyTheme(current === "dark" ? "light" : "dark");
  triggerSync();
}

function triggerSync() {
  updateLastWriteTime();
  if (typeof updateNotificationsBadges === "function") {
    updateNotificationsBadges();
  }
  if (typeof uploadToDrive === "function") {
    uploadToDrive().catch(e => console.error("Drive upload failed", e));
  }
}

// Apply theme as early as possible to avoid flash
applyTheme(loadTheme());

// ================== SHARED HTML ESCAPE & TOASTS ==================
function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
window.escapeHtml = escapeHtml;

function showToast(message, type = "info", duration = 3800) {
  if (!document.body) return;
  let toast = document.getElementById("deadryxGlobalToast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "deadryxGlobalToast";
    toast.className = "app-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    document.body.appendChild(toast);
  }
  const icons = { success: "✓", error: "⚠", warning: "⚡", info: "ℹ" };
  toast.className = `app-toast app-toast-${type}`;
  toast.innerHTML = `<span class="app-toast-icon" aria-hidden="true">${icons[type] || icons.info}</span><span class="app-toast-msg"></span>`;
  toast.querySelector(".app-toast-msg").textContent = String(message || "");
  requestAnimationFrame(() => toast.classList.add("visible"));
  if (toast._hideTimer) clearTimeout(toast._hideTimer);
  toast._hideTimer = setTimeout(() => toast.classList.remove("visible"), duration);
}
window.showToast = showToast;

// ================== ZOOM-SAFE FLOATING TOOLTIP ==================
let _tooltipZoomCache = null;
window.addEventListener("resize", () => { _tooltipZoomCache = null; }, { passive: true });

function getFixedZoomMetrics(tooltipEl) {
  const vw = document.documentElement.clientWidth || window.innerWidth;
  if (_tooltipZoomCache && _tooltipZoomCache.vw === vw) {
    return _tooltipZoomCache;
  }

  const prevLeft = tooltipEl.style.left;
  const prevTop = tooltipEl.style.top;

  tooltipEl.style.left = "0px";
  tooltipEl.style.top = "0px";
  const r0 = tooltipEl.getBoundingClientRect();

  tooltipEl.style.left = "100px";
  tooltipEl.style.top = "100px";
  const r100 = tooltipEl.getBoundingClientRect();

  tooltipEl.style.left = prevLeft;
  tooltipEl.style.top = prevTop;

  _tooltipZoomCache = {
    vw,
    originLeft: r0.left,
    originTop: r0.top,
    scaleX: (r100.left - r0.left) / 100 || 1,
    scaleY: (r100.top - r0.top) / 100 || 1
  };
  return _tooltipZoomCache;
}

/**
 * Position a fixed-position tooltip near a viewport anchor coordinate (clientX, clientY),
 * calibrating once per viewport size so root CSS zoom (e.g. html { zoom: 0.75 })
 * never shifts the rendered box or triggers redundant reflows during hover.
 */
function positionFloatingTooltip(tooltipEl, anchorClientX, anchorClientY, gap = 14) {
  if (!tooltipEl) return;

  tooltipEl.classList.add("visible");
  const { originLeft, originTop, scaleX, scaleY } = getFixedZoomMetrics(tooltipEl);
  const rect = tooltipEl.getBoundingClientRect();

  const ttW = rect.width || (tooltipEl.offsetWidth * scaleX) || 140;
  const ttH = rect.height || (tooltipEl.offsetHeight * scaleY) || 56;

  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = document.documentElement.clientHeight || window.innerHeight;

  let targetLeft = anchorClientX - (ttW / 2);
  let targetTop = anchorClientY - ttH - gap;

  if (targetLeft < 8) targetLeft = 8;
  if (targetLeft + ttW > vw - 8) targetLeft = Math.max(8, vw - ttW - 8);
  if (targetTop < 8) targetTop = anchorClientY + gap + 6;
  if (targetTop + ttH > vh - 8) targetTop = Math.max(8, vh - ttH - 8);

  tooltipEl.style.left = ((targetLeft - originLeft) / scaleX) + "px";
  tooltipEl.style.top = ((targetTop - originTop) / scaleY) + "px";
}
window.positionFloatingTooltip = positionFloatingTooltip;

// ================== DATA EXPORT / IMPORT ==================
const BACKUP_KEYS = [
  "deadryx-workout-history-v1",
  "deadryx-attendance-v1",
  "deadryx-historical-log-v1",
  "deadryx-custom-exercises-v1",
  "deadryx-hidden-exercises-v1",
  "deadryx-split-config-v1",
  "deadryx-targets-v1",
  "deadryx-notes-v1",
  "deadryx-pr-records-v1",
  "deadryx-bmi-history-v1",
  "deadryx-bmi-profile-v1",
  "deadryx-bmi-target-v1",
  "deadryx-exercise-order-v1",
  "deadryx-media-sync-v1",
  "deadryx-timer-prefs-v1",
  "deadryx-last-write-v1",
  THEME_KEY
];
window.BACKUP_KEYS = BACKUP_KEYS;

function updateLastWriteTime() {
  safeStorageSet("deadryx-last-write-v1", new Date().toISOString());
}

function exportAllData() {
  const data = {
    _meta: {
      app: "DEADRYX",
      version: 1,
      exportedAt: new Date().toISOString()
    }
  };
  BACKUP_KEYS.forEach(key => {
    const raw = safeStorageGet(key);
    if (raw !== null) data[key] = raw;
  });

  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const stamp = getLocalDateStr();
  a.href = url;
  a.download = `deadryx-backup-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function importAllData(file) {
  return new Promise((resolve, reject) => {
    const MAX_IMPORT_SIZE = 5 * 1024 * 1024; // 5MB limit
    if (!file || file.size <= 0) {
      return reject(new Error("Selected file is empty."));
    }
    if (file.size > MAX_IMPORT_SIZE) {
      return reject(new Error("File exceeds maximum allowed import size (5MB)."));
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const rawData = JSON.parse(e.target.result);
        const data = sanitizeParsedJson(rawData);
        if (!data || typeof data !== "object" || Array.isArray(data)) {
          return reject(new Error("Invalid backup file format."));
        }
        if (!data._meta || data._meta.app !== "DEADRYX") {
          if (!confirm("This file doesn't look like a DEADRYX backup. Import anyway?")) {
            return reject(new Error("Import cancelled"));
          }
        }
        let imported = 0;
        BACKUP_KEYS.forEach(key => {
          if (data[key] !== undefined) {
            const val = typeof data[key] === "string" ? data[key] : JSON.stringify(data[key]);
            if (!safeStorageSet(key, val)) {
              throw new Error("Browser storage quota exceeded or disabled while importing.");
            }
            imported++;
          }
        });

        // Also normalize AI plan schema keys if present and not yet imported
        const schemaAliases = [
          ["split", "deadryx-split-config-v1"],
          ["customExercises", "deadryx-custom-exercises-v1"],
          ["workoutHistory", "deadryx-workout-history-v1"],
          ["historicalLog", "deadryx-historical-log-v1"],
          ["attendance", "deadryx-attendance-v1"],
          ["prRecords", "deadryx-pr-records-v1"],
          ["targets", "deadryx-targets-v1"],
          ["notes", "deadryx-notes-v1"],
          ["bmiHistory", "deadryx-bmi-history-v1"],
          ["bmiProfile", "deadryx-bmi-profile-v1"],
          ["bmiTarget", "deadryx-bmi-target-v1"]
        ];
        schemaAliases.forEach(([alias, storageKey]) => {
          if (data[alias] !== undefined && data[storageKey] === undefined) {
            const val = typeof data[alias] === "string" ? data[alias] : JSON.stringify(data[alias]);
            if (!safeStorageSet(storageKey, val)) {
              throw new Error("Browser storage quota exceeded or disabled while importing.");
            }
            imported++;
          }
        });

        // Stamp fresh write time so manual import wins over stale/earlier-broken cloud sync on reload
        if (imported > 0) {
          updateLastWriteTime();
        }

        resolve(imported);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

// ================== PR DETECTION & CELEBRATION ==================
const PR_KEY = "deadryx-pr-records-v1";

function loadPRRecords() {
  try {
    return sanitizeParsedJson(JSON.parse(safeStorageGet(PR_KEY, "{}"))) || {};
  } catch { return {}; }
}

function savePRRecords(data) {
  safeStorageSet(PR_KEY, JSON.stringify(data));
}

function detectAndRecordPR(exerciseName, weight, reps) {
  const w = parseFloat(weight);
  const r = parseInt(reps, 10);
  if (!Number.isFinite(w) || w <= 0 || w > 5000 || !Number.isFinite(r) || r <= 0 || r > 1000) return null;

  const cleanName = String(exerciseName || "").trim();
  const cleanKey = cleanName.toLowerCase();
  if (!cleanKey || FORBIDDEN_JSON_KEYS.has(cleanKey) || FORBIDDEN_JSON_KEYS.has(cleanName)) return null;

  const records = loadPRRecords();
  const existing = records[cleanKey] || records[cleanName] || { weight: 0, reps: 0, date: null };

  const isWeightPR = w > existing.weight;
  const isRepsPR = w === existing.weight && r > existing.reps;

  if (isWeightPR || isRepsPR) {
    const updated = {
      weight: Math.max(w, existing.weight),
      reps: isWeightPR ? r : Math.max(r, existing.reps),
      date: getLocalDateStr()
    };
    records[cleanKey] = updated;
    records[cleanName] = updated;
    savePRRecords(records);
    return {
      isPR: true,
      exerciseName: cleanName,
      previous: existing,
      current: { weight: w, reps: r },
      type: isWeightPR ? "weight" : "reps"
    };
  }
  return null;
}

function celebratePR(prData) {
  if (typeof confetti === "function") {
    const duration = 2500;
    const end = Date.now() + duration;
    (function frame() {
      confetti({ particleCount: 4, angle: 60, spread: 55, origin: { x: 0 }, colors: ['#60a5fa', '#34d399', '#fbbf24'] });
      confetti({ particleCount: 4, angle: 120, spread: 55, origin: { x: 1 }, colors: ['#60a5fa', '#34d399', '#fbbf24'] });
      if (Date.now() < end) requestAnimationFrame(frame);
    }());
  }

  const toast = document.createElement("div");
  toast.className = "pr-toast";
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");
  const prevStr = prData.previous?.weight
    ? `${escapeHtml(prData.previous.weight)}kg × ${escapeHtml(prData.previous.reps)}`
    : "First record!";
  toast.innerHTML = `
    <div class="pr-toast-icon" aria-hidden="true">🏆</div>
    <div class="pr-toast-body">
      <strong>NEW PERSONAL RECORD!</strong>
      <span>${escapeHtml(prData.exerciseName)}</span>
      <span class="pr-toast-stats">${escapeHtml(prData.current.weight)}kg × ${escapeHtml(prData.current.reps)} reps</span>
      <span class="pr-toast-prev">Previous: ${prevStr}</span>
    </div>
  `;
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("visible"));
  setTimeout(() => {
    toast.classList.remove("visible");
    setTimeout(() => toast.remove(), 400);
  }, 5000);
}

// ================== NOTIFICATIONS POPOVER ==================
const DISMISSED_TARGET_NOTIFS_KEY = "deadryx-dismissed-target-notifs-v1";

function loadDismissedTargetNotifs() {
  try {
    const raw = JSON.parse(safeStorageGet(DISMISSED_TARGET_NOTIFS_KEY, "[]"));
    return Array.isArray(raw) ? raw.filter(x => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function dismissTargetDeadlineNotification(dismissId) {
  if (!dismissId) return;
  const list = loadDismissedTargetNotifs();
  if (!list.includes(dismissId)) {
    list.push(dismissId);
    if (list.length > 100) list.splice(0, list.length - 100);
    safeStorageSet(DISMISSED_TARGET_NOTIFS_KEY, JSON.stringify(list));
  }
  updateNotificationsBadges();
}
window.dismissTargetDeadlineNotification = dismissTargetDeadlineNotification;

function getArrivedTargetDeadlines() {
  const emptyResult = { all: [], active: [] };
  let targets = {};
  let historicalLog = {};
  try {
    targets = sanitizeParsedJson(JSON.parse(safeStorageGet("deadryx-targets-v1", "{}"))) || {};
    historicalLog = sanitizeParsedJson(JSON.parse(safeStorageGet("deadryx-historical-log-v1", "{}"))) || {};
  } catch {
    return emptyResult;
  }

  if (!targets || typeof targets !== "object") return emptyResult;
  const todayStr = getLocalDateStr();
  const dismissedSet = new Set(loadDismissedTargetNotifs());
  const all = [];

  Object.keys(targets).forEach(exName => {
    if (!exName || FORBIDDEN_JSON_KEYS.has(exName)) return;
    const entry = targets[exName];
    if (!entry || typeof entry !== "object") return;

    const scopes = ["thisYear", "lifetime"].filter(
      s => entry[s] && typeof entry[s] === "object" && (entry[s].weight || entry[s].targetWeight)
    );
    const checks = scopes.length > 0
      ? scopes.map(s => ({ viewMode: s, record: entry[s], checkMode: s }))
      : ((entry.weight || entry.targetWeight)
        ? [{ viewMode: "lifetime", record: entry, checkMode: "lifetime" }]
        : []);

    checks.forEach(({ viewMode, record, checkMode }) => {
      const maxWeight = getExerciseMaxWeight(historicalLog, exName, checkMode);
      const evalRes = evaluateExerciseTargetStatus(record, maxWeight, todayStr);
      if (evalRes.deadlineReached) {
        const cleanEx = String(exName).trim();
        const dismissId = `${cleanEx.toLowerCase()}::${viewMode}::${evalRes.deadlineIso}::${evalRes.weight}`;
        all.push({
          exerciseName: cleanEx,
          viewMode,
          weight: evalRes.weight,
          maxWeight,
          deadline: evalRes.deadlineIso,
          formattedDeadline: formatTargetDeadline(evalRes.deadlineIso),
          dismissId
        });
      }
    });
  });

  all.sort((a, b) => a.deadline.localeCompare(b.deadline) || a.exerciseName.localeCompare(b.exerciseName));
  return {
    all,
    active: all.filter(it => !dismissedSet.has(it.dismissId))
  };
}
window.getArrivedTargetDeadlines = getArrivedTargetDeadlines;

function updateNotificationsBadges() {
  const { active } = getArrivedTargetDeadlines();
  const count = active.length;
  document.querySelectorAll(".mobile-icon-btn").forEach(btn => {
    let badge = btn.querySelector(".notif-badge");
    if (count > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "notif-badge";
        badge.setAttribute("aria-hidden", "true");
        btn.appendChild(badge);
      }
      badge.textContent = count > 9 ? "9+" : String(count);
      btn.setAttribute(
        "aria-label",
        count === 1 ? "Notifications (1 target deadline arrived)" : `Notifications (${count} target deadlines arrived)`
      );
    } else {
      if (badge) badge.remove();
      btn.setAttribute("aria-label", "Notifications");
    }
  });
}
window.updateNotificationsBadges = updateNotificationsBadges;

function buildNotificationsSummary() {
  const items = [];
  const { active: arrivedDeadlines } = getArrivedTargetDeadlines();

  arrivedDeadlines.forEach(item => {
    const scopeLabel = item.viewMode === "lifetime" ? " (Lifetime)" : " (This Year)";
    items.push({
      isTargetAlert: true,
      dismissId: item.dismissId,
      href: `analysis.html?exercise=${encodeURIComponent(item.exerciseName)}${item.viewMode === "lifetime" ? "&view=lifetime" : ""}`,
      title: `Deadline Arrived — ${item.exerciseName}${scopeLabel}`,
      detail: `Target ${item.weight} kg reached its ${item.formattedDeadline} deadline (best: ${item.maxWeight} kg). Target unlocked — click to update.`
    });
  });

  const todayName = new Date().toLocaleDateString("en-US", { weekday: "long" });
  try {
    const split = JSON.parse(safeStorageGet("deadryx-split-config-v1", "null"));
    if (Array.isArray(split)) {
      const todayPlan = split.find(d => d && d.day === todayName);
      if (todayPlan && Array.isArray(todayPlan.muscles)) {
        const musclesText = todayPlan.muscles.join(" + ");
        items.push({
          title: `Today (${todayName})`,
          detail: musclesText === "Rest" ? "Recovery & Rest Day" : `Scheduled: ${musclesText}`
        });
      }
    }
  } catch {}

  if (!items.some(it => !it.isTargetAlert)) {
    items.push({
      title: `Today (${todayName})`,
      detail: "Ready to track your lifts offline."
    });
  }

  try {
    const prs = loadPRRecords();
    let bestPr = null;
    Object.keys(prs).forEach(k => {
      const rec = prs[k];
      if (rec && rec.weight && (!bestPr || rec.weight > bestPr.weight)) {
        bestPr = { name: k, weight: rec.weight, reps: rec.reps };
      }
    });
    if (bestPr) {
      items.push({
        title: "Top Personal Record",
        detail: `${bestPr.name} — ${bestPr.weight} kg × ${bestPr.reps} reps`
      });
    }
  } catch {}

  let hasSync = false;
  try {
    const rawToken = safeStorageGet("gdrive_access_token");
    if (rawToken) {
      const parsedToken = JSON.parse(rawToken);
      hasSync = Boolean(parsedToken && parsedToken.access_token && (!parsedToken.expires_at || Date.now() < parsedToken.expires_at));
    }
  } catch {}
  items.push({
    title: "Data & Backup Status",
    detail: !isStorageAvailable()
      ? "Browser storage blocked — enable site data to save offline."
      : (hasSync ? "Google Drive cloud sync connected" : "Offline local storage active (JSON backup available)")
  });

  return items;
}

function renderNotificationsPopoverContent(pop, triggerBtn) {
  const items = buildNotificationsSummary();
  pop.innerHTML = `
    <div class="notif-popover-header">
      <strong>Notifications</strong>
      <button type="button" class="notif-close-btn" aria-label="Close notifications">&times;</button>
    </div>
    <div class="notif-popover-list">
      ${items.map(it => it.isTargetAlert ? `
        <div class="notif-item notif-item-alert">
          <div class="notif-item-alert-head">
            <a href="${escapeHtml(it.href)}" class="notif-alert-link">
              <div class="notif-item-title">${escapeHtml(it.title)}</div>
              <div class="notif-item-detail">${escapeHtml(it.detail)}</div>
            </a>
            <button type="button" class="notif-dismiss-btn" data-dismiss-id="${escapeHtml(it.dismissId)}" aria-label="Dismiss alert for ${escapeHtml(it.title)}" title="Dismiss">&times;</button>
          </div>
        </div>
      ` : `
        <div class="notif-item">
          <div class="notif-item-title">${escapeHtml(it.title)}</div>
          <div class="notif-item-detail">${escapeHtml(it.detail)}</div>
        </div>
      `).join("")}
    </div>
  `;

  const closeBtn = pop.querySelector(".notif-close-btn");
  if (closeBtn) {
    closeBtn.addEventListener("click", () => {
      pop.classList.remove("open");
      if (triggerBtn) triggerBtn.setAttribute("aria-expanded", "false");
    });
  }

  pop.querySelectorAll(".notif-dismiss-btn").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      dismissTargetDeadlineNotification(btn.getAttribute("data-dismiss-id"));
      renderNotificationsPopoverContent(pop, triggerBtn);
    });
  });
}

function toggleNotificationsPopover(triggerBtn) {
  let pop = document.getElementById("deadryxNotifPopover");
  if (pop && pop.classList.contains("open")) {
    pop.classList.remove("open");
    triggerBtn.setAttribute("aria-expanded", "false");
    return;
  }
  if (!pop) {
    pop = document.createElement("div");
    pop.id = "deadryxNotifPopover";
    pop.className = "notif-popover";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "Workout notifications");
    document.body.appendChild(pop);
  }

  renderNotificationsPopoverContent(pop, triggerBtn);

  const rect = triggerBtn.getBoundingClientRect();
  pop.classList.add("open");
  const { originLeft, originTop, scaleX, scaleY } = getFixedZoomMetrics(pop);
  const popRect = pop.getBoundingClientRect();
  const popW = popRect.width || 300;
  const popH = popRect.height || 180;
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = document.documentElement.clientHeight || window.innerHeight;

  let targetLeft = rect.right - popW;
  let targetTop = rect.bottom + 8;
  if (targetLeft < 8) targetLeft = 8;
  if (targetLeft + popW > vw - 8) targetLeft = Math.max(8, vw - popW - 8);
  if (targetTop + popH > vh - 8) targetTop = Math.max(8, vh - popH - 8);

  pop.style.left = ((targetLeft - originLeft) / scaleX) + "px";
  pop.style.top = ((targetTop - originTop) / scaleY) + "px";
  pop.style.right = "auto";
  triggerBtn.setAttribute("aria-expanded", "true");
}

// ================== MODAL FOCUS TRAP & ACCESSIBILITY ==================
function setupModalAccessibility() {
  if (document._modalA11yInited) return;
  document._modalA11yInited = true;
  const modalTriggerStack = new WeakMap();

  function getFocusable(container) {
    return Array.from(
      container.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
    ).filter(el => el.offsetParent !== null || el === document.activeElement);
  }

  function observeModal(modal) {
    if (modal._a11yObserved) return;
    modal._a11yObserved = true;
    if (!modal.getAttribute("role")) modal.setAttribute("role", "dialog");
    if (!modal.getAttribute("aria-modal")) modal.setAttribute("aria-modal", "true");

    const observer = new MutationObserver(() => {
      const isOpen = modal.classList.contains("active") || modal.classList.contains("show");
      if (isOpen && !modal._wasOpen) {
        modal._wasOpen = true;
        modalTriggerStack.set(modal, document.activeElement);
        requestAnimationFrame(() => {
          const focusables = getFocusable(modal);
          if (focusables.length > 0) focusables[0].focus();
        });
      } else if (!isOpen && modal._wasOpen) {
        modal._wasOpen = false;
        const prev = modalTriggerStack.get(modal);
        if (prev && typeof prev.focus === "function" && document.contains(prev)) {
          prev.focus();
        }
      }
    });
    observer.observe(modal, { attributes: true, attributeFilter: ["class"] });
  }

  document.querySelectorAll(".modal-overlay, .tools-modal, .settings-modal").forEach(observeModal);

  // Also observe dynamically created modals (e.g. PlateCalculator, StrengthEngine)
  const bodyObserver = new MutationObserver((mutations) => {
    mutations.forEach(m => {
      m.addedNodes.forEach(node => {
        if (node.nodeType === 1 && (node.classList.contains("modal-overlay") || node.classList.contains("tools-modal") || node.classList.contains("settings-modal"))) {
          observeModal(node);
        }
      });
    });
  });
  bodyObserver.observe(document.body, { childList: true });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const activeModal = document.querySelector(".modal-overlay.active, .modal-overlay.show, .tools-modal.active, .settings-modal.active");
    if (!activeModal) return;
    const focusables = getFocusable(activeModal);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first || !activeModal.contains(document.activeElement)) {
        e.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !activeModal.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  });
}

// ================== SERVICE WORKER REGISTRATION ==================
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

// ================== CENTRALIZED DOM INITIALIZATION ==================
document.addEventListener("DOMContentLoaded", () => {
  if (document._deadryxSharedInited) return;
  document._deadryxSharedInited = true;

  // 1. Theme toggle buttons
  document.querySelectorAll(".theme-toggle-btn").forEach(btn => {
    if (!btn._themeBound) {
      btn._themeBound = true;
      btn.addEventListener("click", toggleTheme);
    }
  });
  applyTheme(loadTheme());

  // 2. Dynamic copyright year
  const currentYear = String(new Date().getFullYear());
  document.querySelectorAll(".js-year").forEach(el => {
    el.textContent = currentYear;
  });

  // 3. Storage availability warning & consent banner
  const storageOk = isStorageAvailable();
  const consentBanner = document.getElementById("storageConsentBanner");
  const acceptBtn = document.getElementById("acceptStorageBtn");
  if (!storageOk) {
    if (consentBanner) {
      const msgEl = consentBanner.querySelector("p");
      if (msgEl) {
        msgEl.textContent = "Browser cookies / offline storage appear blocked. Enable site storage in your browser settings so DEADRYX can save your workouts.";
      }
      consentBanner.classList.add("show");
      if (acceptBtn) {
        acceptBtn.textContent = "Dismiss";
        acceptBtn.addEventListener("click", () => consentBanner.classList.remove("show"));
      }
    } else {
      showToast("Browser storage is disabled. Changes won't persist offline.", "warning", 6000);
    }
  } else if (consentBanner && acceptBtn) {
    if (!safeStorageGet("deadryx_storage_consent")) {
      setTimeout(() => consentBanner.classList.add("show"), 500);
    }
    acceptBtn.addEventListener("click", () => {
      safeStorageSet("deadryx_storage_consent", "true");
      consentBanner.classList.remove("show");
    });
  }

  // 4. Centralized mobile sidebar drawer & avatar navigation
  const mobileMenuBtn = document.getElementById("mobileMenuBtn");
  const mobileAvatars = document.querySelectorAll(".mobile-avatar, #mobileAvatarBtn");
  const appSidebar = document.getElementById("appSidebar");
  const sidebarOverlay = document.getElementById("sidebarOverlay");

  if (appSidebar) {
    const toggle = (e) => {
      e.stopPropagation();
      appSidebar.classList.toggle("open");
      if (sidebarOverlay) sidebarOverlay.classList.toggle("active");
    };

    mobileAvatars.forEach(av => {
      av.addEventListener("click", toggle);
      av.style.cursor = "pointer";
      av.setAttribute("role", "button");
      av.setAttribute("tabindex", "0");
      av.setAttribute("aria-label", "Open navigation menu and profile");
      av.setAttribute("title", "Open Menu & Profile");
      av.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle(e);
        }
      });
    });

    if (mobileMenuBtn) {
      mobileMenuBtn.addEventListener("click", toggle);
    }

    if (sidebarOverlay) {
      sidebarOverlay.addEventListener("click", () => {
        appSidebar.classList.remove("open");
        sidebarOverlay.classList.remove("active");
      });
    }
  }

  // 5. Wire Notifications buttons across all pages & render unread deadline badges
  document.querySelectorAll(".mobile-icon-btn").forEach(btn => {
    if (btn._notifBound) return;
    btn._notifBound = true;
    btn.setAttribute("aria-haspopup", "dialog");
    btn.setAttribute("aria-expanded", "false");
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleNotificationsPopover(btn);
    });
  });
  updateNotificationsBadges();

  window.addEventListener("storage", (e) => {
    if (
      e.key === "deadryx-targets-v1" ||
      e.key === "deadryx-historical-log-v1" ||
      e.key === DISMISSED_TARGET_NOTIFS_KEY
    ) {
      updateNotificationsBadges();
    }
  });

  document.addEventListener("click", (e) => {
    const pop = document.getElementById("deadryxNotifPopover");
    if (pop && pop.classList.contains("open") && !pop.contains(e.target) && !e.target.closest(".mobile-icon-btn")) {
      pop.classList.remove("open");
      document.querySelectorAll(".mobile-icon-btn").forEach(b => b.setAttribute("aria-expanded", "false"));
    }
  });

  // 6. Keyboard support for collapsible panels & clickable cards
  document.querySelectorAll(".panel-header-toggle, #profileToggle").forEach(el => {
    if (!el.getAttribute("role")) el.setAttribute("role", "button");
    if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "0");
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        el.click();
      }
    });
  });

  // 7. Accessible modals & focus trapping
  setupModalAccessibility();
});

// ================== GLOBAL ESCAPE KEY HANDLER ==================
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    // 1. Close open modals, dropdowns & notifications
    document.querySelectorAll(".modal-overlay.active, .modal-overlay.show, .tools-modal.active, .settings-modal.active, .exercise-dropdown-menu.open").forEach(m => {
      m.classList.remove("active", "show", "open");
    });
    const pop = document.getElementById("deadryxNotifPopover");
    if (pop && pop.classList.contains("open")) {
      pop.classList.remove("open");
      document.querySelectorAll(".mobile-icon-btn").forEach(b => b.setAttribute("aria-expanded", "false"));
    }
    // 2. Close mobile sidebar drawer
    const sb = document.getElementById("appSidebar");
    const ov = document.getElementById("sidebarOverlay");
    if (sb && sb.classList.contains("open")) {
      sb.classList.remove("open");
      if (ov) ov.classList.remove("active");
    }
    // 3. Close tools FAB menu
    const fab = document.getElementById("toolsFAB");
    if (fab && fab.classList.contains("open")) {
      fab.classList.remove("open");
    }
    // 4. Close lightbox
    const lb = document.getElementById("mediaLightbox");
    if (lb && lb.classList.contains("active")) {
      if (typeof closeLightbox === "function") {
        closeLightbox();
      } else {
        lb.classList.remove("active");
        document.body.style.overflow = "";
      }
    }
  }
});
