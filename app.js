"use strict";

const STORAGE_KEY = "ug_finance_state_v1";
const THEME_KEY = "ug_finance_theme_v1";

const DEFAULT_SETTINGS = {
  lapis1Name: "Jago Terkunci",
  lapis2Name: "Bibit RDPU",
  lapis1Pct: 40,
  initJago: 500000,
  initRdpu: 251367,
  initGopay: 5626,
  initCash: 16000,
  goalDarurat: 2500000,
  limitOps: 800000
};

const DEFAULT_TARGET_POCKETS = [
  { id: "tgt_wisuda", name: "Buffer Wisuda & Kerja", goal: 1000000, init: 0 }
];

const DEFAULT_INVEST_POCKETS = [
  { id: "inv_utama", name: "Investasi Utama", init: 0 }
];

const DEFAULT_EXPENSE_CATEGORIES = [
  { name: "Makan & Minum", isWants: false },
  { name: "Bensin", isWants: false },
  { name: "Pulsa / Internet", isWants: false },
  { name: "Perawatan Diri", isWants: false },
  { name: "Skripsi / Kuliah", isWants: false },
  { name: "Kas / Admin", isWants: false },
  { name: "Jajan / Nongkrong", isWants: true },
  { name: "Hiburan", isWants: true },
  { name: "Hadiah & Sosial", isWants: true },
  { name: "Beli Barang", isWants: true },
  { name: "Tak Terduga", isWants: false }
];

const DEFAULT_INCOME_CATEGORIES = [
  "Uang Sangu",
  "Wasit PBSI",
  "Part-time / Freelance",
  "Asprak / Beasiswa",
  "Penghasilan Lain"
];

const DEFAULT_PAYMENT_ACCOUNTS = [
  "GoPay",
  "Cash",
  "Bank Jago"
];

const ALLOC_SOURCES = [
  "Uang Sangu (20-30%)",
  "Freelance / Part-time (75-80%)",
  "Lainnya"
];

const MONTH_NAMES = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember"
];

let appState = {
  settings: { ...DEFAULT_SETTINGS },
  targetPockets: DEFAULT_TARGET_POCKETS.map((p) => ({ ...p })),
  investPockets: DEFAULT_INVEST_POCKETS.map((p) => ({ ...p })),
  expenseCategories: DEFAULT_EXPENSE_CATEGORIES.map((c) => ({ ...c })),
  incomeCategories: [...DEFAULT_INCOME_CATEGORIES],
  paymentAccounts: [...DEFAULT_PAYMENT_ACCOUNTS],
  transactions: [],
  updatedAt: null
};

let selectedYear = new Date().getFullYear();
let serverAvailable = false;
let toastTimer = null;
let confirmCallback = null;
let lastFocusedBeforeModal = null;
let editingPocket = null;

/* ============================================================================
   UTILITIES
============================================================================ */

function formatRp(num) {
  const n = Math.round(Number(num) || 0);
  const abs = Math.abs(n).toLocaleString("id-ID");
  return n < 0 ? "-Rp" + abs : "Rp" + abs;
}

function parseAmountInput(raw) {
  const digits = String(raw || "").replace(/[^\d]/g, "");
  return digits ? parseInt(digits, 10) : 0;
}

function formatInputDigits(num) {
  return num > 0 ? num.toLocaleString("id-ID") : "";
}

function getTodayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatDateID(iso) {
  if (!iso || typeof iso !== "string") return "";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function generateId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function daruratLapis1Label() {
  return `Dana Darurat Lapis 1 (${appState.settings.lapis1Name})`;
}

function daruratLapis2Label() {
  return `Dana Darurat Lapis 2 (${appState.settings.lapis2Name})`;
}

function isDaruratLapis1(lbl) {
  return lbl === daruratLapis1Label() || (typeof lbl === "string" && lbl.startsWith("Dana Darurat Lapis 1"));
}

function isDaruratLapis2(lbl) {
  return lbl === daruratLapis2Label() || (typeof lbl === "string" && lbl.startsWith("Dana Darurat Lapis 2"));
}

function isDaruratSource(acc) {
  return isDaruratLapis1(acc) || isDaruratLapis2(acc);
}

function targetLabel(name) {
  return `Target: ${name}`;
}

function investLabel(name) {
  return `Investasi: ${name}`;
}

function getSisihkanOptions() {
  const opts = [daruratLapis1Label(), daruratLapis2Label()];
  for (const p of appState.targetPockets) opts.push(targetLabel(p.name));
  for (const p of appState.investPockets) opts.push(investLabel(p.name));
  return opts;
}

function getPengeluaranAccounts() {
  const opts = [...appState.paymentAccounts];
  for (const p of appState.targetPockets) opts.push(targetLabel(p.name));
  opts.push(daruratLapis1Label());
  opts.push(daruratLapis2Label());
  return opts;
}

function getAvailableYears() {
  const yrs = new Set([new Date().getFullYear()]);
  for (const tx of appState.transactions) {
    if (tx.date && tx.date.length >= 4) {
      const y = parseInt(tx.date.slice(0, 4), 10);
      if (y >= 2000 && y <= 2100) yrs.add(y);
    }
  }
  return Array.from(yrs).sort((a, b) => b - a);
}

function normalizeState(parsed) {
  const s = parsed && parsed.settings ? parsed.settings : {};
  const targetPockets = Array.isArray(parsed && parsed.targetPockets)
    ? parsed.targetPockets.map((p) => ({
        id: p.id || generateId("tgt"),
        name: String(p.name || "Target").trim(),
        goal: Math.max(0, Math.round(Number(p.goal) || 0)),
        init: Math.max(0, Math.round(Number(p.init) || 0))
      }))
    : DEFAULT_TARGET_POCKETS.map((p) => ({ ...p }));

  const investPockets = Array.isArray(parsed && parsed.investPockets)
    ? parsed.investPockets.map((p) => ({
        id: p.id || generateId("inv"),
        name: String(p.name || "Investasi").trim(),
        init: Math.max(0, Math.round(Number(p.init) || 0))
      }))
    : DEFAULT_INVEST_POCKETS.map((p) => ({ ...p }));

  const expenseCategories = Array.isArray(parsed && parsed.expenseCategories) && parsed.expenseCategories.length > 0
    ? parsed.expenseCategories.map((c) => ({
        name: String(c.name || "").trim(),
        isWants: Boolean(c.isWants)
      })).filter((c) => c.name)
    : DEFAULT_EXPENSE_CATEGORIES.map((c) => ({ ...c }));

  const incomeCategories = Array.isArray(parsed && parsed.incomeCategories) && parsed.incomeCategories.length > 0
    ? parsed.incomeCategories.map((c) => String(c || "").trim()).filter(Boolean)
    : [...DEFAULT_INCOME_CATEGORIES];

  const paymentAccounts = Array.isArray(parsed && parsed.paymentAccounts) && parsed.paymentAccounts.length > 0
    ? parsed.paymentAccounts.map((a) => String(a || "").trim()).filter(Boolean)
    : [...DEFAULT_PAYMENT_ACCOUNTS];

  const rawPct = s.lapis1Pct !== undefined ? Number(s.lapis1Pct) : DEFAULT_SETTINGS.lapis1Pct;

  return {
    settings: {
      lapis1Name: String(s.lapis1Name || DEFAULT_SETTINGS.lapis1Name).trim() || DEFAULT_SETTINGS.lapis1Name,
      lapis2Name: String(s.lapis2Name || DEFAULT_SETTINGS.lapis2Name).trim() || DEFAULT_SETTINGS.lapis2Name,
      lapis1Pct: Math.min(100, Math.max(0, Math.round(isNaN(rawPct) ? 40 : rawPct))),
      initJago: s.initJago !== undefined ? Math.max(0, Math.round(Number(s.initJago) || 0)) : DEFAULT_SETTINGS.initJago,
      initRdpu: s.initRdpu !== undefined ? Math.max(0, Math.round(Number(s.initRdpu) || 0)) : DEFAULT_SETTINGS.initRdpu,
      initGopay: s.initGopay !== undefined ? Math.max(0, Math.round(Number(s.initGopay) || 0)) : DEFAULT_SETTINGS.initGopay,
      initCash: s.initCash !== undefined ? Math.max(0, Math.round(Number(s.initCash) || 0)) : DEFAULT_SETTINGS.initCash,
      goalDarurat: s.goalDarurat !== undefined ? Math.max(0, Math.round(Number(s.goalDarurat) || 0)) : DEFAULT_SETTINGS.goalDarurat,
      limitOps: s.limitOps !== undefined ? Math.max(0, Math.round(Number(s.limitOps) || 0)) : DEFAULT_SETTINGS.limitOps
    },
    targetPockets,
    investPockets,
    expenseCategories,
    incomeCategories,
    paymentAccounts,
    transactions: Array.isArray(parsed && parsed.transactions) ? parsed.transactions : [],
    updatedAt: (parsed && parsed.updatedAt) || null
  };
}

/* ============================================================================
   PERSISTENCE & OFFLINE-FIRST SYNC
============================================================================ */

function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return normalizeState(parsed);
  } catch (_) {
    showError("Gagal membaca penyimpanan lokal browser. Gunakan Backup JSON untuk keamanan.");
    return null;
  }
}

