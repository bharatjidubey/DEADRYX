const HISTORICAL_KEY = "deadryx-historical-log-v1";
const TARGET_KEY = "deadryx-targets-v1";
const exerciseTitle = document.getElementById("exerciseTitle");
const progressChartCanvas = document.getElementById("progressChart");
const emptyState = document.getElementById("emptyState");
const btnThisYear = document.getElementById("btnThisYear");
const btnLifetime = document.getElementById("btnLifetime");

const targetPanel = document.getElementById("targetPanel");
const targetWeightInput = document.getElementById("targetWeight");
const targetDateInput = document.getElementById("targetDate");
const saveTargetBtn = document.getElementById("saveTargetBtn");

let chartInstance = null;
let historicalData = [];
let currentFilteredData = [];
let currentViewMode = "thisYear";
let currentLabels = [];
let currentFullDates = [];
let currentDataPoints = [];
let currentActiveIndices = [];
let hoveredDotIndex = null;

const params = new URLSearchParams(window.location.search);
const FORBIDDEN_KEYS = (typeof window !== "undefined" && window.FORBIDDEN_JSON_KEYS)
  ? window.FORBIDDEN_JSON_KEYS
  : new Set(["__proto__", "constructor", "prototype"]);
const rawParamExercise = (params.get("exercise") || "").trim();
let exerciseName = FORBIDDEN_KEYS.has(rawParamExercise) ? "" : rawParamExercise;

