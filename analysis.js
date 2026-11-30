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

    select.addEventListener("change", (e) => {
      switchExercise(e.target.value);
    });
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
      deadline: scoped.deadline || scoped.setDate || ""
    };
  }
  if (entry.weight || entry.targetWeight) {
    return {
      weight: parseFloat(entry.weight ?? entry.targetWeight),
      deadline: entry.deadline || entry.setDate || ""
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

function isValidCalendarYMD(y, m, d) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function formatDeadline(stored) {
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

function parseDeadline(text) {
  if (!text) return "";
  const t = text.trim();
  if (!t) return "";
  // Already YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    const [y, m, d] = t.split("-").map(Number);
    return isValidCalendarYMD(y, m, d) ? t : null;
  }
  // Already YYYY-MM
  if (/^\d{4}-\d{2}$/.test(t)) {
    const [y, m] = t.split("-").map(Number);
    return isValidCalendarYMD(y, m, 1) ? `${t}-01` : null;
  }
  // DD-MM-YYYY or DD/MM/YYYY
  const dmy = t.match(/^(\d{1,2})[\-\/](\d{1,2})[\-\/](\d{4})$/);
  if (dmy) {
    const day = parseInt(dmy[1], 10);
    const mon = parseInt(dmy[2], 10);
    const yr = parseInt(dmy[3], 10);
    return isValidCalendarYMD(yr, mon, day)
      ? `${yr}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`
      : null;
  }
  // "25 Dec 2026" or "25 Dec, 2026"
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

    if (highestWeight >= t.weight) {
      targetWeightInput.disabled = false;
      targetDateInput.disabled = false;
      saveTargetBtn.disabled = false;
      saveTargetBtn.textContent = "Target Reached! Set New";
      saveTargetBtn.classList.remove("locked");
    } else {
      targetWeightInput.disabled = true;
      targetDateInput.disabled = true;
      saveTargetBtn.disabled = true;
      saveTargetBtn.textContent = "Target Locked";
      saveTargetBtn.classList.add("locked");
    }
  } else {
    targetWeightInput.value = "";
    targetDateInput.value = "";
    targetWeightInput.disabled = false;
    targetDateInput.disabled = false;
    saveTargetBtn.disabled = false;
    saveTargetBtn.textContent = "Lock Target";
    saveTargetBtn.classList.remove("locked");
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

  const customStickersPlugin = {
    id: 'customStickers',
    afterDatasetsDraw: (chart) => {
      const ctx = chart.ctx;
      const xAxis = chart.scales.x;
      const yAxis = chart.scales.y;
      const isLight = document.documentElement.getAttribute("data-theme") === "light";

      let targetYPx = null;

      if (currentTargetWeight !== null && currentTargetWeight > 0) {
        const yPixel = yAxis.getPixelForValue(currentTargetWeight);
        if (yPixel >= yAxis.top && yPixel <= yAxis.bottom) {
          targetYPx = yPixel;
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([5, 5]);
          ctx.moveTo(xAxis.left, yPixel);
          ctx.lineTo(xAxis.right, yPixel);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = "rgba(77, 163, 255, 0.7)";
          ctx.stroke();

          ctx.font = "bold 12px 'Inter', sans-serif";
          ctx.fillStyle = isLight ? "rgba(37, 99, 235, 0.95)" : "rgba(77, 163, 255, 0.92)";
          const labelY = (yPixel - 8 < yAxis.top + 12) ? yPixel + 15 : yPixel - 8;
          ctx.fillText("🎯 Target: " + currentTargetWeight + "kg", xAxis.left + 12, labelY);
          ctx.restore();
        }
      }

      if (latestThirdSetWeight !== null && latestThirdSetWeight > 0) {
        const yPixel = yAxis.getPixelForValue(latestThirdSetWeight);
        if (yPixel >= yAxis.top && yPixel <= yAxis.bottom) {
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([3, 3]);
          ctx.moveTo(xAxis.left, yPixel);
          ctx.lineTo(xAxis.right, yPixel);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = "rgba(245, 201, 95, 0.7)";
          ctx.stroke();

          ctx.font = "bold 12px 'Inter', sans-serif";
          ctx.fillStyle = isLight ? "rgba(180, 83, 9, 0.95)" : "rgba(245, 201, 95, 0.92)";
          const collides = targetYPx !== null && Math.abs(targetYPx - yPixel) < 18;
          const labelText = "🏋️ Latest 3rd Set: " + latestThirdSetWeight + "kg";
          const labelX = collides ? Math.max(xAxis.left + 12, xAxis.right - ctx.measureText(labelText).width - 12) : xAxis.left + 12;
          const labelY = (yPixel - 8 < yAxis.top + 12) ? yPixel + 15 : yPixel - 8;
          ctx.fillText(labelText, labelX, labelY);
          ctx.restore();
        }
      }

      // Draw concentric target ring & subtle guide line on hovered dot
      if (hoveredDotIndex !== null) {
        const meta = chart.getDatasetMeta(0);
        const pt = meta && meta.data ? meta.data[hoveredDotIndex] : null;
        if (pt && !pt.skip && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
          ctx.save();

          // Subtle vertical guide line
          ctx.beginPath();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.2)" : "rgba(255, 255, 255, 0.25)";
          ctx.lineWidth = 1;
          ctx.moveTo(pt.x, yAxis.top);
          ctx.lineTo(pt.x, yAxis.bottom);
          ctx.stroke();

          // Outer concentric ring with crisp gap around inner dot
          ctx.setLineDash([]);
          const bgFill = isLight ? "#f0f3f8" : "#0b0f16";
          const outerRingColor = isLight ? "#059669" : "#ffffff";
          const innerDotColor = isLight ? "#059669" : "#36e28a";

          ctx.fillStyle = bgFill;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 10, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = outerRingColor;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 10, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = innerDotColor;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.restore();
        }
      }
    }
  };

  if (typeof Chart === "undefined") {
    showChartEmptyState("Chart library could not load offline. Please connect to the internet once or refresh to inspect graphs.");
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
  renderChart("thisYear");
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

      if (!Number.isFinite(w) || w <= 0 || w > 5000) {
        if (typeof window.showToast === "function") {
          window.showToast("Please enter a valid target weight between 0.5 and 5000 kg.", "error");
        } else {
          alert("Please enter a valid target weight between 0.5 and 5000 kg.");
        }
        return;
      }
      if (d === null) {
        if (typeof window.showToast === "function") {
          window.showToast("Invalid deadline date. Use e.g. '25 Dec 2026' or '25/12/2026'.", "error");
        } else {
          alert("Invalid deadline date. Use e.g. '25 Dec 2026' or '25/12/2026'.");
        }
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