function saveLocalState() {
  appState.updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
  } catch (_) {
    showError("Penyimpanan browser penuh. Unduh Backup JSON di menu Rekap & Atur.");
  }
  syncToServer();
}

function updateSyncIndicator(synced, labelText) {
  const dotD = document.getElementById("sync-dot-desktop");
  const wrapD = document.getElementById("sync-status-desktop");
  const dotM = document.getElementById("sync-dot-mobile");
  if (dotD) {
    dotD.classList.toggle("is-synced", synced);
    dotD.setAttribute("aria-label", labelText);
  }
  if (wrapD) wrapD.setAttribute("title", labelText);
  if (dotM) {
    dotM.classList.toggle("is-synced", synced);
    dotM.setAttribute("aria-label", labelText);
    dotM.setAttribute("title", labelText);
  }
}

async function initSyncFromServer() {
  if (window.location.protocol === "file:") {
    updateSyncIndicator(false, "Mode File Offline");
    return;
  }

  try {
    const res = await fetch("./api/data", { cache: "no-store" });
    if (!res.ok) throw new Error("Server tidak merespons");
    const remote = await res.json();
    serverAvailable = true;

    const remoteValid = remote && typeof remote === "object" && Array.isArray(remote.transactions);
    const localTime = appState.updatedAt ? Date.parse(appState.updatedAt) : 0;
    const remoteTime = remoteValid && remote.updatedAt ? Date.parse(remote.updatedAt) : 0;

    if (remoteValid && remoteTime > localTime) {
      appState = normalizeState(remote);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    } else if (localTime > remoteTime) {
      await syncToServer();
    }

    updateSyncIndicator(true, "Terhubung ke Laptop (WiFi)");
  } catch (_) {
    serverAvailable = false;
    updateSyncIndicator(false, "Mode Offline (Tersimpan di HP)");
  }
}

async function syncToServer() {
  if (window.location.protocol === "file:") return;
  try {
    const res = await fetch("./api/data", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(appState)
    });
    if (res.ok) {
      serverAvailable = true;
      updateSyncIndicator(true, "Tersinkron ke Laptop");
    }
  } catch (_) {
    serverAvailable = false;
    updateSyncIndicator(false, "Mode Offline (Tersimpan di HP)");
  }
}

/* ============================================================================
   CALCULATIONS (100% DYNAMIC, ZERO HARDCODE)
============================================================================ */

function computeMetrics(year) {
  const s = appState.settings;
  const yearPrefix = `${year}-`;
  const wantsSet = new Set(appState.expenseCategories.filter((c) => c.isWants).map((c) => c.name));

  let totalIncome = 0;
  let totalAlloc = 0;
  let totalExpense = 0;

  let allocLapis1 = 0;
  let allocLapis2 = 0;
  let expFromLapis1 = 0;
  let expFromLapis2 = 0;
  let expFromTargetsTotal = 0;

  const targetBalances = new Map();
  for (const p of appState.targetPockets) {
    targetBalances.set(targetLabel(p.name), p.init || 0);
  }
  const investBalances = new Map();
  for (const p of appState.investPockets) {
    investBalances.set(investLabel(p.name), p.init || 0);
  }

  let unmappedTargetDelta = 0;
  let unmappedInvestDelta = 0;

  const monthly = Array.from({ length: 12 }, (_, idx) => ({
    month: idx,
    income: 0,
    alloc: 0,
    expense: 0,
    daruratBreach: 0,
    wants: 0
  }));

  for (const tx of appState.transactions) {
    const amt = Number(tx.amount) || 0;
    const mIdx = tx.date && tx.date.startsWith(yearPrefix) ? parseInt(tx.date.slice(5, 7), 10) - 1 : -1;

    if (tx.type === "pemasukan") {
      totalIncome += amt;
      if (mIdx >= 0 && mIdx < 12) monthly[mIdx].income += amt;
    } else if (tx.type === "sisihkan") {
      totalAlloc += amt;
      if (mIdx >= 0 && mIdx < 12) monthly[mIdx].alloc += amt;

      if (isDaruratLapis1(tx.category)) {
        allocLapis1 += amt;
      } else if (isDaruratLapis2(tx.category)) {
        allocLapis2 += amt;
      } else if (targetBalances.has(tx.category)) {
        targetBalances.set(tx.category, targetBalances.get(tx.category) + amt);
      } else if (investBalances.has(tx.category)) {
        investBalances.set(tx.category, investBalances.get(tx.category) + amt);
      } else if (tx.category && (tx.category.startsWith("Target:") || tx.category.startsWith("Tabungan Target"))) {
        unmappedTargetDelta += amt;
      } else if (tx.category && tx.category.startsWith("Investasi")) {
        unmappedInvestDelta += amt;
      }
    } else if (tx.type === "pengeluaran") {
      totalExpense += amt;
      if (mIdx >= 0 && mIdx < 12) {
        monthly[mIdx].expense += amt;
        if (wantsSet.has(tx.category) || tx.needWant === "Gaya Hidup (Wants)") {
          monthly[mIdx].wants += amt;
        }
      }

      if (isDaruratLapis1(tx.account)) {
        expFromLapis1 += amt;
        if (mIdx >= 0 && mIdx < 12) monthly[mIdx].daruratBreach += amt;
      } else if (isDaruratLapis2(tx.account)) {
        expFromLapis2 += amt;
        if (mIdx >= 0 && mIdx < 12) monthly[mIdx].daruratBreach += amt;
      } else if (targetBalances.has(tx.account)) {
        targetBalances.set(tx.account, targetBalances.get(tx.account) - amt);
        expFromTargetsTotal += amt;
      } else if (tx.account && (tx.account.startsWith("Target:") || tx.account === "Tabungan Target")) {
        unmappedTargetDelta -= amt;
        expFromTargetsTotal += amt;
      }
    }
  }

  const balLapis1 = s.initJago + allocLapis1 - expFromLapis1;
  const balLapis2 = s.initRdpu + allocLapis2 - expFromLapis2;
  const totalDarurat = balLapis1 + balLapis2;

  const opsExpense = totalExpense - expFromLapis1 - expFromLapis2 - expFromTargetsTotal;
  const balOps = (s.initGopay + s.initCash) + (totalIncome - totalAlloc) - opsExpense;

  const targetDetails = appState.targetPockets.map((p) => ({
    ...p,
    balance: targetBalances.get(targetLabel(p.name)) || 0
  }));
  const investDetails = appState.investPockets.map((p) => ({
    ...p,
    balance: investBalances.get(investLabel(p.name)) || 0
  }));

  const balTarget = targetDetails.reduce((acc, p) => acc + p.balance, 0) + unmappedTargetDelta;
  const balInvest = investDetails.reduce((acc, p) => acc + p.balance, 0) + unmappedInvestDelta;
  const totalActiveAssets = balLapis1 + balLapis2 + balOps + balTarget + balInvest;

  const lapis1Target = Math.round((s.goalDarurat * s.lapis1Pct) / 100);
  const lapis2Target = Math.max(0, s.goalDarurat - lapis1Target);

  return {
    balLapis1,
    balLapis2,
    lapis1Target,
    lapis2Target,
    totalDarurat,
    balOps,
    balTarget,
    balInvest,
    targetDetails,
    investDetails,
    totalActiveAssets,
    totalIncome,
    totalAlloc,
    totalExpense,
    totalDaruratBreach: expFromLapis1 + expFromLapis2,
    monthly
  };
}