function safeEscape(str) {
  return (typeof window.escapeHtml === "function")
    ? window.escapeHtml(str)
    : String(str ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function getOrCreateChartTooltip() {
  let ttEl = document.getElementById("chartjs-tooltip");
  if (!ttEl) {
    ttEl = document.createElement("div");
    ttEl.id = "chartjs-tooltip";
    ttEl.className = "graph-floating-tooltip";
    document.body.appendChild(ttEl);
  }
  return ttEl;
}

function getAllAvailableExercises() {
  const raw = loadHistoricalLog();
  const set = new Set();

  // 1. Gather all exercises from history
  Object.keys(raw).forEach(date => {
    if (raw[date] && typeof raw[date] === "object") {
      Object.keys(raw[date]).forEach(ex => {
        if (ex && ex !== "Exercise") set.add(ex);
      });
    }
  });

  // 2. Add custom exercises from user plan
  try {
    const customs = JSON.parse(localStorage.getItem("deadryx-custom-exercises-v1") || "[]");
    customs.forEach(c => {
      if (c && c.name) set.add(c.name);
    });
  } catch {}

  // 2b. Ensure any exercise with saved targets appears in switcher
  try {
    const targets = loadTargets();
    Object.keys(targets || {}).forEach(k => {
      if (k && !FORBIDDEN_KEYS.has(k)) set.add(k);
    });
  } catch {}

  // 3. Add standard popular exercises
  const DEFAULT_LIST = [
    "Barbell Bench Press", "Incline Dumbbell Press", "Cable Crossover",
    "Barbell Squat", "Leg Press", "Romanian Deadlift", "Bulgarian Split Squat",
    "Deadlift", "Pull-up", "Lat Pulldown", "Barbell Row",
    "Overhead Press", "Lateral Raise", "Barbell Curl", "Hammer Curl",
    "Tricep Pushdown", "Skull Crushers", "Cable Crunch", "Plank"
  ];
  DEFAULT_LIST.forEach(ex => set.add(ex));

  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

function initExerciseSelect() {
  const select = document.getElementById("exerciseSelect");
  const exercises = getAllAvailableExercises();

  // If exerciseName is not specified in URL, pick the most recent one with data or default
  if (!exerciseName) {
    const raw = loadHistoricalLog();
    const dates = Object.keys(raw).sort().reverse();
    let found = null;
    for (const d of dates) {
      const exs = Object.keys(raw[d] || {});
      if (exs.length > 0) {
        found = exs[0];
        break;
      }
    }
    exerciseName = found || "Barbell Bench Press";
  }

  if (exerciseTitle) {
    exerciseTitle.textContent = `${exerciseName} Progress`;
  }

  if (select) {
    select.innerHTML = "";
    exercises.forEach(ex => {
      const opt = document.createElement("option");
      opt.value = ex;
      opt.textContent = ex;
      if (ex.toLowerCase() === exerciseName.toLowerCase()) {
        opt.selected = true;
        exerciseName = ex;
      }
      select.appendChild(opt);
    });

    if (!select._changeBound) {
      select._changeBound = true;
      select.addEventListener("change", (e) => {
        switchExercise(e.target.value);
      });
    }
  }
}

function switchExercise(newName) {
  const clean = String(newName || "").trim();
  if (!clean || FORBIDDEN_KEYS.has(clean)) return;
  exerciseName = clean;
  if (exerciseTitle) {
    exerciseTitle.textContent = `${exerciseName} Progress`;
  }
  const select = document.getElementById("exerciseSelect");
  if (select && select.value !== exerciseName) {
    select.value = exerciseName;
  }
  const newUrl = new URL(window.location.href);
  newUrl.searchParams.set("exercise", exerciseName);
  window.history.replaceState({}, "", newUrl);

  historicalData = processHistoricalData();
  renderChart(currentViewMode);
}

function loadHistoricalLog() {
  try {
    const raw = localStorage.getItem(HISTORICAL_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (error) { return {}; }
}

function loadTargets() {
  try {
    const raw = localStorage.getItem(TARGET_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return (typeof window.sanitizeParsedJson === "function") ? window.sanitizeParsedJson(parsed) : parsed;
  } catch (error) { return {}; }
}

function getExerciseTarget(targets, exName, viewMode) {
  if (!targets || typeof targets !== "object" || !exName) return null;
  const cleanTarget = exName.trim().toLowerCase();
  const matchKey = Object.keys(targets).find(k => k.trim().toLowerCase() === cleanTarget);
  if (!matchKey) return null;
  const entry = targets[matchKey];
  if (!entry || typeof entry !== "object") return null;

  const scoped = entry[viewMode];
  if (scoped && (scoped.weight || scoped.targetWeight)) {
    return {
      weight: parseFloat(scoped.weight ?? scoped.targetWeight),
      deadline: scoped.deadline || scoped.setDate || "",
      status: scoped.status || entry.status || ""
    };
  }
  if (entry.weight || entry.targetWeight) {
    return {
      weight: parseFloat(entry.weight ?? entry.targetWeight),
      deadline: entry.deadline || entry.setDate || "",
      status: entry.status || ""
    };
  }
  return null;
}

function saveTargets(data) {
  if (typeof window.safeStorageSet === "function") {
    window.safeStorageSet(TARGET_KEY, JSON.stringify(data));
  } else {
    localStorage.setItem(TARGET_KEY, JSON.stringify(data));
  }
}

function formatDeadline(stored) {
  if (typeof window.formatTargetDeadline === "function") return window.formatTargetDeadline(stored);
  return stored || "";
}

function parseDeadline(text) {
  if (typeof window.parseTargetDeadline === "function") return window.parseTargetDeadline(text);
  return text ? String(text).trim() : "";
}

function renderTargetBlock() {
  if (!targetWeightInput || !targetDateInput || !saveTargetBtn) return;
  const targets = loadTargets();
  const t = getExerciseTarget(targets, exerciseName, currentViewMode);

  if (t && Number.isFinite(t.weight) && t.weight > 0) {
    targetWeightInput.value = t.weight;
    targetDateInput.value = formatDeadline(t.deadline) || "";

    let highestWeight = 0;
    currentFilteredData.forEach(item => {
      if (item.maxWeight > highestWeight) highestWeight = item.maxWeight;
    });

    const todayStr = (typeof window.getLocalDateStr === "function")
      ? window.getLocalDateStr()
      : new Date().toISOString().split("T")[0];
    const evalRes = (typeof window.evaluateExerciseTargetStatus === "function")
      ? window.evaluateExerciseTargetStatus(t, highestWeight, todayStr)
      : { achieved: highestWeight >= t.weight, deadlineReached: Boolean(t.deadline && todayStr >= t.deadline && highestWeight < t.weight) };

    if (evalRes.achieved) {
      targetWeightInput.disabled = false;
      targetDateInput.disabled = false;
      saveTargetBtn.disabled = false;
      saveTargetBtn.textContent = "Target Reached! Set New";
      saveTargetBtn.classList.remove("locked", "deadline-unlocked");
    } else if (evalRes.deadlineReached) {
      targetWeightInput.disabled = false;
      targetDateInput.disabled = false;
      saveTargetBtn.disabled = false;
      saveTargetBtn.textContent = "Deadline Reached! Update Target";
      saveTargetBtn.classList.remove("locked");
      saveTargetBtn.classList.add("deadline-unlocked");
    } else {
      targetWeightInput.disabled = true;
      targetDateInput.disabled = true;
      saveTargetBtn.disabled = true;
      saveTargetBtn.textContent = "Target Locked";
      saveTargetBtn.classList.add("locked");
      saveTargetBtn.classList.remove("deadline-unlocked");
    }
  } else {
    targetWeightInput.value = "";
    targetDateInput.value = "";
    targetWeightInput.disabled = false;
    targetDateInput.disabled = false;
    saveTargetBtn.disabled = false;
    saveTargetBtn.textContent = "Lock Target";
    saveTargetBtn.classList.remove("locked", "deadline-unlocked");
  }
}

function processHistoricalData() {
  const rawData = loadHistoricalLog();
  const dates = Object.keys(rawData).sort();

  const processed = [];

  const cleanTarget = (exerciseName || "").trim().toLowerCase();

  dates.forEach(date => {
    const dayData = rawData[date];
    if (!dayData || typeof dayData !== "object") return;
    const matchKey = Object.keys(dayData).find(k => k.trim().toLowerCase() === cleanTarget);
    if (matchKey && dayData[matchKey] && typeof dayData[matchKey] === "object") {
      const sets = dayData[matchKey];
      let maxWeight = 0;

      Object.keys(sets).forEach(setKey => {
        const entry = sets[setKey];
        if (!entry || typeof entry !== "object") return;
        const weight = parseFloat(entry.weight || "0");
        if (Number.isFinite(weight) && weight > maxWeight) {
          maxWeight = weight;
        }
      });

      if (maxWeight > 0) {
        processed.push({ date, maxWeight });
      }
    }
  });

  return processed;
}

function resetChartHoverState() {
  const hadHover = hoveredDotIndex !== null;
  hoveredDotIndex = null;
  if (progressChartCanvas) {
    progressChartCanvas.style.cursor = "default";
  }
  const hintEl = document.getElementById("inspectHint");
  const dataEl = document.getElementById("inspectData");
  if (hintEl && dataEl) {
    hintEl.style.display = "inline-flex";
    dataEl.style.display = "none";
  }
  const ttEl = document.getElementById("chartjs-tooltip");
  if (ttEl) ttEl.classList.remove("visible");
  if (hadHover && chartInstance) {
    chartInstance.update("none");
  }
}

function showChartEmptyState(message) {
  const chartContainer = progressChartCanvas ? progressChartCanvas.closest(".chart-container") : null;
  if (chartContainer) chartContainer.style.display = "none";
  if (progressChartCanvas) progressChartCanvas.style.display = "none";
  if (targetPanel) targetPanel.style.display = "flex";
  if (emptyState) {
    emptyState.textContent = message;
    emptyState.style.display = "block";
  }
  currentFilteredData = [];
  currentLabels = [];
  currentFullDates = [];
  currentDataPoints = [];
  currentActiveIndices = [];
  if (chartInstance) {
    chartInstance.destroy();
    chartInstance = null;
  }
  renderTargetBlock();
}

function formatIsoDisplayDate(dateStr, includeYear = false) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || "").trim());
  if (m) {
    const dt = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
    return dt.toLocaleDateString("en-US", includeYear
      ? { month: "short", day: "numeric", year: "numeric" }
      : { month: "short", day: "numeric" });
  }
  const parsed = new Date(dateStr);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleDateString("en-US", includeYear
      ? { month: "short", day: "numeric", year: "numeric" }
      : { month: "short", day: "numeric" });
  }
  return String(dateStr || "");
}

function renderChart(viewMode = "thisYear") {
  currentViewMode = viewMode;
  hoveredDotIndex = null;
  const existingTooltip = document.getElementById("chartjs-tooltip");
  if (existingTooltip) existingTooltip.classList.remove("visible");

  if (!historicalData.length) {
    showChartEmptyState(`No historical data available for ${exerciseName} yet. Complete and save a workout to see your progress!`);
    return;
  }

  let filteredData = historicalData;

  if (viewMode === "thisYear") {
    const currentYear = new Date().getFullYear();
    filteredData = historicalData.filter(item => {
      if (!item || !item.date) return false;
      const yr = /^\d{4}/.test(item.date)
        ? parseInt(item.date.slice(0, 4), 10)
        : new Date(item.date).getFullYear();
      return yr === currentYear;
    });
  }

  if (!filteredData.length) {
    showChartEmptyState(viewMode === "thisYear"
      ? `No workout sessions recorded for ${exerciseName} this year (${new Date().getFullYear()}). Switch to 'Lifetime' or log a workout!`
      : `No historical data available for ${exerciseName} yet. Complete and save a workout to see your progress!`);
    return;
  }

  const chartContainer = progressChartCanvas ? progressChartCanvas.closest(".chart-container") : null;
  if (chartContainer) chartContainer.style.display = "flex";
  if (progressChartCanvas) progressChartCanvas.style.display = "block";
  if (targetPanel) targetPanel.style.display = "flex";
  if (emptyState) emptyState.style.display = "none";

  currentFilteredData = filteredData;
  renderTargetBlock();

  let labels = [];
  let fullDates = [];
  let dataPoints = [];

  if (viewMode === "thisYear") {
    const currentYear = new Date().getFullYear();
    const startOfYear = new Date(currentYear, 0, 1, 12, 0, 0);
    const endOfYear = new Date(currentYear, 11, 31, 12, 0, 0);

    const dataMap = {};
    filteredData.forEach(item => {
      dataMap[item.date] = item.maxWeight;
    });

    for (let d = new Date(startOfYear); d <= endOfYear; d.setDate(d.getDate() + 1)) {
      const dateStr = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const dayNum = String(d.getDate()).padStart(2, "0");
      const isoD = `${y}-${m}-${dayNum}`;

      labels.push(dateStr);
      fullDates.push(`${dateStr}, ${y}`);
      dataPoints.push(dataMap[isoD] !== undefined ? dataMap[isoD] : null);
    }
  } else {
    labels = filteredData.map(item => formatIsoDisplayDate(item.date, false));
    fullDates = filteredData.map(item => formatIsoDisplayDate(item.date, true));
    dataPoints = filteredData.map(item => item.maxWeight);
  }

  currentLabels = labels;
  currentFullDates = fullDates;
  currentDataPoints = dataPoints;
  currentActiveIndices = [];
  for (let i = 0; i < dataPoints.length; i++) {
    if (dataPoints[i] !== null && dataPoints[i] !== undefined) {
      currentActiveIndices.push(i);
    }
  }

  // Reset live inspect badge to idle hint
  const hintEl = document.getElementById("inspectHint");
  const dataEl = document.getElementById("inspectData");
  if (hintEl && dataEl) {
    hintEl.style.display = "inline-flex";
    dataEl.style.display = "none";
  }

  if (chartInstance) {
    chartInstance.destroy();
    chartInstance = null;
  }

  let latestThirdSetWeight = null;
  const rawData = loadHistoricalLog();
  const cleanTarget = (exerciseName || "").trim().toLowerCase();
  const sortedDates = Object.keys(rawData).sort().reverse();
  for (let d of sortedDates) {
    const dayObj = rawData[d];
    if (!dayObj || typeof dayObj !== "object") continue;
    const matchKey = Object.keys(dayObj).find(k => k.trim().toLowerCase() === cleanTarget);
    if (matchKey && dayObj[matchKey]) {
      const sets = dayObj[matchKey];
      if (sets && sets["3"] && sets["3"].weight) {
        const w3 = parseFloat(sets["3"].weight);
        if (Number.isFinite(w3) && w3 > 0) {
          latestThirdSetWeight = w3;
          break;
        }
      }
    }
  }

  const targets = loadTargets();
  const t = getExerciseTarget(targets, exerciseName, currentViewMode);
  const currentTargetWeight = (t && Number.isFinite(t.weight) && t.weight > 0) ? t.weight : null;

  // Include logged data weights alongside target/reference lines so a lower target never clips dots
  const validWeights = dataPoints.filter(v => typeof v === "number" && Number.isFinite(v) && v > 0);
  const boundCandidates = [...validWeights];
  if (currentTargetWeight !== null) boundCandidates.push(currentTargetWeight);
  if (latestThirdSetWeight !== null) boundCandidates.push(latestThirdSetWeight);
  const highestRef = boundCandidates.length ? Math.max(...boundCandidates) : 0;
  const lowestRef = boundCandidates.length ? Math.min(...boundCandidates) : 0;
  const yAxisMax = highestRef > 0 ? Math.ceil(Math.max(highestRef * 1.12, highestRef + 2)) : undefined;
  const yAxisMin = lowestRef > 0 ? Math.max(0, Math.floor(Math.min(lowestRef * 0.88, lowestRef - 2))) : 0;

  const isLightTheme = document.documentElement.getAttribute("data-theme") === "light";

  /**
   * Draws reference lines and hovered-dot concentric indicator on a progress chart canvas.
   */
  function drawChartOverlays(ctx, { xLeft, xRight, yTop, yBottom, getYForValue, activePt, currentTargetWeight: targetW, latestThirdSetWeight: thirdW, isLight }) {
    let targetYPx = null;

    if (targetW !== null && targetW > 0) {
      const yPixel = getYForValue(targetW);
      if (yPixel >= yTop && yPixel <= yBottom) {
        targetYPx = yPixel;
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([5, 5]);
        ctx.moveTo(xLeft, yPixel);
        ctx.lineTo(xRight, yPixel);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(77, 163, 255, 0.7)";
        ctx.stroke();

        ctx.font = "bold 12px 'Inter', sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.fillStyle = isLight ? "rgba(37, 99, 235, 0.95)" : "rgba(77, 163, 255, 0.92)";
        const labelY = (yPixel - 8 < yTop + 12) ? yPixel + 15 : yPixel - 8;
        ctx.fillText("🎯 Target: " + targetW + "kg", xLeft + 12, labelY);
        ctx.restore();
      }
    }

    if (thirdW !== null && thirdW > 0) {
      const yPixel = getYForValue(thirdW);
      if (yPixel >= yTop && yPixel <= yBottom) {
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([3, 3]);
        ctx.moveTo(xLeft, yPixel);
        ctx.lineTo(xRight, yPixel);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(245, 201, 95, 0.7)";
        ctx.stroke();

        ctx.font = "bold 12px 'Inter', sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.fillStyle = isLight ? "rgba(180, 83, 9, 0.95)" : "rgba(245, 201, 95, 0.92)";
        const collides = targetYPx !== null && Math.abs(targetYPx - yPixel) < 18;
        const labelText = "🏋️ Latest 3rd Set: " + thirdW + "kg";
        const labelX = collides ? Math.max(xLeft + 12, xRight - ctx.measureText(labelText).width - 12) : xLeft + 12;
        const labelY = (yPixel - 8 < yTop + 12) ? yPixel + 15 : yPixel - 8;
        ctx.fillText(labelText, labelX, labelY);
        ctx.restore();
      }
    }

    if (activePt && !activePt.skip && Number.isFinite(activePt.x) && Number.isFinite(activePt.y)) {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.2)" : "rgba(255, 255, 255, 0.25)";
      ctx.lineWidth = 1;
      ctx.moveTo(activePt.x, yTop);
      ctx.lineTo(activePt.x, yBottom);
      ctx.stroke();

      ctx.setLineDash([]);
      const bgFill = isLight ? "#f0f3f8" : "#0b0f16";
      const outerRingColor = isLight ? "#059669" : "#ffffff";
      const innerDotColor = isLight ? "#059669" : "#36e28a";

      ctx.fillStyle = bgFill;
      ctx.beginPath();
      ctx.arc(activePt.x, activePt.y, 10, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = outerRingColor;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(activePt.x, activePt.y, 10, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = innerDotColor;
      ctx.beginPath();
      ctx.arc(activePt.x, activePt.y, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /**
   * Native Canvas 2D fallback renderer so exercise graphs still render even if Chart.js is unavailable.
   */
  function renderNativeFallbackChart() {
    if (!progressChartCanvas) return null;
    let latestMetaData = [];
    let resizeTimer = null;

    const adapter = {
      width: 640,
      height: 360,
      getDatasetMeta: () => ({ data: latestMetaData }),
      update: () => draw(),
      destroy: () => {
        window.removeEventListener("resize", onResize);
        clearTimeout(resizeTimer);
      }
    };

    const draw = () => {
      const ctx = progressChartCanvas.getContext("2d");
      if (!ctx) return;
      const wrap = progressChartCanvas.parentElement;
      progressChartCanvas.style.width = "100%";
      progressChartCanvas.style.height = "100%";
      const W = Math.max(260, Math.round((wrap ? wrap.clientWidth : 0) || progressChartCanvas.clientWidth || 640));
      const H = Math.max(240, Math.round((wrap ? wrap.clientHeight : 0) || progressChartCanvas.clientHeight || 360));
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      progressChartCanvas.width = Math.round(W * dpr);
      progressChartCanvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      adapter.width = W;
      adapter.height = H;

      const isLight = document.documentElement.getAttribute("data-theme") === "light";
      const pad = { t: 18, r: 18, b: 34, l: 46 };
      const plotW = Math.max(40, W - pad.l - pad.r);
      const plotH = Math.max(40, H - pad.t - pad.b);

      const yMin = Number.isFinite(yAxisMin) ? yAxisMin : 0;
      const yMax = (Number.isFinite(yAxisMax) && yAxisMax > yMin) ? yAxisMax : yMin + 10;
      const getYForValue = (val) => pad.t + plotH - ((val - yMin) / (yMax - yMin)) * plotH;

      ctx.clearRect(0, 0, W, H);

      // Horizontal gridlines & Y ticks
      const tickCount = 5;
      ctx.font = "11px 'Inter', sans-serif";
      const tickColor = isLight ? "#64748b" : "#97a3b6";
      const gridColor = isLight ? "rgba(15, 23, 42, 0.06)" : "rgba(255, 255, 255, 0.04)";
      const borderColor = isLight ? "rgba(15, 23, 42, 0.1)" : "rgba(255, 255, 255, 0.08)";

      for (let i = 0; i <= tickCount; i++) {
        const frac = i / tickCount;
        const val = yMin + (yMax - yMin) * (1 - frac);
        const y = pad.t + plotH * frac;
        ctx.strokeStyle = i === tickCount ? borderColor : gridColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad.l, y);
        ctx.lineTo(pad.l + plotW, y);
        ctx.stroke();

        const label = Number.isInteger(Math.round(val * 10) / 10) ? String(Math.round(val)) : val.toFixed(1);
        ctx.fillStyle = tickColor;
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(label, pad.l - 8, y);
      }

      // Compute point positions aligned with labels (preserving spanGaps across nulls)
      const count = labels.length;
      const points = [];
      const activePts = [];
      for (let i = 0; i < count; i++) {
        const x = count <= 1 ? pad.l + plotW / 2 : pad.l + (i / (count - 1)) * plotW;
        const v = dataPoints[i];
        if (typeof v === "number" && Number.isFinite(v)) {
          const pt = { x, y: getYForValue(v), skip: false };
          points.push(pt);
          activePts.push(pt);
        } else {
          points.push({ x, y: NaN, skip: true });
        }
      }
      latestMetaData = points;

      // X-axis labels (up to 10 evenly spaced)
      if (count > 0) {
        const maxXLabels = Math.min(10, count);
        const step = count <= maxXLabels ? 1 : Math.ceil((count - 1) / (maxXLabels - 1));
        ctx.fillStyle = tickColor;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        let lastLabelRight = -Infinity;
        for (let i = 0; i < count; i += step) {
          const x = count <= 1 ? pad.l + plotW / 2 : pad.l + (i / (count - 1)) * plotW;
          const lbl = String(labels[i] || "");
          const w = ctx.measureText(lbl).width;
          if (x - w / 2 > lastLabelRight + 8) {
            ctx.fillText(lbl, x, pad.t + plotH + 10);
            lastLabelRight = x + w / 2;
          }
        }
      }

      // Area fill + curve across valid points
      if (activePts.length > 1) {
        const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + plotH);
        grad.addColorStop(0, "rgba(54, 226, 138, 0.35)");
        grad.addColorStop(1, "rgba(54, 226, 138, 0.0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(activePts[0].x, pad.t + plotH);
        activePts.forEach(p => ctx.lineTo(p.x, p.y));
        ctx.lineTo(activePts[activePts.length - 1].x, pad.t + plotH);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = "#36e28a";
        ctx.lineWidth = 3;
        ctx.lineJoin = "round";
        ctx.beginPath();
        activePts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
      }

      // Data points
      const ptRadius = activePts.length === 1 ? 8 : 5.5;
      const ptFill = isLight ? "#ffffff" : "#0b0f16";
      const ptStroke = isLight ? "#059669" : "#36e28a";
      activePts.forEach(p => {
        ctx.fillStyle = ptFill;
        ctx.beginPath();
        ctx.arc(p.x, p.y, ptRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = ptStroke;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      });

      const activePt = hoveredDotIndex !== null ? points[hoveredDotIndex] : null;
      drawChartOverlays(ctx, {
        xLeft: pad.l,
        xRight: pad.l + plotW,
        yTop: pad.t,
        yBottom: pad.t + plotH,
        getYForValue,
        activePt,
        currentTargetWeight,
        latestThirdSetWeight,
        isLight
      });
    };

    const onResize = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (chartInstance === adapter) draw();
      }, 100);
    };

    window.addEventListener("resize", onResize, { passive: true });
    draw();
    return adapter;
  }

  const customStickersPlugin = {
    id: 'customStickers',
    afterDatasetsDraw: (chart) => {
      const ctx = chart.ctx;
      const xAxis = chart.scales.x;
      const yAxis = chart.scales.y;
      const isLight = document.documentElement.getAttribute("data-theme") === "light";
      const meta = chart.getDatasetMeta(0);
      const activePt = (hoveredDotIndex !== null && meta && meta.data) ? meta.data[hoveredDotIndex] : null;

      drawChartOverlays(ctx, {
        xLeft: xAxis.left,
        xRight: xAxis.right,
        yTop: yAxis.top,
        yBottom: yAxis.bottom,
        getYForValue: (v) => yAxis.getPixelForValue(v),
        activePt,
        currentTargetWeight,
        latestThirdSetWeight,
        isLight
      });
    }
  };

  if (typeof Chart === "undefined") {
    chartInstance = renderNativeFallbackChart();
    return;
  }

  const ctx = progressChartCanvas.getContext("2d");

  chartInstance = new Chart(ctx, {
    type: "line",
    data: {
      labels: labels,
      datasets: [{
        label: "Max Weight (kg)",
        data: dataPoints,
        borderColor: "#36e28a",
        backgroundColor: (context) => {
          const { chart } = context;
          const { ctx: c, chartArea } = chart;
          if (!chartArea) return "rgba(54, 226, 138, 0.2)";
          const g = c.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
          g.addColorStop(0, "rgba(54, 226, 138, 0.38)");
          g.addColorStop(1, "rgba(54, 226, 138, 0.0)");
          return g;
        },
        borderWidth: 3,
        pointBackgroundColor: isLightTheme ? "#ffffff" : "#0b0f16",
        pointBorderColor: isLightTheme ? "#059669" : "#36e28a",
        pointBorderWidth: 2.5,
        pointRadius: validWeights.length === 1 ? 8 : 6,
        fill: true,
        spanGaps: true,
        tension: 0.3
      }]
    },
    plugins: [customStickersPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 300 },
      events: [], // Handled via zoom-safe direct screen-space listeners
      plugins: {
        legend: { display: false },
        tooltip: {
          enabled: false
        }
      },
      scales: {
        x: {
          border: {
            color: isLightTheme ? "rgba(15, 23, 42, 0.08)" : "rgba(255,255,255,0.06)"
          },
          grid: {
            color: isLightTheme ? "rgba(15, 23, 42, 0.05)" : "rgba(255,255,255,0.03)"
          },
          ticks: {
            color: isLightTheme ? "#64748b" : "#97a3b6",
            maxTicksLimit: 12
          }
        },
        y: {
          border: {
            color: isLightTheme ? "rgba(15, 23, 42, 0.08)" : "rgba(255,255,255,0.06)"
          },
          grid: {
            color: isLightTheme ? "rgba(15, 23, 42, 0.05)" : "rgba(255,255,255,0.03)"
          },
          ticks: { color: isLightTheme ? "#64748b" : "#97a3b6" },
          beginAtZero: false,
          min: yAxisMin,
          max: yAxisMax
        }
      }
    }
  });
}

function inspectChartAtClientPos(clientX, clientY, radiusPx = 30) {
  if (!progressChartCanvas || !chartInstance) {
    resetChartHoverState();
    return;
  }

  const rect = progressChartCanvas.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    resetChartHoverState();
    return;
  }

  const meta = chartInstance.getDatasetMeta(0);
  if (!meta || !meta.data || !meta.data.length) {
    resetChartHoverState();
    return;
  }

  const logicalW = chartInstance.width || progressChartCanvas.clientWidth || rect.width;
  const logicalH = chartInstance.height || progressChartCanvas.clientHeight || rect.height;

  let nearest = null;
  let minDist = radiusPx;
  let anchorX = 0;
  let anchorY = 0;

  for (let k = 0; k < currentActiveIndices.length; k++) {
    const i = currentActiveIndices[k];
    const pt = meta.data[i];
    if (!pt || pt.skip || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;

    // Project dot's logical coordinate into viewport CSS pixels (immune to CSS zoom)
    const screenPtX = rect.left + (pt.x / logicalW) * rect.width;
    const screenPtY = rect.top + (pt.y / logicalH) * rect.height;
    const dist = Math.hypot(screenPtX - clientX, screenPtY - clientY);

    if (dist <= minDist) {
      minDist = dist;
      nearest = i;
      anchorX = screenPtX;
      anchorY = screenPtY;
    }
  }

  if (nearest === null) {
    resetChartHoverState();
    return;
  }

  const ttEl = getOrCreateChartTooltip();
  if (hoveredDotIndex === nearest && ttEl.classList.contains("visible")) {
    return;
  }

  progressChartCanvas.style.cursor = "pointer";
  if (hoveredDotIndex !== nearest) {
    hoveredDotIndex = nearest;
    chartInstance.update("none");
  }

  const dateVal = currentFullDates[nearest] || currentLabels[nearest] || "";
  const weightVal = currentDataPoints[nearest];

  const hintEl = document.getElementById("inspectHint");
  const dataEl = document.getElementById("inspectData");
  const dateEl = document.getElementById("inspectDate");
  const weightEl = document.getElementById("inspectWeight");

  if (hintEl) hintEl.style.display = "none";
  if (dataEl) dataEl.style.display = "inline-flex";
  if (dateEl) dateEl.textContent = "📅 " + dateVal;
  if (weightEl) weightEl.textContent = "🏋️ " + weightVal + " kg";

  ttEl.innerHTML = `<div class="tt-grid">
    <div class="tt-label">Date</div><div class="tt-value">${safeEscape(dateVal)}</div>
    <div class="tt-label">Weight</div><div class="tt-value accent">${safeEscape(weightVal)} kg</div>
  </div>`;

  if (typeof window.positionFloatingTooltip === "function") {
    window.positionFloatingTooltip(ttEl, anchorX, anchorY, 15);
  } else {
    const ttW = ttEl.offsetWidth || 140;
    const ttH = ttEl.offsetHeight || 56;
    let left = anchorX - ttW / 2;
    let top = anchorY - ttH - 15;
    if (left < 8) left = 8;
    if (left + ttW > window.innerWidth - 8) left = window.innerWidth - ttW - 8;
    if (top < 8) top = anchorY + 18;
    ttEl.style.left = left + "px";
    ttEl.style.top = top + "px";
    ttEl.classList.add("visible");
  }
}

function attachChartInteraction() {
  if (!progressChartCanvas) return;

  let touchHideTimer = null;

  progressChartCanvas.addEventListener("mousemove", (e) => {
    inspectChartAtClientPos(e.clientX, e.clientY, 30);
  });

  progressChartCanvas.addEventListener("click", (e) => {
    inspectChartAtClientPos(e.clientX, e.clientY, 34);
  });

  progressChartCanvas.addEventListener("mouseleave", () => {
    resetChartHoverState();
  });

  progressChartCanvas.addEventListener("touchstart", (e) => {
    if (touchHideTimer) clearTimeout(touchHideTimer);
    if (e.touches && e.touches.length > 0) {
      inspectChartAtClientPos(e.touches[0].clientX, e.touches[0].clientY, 40);
    }
  }, { passive: true });

  progressChartCanvas.addEventListener("touchmove", (e) => {
    if (touchHideTimer) clearTimeout(touchHideTimer);
    if (e.touches && e.touches.length > 0) {
      inspectChartAtClientPos(e.touches[0].clientX, e.touches[0].clientY, 40);
    }
  }, { passive: true });

  progressChartCanvas.addEventListener("touchend", () => {
    touchHideTimer = setTimeout(resetChartHoverState, 2500);
  });

  window.addEventListener("scroll", resetChartHoverState, { passive: true });
  window.addEventListener("resize", resetChartHoverState, { passive: true });
}

function initAnalysisPage() {
  initExerciseSelect();
  historicalData = processHistoricalData();
  const initialView = params.get("view") === "lifetime" ? "lifetime" : "thisYear";
  if (initialView === "lifetime") {
    if (btnLifetime) btnLifetime.classList.add("active");
    if (btnThisYear) btnThisYear.classList.remove("active");
  }
  renderChart(initialView);
  attachChartInteraction();

  if (btnThisYear) {
    btnThisYear.addEventListener("click", () => {
      btnThisYear.classList.add("active");
      if (btnLifetime) btnLifetime.classList.remove("active");
      renderChart("thisYear");
    });
  }

  if (btnLifetime) {
    btnLifetime.addEventListener("click", () => {
      btnLifetime.classList.add("active");
      if (btnThisYear) btnThisYear.classList.remove("active");
      renderChart("lifetime");
    });
  }

  if (saveTargetBtn) {
    saveTargetBtn.addEventListener("click", () => {
      const w = parseFloat(targetWeightInput.value);
      const rawDate = targetDateInput.value;
      const d = parseDeadline(rawDate);
      const notifyErr = (msg) => {
        if (typeof window.showToast === "function") window.showToast(msg, "error");
        else alert(msg);
      };

      if (!Number.isFinite(w) || w <= 0 || w > 5000) {
        notifyErr("Please enter a valid target weight between 0.5 and 5000 kg.");
        return;
      }
      if (!d) {
        notifyErr("Please enter a valid future deadline date (e.g. '25 Dec 2026' or '25/12/2026').");
        return;
      }

      const todayStr = (typeof window.getLocalDateStr === "function")
        ? window.getLocalDateStr()
        : new Date().toISOString().split("T")[0];
      if (d <= todayStr) {
        notifyErr("Please choose a future deadline date (after today) to lock your target.");
        return;
      }

      const targets = loadTargets();
      const cleanTarget = (exerciseName || "").trim().toLowerCase();
      if (!cleanTarget || FORBIDDEN_KEYS.has(cleanTarget) || FORBIDDEN_KEYS.has(exerciseName)) return;
      const existingKey = Object.keys(targets).find(k => k.trim().toLowerCase() === cleanTarget) || exerciseName;
      if (!targets[existingKey] || typeof targets[existingKey] !== "object") {
        targets[existingKey] = {};
      }
      targets[existingKey][currentViewMode] = { weight: w, deadline: d };
      // Clear superseded legacy flat fields so unlocked legacy entries migrate cleanly
      delete targets[existingKey].targetWeight;
      delete targets[existingKey].weight;
      delete targets[existingKey].deadline;
      delete targets[existingKey].setDate;
      delete targets[existingKey].status;
      delete targets[existingKey].completedDate;

      saveTargets(targets);
      triggerSync();

      renderTargetBlock();
      renderChart(currentViewMode);
    });
  }

  // Re-render chart colors when theme toggles
  document.querySelectorAll(".theme-toggle-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      setTimeout(() => {
        if (historicalData.length) renderChart(currentViewMode);
      }, 0);
    });
  });

  // Calendar picker button
  const calendarBtn = document.getElementById("calendarPickerBtn");
  const hiddenPicker = document.getElementById("hiddenDatePicker");

  if (calendarBtn && hiddenPicker) {
    calendarBtn.addEventListener("click", () => {
      if (targetDateInput.disabled) return;
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      if (typeof window.getLocalDateStr === "function") {
        hiddenPicker.min = window.getLocalDateStr(tomorrow);
      }
      const currentParsed = parseDeadline(targetDateInput.value);
      if (currentParsed) hiddenPicker.value = currentParsed;
      if (typeof hiddenPicker.showPicker === "function") {
        try {
          hiddenPicker.showPicker();
          return;
        } catch {
          // Fallback to standard focus/click on restricted browsers
        }
      }
      hiddenPicker.focus();
      hiddenPicker.click();
    });

    hiddenPicker.addEventListener("change", () => {
      if (hiddenPicker.value) {
        targetDateInput.value = formatDeadline(hiddenPicker.value);
      }
    });
  }
}

window.addEventListener("storage", (e) => {
  if (e.key === HISTORICAL_KEY || e.key === TARGET_KEY) {
    historicalData = processHistoricalData();
    renderChart(currentViewMode);
  }
});

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initAnalysisPage);
} else {
  initAnalysisPage();
}