/* ============================================================================
   FLOATING OVERLAY NOTIFICATIONS (SLIDE DOWN / SLIDE UP, ZERO LAYOUT SHIFT)
============================================================================ */

function setOverlayVisible(el, visible) {
  if (!el) return;
  el.classList.toggle("is-visible", visible);
  el.setAttribute("aria-hidden", String(!visible));
}

function showToast(msg) {
  const el = document.getElementById("toast-banner");
  const txt = document.getElementById("toast-banner-text");
  txt.textContent = msg;
  setOverlayVisible(el, true);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    setOverlayVisible(el, false);
  }, 3000);
}

function showError(msg) {
  const el = document.getElementById("error-banner");
  const txt = document.getElementById("error-banner-text");
  txt.textContent = msg;
  setOverlayVisible(el, true);
}

function hideError() {
  setOverlayVisible(document.getElementById("error-banner"), false);
}

function openConfirmModal(title, desc, onConfirm, triggerEl) {
  lastFocusedBeforeModal = triggerEl || document.activeElement;
  confirmCallback = onConfirm;
  document.getElementById("confirm-modal-title").textContent = title;
  document.getElementById("confirm-modal-desc").textContent = desc;
  const modal = document.getElementById("confirm-modal");
  modal.classList.remove("hidden");
  document.getElementById("confirm-cancel-btn").focus();
}

function closeConfirmModal() {
  const modal = document.getElementById("confirm-modal");
  modal.classList.add("hidden");
  confirmCallback = null;
  if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === "function") {
    lastFocusedBeforeModal.focus();
  }
}

/* ============================================================================
   RENDERING VIEWS
============================================================================ */

function renderAll() {
  populateYearAndMonthSelectors();
  const metrics = computeMetrics(selectedYear);
  renderRingkasan(metrics);
  renderHistory();
  renderMonthlyRecap(metrics);
  renderCustomManagers(metrics);
  populateSettingsForm();
  updateFormFieldsForType(getSelectedTxType(), true);
}

function populateYearAndMonthSelectors() {
  const years = getAvailableYears();
  if (!years.includes(selectedYear)) selectedYear = years[0];

  const yrSel = document.getElementById("rekap-year-select");
  if (yrSel) {
    yrSel.innerHTML = years.map((y) => `<option value="${y}">${y}</option>`).join("");
    yrSel.value = String(selectedYear);
  }

  const mSel = document.getElementById("filter-month");
  if (mSel) {
    const prev = mSel.value || "all";
    const opts = [`<option value="all">Semua Bulan (${selectedYear})</option>`];
    for (let i = 0; i < 12; i++) {
      const val = `${selectedYear}-${String(i + 1).padStart(2, "0")}`;
      opts.push(`<option value="${val}">${MONTH_NAMES[i]} ${selectedYear}</option>`);
    }
    mSel.innerHTML = opts.join("");
    if ([...mSel.options].some((o) => o.value === prev)) mSel.value = prev;
  }
}

function renderRingkasan(m) {
  const s = appState.settings;
  document.getElementById("heading-ringkasan").textContent = `Buku Kas ${selectedYear}`;
  document.getElementById("hero-total-aset").textContent = formatRp(m.totalActiveAssets);

  const lowOpsThreshold = Math.max(50000, Math.round(s.limitOps * 0.1));
  document.getElementById("hero-operasional").textContent = formatRp(m.balOps);
  document.getElementById("hero-operasional-hint").textContent =
    m.balOps <= lowOpsThreshold ? "Saldo tipis, tahan belanja non-wajib" : "Saldo operasional siap pakai";

  const pctDarurat = s.goalDarurat > 0 ? Math.min(100, (m.totalDarurat / s.goalDarurat) * 100) : 0;
  document.getElementById("hero-darurat").textContent = formatRp(m.totalDarurat);
  document.getElementById("hero-darurat-hint").textContent =
    `${pctDarurat.toFixed(1)}% dari target ${formatRp(s.goalDarurat)}`;

  const breachBox = document.getElementById("darurat-breach-alert");
  if (m.totalDaruratBreach > 0) {
    document.getElementById("darurat-breach-text").textContent =
      ` Terdapat ${formatRp(m.totalDaruratBreach)} pengeluaran yang diambil dari Dana Darurat. Pastikan semuanya benar-benar kondisi darurat nyata.`;
    breachBox.classList.remove("hidden");
  } else {
    breachBox.classList.add("hidden");
  }

  const targetSummarySub = m.targetDetails.length > 0
    ? m.targetDetails.map((p) => `${p.name}: ${formatRp(p.balance)}`).join(" | ")
    : "Belum ada target. Tambahkan di Rekap & Atur.";

  const investSummarySub = m.investDetails.length > 0
    ? m.investDetails.map((p) => `${p.name}: ${formatRp(p.balance)}`).join(" | ")
    : "Belum ada kantong investasi. Tambahkan di Rekap & Atur.";

  const pockets = [
    {
      title: "1. Operasional Harian",
      sub: `Limit bulanan sehat: ${formatRp(s.limitOps)}`,
      val: m.balOps
    },
    {
      title: `2a. ${daruratLapis1Label()}`,
      sub: `Porsi ${s.lapis1Pct}% (target ${formatRp(m.lapis1Target)})`,
      val: m.balLapis1
    },
    {
      title: `2b. ${daruratLapis2Label()}`,
      sub: `Porsi ${100 - s.lapis1Pct}% (target ${formatRp(m.lapis2Target)})`,
      val: m.balLapis2
    },
    {
      title: "3. Tabungan Target",
      sub: targetSummarySub,
      val: m.balTarget
    },
    {
      title: "4. Investasi",
      sub: investSummarySub,
      val: m.balInvest
    }
  ];

  document.getElementById("pockets-list").innerHTML = pockets
    .map(
      (p) => `
      <li class="ledger-row">
        <div class="ledger-row-main">
          <div class="ledger-row-title">${escapeHtml(p.title)}</div>
          <div class="ledger-row-sub">${escapeHtml(p.sub)}</div>
        </div>
        <div class="ledger-row-val tabular">${formatRp(p.val)}</div>
      </li>`
    )
    .join("");

  const daruratDone = m.totalDarurat >= s.goalDarurat;
  const daruratLeft = Math.max(0, s.goalDarurat - m.totalDarurat);

  let ladderHtml = `
    <div class="ladder-item">
      <div class="ladder-top">
        <span class="ladder-name">Tangga 1: Dana Darurat</span>
        <span class="ladder-pct tabular">${pctDarurat.toFixed(1)}%</span>
      </div>
      <div class="progress-track" role="progressbar" aria-valuenow="${Math.round(pctDarurat)}" aria-valuemin="0" aria-valuemax="100" aria-label="Progress Dana Darurat">
        <div class="progress-fill" style="width: ${pctDarurat}%"></div>
      </div>
      <div class="ladder-meta">
        <span>${formatRp(m.totalDarurat)} / ${formatRp(s.goalDarurat)}</span>
        <span>${daruratDone ? "Tercapai, lanjut Tangga 2" : "Kurang " + formatRp(daruratLeft)}</span>
      </div>
    </div>
  `;

  if (m.targetDetails.length === 0) {
    ladderHtml += `
      <div class="ladder-item">
        <div class="ladder-top">
          <span class="ladder-name">Tangga 2: Tabungan Target</span>
          <span class="ladder-pct">Belum Diatur</span>
        </div>
        <div class="ladder-meta">
          <span>Tambahkan target pribadimu di menu Rekap &amp; Atur.</span>
        </div>
      </div>
    `;
  } else {
    for (const tp of m.targetDetails) {
      const pct = tp.goal > 0 ? Math.min(100, (tp.balance / tp.goal) * 100) : 0;
      const goalTxt = tp.goal > 0 ? `${formatRp(tp.balance)} / ${formatRp(tp.goal)}` : `Terkumpul ${formatRp(tp.balance)}`;
      const statusTxt = !daruratDone
        ? "Fokus Tangga 1 dulu"
        : tp.goal > 0 && tp.balance >= tp.goal
          ? "Tercapai"
          : "Sedang berjalan";
      ladderHtml += `
        <div class="ladder-item">
          <div class="ladder-top">
            <span class="ladder-name">Target: ${escapeHtml(tp.name)}</span>
            <span class="ladder-pct tabular">${tp.goal > 0 ? pct.toFixed(1) + "%" : "Fleksibel"}</span>
          </div>
          ${tp.goal > 0 ? `
          <div class="progress-track" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100" aria-label="Progress ${escapeHtml(tp.name)}">
            <div class="progress-fill" style="width: ${pct}%"></div>
          </div>` : ""}
          <div class="ladder-meta">
            <span>${goalTxt}</span>
            <span>${statusTxt}</span>
          </div>
        </div>
      `;
    }
  }

  ladderHtml += `
    <div class="ladder-item">
      <div class="ladder-top">
        <span class="ladder-name">Tangga 3: Investasi (${m.investDetails.length} kantong)</span>
        <span class="ladder-pct">${daruratDone ? "Terbuka" : "Terkunci"}</span>
      </div>
      <div class="ladder-meta">
        <span>Total saldo: ${formatRp(m.balInvest)}</span>
        <span>${daruratDone ? "Siap DCA aset pertumbuhan" : "Buka setelah Dana Darurat penuh"}</span>
      </div>
    </div>
  `;
  document.getElementById("ladder-list").innerHTML = ladderHtml;

  const now = new Date();
  const curM = now.getFullYear() === selectedYear ? now.getMonth() : 0;
  const mp = m.monthly[curM];
  const savingRate = mp.income > 0 ? ((mp.alloc / mp.income) * 100).toFixed(1) + "%" : "0.0%";
  document.getElementById("heading-bulan-ini").textContent = `Ringkasan ${MONTH_NAMES[curM]} ${selectedYear}`;
  document.getElementById("month-pulse-grid").innerHTML = `
    <div class="pulse-item">
      <span class="pulse-label">Pemasukan</span>
      <strong class="pulse-value tabular">${formatRp(mp.income)}</strong>
    </div>
    <div class="pulse-item">
      <span class="pulse-label">Disisihkan (${savingRate})</span>
      <strong class="pulse-value tabular">${formatRp(mp.alloc)}</strong>
    </div>
    <div class="pulse-item">
      <span class="pulse-label">Pengeluaran</span>
      <strong class="pulse-value tabular">${formatRp(mp.expense)}</strong>
    </div>
    <div class="pulse-item">
      <span class="pulse-label">Limit Sehat / Bln</span>
      <strong class="pulse-value tabular">${formatRp(s.limitOps)}</strong>
    </div>
  `;

  const recentEl = document.getElementById("recent-transactions-container");
  const sorted = [...appState.transactions].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
  if (sorted.length === 0) {
    recentEl.innerHTML = `
      <div class="empty-state">
        <h3>Belum ada transaksi tercatat</h3>
        <p>Saldo awal sudah siap. Tambahkan transaksi pertamamu lewat menu Catat.</p>
        <button type="button" class="btn-primary" id="empty-goto-catat">Catat Transaksi Pertama</button>
      </div>
    `;
    const btn = document.getElementById("empty-goto-catat");
    if (btn) btn.addEventListener("click", () => switchView("catat"));
  } else {
    recentEl.innerHTML = `<ul class="tx-list">${sorted.slice(0, 5).map((tx) => renderTxItemHtml(tx, false)).join("")}</ul>`;
  }
}

function renderCustomManagers(m) {
  // 1. Target Pockets
  const tgtListEl = document.getElementById("target-pocket-list");
  if (m.targetDetails.length === 0) {
    tgtListEl.innerHTML = `<li class="custom-pocket-item"><span class="custom-pocket-meta">Belum ada tabungan target. Tambahkan lewat form di bawah.</span></li>`;
  } else {
    tgtListEl.innerHTML = m.targetDetails
      .map((p) => {
        const isEditing = editingPocket && editingPocket.kind === "target" && editingPocket.id === p.id;
        if (isEditing) {
          return `
            <li class="custom-pocket-item">
              <form class="custom-pocket-edit-form" data-save-pocket="target" data-pocket-id="${escapeHtml(p.id)}">
                <label class="field-label" for="edit-tgt-name-${escapeHtml(p.id)}">Nama Target</label>
                <input type="text" id="edit-tgt-name-${escapeHtml(p.id)}" name="name" value="${escapeHtml(p.name)}" maxlength="40" required>
                <label class="field-label" for="edit-tgt-goal-${escapeHtml(p.id)}">Target Nominal (Rp)</label>
                <input type="number" id="edit-tgt-goal-${escapeHtml(p.id)}" name="goal" value="${p.goal}" min="0" step="10000">
                <div class="tx-actions">
                  <button type="submit" class="btn-primary">Simpan</button>
                  <button type="button" class="btn-secondary" data-cancel-pocket-edit>Batal</button>
                </div>
              </form>
            </li>
          `;
        }
        return `
          <li class="custom-pocket-item">
            <div class="custom-pocket-info">
              <div class="custom-pocket-name">${escapeHtml(p.name)}</div>
              <div class="custom-pocket-meta tabular">Saldo: ${formatRp(p.balance)}${p.goal > 0 ? " | Target: " + formatRp(p.goal) : ""}</div>
            </div>
            <div class="tx-actions">
              <button type="button" class="tx-mini-btn" data-edit-pocket="target" data-pocket-id="${escapeHtml(p.id)}">Ubah</button>
              <button type="button" class="tx-mini-btn is-del" data-del-pocket="target" data-pocket-id="${escapeHtml(p.id)}">Hapus</button>
            </div>
          </li>
        `;
      })
      .join("");
  }

  // 2. Invest Pockets
  const invListEl = document.getElementById("invest-pocket-list");
  if (m.investDetails.length === 0) {
    invListEl.innerHTML = `<li class="custom-pocket-item"><span class="custom-pocket-meta">Belum ada kantong investasi. Tambahkan lewat form di bawah.</span></li>`;
  } else {
    invListEl.innerHTML = m.investDetails
      .map((p) => {
        const isEditing = editingPocket && editingPocket.kind === "invest" && editingPocket.id === p.id;
        if (isEditing) {
          return `
            <li class="custom-pocket-item">
              <form class="custom-pocket-edit-form" data-save-pocket="invest" data-pocket-id="${escapeHtml(p.id)}">
                <label class="field-label" for="edit-inv-name-${escapeHtml(p.id)}">Nama Kantong Investasi</label>
                <input type="text" id="edit-inv-name-${escapeHtml(p.id)}" name="name" value="${escapeHtml(p.name)}" maxlength="40" required>
                <label class="field-label" for="edit-inv-init-${escapeHtml(p.id)}">Saldo Awal (Rp)</label>
                <input type="number" id="edit-inv-init-${escapeHtml(p.id)}" name="init" value="${p.init || 0}" min="0" step="1000">
                <div class="tx-actions">
                  <button type="submit" class="btn-primary">Simpan</button>
                  <button type="button" class="btn-secondary" data-cancel-pocket-edit>Batal</button>
                </div>
              </form>
            </li>
          `;
        }
        return `
          <li class="custom-pocket-item">
            <div class="custom-pocket-info">
              <div class="custom-pocket-name">${escapeHtml(p.name)}</div>
              <div class="custom-pocket-meta tabular">Saldo: ${formatRp(p.balance)} (Awal: ${formatRp(p.init || 0)})</div>
            </div>
            <div class="tx-actions">
              <button type="button" class="tx-mini-btn" data-edit-pocket="invest" data-pocket-id="${escapeHtml(p.id)}">Ubah</button>
              <button type="button" class="tx-mini-btn is-del" data-del-pocket="invest" data-pocket-id="${escapeHtml(p.id)}">Hapus</button>
            </div>
          </li>
        `;
      })
      .join("");
  }

  // 3. Categories Tags (Expense + Income)
  const catTagsEl = document.getElementById("expense-cat-tags");
  const expHtml = appState.expenseCategories.map(
    (c) => `
      <span class="removable-tag">
        <span>${escapeHtml(c.name)}${c.isWants ? " (Wants)" : ""}</span>
        <button type="button" class="tag-remove-btn" data-del-cat-kind="expense" data-del-cat-name="${escapeHtml(c.name)}" aria-label="Hapus kategori ${escapeHtml(c.name)}">&times;</button>
      </span>
    `
  );
  const incHtml = appState.incomeCategories.map(
    (name) => `
      <span class="removable-tag is-income-tag">
        <span>+${escapeHtml(name)}</span>
        <button type="button" class="tag-remove-btn" data-del-cat-kind="income" data-del-cat-name="${escapeHtml(name)}" aria-label="Hapus kategori ${escapeHtml(name)}">&times;</button>
      </span>
    `
  );
  catTagsEl.innerHTML = [...expHtml, ...incHtml].join("");

  // 4. Payment Accounts Tags
  const accTagsEl = document.getElementById("account-tags");
  accTagsEl.innerHTML = appState.paymentAccounts
    .map(
      (name) => `
      <span class="removable-tag">
        <span>${escapeHtml(name)}</span>
        <button type="button" class="tag-remove-btn" data-del-acc-name="${escapeHtml(name)}" aria-label="Hapus akun ${escapeHtml(name)}">&times;</button>
      </span>
    `
    )
    .join("");
}

function renderTxItemHtml(tx, includeActions) {
  const isInc = tx.type === "pemasukan";
  const isExp = tx.type === "pengeluaran";
  const isBreach = isExp && isDaruratSource(tx.account);
  const sign = isInc ? "+" : isExp ? "-" : "";
  const amtClass = isInc ? "is-plus" : isExp ? "is-minus" : "";
  const typeLabel = isInc ? "Pemasukan" : isExp ? "Pengeluaran" : "Sisihkan";
  const tagClass = isBreach ? "tag-danger" : isInc ? "tag-income" : "";

  const metaParts = [
    formatDateID(tx.date),
    tx.category,
    tx.account
  ];
  if (isExp && tx.needWant) metaParts.push(tx.needWant);
  if (tx.note) metaParts.push(tx.note);

  const actionsHtml = includeActions
    ? `
      <div class="tx-actions">
        <button type="button" class="tx-mini-btn" data-edit-id="${escapeHtml(tx.id)}">Ubah</button>
        <button type="button" class="tx-mini-btn is-del" data-del-id="${escapeHtml(tx.id)}">Hapus</button>
      </div>`
    : "";

  return `
    <li class="tx-item ${isBreach ? "is-darurat-breach" : ""}">
      <div class="tx-info">
        <div class="tx-title-row">
          <span class="tx-title">${escapeHtml(tx.title)}</span>
          <span class="tag ${tagClass}">${isBreach ? "Dari Dana Darurat" : typeLabel}</span>
        </div>
        <div class="tx-meta">${escapeHtml(metaParts.join(" | "))}</div>
      </div>
      <div class="tx-right">
        <span class="tx-amount tabular ${amtClass}">${sign}${formatRp(tx.amount)}</span>
        ${actionsHtml}
      </div>
    </li>
  `;
}

function renderHistory() {
  const q = (document.getElementById("filter-q").value || "").trim().toLowerCase();
  const monthVal = document.getElementById("filter-month").value;
  const typeVal = document.getElementById("filter-type").value;

  const allSorted = [...appState.transactions].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
  const filtered = allSorted.filter((tx) => {
    if (typeVal !== "all" && tx.type !== typeVal) return false;
    if (monthVal !== "all" && (!tx.date || !tx.date.startsWith(monthVal))) return false;
    if (q) {
      const hay = `${tx.title} ${tx.category} ${tx.account} ${tx.note || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  document.getElementById("riwayat-count-label").textContent =
    `Menampilkan ${filtered.length} dari ${appState.transactions.length} transaksi.`;

  const container = document.getElementById("history-list-container");
  if (appState.transactions.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>Riwayat masih kosong</h3>
        <p>Semua pemasukan, pengeluaran, dan alokasi sisihkan yang kamu catat akan muncul di sini.</p>
        <button type="button" class="btn-primary" id="hist-empty-catat">Mulai Catat Transaksi</button>
      </div>
    `;
    const btn = document.getElementById("hist-empty-catat");
    if (btn) btn.addEventListener("click", () => switchView("catat"));
    return;
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>Tidak ada transaksi yang cocok</h3>
        <p>Coba ubah kata kunci pencarian atau pilih bulan lainnya.</p>
        <button type="button" class="btn-secondary" id="hist-reset-filter">Atur Ulang Filter</button>
      </div>
    `;
    const btn = document.getElementById("hist-reset-filter");
    if (btn) {
      btn.addEventListener("click", () => {
        document.getElementById("filter-q").value = "";
        document.getElementById("filter-month").value = "all";
        document.getElementById("filter-type").value = "all";
        renderHistory();
      });
    }
    return;
  }

  container.innerHTML = `<ul class="tx-list">${filtered.map((tx) => renderTxItemHtml(tx, true)).join("")}</ul>`;
}

function renderMonthlyRecap(m) {
  const s = appState.settings;
  document.getElementById("heading-rekap-bulan").textContent = `Rekap Bulanan ${selectedYear}`;
  const tbody = document.getElementById("monthly-recap-body");

  let sumInc = 0;
  let sumAlloc = 0;
  let sumExp = 0;
  let sumBreach = 0;
  let sumWants = 0;

  const rows = m.monthly.map((row) => {
    sumInc += row.income;
    sumAlloc += row.alloc;
    sumExp += row.expense;
    sumBreach += row.daruratBreach;
    sumWants += row.wants;

    const budget = row.income - row.alloc;
    const savPct = row.income > 0 ? ((row.alloc / row.income) * 100).toFixed(1) + "%" : "0.0%";
    const wantsPct = row.expense > 0 ? ((row.wants / row.expense) * 100).toFixed(1) + "%" : "0.0%";

    let status = "Belum ada";
    if (row.expense > 0) {
      if (row.daruratBreach > 0) status = "Darurat Terpakai";
      else if (row.income > 0 && row.expense > budget) status = "Over Budget";
      else if (row.expense > s.limitOps) status = "Di Atas Limit";
      else status = "Aman";
    }

    return `
      <tr>
        <td>${MONTH_NAMES[row.month]}</td>
        <td class="num">${formatRp(row.income)}</td>
        <td class="num">${formatRp(row.alloc)}</td>
        <td class="num">${formatRp(row.expense)}</td>
        <td class="num">${formatRp(row.daruratBreach)}</td>
        <td class="num">${savPct}</td>
        <td class="num">${wantsPct}</td>
        <td>${status}</td>
      </tr>
    `;
  });

  const totSavPct = sumInc > 0 ? ((sumAlloc / sumInc) * 100).toFixed(1) + "%" : "0.0%";
  const totWantsPct = sumExp > 0 ? ((sumWants / sumExp) * 100).toFixed(1) + "%" : "0.0%";

  rows.push(`
    <tr class="is-total">
      <td>TOTAL ${selectedYear}</td>
      <td class="num">${formatRp(sumInc)}</td>
      <td class="num">${formatRp(sumAlloc)}</td>
      <td class="num">${formatRp(sumExp)}</td>
      <td class="num">${formatRp(sumBreach)}</td>
      <td class="num">${totSavPct}</td>
      <td class="num">${totWantsPct}</td>
      <td>${sumBreach > 0 ? "Cek Darurat" : "Terkendali"}</td>
    </tr>
  `);

  tbody.innerHTML = rows.join("");
}

/* ============================================================================
   FORM HANDLING (CATAT, CUSTOM MANAGERS & SETTINGS)
============================================================================ */

function getSelectedTxType() {
  const checked = document.querySelector('input[name="txType"]:checked');
  return checked ? checked.value : "pengeluaran";
}

function updateFormFieldsForType(type, preserveSelection) {
  const catLabel = document.getElementById("tx-category-label");
  const accLabel = document.getElementById("tx-account-label");
  const catSelect = document.getElementById("tx-category");
  const accSelect = document.getElementById("tx-account");
  const needWantWrap = document.getElementById("tx-needwant-wrap");
  const pyfHint = document.getElementById("form-pyf-hint");

  const prevCat = preserveSelection ? catSelect.value : "";
  const prevAcc = preserveSelection ? accSelect.value : "";

  let catOpts = [];
  let accOpts = [];

  if (type === "pengeluaran") {
    catLabel.textContent = "Kategori Pengeluaran";
    accLabel.textContent = "Sumber Dana";
    needWantWrap.classList.remove("hidden");
    pyfHint.classList.add("hidden");
    catOpts = appState.expenseCategories.map((c) => c.name);
    accOpts = getPengeluaranAccounts();
  } else if (type === "pemasukan") {
    catLabel.textContent = "Kategori Pemasukan";
    accLabel.textContent = "Masuk ke Akun";
    needWantWrap.classList.add("hidden");
    pyfHint.classList.remove("hidden");
    catOpts = [...appState.incomeCategories];
    accOpts = [...appState.paymentAccounts];
  } else {
    catLabel.textContent = "Tujuan Kantong";
    accLabel.textContent = "Asal Uang";
    needWantWrap.classList.add("hidden");
    pyfHint.classList.add("hidden");
    catOpts = getSisihkanOptions();
    accOpts = [...ALLOC_SOURCES];
  }

  catSelect.innerHTML = catOpts
    .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
    .join("");
  accSelect.innerHTML = accOpts
    .map((a) => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`)
    .join("");

  if (prevCat && catOpts.includes(prevCat)) catSelect.value = prevCat;
  if (prevAcc && accOpts.includes(prevAcc)) accSelect.value = prevAcc;

  updateDaruratWarning();
}

function updateDaruratWarning() {
  const type = getSelectedTxType();
  const acc = document.getElementById("tx-account").value;
  const warnEl = document.getElementById("form-darurat-warning");
  if (type === "pengeluaran" && isDaruratSource(acc)) {
    warnEl.classList.remove("hidden");
  } else {
    warnEl.classList.add("hidden");
  }
}

function resetTxForm() {
  document.getElementById("tx-edit-id").value = "";
  document.getElementById("tx-amount").value = "";
  document.getElementById("tx-title").value = "";
  document.getElementById("tx-note").value = "";
  document.getElementById("tx-date").value = getTodayISO();
  document.getElementById("tx-submit-btn").textContent = "Simpan Transaksi";
  document.getElementById("catat-mode-sub").textContent = "Isi cepat kurang dari 10 detik. Saldo langsung terhitung otomatis.";
  document.getElementById("cancel-edit-btn").classList.add("hidden");
  clearFormErrors();
  updateDaruratWarning();
}

function clearFormErrors() {
  for (const id of ["tx-amount-error", "tx-date-error", "tx-title-error"]) {
    const el = document.getElementById(id);
    el.textContent = "";
    el.classList.add("hidden");
  }
}

function startEditTransaction(id) {
  const tx = appState.transactions.find((t) => t.id === id);
  if (!tx) return;

  switchView("catat");
  const radio = document.querySelector(`input[name="txType"][value="${tx.type}"]`);
  if (radio) radio.checked = true;
  updateFormFieldsForType(tx.type, false);

  document.getElementById("tx-edit-id").value = tx.id;
  document.getElementById("tx-amount").value = formatInputDigits(tx.amount);
  document.getElementById("tx-date").value = tx.date;
  document.getElementById("tx-title").value = tx.title;
  document.getElementById("tx-category").value = tx.category;
  document.getElementById("tx-account").value = tx.account;
  if (tx.needWant) document.getElementById("tx-needwant").value = tx.needWant;
  document.getElementById("tx-note").value = tx.note || "";

  document.getElementById("tx-submit-btn").textContent = "Perbarui Transaksi";
  document.getElementById("catat-mode-sub").textContent = "Sedang mengubah transaksi yang sudah tersimpan.";
  document.getElementById("cancel-edit-btn").classList.remove("hidden");
  updateDaruratWarning();
  document.getElementById("tx-amount").focus();
}

function handleTxSubmit(e) {
  e.preventDefault();
  clearFormErrors();

  const amount = parseAmountInput(document.getElementById("tx-amount").value);
  const date = document.getElementById("tx-date").value;
  const title = document.getElementById("tx-title").value.trim();
  const type = getSelectedTxType();
  const category = document.getElementById("tx-category").value;
  const account = document.getElementById("tx-account").value;
  const needWant = type === "pengeluaran" ? document.getElementById("tx-needwant").value : "";
  const note = document.getElementById("tx-note").value.trim();

  let hasError = false;
  if (!amount || amount <= 0) {
    const el = document.getElementById("tx-amount-error");
    el.textContent = "Masukkan nominal lebih besar dari Rp0.";
    el.classList.remove("hidden");
    hasError = true;
  }
  if (!date) {
    const el = document.getElementById("tx-date-error");
    el.textContent = "Pilih tanggal transaksi.";
    el.classList.remove("hidden");
    hasError = true;
  }
  if (!title) {
    const el = document.getElementById("tx-title-error");
    el.textContent = "Isi keterangan singkat transaksi.";
    el.classList.remove("hidden");
    hasError = true;
  }
  if (hasError) return;

  const txYear = parseInt(date.slice(0, 4), 10);
  if (txYear >= 2000 && txYear <= 2100) selectedYear = txYear;

  const editId = document.getElementById("tx-edit-id").value;
  if (editId) {
    const idx = appState.transactions.findIndex((t) => t.id === editId);
    if (idx !== -1) {
      appState.transactions[idx] = { id: editId, type, amount, date, title, category, account, needWant, note };
    }
    saveLocalState();
    renderAll();
    resetTxForm();
    showToast("Transaksi berhasil diperbarui.");
    switchView("riwayat");
  } else {
    appState.transactions.push({
      id: generateId("tx"),
      type,
      amount,
      date,
      title,
      category,
      account,
      needWant,
      note
    });
    saveLocalState();
    renderAll();
    resetTxForm();
    showToast("Transaksi tersimpan dan saldo diperbarui.");
    switchView("ringkasan");
  }
}

function handleAddTarget(e) {
  e.preventDefault();
  const nameInput = document.getElementById("new-target-name");
  const goalInput = document.getElementById("new-target-goal");
  const name = nameInput.value.trim();
  const goal = Math.max(0, Math.round(Number(goalInput.value) || 0));

  if (!name) {
    showError("Isi nama tabungan target terlebih dahulu.");
    nameInput.focus();
    return;
  }
  if (appState.targetPockets.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
    showError("Nama target tersebut sudah ada.");
    return;
  }

  appState.targetPockets.push({ id: generateId("tgt"), name, goal, init: 0 });
  nameInput.value = "";
  goalInput.value = "";
  saveLocalState();
  renderAll();
  showToast(`Target "${name}" berhasil ditambahkan.`);
}

function handleAddInvest(e) {
  e.preventDefault();
  const nameInput = document.getElementById("new-invest-name");
  const initInput = document.getElementById("new-invest-init");
  const name = nameInput.value.trim();
  const init = Math.max(0, Math.round(Number(initInput.value) || 0));

  if (!name) {
    showError("Isi nama kantong investasi terlebih dahulu.");
    nameInput.focus();
    return;
  }
  if (appState.investPockets.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
    showError("Nama kantong investasi tersebut sudah ada.");
    return;
  }

  appState.investPockets.push({ id: generateId("inv"), name, init });
  nameInput.value = "";
  initInput.value = "";
  saveLocalState();
  renderAll();
  showToast(`Kantong investasi "${name}" berhasil ditambahkan.`);
}

function handleAddCategory(e) {
  e.preventDefault();
  const kind = document.getElementById("new-cat-kind").value;
  const nameInput = document.getElementById("new-cat-name");
  const name = nameInput.value.trim();
  if (!name) {
    showError("Isi nama kategori terlebih dahulu.");
    nameInput.focus();
    return;
  }

  if (kind === "pemasukan") {
    if (appState.incomeCategories.some((c) => c.toLowerCase() === name.toLowerCase())) {
      showError("Kategori pemasukan tersebut sudah ada.");
      return;
    }
    appState.incomeCategories.push(name);
  } else {
    if (appState.expenseCategories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      showError("Kategori pengeluaran tersebut sudah ada.");
      return;
    }
    appState.expenseCategories.push({ name, isWants: kind === "pengeluaran-wants" });
  }

  nameInput.value = "";
  saveLocalState();
  renderAll();
  showToast(`Kategori "${name}" berhasil ditambahkan.`);
}

function handleAddAccount(e) {
  e.preventDefault();
  const nameInput = document.getElementById("new-acc-name");
  const name = nameInput.value.trim();
  if (!name) {
    showError("Isi nama akun terlebih dahulu.");
    nameInput.focus();
    return;
  }
  if (appState.paymentAccounts.some((a) => a.toLowerCase() === name.toLowerCase())) {
    showError("Akun tersebut sudah ada.");
    return;
  }
  appState.paymentAccounts.push(name);
  nameInput.value = "";
  saveLocalState();
  renderAll();
  showToast(`Akun "${name}" berhasil ditambahkan.`);
}

function handleRekapDelegatedClick(e) {
  const cancelBtn = e.target.closest("[data-cancel-pocket-edit]");
  if (cancelBtn) {
    editingPocket = null;
    renderAll();
    return;
  }

  const editBtn = e.target.closest("[data-edit-pocket]");
  if (editBtn) {
    editingPocket = {
      kind: editBtn.getAttribute("data-edit-pocket"),
      id: editBtn.getAttribute("data-pocket-id")
    };
    renderAll();
    return;
  }

  const delBtn = e.target.closest("[data-del-pocket]");
  if (delBtn) {
    const kind = delBtn.getAttribute("data-del-pocket");
    const id = delBtn.getAttribute("data-pocket-id");
    const list = kind === "target" ? appState.targetPockets : appState.investPockets;
    const item = list.find((p) => p.id === id);
    if (!item) return;

    openConfirmModal(
      `Hapus ${kind === "target" ? "Target" : "Kantong Investasi"}?`,
      `"${item.name}" akan dihapus dari daftar pilihan. Riwayat transaksi lama tetap tersimpan.`,
      () => {
        if (kind === "target") {
          appState.targetPockets = appState.targetPockets.filter((p) => p.id !== id);
        } else {
          appState.investPockets = appState.investPockets.filter((p) => p.id !== id);
        }
        editingPocket = null;
        saveLocalState();
        renderAll();
        showToast(`"${item.name}" berhasil dihapus.`);
      },
      delBtn
    );
    return;
  }

  const delCatBtn = e.target.closest("[data-del-cat-kind]");
  if (delCatBtn) {
    const kind = delCatBtn.getAttribute("data-del-cat-kind");
    const name = delCatBtn.getAttribute("data-del-cat-name");
    if (kind === "expense") {
      if (appState.expenseCategories.length <= 1) {
        showError("Minimal harus ada 1 kategori pengeluaran.");
        return;
      }
      appState.expenseCategories = appState.expenseCategories.filter((c) => c.name !== name);
    } else {
      if (appState.incomeCategories.length <= 1) {
        showError("Minimal harus ada 1 kategori pemasukan.");
        return;
      }
      appState.incomeCategories = appState.incomeCategories.filter((c) => c !== name);
    }
    saveLocalState();
    renderAll();
    showToast(`Kategori "${name}" dihapus.`);
    return;
  }

  const delAccBtn = e.target.closest("[data-del-acc-name]");
  if (delAccBtn) {
    const name = delAccBtn.getAttribute("data-del-acc-name");
    if (appState.paymentAccounts.length <= 1) {
      showError("Minimal harus ada 1 akun pembayaran.");
      return;
    }
    appState.paymentAccounts = appState.paymentAccounts.filter((a) => a !== name);
    saveLocalState();
    renderAll();
    showToast(`Akun "${name}" dihapus.`);
  }
}

function handlePocketEditSubmit(e) {
  const form = e.target.closest("[data-save-pocket]");
  if (!form) return;
  e.preventDefault();

  const kind = form.getAttribute("data-save-pocket");
  const id = form.getAttribute("data-pocket-id");
  const newName = (form.elements.name.value || "").trim();
  if (!newName) {
    showError("Nama kantong tidak boleh kosong.");
    return;
  }

  if (kind === "target") {
    const item = appState.targetPockets.find((p) => p.id === id);
    if (!item) return;
    const oldLbl = targetLabel(item.name);
    const newLbl = targetLabel(newName);
    item.name = newName;
    item.goal = Math.max(0, Math.round(Number(form.elements.goal.value) || 0));
    if (oldLbl !== newLbl) {
      for (const tx of appState.transactions) {
        if (tx.category === oldLbl) tx.category = newLbl;
        if (tx.account === oldLbl) tx.account = newLbl;
      }
    }
  } else {
    const item = appState.investPockets.find((p) => p.id === id);
    if (!item) return;
    const oldLbl = investLabel(item.name);
    const newLbl = investLabel(newName);
    item.name = newName;
    item.init = Math.max(0, Math.round(Number(form.elements.init.value) || 0));
    if (oldLbl !== newLbl) {
      for (const tx of appState.transactions) {
        if (tx.category === oldLbl) tx.category = newLbl;
      }
    }
  }

  editingPocket = null;
  saveLocalState();
  renderAll();
  showToast("Perubahan kantong berhasil disimpan.");
}

function populateSettingsForm() {
  const s = appState.settings;
  document.getElementById("set-lapis1-name").value = s.lapis1Name;
  document.getElementById("set-lapis2-name").value = s.lapis2Name;
  document.getElementById("set-lapis1-pct").value = s.lapis1Pct;
  document.getElementById("set-jago").value = s.initJago;
  document.getElementById("set-rdpu").value = s.initRdpu;
  document.getElementById("set-gopay").value = s.initGopay;
  document.getElementById("set-cash").value = s.initCash;
  document.getElementById("set-goal-darurat").value = s.goalDarurat;
  document.getElementById("set-limit-ops").value = s.limitOps;
}

function handleSettingsSubmit(e) {
  e.preventDefault();
  const num = (id) => Math.max(0, Math.round(Number(document.getElementById(id).value) || 0));
  const oldL1 = daruratLapis1Label();
  const oldL2 = daruratLapis2Label();

  const newL1Name = document.getElementById("set-lapis1-name").value.trim() || DEFAULT_SETTINGS.lapis1Name;
  const newL2Name = document.getElementById("set-lapis2-name").value.trim() || DEFAULT_SETTINGS.lapis2Name;
  const pct = Math.min(100, Math.max(0, num("set-lapis1-pct")));

  appState.settings = {
    lapis1Name: newL1Name,
    lapis2Name: newL2Name,
    lapis1Pct: pct,
    initJago: num("set-jago"),
    initRdpu: num("set-rdpu"),
    initGopay: num("set-gopay"),
    initCash: num("set-cash"),
    goalDarurat: num("set-goal-darurat"),
    limitOps: num("set-limit-ops")
  };

  const newL1 = daruratLapis1Label();
  const newL2 = daruratLapis2Label();
  if (oldL1 !== newL1 || oldL2 !== newL2) {
    for (const tx of appState.transactions) {
      if (tx.category === oldL1) tx.category = newL1;
      if (tx.account === oldL1) tx.account = newL1;
      if (tx.category === oldL2) tx.category = newL2;
      if (tx.account === oldL2) tx.account = newL2;
    }
  }

  saveLocalState();
  renderAll();
  showToast("Pengaturan berhasil disimpan.");
}

/* ============================================================================
   EXPORT CSV & BACKUP / RESTORE JSON
============================================================================ */

function triggerFileDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportCSV() {
  const headers = ["Tanggal", "Jenis", "Keterangan", "Nominal", "Kategori / Kantong", "Sumber / Tujuan", "Tipe", "Catatan"];
  const esc = (v) => `"${String(v || "").replace(/"/g, '""')}"`;
  const lines = [headers.map(esc).join(",")];
  const sorted = [...appState.transactions].sort((a, b) => a.date.localeCompare(b.date));
  for (const tx of sorted) {
    lines.push([
      formatDateID(tx.date),
      tx.type,
      tx.title,
      tx.amount,
      tx.category,
      tx.account,
      tx.needWant || "",
      tx.note || ""
    ].map(esc).join(","));
  }
  triggerFileDownload(`UG-Finance-${selectedYear}-${getTodayISO()}.csv`, "\uFEFF" + lines.join("\r\n"), "text/csv;charset=utf-8");
  showToast("File CSV siap dibuka di Excel atau Google Sheets.");
}

function exportJSON() {
  triggerFileDownload(
    `UG-Finance-Backup-${getTodayISO()}.json`,
    JSON.stringify(appState, null, 2),
    "application/json"
  );
  showToast("Backup JSON berhasil diunduh.");
}

function handleImportJSON(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || ""));
      if (!parsed || !Array.isArray(parsed.transactions)) {
        throw new Error("Format file tidak sesuai.");
      }
      appState = normalizeState(parsed);
      saveLocalState();
      renderAll();
      showToast(`Berhasil memulihkan ${appState.transactions.length} transaksi.`);
    } catch (_) {
      showError("Gagal memulihkan JSON: pastikan file berasal dari Backup UG-Finance.");
    }
    e.target.value = "";
  };
  reader.onerror = () => {
    showError("Gagal membaca file backup.");
    e.target.value = "";
  };
  reader.readAsText(file);
}

/* ============================================================================
   NAVIGATION & THEME
============================================================================ */

function switchView(viewName) {
  document.querySelectorAll(".view").forEach((v) => {
    v.classList.toggle("is-active", v.id === `view-${viewName}`);
  });

  document.querySelectorAll("[data-view]").forEach((btn) => {
    const active = btn.getAttribute("data-view") === viewName;
    btn.classList.toggle("is-active", active);
    if (active) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });

  window.scrollTo({ top: 0, behavior: "auto" });
}

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
  localStorage.setItem(THEME_KEY, isDark ? "dark" : "light");
  const deskBtn = document.querySelector("#theme-toggle-desktop .theme-label");
  if (deskBtn) deskBtn.textContent = isDark ? "Mode Terang" : "Mode Gelap";
}

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  applyTheme(saved === "dark" ? "dark" : "light");
}

/* ============================================================================
   BOOTSTRAP
============================================================================ */

async function initApp() {
  setOverlayVisible(document.getElementById("loading-banner"), true);
  initTheme();

  const local = loadLocalState();
  if (local) {
    appState = local;
  } else {
    saveLocalState();
  }

  updateFormFieldsForType("pengeluaran", false);
  document.getElementById("tx-date").value = getTodayISO();

  document.querySelectorAll("[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-view");
      if (target) switchView(target);
    });
  });

  document.getElementById("quick-catat-btn").addEventListener("click", () => switchView("catat"));
  document.getElementById("goto-rekap-btn").addEventListener("click", () => switchView("rekap"));
  document.getElementById("goto-riwayat-btn").addEventListener("click", () => switchView("riwayat"));

  document.getElementById("rekap-year-select").addEventListener("change", (e) => {
    selectedYear = parseInt(e.target.value, 10) || new Date().getFullYear();
    renderAll();
  });

  const sidebarToggle = document.getElementById("sidebar-toggle");
  const sidebar = document.getElementById("sidebar");
  sidebarToggle.addEventListener("click", () => {
    const collapsed = sidebar.classList.toggle("is-collapsed");
    sidebarToggle.setAttribute("aria-expanded", String(!collapsed));
  });

  const toggleTheme = () => {
    const current = document.documentElement.getAttribute("data-theme");
    applyTheme(current === "dark" ? "light" : "dark");
  };
  document.getElementById("theme-toggle-desktop").addEventListener("click", toggleTheme);
  document.getElementById("theme-toggle-mobile").addEventListener("click", toggleTheme);

  document.getElementById("error-banner-close").addEventListener("click", hideError);

  document.querySelectorAll('input[name="txType"]').forEach((r) => {
    r.addEventListener("change", () => {
      clearFormErrors();
      updateFormFieldsForType(r.value, false);
    });
  });
  document.getElementById("tx-account").addEventListener("change", updateDaruratWarning);

  const amountInput = document.getElementById("tx-amount");
  amountInput.addEventListener("input", () => {
    const val = parseAmountInput(amountInput.value);
    amountInput.value = formatInputDigits(val);
  });

  document.querySelectorAll("[data-add-amount]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const add = parseInt(chip.getAttribute("data-add-amount"), 10) || 0;
      if (add === 0) {
        amountInput.value = "";
      } else {
        const cur = parseAmountInput(amountInput.value);
        amountInput.value = formatInputDigits(cur + add);
      }
      amountInput.focus();
    });
  });

  document.getElementById("tx-form").addEventListener("submit", handleTxSubmit);
  document.getElementById("cancel-edit-btn").addEventListener("click", () => {
    resetTxForm();
    switchView("riwayat");
  });

  // Dynamic managers (Target, Investasi, Kategori, Akun)
  document.getElementById("add-target-form").addEventListener("submit", handleAddTarget);
  document.getElementById("add-invest-form").addEventListener("submit", handleAddInvest);
  document.getElementById("add-cat-form").addEventListener("submit", handleAddCategory);
  document.getElementById("add-acc-form").addEventListener("submit", handleAddAccount);

  const rekapView = document.getElementById("view-rekap");
  rekapView.addEventListener("click", handleRekapDelegatedClick);
  rekapView.addEventListener("submit", handlePocketEditSubmit);

  // History filters & delegation
  document.getElementById("filter-q").addEventListener("input", renderHistory);
  document.getElementById("filter-month").addEventListener("change", renderHistory);
  document.getElementById("filter-type").addEventListener("change", renderHistory);

  document.getElementById("history-list-container").addEventListener("click", (e) => {
    const editBtn = e.target.closest("[data-edit-id]");
    if (editBtn) {
      startEditTransaction(editBtn.getAttribute("data-edit-id"));
      return;
    }
    const delBtn = e.target.closest("[data-del-id]");
    if (delBtn) {
      const id = delBtn.getAttribute("data-del-id");
      const tx = appState.transactions.find((t) => t.id === id);
      if (!tx) return;
      openConfirmModal(
        "Hapus Transaksi?",
        `Transaksi "${tx.title}" sebesar ${formatRp(tx.amount)} akan dihapus dan saldo akan dihitung ulang.`,
        () => {
          appState.transactions = appState.transactions.filter((t) => t.id !== id);
          saveLocalState();
          renderAll();
          showToast("Transaksi berhasil dihapus.");
        },
        delBtn
      );
    }
  });

  document.getElementById("settings-form").addEventListener("submit", handleSettingsSubmit);
  document.getElementById("export-csv-btn").addEventListener("click", exportCSV);
  document.getElementById("export-json-btn").addEventListener("click", exportJSON);
  document.getElementById("import-json-input").addEventListener("change", handleImportJSON);

  const fileLabel = document.querySelector('label[for="import-json-input"]');
  if (fileLabel) {
    fileLabel.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        document.getElementById("import-json-input").click();
      }
    });
  }

  document.getElementById("reset-all-btn").addEventListener("click", (e) => {
    openConfirmModal(
      "Reset Semua Transaksi?",
      "Semua riwayat transaksi akan dihapus, sedangkan saldo awal dan kantong tetap dipertahankan. Unduh Backup JSON dulu jika perlu.",
      () => {
        appState.transactions = [];
        saveLocalState();
        renderAll();
        showToast("Semua transaksi berhasil direset.");
      },
      e.currentTarget
    );
  });

  document.getElementById("confirm-cancel-btn").addEventListener("click", closeConfirmModal);
  document.getElementById("confirm-ok-btn").addEventListener("click", () => {
    const fn = confirmCallback;
    closeConfirmModal();
    if (typeof fn === "function") fn();
  });
  document.getElementById("confirm-modal").addEventListener("click", (e) => {
    if (e.target.id === "confirm-modal") closeConfirmModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const modal = document.getElementById("confirm-modal");
      if (!modal.classList.contains("hidden")) {
        closeConfirmModal();
      }
    }
  });

  if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  renderAll();
  await initSyncFromServer();
  renderAll();
  setOverlayVisible(document.getElementById("loading-banner"), false);
}

document.addEventListener("DOMContentLoaded", initApp);
