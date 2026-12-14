// =========================================================================
// CONFIGURATION: Deployed Google Apps Script Web App URL
// =========================================================================
const API_URL = "https://script.google.com/macros/s/AKfycbzJEFGCcU2YmFScc2wJED2wXDX0QzgCRSOMQQeyapblpgkax3jkb5Kor00J4ZVbwu0LRA/exec";

const OFFLINE_QUEUE_KEY = "rss_jodhpur_offline_attendance_v1";
const APPDATA_CACHE_PREFIX = "rss_jodhpur_appdata_v3_";
const INACTIVITY_LIMIT_MS = 10 * 60 * 1000; // 10 minutes continuous inactivity/background limit
const ADMIN_ROLE_IDS = [3, 4, 17];
const BAITHAK_EXCLUDED_ROLES = [0, 5, 6, 7];
const PRAVAS_DEFAULT_EXCLUDED_ROLES = [0, 1, 2, 5, 6, 7];

let currentUser = null;
let appData = {
  todayDate: "",
  isPartialLogs: true,
  students: [],
  courses: [],
  authorities: [],
  routines: [],
  uniforms: [],
  samaySarini: [],
  todayAttendance: [],
  attendanceLogs: [],
  saptahikBaithak: [],
  pravasLogs: [],
  events: [],
  auditLogs: []
};

let currentAnalyticsTimeframe = "today";
let chart1Instance = null;
let chart2Instance = null;
let baithakChart1Instance = null;
let baithakChart2Instance = null;

let pendingFlyerBase64 = "";
let pendingFlyerMimeType = "";
let deferredInstallPrompt = null;
let birthdayShownThisSession = false;
let initialTabRouted = false;
let isFetchingArchive = false;

// Battery Saver & Session Timers
let clockIntervalId = null;
let inactivityWatchdogId = null;
let lastActivityTimestamp = Date.now();

// Leaflet Map Instances
let nagarMapInstance = null;
let nagarMarkersLayer = null;
let pinPickerMapInstance = null;
let pinPickerMarker = null;

const HINDI_MONTHS = [
  "जनवरी (January)", "फ़रवरी (February)", "मार्च (March)", "अप्रैल (April)",
  "मई (May)", "जून (June)", "जुलाई (July)", "अगस्त (August)",
  "सितंबर (September)", "अक्टूबर (October)", "नवंबर (November)", "दिसंबर (December)"
];

const PRASHIKSHAN_LABELS = {
  "Prarambhik": "प्रारंभिक (Prarambhik)",
  "Prathamik": "प्राथमिक (Prathamik)",
  "Pratham": "प्रथम वर्ष (Pratham)",
  "Dwitiya": "द्वितीय वर्ष (Dwitiya)",
  "Tritiya": "तृतीय वर्ष (Tritiya)"
};

// Jodhpur Nagar Approximate Boundary Polygon
const JODHPUR_NAGAR_CENTER = [26.2805, 73.0225];
const JODHPUR_NAGAR_BOUNDARY = [
  [26.3120, 72.9920],
  [26.3155, 73.0380],
  [26.2980, 73.0620],
  [26.2650, 73.0580],
  [26.2480, 73.0280],
  [26.2540, 72.9880],
  [26.2840, 72.9760]
];

// ==========================================
// UTILITY: DEBOUNCE, LOCAL CACHE & LAZY LOADERS
// ==========================================
function debounce(fn, delay = 150) {
  let timer = null;
  return function(...args) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

function getAppDataCacheKey(userId) {
  return `${APPDATA_CACHE_PREFIX}${String(userId || "").trim()}`;
}

function saveAppDataSnapshot(userId, dataObj) {
  if (!userId || !dataObj) return;
  try {
    localStorage.setItem(getAppDataCacheKey(userId), JSON.stringify(dataObj));
  } catch (e) {}
}

function loadAppDataSnapshot(userId) {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(getAppDataCacheKey(userId));
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function clearAppDataSnapshot(userId) {
  if (!userId) return;
  try {
    localStorage.removeItem(getAppDataCacheKey(userId));
  } catch (e) {}
}

function normalizeAppDataPayload(data) {
  const normalized = Object.assign({}, data);
  if (!Array.isArray(normalized.students)) normalized.students = [];
  if (!Array.isArray(normalized.courses)) normalized.courses = [];
  if (!Array.isArray(normalized.authorities)) normalized.authorities = [];
  if (!Array.isArray(normalized.routines)) normalized.routines = [];
  if (!Array.isArray(normalized.uniforms)) normalized.uniforms = [];
  if (!Array.isArray(normalized.samaySarini)) normalized.samaySarini = [];
  if (!Array.isArray(normalized.todayAttendance)) normalized.todayAttendance = [];
  if (!Array.isArray(normalized.attendanceLogs)) normalized.attendanceLogs = [];
  if (!Array.isArray(normalized.saptahikBaithak)) normalized.saptahikBaithak = [];
  if (!Array.isArray(normalized.pravasLogs)) normalized.pravasLogs = [];
  if (!Array.isArray(normalized.events)) normalized.events = [];
  if (!Array.isArray(normalized.auditLogs)) normalized.auditLogs = [];
  return normalized;
}

function ensureSheetJsLoaded() {
  if (typeof XLSX !== "undefined") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-lazy="sheetjs"]');
    if (existing) {
      existing.addEventListener('load', resolve);
      existing.addEventListener('error', reject);
      return;
    }
    const script = document.createElement('script');
    script.src = "https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js";
    script.setAttribute('data-lazy', 'sheetjs');
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

function ensureLeafletLoaded() {
  if (typeof L !== "undefined") return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (!document.querySelector('link[data-lazy="leaflet-css"]')) {
      const link = document.createElement('link');
      link.rel = "stylesheet";
      link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
      link.setAttribute('data-lazy', 'leaflet-css');
      document.head.appendChild(link);
    }
    const existing = document.querySelector('script[data-lazy="leaflet-js"]');
    if (existing) {
      existing.addEventListener('load', resolve);
      existing.addEventListener('error', reject);
      return;
    }
    const script = document.createElement('script');
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.setAttribute('data-lazy', 'leaflet-js');
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

function setupDebouncedSearchInputs() {
  const bindings = [
    { id: 'studentSearchInput', handler: renderAttendanceList },
    { id: 'baithakSearchInput', handler: renderBaithakAttendanceList },
    { id: 'dirSearchInput', handler: renderDirectoryTable },
    { id: 'authSearchInput', handler: renderAuthorityTable }
  ];
  bindings.forEach(({ id, handler }) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.removeAttribute('oninput');
    el.addEventListener('input', debounce(handler, 150));
  });
}

// ==========================================
// PWA SERVICE WORKER & INSTALL PROMPT
// ==========================================
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
});

function triggerPwaInstall() {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    deferredInstallPrompt.userChoice.then(() => {
      deferredInstallPrompt = null;
    });
  } else {
    openPwaInstallHelp();
  }
}

function openPwaInstallHelp() {
  const modal = document.getElementById('pwaHelpModal');
  if (modal) modal.classList.remove('hidden');
}

function closePwaInstallHelp() {
  const modal = document.getElementById('pwaHelpModal');
  if (modal) modal.classList.add('hidden');
}

// ==========================================
// BATTERY SAVER & 10-MINUTE AUTO-LOGOUT ENGINE
// ==========================================
function recordUserActivity() {
  if (!document.hidden && currentUser) {
    lastActivityTimestamp = Date.now();
  }
}

['click', 'touchstart', 'keydown', 'scroll'].forEach(evtName => {
  window.addEventListener(evtName, recordUserActivity, { passive: true });
});

function startActiveSessionTimers() {
  stopActiveSessionTimers();
  lastActivityTimestamp = Date.now();

  clockIntervalId = setInterval(() => {
    if (document.hidden) return;
    const clockEl = document.getElementById('clockDisplay');
    if (clockEl) clockEl.textContent = new Date().toLocaleTimeString('hi-IN');
  }, 1000);

  inactivityWatchdogId = setInterval(() => {
    if (!currentUser) return;
    if (Date.now() - lastActivityTimestamp >= INACTIVITY_LIMIT_MS) {
      logoutUser(true);
    }
  }, 15000);
}

function stopActiveSessionTimers() {
  if (clockIntervalId) {
    clearInterval(clockIntervalId);
    clockIntervalId = null;
  }
  if (inactivityWatchdogId) {
    clearInterval(inactivityWatchdogId);
    inactivityWatchdogId = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (!currentUser) return;
  if (document.hidden) {
    if (clockIntervalId) {
      clearInterval(clockIntervalId);
      clockIntervalId = null;
    }
  } else {
    if (Date.now() - lastActivityTimestamp >= INACTIVITY_LIMIT_MS) {
      logoutUser(true);
    } else {
      lastActivityTimestamp = Date.now();
      startActiveSessionTimers();
    }
  }
});

// ==========================================
// INITIALIZATION & DATE HELPERS
// ==========================================
window.addEventListener('online', () => {
  updateOfflineStatusBar();
  syncOfflineQueueNow();
});

window.addEventListener('offline', () => {
  updateOfflineStatusBar();
});

window.addEventListener('DOMContentLoaded', () => {
  initAttendanceDatePicker();
  initAnalyticsDateRange();
  initBaithakDates();
  initPravasDates();
  setupDebouncedSearchInputs();
  updateOfflineStatusBar();

  const savedSession = sessionStorage.getItem("rss_jodhpur_user");
  if (savedSession) {
    try {
      const parsed = JSON.parse(savedSession);
      const savedTs = parseInt(sessionStorage.getItem("rss_jodhpur_last_active") || "0", 10);
      if (savedTs && (Date.now() - savedTs >= INACTIVITY_LIMIT_MS)) {
        logoutUser(true);
        return;
      }
      if (parsed && hasAppAccess(parsed)) {
        currentUser = parsed;
        enterAuthenticatedApp(false);
        return;
      }
    } catch (e) {
      sessionStorage.removeItem("rss_jodhpur_user");
    }
  }
  showLoginGate();
});

function getTodayIsoIST() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPastIsoDate(daysAgo) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getLatestWednesdayIsoIST() {
  const now = new Date();
  const day = now.getDay();
  const diff = (day >= 3) ? (day - 3) : (day + 4);
  const wed = new Date(now);
  wed.setDate(now.getDate() - diff);
  return `${wed.getFullYear()}-${String(wed.getMonth() + 1).padStart(2, '0')}-${String(wed.getDate()).padStart(2, '0')}`;
}

function initAttendanceDatePicker() {
  const dateInput = document.getElementById('attendanceDateInput');
  if (!dateInput) return;
  const todayIso = getTodayIsoIST();
  dateInput.value = todayIso;
  dateInput.max = todayIso;

  if (currentUser && !isNagarAdmin()) {
    dateInput.min = getPastIsoDate(3);
  } else {
    dateInput.removeAttribute('min');
  }
}

function initAnalyticsDateRange() {
  const fromEl = document.getElementById('analyticsFromDate');
  const toEl = document.getElementById('analyticsToDate');
  if (!fromEl || !toEl) return;
  const todayIso = getTodayIsoIST();
  fromEl.value = todayIso;
  toEl.value = todayIso;
  fromEl.max = todayIso;
  toEl.max = todayIso;
}

function initBaithakDates() {
  const bDate = document.getElementById('baithakDateInput');
  if (bDate) {
    bDate.value = getLatestWednesdayIsoIST();
    bDate.max = getTodayIsoIST();
  }
  const bFrom = document.getElementById('baithakFromDate');
  const bTo = document.getElementById('baithakToDate');
  if (bFrom && bTo) {
    bFrom.value = getPastIsoDate(30);
    bTo.value = getTodayIsoIST();
  }
}

function initPravasDates() {
  const todayIso = getTodayIsoIST();
  const pDate = document.getElementById('pravasDateInput');
  if (pDate) {
    pDate.value = todayIso;
    pDate.max = todayIso;
  }
  const now = new Date();
  const mSel = document.getElementById('pravasMatrixMonthSelect');
  const ySel = document.getElementById('pravasMatrixYearSelect');
  if (mSel) mSel.value = String(now.getMonth());
  if (ySel) ySel.value = String(now.getFullYear());
}

// ==========================================
// 1. SINGLE-CALL 4-DIGIT PIN LOGIN, LOGOUT & SELF PIN CHANGE
// ==========================================
function togglePinVisibility() {
  const input = document.getElementById('loginPin');
  const icon = document.getElementById('pinEyeIcon');
  if (!input || !icon) return;
  if (input.type === 'password') {
    input.type = 'text';
    icon.className = 'fa-solid fa-eye-slash';
  } else {
    input.type = 'password';
    icon.className = 'fa-solid fa-eye';
  }
}

function showLoginGate() {
  stopActiveSessionTimers();
  document.getElementById('loginGateScreen').classList.remove('hidden');
  document.getElementById('authenticatedApp').classList.add('hidden');
}

function enterAuthenticatedApp(skipNetworkFetch = false) {
  document.getElementById('loginGateScreen').classList.add('hidden');
  document.getElementById('authenticatedApp').classList.remove('hidden');
  initialTabRouted = false;
  applyRolePermissionsUI();
  initAttendanceDatePicker();
  initPravasDates();
  updateOfflineStatusBar();
  startActiveSessionTimers();

  const cachedData = loadAppDataSnapshot(currentUser.id);
  if (cachedData && cachedData.success) {
    appData = normalizeAppDataPayload(cachedData);
    setupUI();
    if (!skipNetworkFetch) {
      loadDataFromBackend(false);
    }
  } else if (!skipNetworkFetch) {
    loadDataFromBackend(true);
  }
}

async function handleLoginSubmit() {
  const userId = document.getElementById('loginUserId').value.trim();
  const pin = document.getElementById('loginPin').value.trim();
  const errBanner = document.getElementById('loginErrorBanner');
  const btn = document.getElementById('loginSubmitBtn');

  errBanner.classList.add('hidden');

  if (!/^\d{4}$/.test(pin)) {
    errBanner.textContent = "कृपया 4 अंकों का मान्य PIN दर्ज करें (डिफ़ॉल्ट: 5555)।";
    errBanner.classList.remove('hidden');
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>सत्यापन हो रहा है...</span>';

  try {
    const url = `${API_URL}?action=loginUser&userId=${encodeURIComponent(userId)}&pin=${encodeURIComponent(pin)}&_t=${Date.now()}`;
    const res = await fetch(url);
    const resp = await res.json();

    if (resp.success && resp.user) {
      currentUser = resp.user;
      birthdayShownThisSession = false;
      sessionStorage.setItem("rss_jodhpur_user", JSON.stringify(currentUser));
      sessionStorage.setItem("rss_jodhpur_last_active", String(Date.now()));

      if (resp.initialData && resp.initialData.success) {
        appData = normalizeAppDataPayload(resp.initialData);
        saveAppDataSnapshot(currentUser.id, appData);
        enterAuthenticatedApp(true);
        hideNotice();
        setupUI();
        if (isShakhaSubAdminUser()) {
          checkTodayBirthdaysPopup();
        }
      } else {
        enterAuthenticatedApp(false);
      }
    } else {
      errBanner.textContent = resp.error || "लॉगिन विफल हुआ।";
      errBanner.classList.remove('hidden');
    }
  } catch (err) {
    errBanner.textContent = "सर्वर संपर्क त्रुटि: " + err.message;
    errBanner.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i> <span>प्रवेश करें (Login)</span>';
  }
}

function logoutUser(isAutoTimeout = false) {
  stopActiveSessionTimers();
  if (currentUser && currentUser.id) {
    clearAppDataSnapshot(currentUser.id);
  }
  sessionStorage.removeItem("rss_jodhpur_user");
  sessionStorage.removeItem("rss_jodhpur_last_active");
  currentUser = null;
  initialTabRouted = false;

  const uidEl = document.getElementById('loginUserId');
  const pinEl = document.getElementById('loginPin');
  if (uidEl) uidEl.value = "";
  if (pinEl) pinEl.value = "";

  showLoginGate();

  const errBanner = document.getElementById('loginErrorBanner');
  if (errBanner) {
    if (isAutoTimeout) {
      errBanner.textContent = "सुरक्षा एवं मोबाइल बैटरी बचत हेतु 10 मिनट की निष्क्रियता के कारण सत्र स्वतः समाप्त कर दिया गया है। कृपया पुनः लॉगिन करें।";
      errBanner.classList.remove('hidden');
    } else {
      errBanner.classList.add('hidden');
    }
  }
}

function openChangeOwnPinModal() {
  document.getElementById('oldOwnPin').value = "";
  document.getElementById('newOwnPin').value = "";
  document.getElementById('confirmOwnPin').value = "";
  document.getElementById('changeOwnPinModal').classList.remove('hidden');
}

function closeChangeOwnPinModal() {
  document.getElementById('changeOwnPinModal').classList.add('hidden');
}

async function submitChangeOwnPin() {
  const oldPin = document.getElementById('oldOwnPin').value.trim();
  const newPin = document.getElementById('newOwnPin').value.trim();
  const confirmPin = document.getElementById('confirmOwnPin').value.trim();

  if (!/^\d{4}$/.test(oldPin) || !/^\d{4}$/.test(newPin)) {
    alert("PIN केवल 4 अंकों की संख्या होना चाहिए।");
    return;
  }
  if (newPin !== confirmPin) {
    alert("नया PIN और पुष्टि PIN मेल नहीं खा रहे हैं।");
    return;
  }

  showNotice("आपका 4-अंकीय PIN अपडेट किया जा रहा है...", "info");
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "changeOwnPin",
        oldPin: oldPin,
        newPin: newPin,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      showNotice(resp.message, "success");
      closeChangeOwnPinModal();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

function isNagarAdmin() {
  if (!currentUser) return false;
  return currentUser.isAdmin === true || ADMIN_ROLE_IDS.includes(parseInt(currentUser.authority, 10));
}

function isShakhaSubAdminUser() {
  if (!currentUser) return false;
  if (isNagarAdmin()) return true;
  if (currentUser.isSubAdmin === true) return true;
  const auth = parseInt(currentUser.authority, 10);
  const accessFlag = String(currentUser.appAccess || "").trim().toUpperCase();
  if (accessFlag === "BLOCKED") return false;
  return [1, 2].includes(auth) || accessFlag === "SUBADMIN";
}

function isPravasEligibleUser() {
  if (!currentUser) return false;
  if (currentUser.isPravasRole === true) return true;
  const override = String(currentUser.pravasAccess || "").trim().toUpperCase();
  if (override === "NO") return false;
  if (override === "YES") return true;
  const auth = parseInt(currentUser.authority, 10);
  return !isNaN(auth) && !PRAVAS_DEFAULT_EXCLUDED_ROLES.includes(auth);
}

function hasAppAccess(user) {
  if (!user) return false;
  if (user.canAccessApp === true || user.isAdmin === true || user.isSubAdmin === true || user.isPravasRole === true) return true;
  const auth = parseInt(user.authority, 10);
  const accessFlag = String(user.appAccess || "").trim().toUpperCase();
  const pravasFlag = String(user.pravasAccess || "").trim().toUpperCase();
  if (accessFlag === "BLOCKED") return false;
  return [1, 2, 3, 4, 17].includes(auth) || accessFlag === "SUBADMIN" || pravasFlag === "YES" || !PRAVAS_DEFAULT_EXCLUDED_ROLES.includes(auth);
}

function applyRolePermissionsUI() {
  const admin = isNagarAdmin();
  const subAdmin = isShakhaSubAdminUser();
  const pravasUser = isPravasEligibleUser();

  document.getElementById('currentUserName').textContent = currentUser.secondaryName || currentUser.name;

  let badgeLabel = currentUser.authorityName || "प्रवासी दायित्वधारी";
  if (admin) {
    badgeLabel = parseInt(currentUser.authority, 10) === 17 ? "मा. नगर संघचालक (Admin)" : "प्रशासक (Admin)";
  } else if (currentUser.isDelegatedSubAdmin) {
    badgeLabel = "अधिकृत उप-प्रशासक (Delegated)";
  } else if (subAdmin) {
    badgeLabel = "शाखा उप-प्रशासक (Sub-Admin)";
  }

  document.getElementById('currentUserRole').textContent = `${badgeLabel} • ${currentUser.shakha || "नगर"}`;

  // Shakha-level operational tabs (only for Shakha Sub-Admins 1, 2, Delegated, or Admins 3, 4, 17)
  const shakhaOnlyTabs = ['attendance', 'analytics', 'samay', 'routine', 'uniform'];
  shakhaOnlyTabs.forEach(t => {
    const el = document.getElementById(`tab-${t}`);
    if (el) el.classList.toggle('hidden', !subAdmin);
  });

  // Directory tab: visible for Shakha Sub-Admins, Pravas-enabled authorities (read-only across all Shakhas), and Admins
  const dirTab = document.getElementById('tab-directory');
  if (dirTab) dirTab.classList.toggle('hidden', !(subAdmin || pravasUser || admin));

  // Directory write controls (Enroll New & Gatnayak 3+ day absentee tracker): only for Shakha Sub-Admins & Admins
  const enrollBtn = document.querySelector('#section-directory button[onclick="openEnrollNewModal()"]');
  if (enrollBtn) enrollBtn.classList.toggle('hidden', !subAdmin);
  const samparkBtn = document.getElementById('dirSubBtn-sampark');
  if (samparkBtn) samparkBtn.classList.toggle('hidden', !subAdmin);

  const pravasTab = document.getElementById('tab-pravas');
  if (pravasTab) pravasTab.classList.toggle('hidden', !(pravasUser || admin));

  const baithakTab = document.getElementById('tab-baithak');
  if (baithakTab) baithakTab.classList.toggle('hidden', !admin);

  document.getElementById('tab-authorities').classList.toggle('hidden', !admin);
  document.getElementById('tab-courses').classList.toggle('hidden', !admin);
  document.getElementById('adminCombinedMailFooter').classList.toggle('hidden', !admin);
  document.getElementById('btnCreateYearlyEvent').classList.toggle('hidden', !admin);

  const btnCreateEv = document.getElementById('btnCreateEventFlyer');
  if (btnCreateEv) btnCreateEv.classList.toggle('hidden', !subAdmin);

  if (admin) {
    document.getElementById('directoryScopeDesc').textContent =
      "प्रशासक दृश्य: आप जोधपुर नगर की सभी शाखाओं के स्वयंसेवकों को देख, जोड़, संपादित या हटा सकते हैं।";
  } else if (pravasUser && !subAdmin) {
    document.getElementById('directoryScopeDesc').textContent =
      "प्रवासी दायित्वधारी दृश्य (केवल अवलोकन): आप जोधपुर नगर की सभी शाखाओं के स्वयंसेवकों एवं शाखा-स्तरीय दायित्व का विवरण देख सकते हैं।";
  } else if (pravasUser && subAdmin) {
    document.getElementById('directoryScopeDesc').textContent =
      `प्रवासी एवं शाखा उप-प्रशासक दृश्य: आप सभी शाखाओं के स्वयंसेवकों को देख सकते हैं तथा केवल "${currentUser.shakha}" शाखा में संपादन कर सकते हैं।`;
  } else {
    document.getElementById('directoryScopeDesc').textContent =
      `उप-प्रशासक दृश्य: आप केवल "${currentUser.shakha}" शाखा के स्वयंसेवकों को देख व संपादित कर सकते हैं।`;
  }

  if (!initialTabRouted) {
    initialTabRouted = true;
    if (!subAdmin && pravasUser) {
      switchTab('pravas');
    } else {
      switchTab('attendance');
    }
  }
}

// ==========================================
// 2. DATA SYNC, ARCHIVE LOADER & IN-APP BIRTHDAY POPUP
// ==========================================
async function loadDataFromBackend(showLoading = false, includeArchive = false) {
  if (!currentUser) return;
  if (showLoading) showNotice("Google Sheet से ताज़ा डेटा लोड हो रहा है...", "info");

  try {
    const archiveParam = includeArchive ? "&includeArchive=true" : "";
    const res = await fetch(`${API_URL}?action=getInitialData&authorId=${encodeURIComponent(currentUser.id)}${archiveParam}&_t=${Date.now()}`);
    const data = await res.json();

    if (data && data.success) {
      appData = normalizeAppDataPayload(data);
      saveAppDataSnapshot(currentUser.id, appData);

      if (data.currentUser) {
        currentUser = data.currentUser;
        sessionStorage.setItem("rss_jodhpur_user", JSON.stringify(currentUser));
        sessionStorage.setItem("rss_jodhpur_last_active", String(Date.now()));
        applyRolePermissionsUI();
        initAttendanceDatePicker();
      }
      if (showLoading) hideNotice();
      setupUI();
      if (isShakhaSubAdminUser()) {
        checkTodayBirthdaysPopup();
      }
    } else if (showLoading) {
      showNotice("त्रुटि: " + (data.error || "डेटा लोड नहीं हो सका"), "error");
    }
  } catch (err) {
    if (showLoading) {
      showNotice("नेटवर्क त्रुटि: " + err.message, "error");
    }
  }
}

async function ensureArchiveLogsIfNeeded(fromDateIso) {
  if (!appData.isPartialLogs || isFetchingArchive || !fromDateIso) return;
  const cutoff120 = getPastIsoDate(115);
  if (fromDateIso < cutoff120) {
    isFetchingArchive = true;
    showNotice("120 दिनों से पुराने ऐतिहासिक रिकॉर्ड लोड किए जा रहे हैं...", "info");
    try {
      await loadDataFromBackend(false, true);
      hideNotice();
    } finally {
      isFetchingArchive = false;
    }
  }
}

function getTodaysBirthdays() {
  const now = new Date();
  const todayMonth = now.getMonth() + 1;
  const todayDay = now.getDate();

  return (appData.students || []).filter(st => {
    if (!st.DOB) return false;
    const raw = String(st.DOB).trim();
    let m = 0, d = 0;

    if (raw.includes("-")) {
      const parts = raw.split("T")[0].split("-");
      if (parts.length === 3) {
        m = parseInt(parts[1], 10);
        d = parseInt(parts[2], 10);
      }
    } else if (raw.includes("/")) {
      const parts = raw.split("/");
      if (parts.length === 3) {
        m = parseInt(parts[0], 10);
        d = parseInt(parts[1], 10);
      }
    } else {
      const dt = new Date(raw);
      if (!isNaN(dt.getTime())) {
        m = dt.getMonth() + 1;
        d = dt.getDate();
      }
    }
    return m === todayMonth && d === todayDay;
  });
}

function checkTodayBirthdaysPopup() {
  const bdays = getTodaysBirthdays();
  const headerBtn = document.getElementById('headerBirthdayBtn');
  const countBadge = document.getElementById('headerBirthdayCount');

  if (bdays.length > 0) {
    headerBtn.classList.remove('hidden');
    countBadge.textContent = bdays.length;
    if (!birthdayShownThisSession) {
      birthdayShownThisSession = true;
      openBirthdayModal();
    }
  } else {
    headerBtn.classList.add('hidden');
  }
}

function openBirthdayModal() {
  const bdays = getTodaysBirthdays();
  const container = document.getElementById('birthdayListContainer');
  container.innerHTML = "";

  if (bdays.length === 0) {
    container.innerHTML = '<p class="text-xs text-stone-500 text-center py-4">आज किसी स्वयंसेवक का जन्मदिन नहीं है।</p>';
  } else {
    bdays.forEach(st => {
      const fullName = `${st['First Name']} ${st['Last Name'] || ""}`.trim();
      const callName = st.SecondaryName || st['First Name'];
      const phoneDigits = String(st.Phone || "").replace(/\D/g, "");
      const waPhone = phoneDigits.length === 10 ? `91${phoneDigits}` : phoneDigits;
      const wishMsg = encodeURIComponent(`🚩 नमस्ते ${callName} जी,\nराष्ट्रीय स्वयंसेवक संघ, जोधपुर नगर परिवार की ओर से आपको जन्मदिवस की हार्दिक शुभकामनाएँ! ईश्वर आपको उत्तम स्वास्थ्य, दीर्घायु एवं राष्ट्र सेवा की ऊर्जा प्रदान करें। 🎂🙏`);

      const row = document.createElement('div');
      row.className = "py-3 flex flex-wrap items-center justify-between gap-2";
      row.innerHTML = `
        <div>
          <p class="font-bold text-stone-800 text-sm">${fullName}</p>
          <p class="text-xs text-stone-500">शाखा: <strong class="text-saffron-800">${st.Shakha}</strong> • ${getRoleName(st.Responcibility)}</p>
        </div>
        <div class="flex items-center gap-1.5">
          ${phoneDigits ? `
            <a href="tel:${phoneDigits}" class="bg-stone-100 hover:bg-stone-200 text-stone-800 px-2.5 py-1.5 rounded-lg text-xs font-bold border">
              <i class="fa-solid fa-phone"></i> कॉल
            </a>
            <a href="https://wa.me/${waPhone}?text=${wishMsg}" target="_blank" class="bg-green-600 hover:bg-green-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold shadow flex items-center gap-1">
              <i class="fa-brands fa-whatsapp"></i> शुभकामनाएँ
            </a>
          ` : '<span class="text-[11px] text-stone-400">फ़ोन दर्ज नहीं</span>'}
        </div>
      `;
      container.appendChild(row);
    });
  }

  document.getElementById('birthdayPopupModal').classList.remove('hidden');
}

function closeBirthdayModal() {
  document.getElementById('birthdayPopupModal').classList.add('hidden');
}

function setupUI() {
  populateDropdowns();
  if (isShakhaSubAdminUser()) {
    renderAttendanceList();
    renderGatnayakSampark();
    renderSamaySarini();
    renderUniformTable();
    renderAnalyticsDashboard();
  }
  if (isShakhaSubAdminUser() || isPravasEligibleUser() || isNagarAdmin()) {
    renderDirectoryTable();
  }
  if (isPravasEligibleUser() || isNagarAdmin()) {
    renderPravasModule();
  }
  renderEventsFeed();
  renderYearlyCalendar();
  if (isNagarAdmin()) {
    renderBaithakAttendanceList();
    renderBaithakAnalytics();
    renderAuthoritiesMasterTable();
    renderAuthorityTable();
    renderAuditLogTable();
    renderCourseTable();
  }
  renderShakhaMapList();
}

function getRoleName(roleId) {
  const found = appData.authorities.find(a => parseInt(a.ID, 10) === parseInt(roleId, 10));
  return found ? found.Name : `दायित्व ${roleId}`;
}

function formatPrashikshanLabel(val) {
  const key = String(val || "").trim();
  if (!key) return "-";
  return PRASHIKSHAN_LABELS[key] || key;
}

function populateDropdowns() {
  const admin = isNagarAdmin();
  const canViewAllDir = admin || isPravasEligibleUser();
  const visibleCourses = admin
    ? appData.courses
    : appData.courses.filter(c => String(c.Shakha).trim() === currentUser.shakha.trim());

  const shakhaSelects = ['attendanceShakhaSelect', 'uniformShakhaFilter', 'samayShakhaFilter', 'regularityShakhaFilter', 'editShakha', 'addShakha'];
  shakhaSelects.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const prev = el.value;
    el.innerHTML = "";
    visibleCourses.forEach(c => {
      const opt = document.createElement('option');
      opt.value = String(c.Shakha).trim();
      opt.textContent = String(c.Shakha).trim();
      el.appendChild(opt);
    });
    if (prev && visibleCourses.some(c => String(c.Shakha).trim() === prev)) {
      el.value = prev;
    } else if (currentUser.shakha && visibleCourses.some(c => String(c.Shakha).trim() === currentUser.shakha.trim())) {
      el.value = currentUser.shakha.trim();
    }
  });

  const pravasShakhaEl = document.getElementById('pravasVisitedShakhaSelect');
  if (pravasShakhaEl) {
    const prevPravas = pravasShakhaEl.value;
    pravasShakhaEl.innerHTML = '<option value="">-- प्रवास की गई शाखा चुनें --</option>';
    (appData.courses || []).forEach(c => {
      const sName = String(c.Shakha || "").trim();
      if (!sName) return;
      const opt = document.createElement('option');
      opt.value = sName;
      opt.textContent = `🚩 ${sName}`;
      pravasShakhaEl.appendChild(opt);
    });
    if (prevPravas) pravasShakhaEl.value = prevPravas;
  }

  // Directory Shakha Filter: includes ALL Shakhas for Admins AND Pravas-enabled authorities
  const dirEl = document.getElementById('dirShakhaFilter');
  if (dirEl) {
    const dirCourses = canViewAllDir ? appData.courses : visibleCourses;
    const prev = dirEl.value;
    dirEl.innerHTML = canViewAllDir ? '<option value="ALL">समस्त जोधपुर नगर</option>' : '';
    dirCourses.forEach(c => {
      const opt = document.createElement('option');
      opt.value = String(c.Shakha).trim();
      opt.textContent = String(c.Shakha).trim();
      dirEl.appendChild(opt);
    });
    if (!canViewAllDir && currentUser.shakha) {
      dirEl.value = currentUser.shakha.trim();
    } else if (prev && (prev === "ALL" || dirCourses.some(c => String(c.Shakha).trim() === prev))) {
      dirEl.value = prev;
    }
  }

  // Authority & PIN Management Shakha Filter (Admins 3, 4, 17 only)
  const authEl = document.getElementById('authShakhaFilter');
  if (authEl) {
    const prev = authEl.value;
    authEl.innerHTML = admin ? '<option value="ALL">समस्त जोधपुर नगर</option>' : '';
    visibleCourses.forEach(c => {
      const opt = document.createElement('option');
      opt.value = String(c.Shakha).trim();
      opt.textContent = String(c.Shakha).trim();
      authEl.appendChild(opt);
    });
    if (!admin && currentUser.shakha) {
      authEl.value = currentUser.shakha.trim();
    } else if (prev) {
      authEl.value = prev;
    }
  }

  const evFilter = document.getElementById('eventShakhaFilter');
  if (evFilter) {
    const prev = evFilter.value;
    evFilter.innerHTML = '<option value="ALL">सभी कार्यक्रम</option><option value="NAGAR">समस्त नगर कार्यक्रम</option>';
    visibleCourses.forEach(c => {
      const sName = String(c.Shakha).trim();
      const opt = document.createElement('option');
      opt.value = sName;
      opt.textContent = `${sName} शाखा`;
      evFilter.appendChild(opt);
    });
    if (prev) evFilter.value = prev;
  }

  const evCheckList = document.getElementById('evShakhaCheckboxList');
  if (evCheckList) {
    evCheckList.innerHTML = "";
    appData.courses.forEach(c => {
      const sName = String(c.Shakha).trim();
      const lbl = document.createElement('label');
      lbl.className = "flex items-center gap-1.5 text-xs font-semibold text-stone-700 cursor-pointer";
      lbl.innerHTML = `<input type="checkbox" value="${sName}" class="ev-shakha-cb accent-saffron-600"> <span>${sName}</span>`;
      evCheckList.appendChild(lbl);
    });
  }

  ['editRole', 'addRole'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = "";
    appData.authorities.forEach(a => {
      const opt = document.createElement('option');
      opt.value = a.ID;
      opt.textContent = `${a.Name} (ID: ${a.ID})`;
      el.appendChild(opt);
    });
  });

  ['editGatnayak', 'addGatnayak'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = '<option value="">कोई नहीं</option>';
    appData.students.filter(s => parseInt(s.Responcibility, 10) === 6).forEach(g => {
      const opt = document.createElement('option');
      opt.value = g.ID;
      opt.textContent = `${g.SecondaryName || g['First Name']} (${g.Shakha})`;
      el.appendChild(opt);
    });
  });
}

// ==========================================
// 3. SHAKHA PRAVAS TRACKING & TRADING P&L MONTHLY MATRIX
// ==========================================
function isStudentPravasEligibleClient(st) {
  const override = String(st.PravasAccess || "").trim().toUpperCase();
  if (override === "NO") return false;
  if (override === "YES") return true;
  const roleId = parseInt(st.Responcibility, 10);
  if (isNaN(roleId)) return false;

  const authRow = (appData.authorities || []).find(a => parseInt(a.ID, 10) === roleId);
  if (authRow && authRow.PravasEligible !== undefined && String(authRow.PravasEligible).trim() !== "") {
    return String(authRow.PravasEligible).trim().toUpperCase() === "YES";
  }
  return !PRAVAS_DEFAULT_EXCLUDED_ROLES.includes(roleId);
}

function populatePravasAdminSelector() {
  const wrap = document.getElementById('pravasAdminFilterWrap');
  const sel = document.getElementById('pravasAdminAuthorityFilter');
  if (!wrap || !sel) return;

  if (!isNagarAdmin()) {
    wrap.classList.add('hidden');
    return;
  }

  wrap.classList.remove('hidden');
  const prevVal = sel.value || String(currentUser.id);
  sel.innerHTML = "";

  const eligibleWorkers = (appData.students || []).filter(isStudentPravasEligibleClient);
  if (!eligibleWorkers.some(w => String(w.ID) === String(currentUser.id))) {
    eligibleWorkers.unshift({
      ID: currentUser.id,
      "First Name": currentUser.firstName,
      "Last Name": currentUser.lastName,
      Responcibility: currentUser.authority,
      Shakha: currentUser.shakha
    });
  }

  eligibleWorkers.forEach(w => {
    const opt = document.createElement('option');
    opt.value = String(w.ID);
    const fullName = `${w['First Name']} ${w['Last Name'] || ""}`.trim();
    opt.textContent = `${fullName} — ${getRoleName(w.Responcibility)}`;
    sel.appendChild(opt);
  });

  if (Array.from(sel.options).some(o => o.value === prevVal)) {
    sel.value = prevVal;
  } else {
    sel.value = String(currentUser.id);
  }
}

function shiftPravasMonth(delta) {
  const mSel = document.getElementById('pravasMatrixMonthSelect');
  const ySel = document.getElementById('pravasMatrixYearSelect');
  if (!mSel || !ySel) return;

  let m = parseInt(mSel.value, 10) + delta;
  let y = parseInt(ySel.value, 10);

  if (m < 0) {
    m = 11;
    y -= 1;
  } else if (m > 11) {
    m = 0;
    y += 1;
  }

  if (!Array.from(ySel.options).some(o => parseInt(o.value, 10) === y)) {
    const opt = document.createElement('option');
    opt.value = String(y);
    opt.textContent = String(y);
    ySel.appendChild(opt);
  }

  mSel.value = String(m);
  ySel.value = String(y);

  const monthIsoStart = `${y}-${String(m + 1).padStart(2, '0')}-01`;
  ensureArchiveLogsIfNeeded(monthIsoStart).then(() => renderPravasModule());
}

function selectPravasDayFromMatrix(isoDate) {
  const todayIso = getTodayIsoIST();
  if (isoDate > todayIso) return;

  const dateInput = document.getElementById('pravasDateInput');
  const formCard = document.getElementById('pravasFormCard');
  if (dateInput && formCard && !formCard.classList.contains('hidden')) {
    dateInput.value = isoDate;
    const existing = (appData.pravasLogs || []).find(
      p => String(p.ActorID).trim() === String(currentUser.id).trim() && normalizeClientDate(p.Date) === isoDate
    );
    const shakhaSel = document.getElementById('pravasVisitedShakhaSelect');
    const notesBox = document.getElementById('pravasNotesInput');
    if (existing) {
      if (shakhaSel) shakhaSel.value = String(existing.VisitedShakha || "").trim();
      if (notesBox) notesBox.value = String(existing.Notes || "").trim();
    } else {
      if (notesBox) notesBox.value = "";
    }
    formCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function renderPravasModule() {
  if (!currentUser) return;
  const admin = isNagarAdmin();
  const pravasUser = isPravasEligibleUser();
  if (!admin && !pravasUser) return;

  populatePravasAdminSelector();

  const adminSel = document.getElementById('pravasAdminAuthorityFilter');
  const viewedActorId = (admin && adminSel && adminSel.value)
    ? String(adminSel.value).trim()
    : String(currentUser.id).trim();

  const formCard = document.getElementById('pravasFormCard');
  if (formCard) {
    const showForm = pravasUser && (viewedActorId === String(currentUser.id).trim());
    formCard.classList.toggle('hidden', !showForm);
  }

  const actorBadge = document.getElementById('pravasActorBadge');
  if (actorBadge) {
    actorBadge.textContent = `${currentUser.name} • ${currentUser.authorityName || getRoleName(currentUser.authority)}`;
  }

  const monthIdx = parseInt(document.getElementById('pravasMatrixMonthSelect')?.value || String(new Date().getMonth()), 10);
  const yearNum = parseInt(document.getElementById('pravasMatrixYearSelect')?.value || String(new Date().getFullYear()), 10);
  const monthPrefix = `${yearNum}-${String(monthIdx + 1).padStart(2, '0')}`;

  const allLogs = appData.pravasLogs || [];
  const actorMonthLogs = allLogs.filter(p =>
    String(p.ActorID || "").trim() === viewedActorId &&
    normalizeClientDate(p.Date).startsWith(monthPrefix)
  );

  const logsByDate = {};
  actorMonthLogs.forEach(entry => {
    const dt = normalizeClientDate(entry.Date);
    if (!logsByDate[dt]) logsByDate[dt] = [];
    logsByDate[dt].push(entry);
  });

  const grid = document.getElementById('pravasPnlMatrixGrid');
  if (grid) {
    grid.innerHTML = "";
    const firstDayWeekday = new Date(yearNum, monthIdx, 1).getDay();
    const daysInMonth = new Date(yearNum, monthIdx + 1, 0).getDate();
    const todayIso = getTodayIsoIST();

    let greenDaysCount = 0;
    let redDaysCount = 0;

    for (let blank = 0; blank < firstDayWeekday; blank++) {
      const emptyCell = document.createElement('div');
      emptyCell.className = "min-h-[68px] sm:min-h-[82px] rounded-lg bg-stone-50/50 border border-dashed border-stone-200";
      grid.appendChild(emptyCell);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const isoDate = `${yearNum}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayEntries = logsByDate[isoDate] || [];
      const isFuture = isoDate > todayIso;
      const isToday = isoDate === todayIso;
      const hasVisited = dayEntries.length > 0;

      let cellClasses = "";
      let statusTag = "";
      let bodyHtml = "";

      if (hasVisited) {
        greenDaysCount++;
        cellClasses = "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700 shadow-sm cursor-pointer";
        statusTag = `<span class="text-[9px] sm:text-[10px] bg-white/20 px-1.5 py-0.2 rounded font-bold">प्रवास ✓</span>`;
        const shakhaNames = dayEntries.map(e => e.VisitedShakha).join(", ");
        const hasNotes = dayEntries.some(e => String(e.Notes || "").trim() !== "");
        bodyHtml = `
          <p class="text-[10px] sm:text-[11px] font-bold leading-tight line-clamp-2 mt-1" title="${shakhaNames}">🚩 ${shakhaNames}</p>
          ${hasNotes ? `<span class="text-[9px] text-emerald-100 mt-0.5 inline-block"><i class="fa-solid fa-note-sticky"></i> टिप्पणी</span>` : ""}
        `;
      } else if (!isFuture) {
        redDaysCount++;
        cellClasses = "bg-rose-600 hover:bg-rose-700 text-white border-rose-700 shadow-sm cursor-pointer";
        statusTag = `<span class="text-[9px] sm:text-[10px] bg-black/20 px-1.5 py-0.2 rounded font-bold">अप्रवास</span>`;
        bodyHtml = `<p class="text-[10px] text-rose-100 mt-1.5 font-semibold">प्रवास दर्ज नहीं</p>`;
      } else {
        cellClasses = "bg-stone-100 text-stone-400 border-stone-200 cursor-default";
        statusTag = `<span class="text-[9px] text-stone-400">आगामी</span>`;
        bodyHtml = "";
      }

      const cell = document.createElement('div');
      cell.className = `min-h-[68px] sm:min-h-[82px] p-1.5 sm:p-2 rounded-lg border transition flex flex-col justify-between ${cellClasses} ${isToday ? 'ring-2 ring-amber-400 ring-offset-1' : ''}`;
      if (!isFuture) {
        cell.onclick = () => selectPravasDayFromMatrix(isoDate);
      }

      cell.innerHTML = `
        <div class="flex items-center justify-between gap-1">
          <span class="font-bold text-xs sm:text-sm">${day}</span>
          ${statusTag}
        </div>
        <div>${bodyHtml}</div>
      `;
      grid.appendChild(cell);
    }

    const elapsedDays = greenDaysCount + redDaysCount;
    const ratePct = elapsedDays > 0 ? Math.round((greenDaysCount / elapsedDays) * 100) : 0;

    document.getElementById('pravasKpiGreenDays').textContent = `${greenDaysCount} दिवस`;
    document.getElementById('pravasKpiRedDays').textContent = `${redDaysCount} दिवस`;
    document.getElementById('pravasKpiRate').textContent = `${ratePct}%`;
    document.getElementById('pravasKpiUniqueShakhas').textContent = `${actorMonthLogs.length} प्रवास`;
  }

  const tbody = document.getElementById('pravasHistoryTbody');
  const countBadge = document.getElementById('pravasLogCountBadge');
  if (tbody) {
    const sortedLogs = [...actorMonthLogs].sort((a, b) => normalizeClientDate(b.Date).localeCompare(normalizeClientDate(a.Date)));
    if (countBadge) countBadge.textContent = `${sortedLogs.length} प्रविष्टियाँ`;

    tbody.innerHTML = "";
    if (sortedLogs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="p-4 text-center text-stone-400">इस माह में कोई प्रवास प्रविष्टि दर्ज नहीं है।</td></tr>';
    } else {
      sortedLogs.forEach(item => {
        const canDelete = admin || String(item.ActorID).trim() === String(currentUser.id).trim();
        const tr = document.createElement('tr');
        tr.className = "hover:bg-orange-50/40";
        tr.innerHTML = `
          <td class="p-2.5 font-bold text-stone-700 whitespace-nowrap">${formatDisplayDate(item.Date)}</td>
          <td class="p-2.5">
            <p class="font-bold text-stone-800">${item.Name || "-"}</p>
            <p class="text-[11px] text-stone-500">${item.AuthorityName || ""}</p>
          </td>
          <td class="p-2.5">
            <span class="bg-emerald-100 text-emerald-900 font-bold px-2.5 py-0.5 rounded text-xs">🚩 ${item.VisitedShakha}</span>
          </td>
          <td class="p-2.5 text-xs text-stone-700 whitespace-pre-line">${item.Notes || '<span class="text-stone-400 italic">कोई टिप्पणी नहीं</span>'}</td>
          <td class="p-2.5 text-center">
            ${canDelete ? `
              <button onclick="deletePravasEntryById(${item.PravasID})" class="text-xs bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold px-2.5 py-1 rounded border border-rose-200 transition">
                <i class="fa-solid fa-trash"></i>
              </button>
            ` : '-'}
          </td>
        `;
        tbody.appendChild(tr);
      });
    }
  }

  const adminCard = document.getElementById('adminPravasOverviewCard');
  const adminTbody = document.getElementById('adminPravasOverviewTbody');
  if (adminCard && adminTbody) {
    adminCard.classList.toggle('hidden', !admin);
    if (admin) {
      const todayIso = getTodayIsoIST();
      const daysInMonth = new Date(yearNum, monthIdx + 1, 0).getDate();
      let elapsedDaysInMonth = 0;
      for (let d = 1; d <= daysInMonth; d++) {
        const iso = `${yearNum}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (iso <= todayIso) elapsedDaysInMonth++;
      }

      const eligibleWorkers = (appData.students || []).filter(isStudentPravasEligibleClient);
      adminTbody.innerHTML = "";

      eligibleWorkers.forEach((w, idx) => {
        const wLogs = allLogs.filter(p =>
          String(p.ActorID || "").trim() === String(w.ID).trim() &&
          normalizeClientDate(p.Date).startsWith(monthPrefix)
        );
        const greenSet = new Set(wLogs.map(l => normalizeClientDate(l.Date)));
        const greenCount = greenSet.size;
        const redCount = Math.max(0, elapsedDaysInMonth - greenCount);
        const visitedList = Array.from(new Set(wLogs.map(l => l.VisitedShakha))).join(", ") || "-";

        const tr = document.createElement('tr');
        tr.className = "hover:bg-orange-50/40 cursor-pointer";
        tr.onclick = () => {
          if (adminSel) {
            adminSel.value = String(w.ID);
            renderPravasModule();
          }
        };
        tr.innerHTML = `
          <td class="p-2.5 text-center font-bold text-stone-500">${idx + 1}</td>
          <td class="p-2.5 font-bold text-stone-800">${w['First Name']} ${w['Last Name'] || ""}</td>
          <td class="p-2.5 text-xs font-semibold text-saffron-900">${getRoleName(w.Responcibility)}</td>
          <td class="p-2.5 text-center"><span class="bg-emerald-100 text-emerald-800 font-bold px-2.5 py-0.5 rounded-full text-xs">${greenCount}</span></td>
          <td class="p-2.5 text-center"><span class="bg-rose-100 text-rose-800 font-bold px-2.5 py-0.5 rounded-full text-xs">${redCount}</span></td>
          <td class="p-2.5 text-xs text-stone-600">${visitedList}</td>
        `;
        adminTbody.appendChild(tr);
      });
    }
  }
}

async function submitPravasEntry() {
  const dateVal = document.getElementById('pravasDateInput').value;
  const visitedShakha = document.getElementById('pravasVisitedShakhaSelect').value;
  const notes = document.getElementById('pravasNotesInput').value.trim();

  if (!visitedShakha) {
    alert("कृपया प्रवास की गई शाखा का चयन करें।");
    return;
  }

  const btn = document.getElementById('pravasSubmitBtn');
  btn.disabled = true;
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> सहेजा जा रहा है...';
  showNotice("शाखा प्रवास विवरण सुरक्षित किया जा रहा है...", "info");

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "savePravas",
        pravasData: {
          date: dateVal,
          visitedShakha: visitedShakha,
          notes: notes
        },
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      if (resp.savedEntry) {
        const idx = (appData.pravasLogs || []).findIndex(
          p => String(p.PravasID).trim() === String(resp.savedEntry.PravasID).trim()
        );
        if (idx >= 0) {
          appData.pravasLogs[idx] = resp.savedEntry;
        } else {
          appData.pravasLogs.push(resp.savedEntry);
        }
        saveAppDataSnapshot(currentUser.id, appData);
      }
      showNotice(resp.message, "success");
      document.getElementById('pravasNotesInput').value = "";
      renderPravasModule();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> प्रवास सुरक्षित करें';
  }
}

async function deletePravasEntryById(pravasId) {
  if (!confirm("क्या आप सचमुच इस प्रवास प्रविष्टि को हटाना चाहते हैं?")) return;
  showNotice("प्रवास प्रविष्टि हटाई जा रही है...", "info");

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "deletePravas",
        pravasId: pravasId,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      appData.pravasLogs = (appData.pravasLogs || []).filter(
        p => String(p.PravasID).trim() !== String(pravasId).trim()
      );
      saveAppDataSnapshot(currentUser.id, appData);
      showNotice(resp.message, "success");
      renderPravasModule();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

function sharePravasOnWhatsApp() {
  const dateVal = document.getElementById('pravasDateInput').value || getTodayIsoIST();
  const visitedShakha = document.getElementById('pravasVisitedShakhaSelect').value || "-";
  const notes = document.getElementById('pravasNotesInput').value.trim();

  let msg = `🚩 *राष्ट्रीय स्वयंसेवक संघ - जोधपुर नगर*\n` +
    `*शाखा प्रवास प्रतिवेदन*\n` +
    `👤 *प्रवासी अधिकारी:* ${currentUser.name} (${currentUser.authorityName || getRoleName(currentUser.authority)})\n` +
    `📅 *दिनांक:* ${formatDisplayDate(dateVal)}\n` +
    `📍 *प्रवासित शाखा:* ${visitedShakha}\n`;

  if (notes) msg += `📝 *विवरण / टिप्पणी:* ${notes}`;

  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank");
}

async function exportPravasExcel() {
  if (!isNagarAdmin()) return;
  try {
    await ensureSheetJsLoaded();
  } catch (e) {
    alert("Excel लाइब्रेरी लोड नहीं हो सकी। कृपया इंटरनेट जांचें।");
    return;
  }

  const monthIdx = parseInt(document.getElementById('pravasMatrixMonthSelect')?.value || String(new Date().getMonth()), 10);
  const yearNum = parseInt(document.getElementById('pravasMatrixYearSelect')?.value || String(new Date().getFullYear()), 10);
  const monthPrefix = `${yearNum}-${String(monthIdx + 1).padStart(2, '0')}`;

  const monthLogs = (appData.pravasLogs || []).filter(p => normalizeClientDate(p.Date).startsWith(monthPrefix));

  const logRows = monthLogs.map((p, idx) => ({
    "Sr_No": idx + 1,
    "Date": formatDisplayDate(p.Date),
    "Authority_Name": p.Name || "",
    "Dayitva": p.AuthorityName || "",
    "Home_Shakha": p.HomeShakha || "",
    "Visited_Shakha": p.VisitedShakha || "",
    "Notes": p.Notes || "",
    "Time": p.Time || ""
  }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(logRows), "Pravas_Logs");
  XLSX.writeFile(wb, `RSS_Jodhpur_Pravas_${monthPrefix}.xlsx`);
  showNotice("शाखा प्रवास की Excel (.xlsx) रिपोर्ट डाउनलोड हो गई है।", "success");
}

// ==========================================
// 4. DAILY SHAKHA ATTENDANCE (OPTIMISTIC STATE)
// ==========================================
function renderAttendanceList() {
  const selectedShakha = document.getElementById('attendanceShakhaSelect').value || currentUser.shakha;
  const selectedDate = document.getElementById('attendanceDateInput').value || getTodayIsoIST();

  document.getElementById('shakhaNameTitle').textContent = selectedShakha;
  document.getElementById('selectedAttDateLabel').textContent = formatDisplayDate(selectedDate);

  const searchTerm = (document.getElementById('studentSearchInput').value || "").trim().toLowerCase();
  let shakhaStudents = appData.students.filter(s => String(s.Shakha || "").trim() === selectedShakha.trim());

  if (searchTerm) {
    shakhaStudents = shakhaStudents.filter(s => {
      const fn = (s['First Name'] || "").toLowerCase();
      const ln = (s['Last Name'] || "").toLowerCase();
      const sn = (s.SecondaryName || "").toLowerCase();
      const ph = String(s.Phone || "");
      return fn.includes(searchTerm) || ln.includes(searchTerm) || sn.includes(searchTerm) || ph.includes(searchTerm);
    });
  }

  const tbody = document.getElementById('attendanceTbody');
  tbody.innerHTML = "";

  const markedEmails = new Set(
    (appData.attendanceLogs || [])
      .filter(a => String(a.Shakha || "").trim() === selectedShakha.trim() && normalizeClientDate(a.Date) === selectedDate)
      .map(a => String(a.Email || "").trim().toLowerCase())
  );

  shakhaStudents.forEach((student, idx) => {
    const isPresent = markedEmails.has(String(student.Email || "").trim().toLowerCase());

    const tr = document.createElement('tr');
    tr.className = "hover:bg-orange-50/40 transition duration-150";
    tr.innerHTML = `
      <td class="p-3 text-center text-stone-500 font-bold">${idx + 1}</td>
      <td class="p-3">
        <span class="font-bold text-stone-800 text-sm">
          ${student.SecondaryName ? student.SecondaryName : student['First Name']} ${student['Last Name'] || ""}
        </span>
        <div class="text-xs text-stone-400 font-normal sm:hidden mt-0.5">
          ${getRoleName(student.Responcibility)} • ${student.Phone || ""}
        </div>
      </td>
      <td class="p-3 hidden md:table-cell text-xs font-semibold text-stone-600">
        <span class="bg-stone-100 px-2 py-0.5 rounded text-stone-700">${getRoleName(student.Responcibility)}</span>
      </td>
      <td class="p-3 hidden sm:table-cell text-xs text-stone-600 font-mono">${student.Phone || "-"}</td>
      <td class="p-3 text-center">
        <input type="checkbox" 
               data-id="${student.ID}" 
               data-email="${student.Email}" 
               data-name="${student.SecondaryName || student['First Name']}" 
               class="att-checkbox w-5 h-5 accent-saffron-600 cursor-pointer" 
               ${isPresent ? 'checked' : ''}>
      </td>
    `;
    tbody.appendChild(tr);
  });

  updateCounter();
}

function normalizeClientDate(raw) {
  if (!raw) return "";
  const s = String(raw).trim();
  if (s.includes("/")) {
    const parts = s.split("/");
    if (parts.length === 3) {
      let m = parts[0].padStart(2, "0");
      let d = parts[1].padStart(2, "0");
      let y = parts[2];
      if (y.length === 2) y = "20" + y;
      return `${y}-${m}-${d}`;
    }
  }
  return s.split("T")[0];
}

function toggleAllAttendance(status) {
  document.querySelectorAll('.att-checkbox').forEach(cb => cb.checked = status);
  updateCounter();
}

function updateCounter() {
  const all = document.querySelectorAll('.att-checkbox');
  const checked = document.querySelectorAll('.att-checkbox:checked');
  const el = document.getElementById('attendanceCounter');
  if (el) el.textContent = `उपस्थिति: ${checked.length} / ${all.length}`;
}

document.addEventListener('change', (e) => {
  if (e.target.classList.contains('att-checkbox')) updateCounter();
  if (e.target.classList.contains('baithak-checkbox')) updateBaithakCounter();
});

function getOfflineQueue() {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || "[]");
  } catch (e) {
    return [];
  }
}

function saveOfflineQueue(queue) {
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  updateOfflineStatusBar();
}

function updateOfflineStatusBar() {
  const bar = document.getElementById('offlineStatusBar');
  const txt = document.getElementById('offlineStatusText');
  const btn = document.getElementById('syncOfflineQueueBtn');
  const cnt = document.getElementById('offlineQueueCount');
  if (!bar) return;

  const queue = getOfflineQueue();
  const isOffline = !navigator.onLine;

  if (isOffline || queue.length > 0) {
    bar.classList.remove('hidden');
    if (isOffline) {
      txt.innerHTML = `<i class="fa-solid fa-plane-slash text-rose-700 mr-1"></i> इंटरनेट संपर्क नहीं है — भरी गई उपस्थिति फ़ोन में सुरक्षित रहेगी और नेटवर्क आते ही सिंक हो जाएगी।`;
      btn.classList.add('hidden');
    } else {
      txt.innerHTML = `<i class="fa-solid fa-cloud-arrow-up text-saffron-700 mr-1"></i> ऑफ़लाइन भरी गई उपस्थिति सिंक के लिए तैयार है:`;
      cnt.textContent = queue.length;
      btn.classList.remove('hidden');
    }
  } else {
    bar.classList.add('hidden');
  }
}

async function syncOfflineQueueNow() {
  if (!navigator.onLine) return;
  const queue = getOfflineQueue();
  if (queue.length === 0) return;

  showNotice(`ऑफ़लाइन उपस्थिति सिंक हो रही है (${queue.length})...`, "info");
  const remaining = [];

  for (const item of queue) {
    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(item)
      });
      const resp = await res.json();
      if (!resp.success) remaining.push(item);
    } catch (e) {
      remaining.push(item);
    }
  }

  saveOfflineQueue(remaining);
  if (remaining.length === 0) {
    showNotice("सभी ऑफ़लाइन उपस्थिति रिकॉर्ड सफलतापूर्वक Google Sheet में सिंक हो गए!", "success");
    loadDataFromBackend(false);
  }
}

async function submitAttendance() {
  const shakha = document.getElementById('attendanceShakhaSelect').value;
  const targetDate = document.getElementById('attendanceDateInput').value || getTodayIsoIST();
  const checkedBoxes = document.querySelectorAll('.att-checkbox:checked');
  const records = [];

  checkedBoxes.forEach(cb => {
    records.push({
      id: cb.dataset.id,
      name: cb.dataset.name,
      email: cb.dataset.email,
      shakha: shakha
    });
  });

  if (records.length === 0) {
    if (!confirm(`दिनांक ${formatDisplayDate(targetDate)} के लिए किसी स्वयंसेवक पर टिक नहीं है। क्या आप शून्य उपस्थिति से ओवरराइट करना चाहते हैं?`)) return;
  }

  const payload = {
    action: "markAttendance",
    records: records,
    shakha: shakha,
    targetDate: targetDate,
    authorId: currentUser.id
  };

  if (!navigator.onLine) {
    const q = getOfflineQueue().filter(x => !(x.shakha === shakha && x.targetDate === targetDate));
    q.push(payload);
    saveOfflineQueue(q);
    showNotice(`ऑफ़लाइन सुरक्षित: ${shakha} (${formatDisplayDate(targetDate)}) की ${records.length} उपस्थिति फ़ोन में सहेजी गई। नेटवर्क आते ही सिंक होगी।`, "success");
    return;
  }

  showNotice("उपस्थिति सुरक्षित की जा रही है...", "info");

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    });
    const resp = await res.json();
    if (resp.success) {
      appData.attendanceLogs = (appData.attendanceLogs || []).filter(
        a => !(String(a.Shakha || "").trim().toLowerCase() === shakha.trim().toLowerCase() && normalizeClientDate(a.Date) === targetDate)
      );
      const newRows = Array.isArray(resp.savedRecords)
        ? resp.savedRecords
        : records.map(r => ({ ID: r.name, Email: r.email, Shakha: shakha, Date: targetDate, Time: "" }));
      appData.attendanceLogs.push(...newRows);
      saveAppDataSnapshot(currentUser.id, appData);

      showNotice(resp.message, "success");
      renderAttendanceList();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    const q = getOfflineQueue().filter(x => !(x.shakha === shakha && x.targetDate === targetDate));
    q.push(payload);
    saveOfflineQueue(q);
    showNotice("नेटवर्क अवरोध के कारण उपस्थिति ऑफ़लाइन कतार में सुरक्षित कर ली गई है।", "info");
  }
}

function shareAttendanceOnWhatsApp() {
  const shakha = document.getElementById('attendanceShakhaSelect').value || currentUser.shakha;
  const targetDate = document.getElementById('attendanceDateInput').value || getTodayIsoIST();
  const displayDate = formatDisplayDate(targetDate);

  const allBoxes = Array.from(document.querySelectorAll('.att-checkbox'));
  const presentNames = [];
  const absentNames = [];

  allBoxes.forEach(cb => {
    if (cb.checked) presentNames.push(cb.dataset.name);
    else absentNames.push(cb.dataset.name);
  });

  const text = `🚩 *राष्ट्रीय स्वयंसेवक संघ - जोधपुर नगर*\n` +
    `*शाखा:* ${shakha} | *दिनांक:* ${displayDate}\n` +
    `📊 *कुल संख्या:* ${allBoxes.length} | ✅ *उपस्थित:* ${presentNames.length} | ❌ *अनुपस्थित:* ${absentNames.length}\n\n` +
    `*उपस्थित स्वयंसेवक:* ${presentNames.length > 0 ? presentNames.join(", ") : "कोई नहीं"}\n\n` +
    `*अनुपस्थित स्वयंसेवक:* ${absentNames.length > 0 ? absentNames.join(", ") : "कोई नहीं"}`;

  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank");
}

async function sendMyOwnReportMail() {
  if (!confirm(`क्या आप "${currentUser.shakha}" शाखा की आज की उपस्थिति रिपोर्ट केवल अपनी ईमेल आईडी (${currentUser.email}) पर भेजना चाहते हैं?`)) return;
  showNotice("आपका प्रतिवेदन आपके ईमेल पर भेजा जा रहा है...", "info");

  try {
    const res = await fetch(`${API_URL}?action=sendMyReport&authorId=${encodeURIComponent(currentUser.id)}&_t=${Date.now()}`);
    const resp = await res.json();
    if (resp.success) {
      showNotice(resp.message, "success");
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("ईमेल भेजने में त्रुटि: " + err.message, "error");
  }
}

async function triggerCombinedNagarMail() {
  if (!isNagarAdmin()) return;
  if (!confirm("क्या आप समस्त नगर की संयुक्त उपस्थिति रिपोर्ट प्रशासकों (3, 4 व 17) को भेजना चाहते हैं?")) return;
  showNotice("संयुक्त नगर प्रतिवेदन भेजा जा रहा है...", "info");

  try {
    const res = await fetch(`${API_URL}?action=triggerCombinedMail&authorId=${encodeURIComponent(currentUser.id)}&_t=${Date.now()}`);
    const resp = await res.json();
    if (resp.success) {
      showNotice(resp.message, "success");
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

// ==========================================
// 5. WEDNESDAY SAPTAHIK BAITHAK (ADMINS 3, 4, 17 ONLY)
// ==========================================
function switchBaithakSubView(viewName) {
  const isMark = viewName === 'mark';
  document.getElementById('baithakSubView-mark').classList.toggle('hidden', !isMark);
  document.getElementById('baithakSubView-analytics').classList.toggle('hidden', isMark);

  document.getElementById('baithakSubBtn-mark').className = isMark
    ? "px-4 py-2 rounded-lg bg-saffron-600 text-white shadow-sm transition flex items-center gap-1.5"
    : "px-4 py-2 rounded-lg text-stone-600 hover:text-stone-900 transition flex items-center gap-1.5";

  document.getElementById('baithakSubBtn-analytics').className = !isMark
    ? "px-4 py-2 rounded-lg bg-saffron-600 text-white shadow-sm transition flex items-center gap-1.5"
    : "px-4 py-2 rounded-lg text-stone-600 hover:text-stone-900 transition flex items-center gap-1.5";

  if (isMark) renderBaithakAttendanceList();
  else renderBaithakAnalytics();
}

function getExpectedBaithakAuthorities() {
  return (appData.students || [])
    .filter(st => {
      const roleId = parseInt(st.Responcibility, 10);
      return !isNaN(roleId) && !BAITHAK_EXCLUDED_ROLES.includes(roleId);
    })
    .sort((a, b) => {
      const rA = parseInt(a.Responcibility, 10);
      const rB = parseInt(b.Responcibility, 10);
      if (rA !== rB) return rA - rB;
      return String(a.Shakha || "").localeCompare(String(b.Shakha || ""));
    });
}

function renderBaithakAttendanceList() {
  if (!isNagarAdmin()) return;
  const tbody = document.getElementById('baithakTbody');
  const dateInput = document.getElementById('baithakDateInput');
  const dayWarn = document.getElementById('baithakDayWarning');
  if (!tbody || !dateInput) return;

  const selectedDate = dateInput.value || getLatestWednesdayIsoIST();
  const dObj = new Date(selectedDate + "T00:00:00");
  const isWed = !isNaN(dObj.getTime()) && dObj.getDay() === 3;
  if (dayWarn) {
    dayWarn.classList.toggle('hidden', isWed);
  }

  const search = (document.getElementById('baithakSearchInput')?.value || "").trim().toLowerCase();
  let expectedList = getExpectedBaithakAuthorities();

  if (search) {
    expectedList = expectedList.filter(st => {
      const fullName = `${st['First Name']} ${st['Last Name'] || ""} ${st.SecondaryName || ""}`.toLowerCase();
      const roleLabel = getRoleName(st.Responcibility).toLowerCase();
      const shakha = String(st.Shakha || "").toLowerCase();
      return fullName.includes(search) || roleLabel.includes(search) || shakha.includes(search);
    });
  }

  const markedIds = new Set(
    (appData.saptahikBaithak || [])
      .filter(r => normalizeClientDate(r.Date) === selectedDate)
      .map(r => String(r.ID || "").trim())
  );

  tbody.innerHTML = "";
  expectedList.forEach((st, idx) => {
    const isPresent = markedIds.has(String(st.ID).trim());
    const fullName = `${st['First Name']} ${st['Last Name'] || ""}`.trim();
    const roleName = getRoleName(st.Responcibility);

    const tr = document.createElement('tr');
    tr.className = "hover:bg-orange-50/40 transition";
    tr.innerHTML = `
      <td class="p-3 text-center text-stone-500 font-bold">${idx + 1}</td>
      <td class="p-3">
        <span class="font-bold text-stone-800 text-sm">${fullName}</span>
        <div class="text-xs text-stone-500 sm:hidden">${roleName} • ${st.Shakha || "नगर"}</div>
      </td>
      <td class="p-3 hidden sm:table-cell text-xs font-bold text-saffron-900">
        <span class="bg-orange-100 px-2.5 py-0.5 rounded">${roleName}</span>
      </td>
      <td class="p-3 hidden md:table-cell text-xs text-stone-600 font-semibold">${st.Shakha || "-"}</td>
      <td class="p-3 hidden lg:table-cell text-xs font-mono text-stone-600">${st.Phone || "-"}</td>
      <td class="p-3 text-center">
        <input type="checkbox"
               data-id="${st.ID}"
               data-name="${fullName}"
               data-email="${st.Email || ""}"
               data-shakha="${st.Shakha || ""}"
               data-roleid="${st.Responcibility}"
               data-rolename="${roleName}"
               class="baithak-checkbox w-5 h-5 accent-saffron-600 cursor-pointer"
               ${isPresent ? 'checked' : ''}>
      </td>
    `;
    tbody.appendChild(tr);
  });

  updateBaithakCounter();
}

function toggleAllBaithak(status) {
  document.querySelectorAll('.baithak-checkbox').forEach(cb => cb.checked = status);
  updateBaithakCounter();
}

function updateBaithakCounter() {
  const all = document.querySelectorAll('.baithak-checkbox');
  const checked = document.querySelectorAll('.baithak-checkbox:checked');
  const el = document.getElementById('baithakAttendanceCounter');
  if (el) el.textContent = `बैठक उपस्थिति: ${checked.length} / ${all.length}`;
}

async function submitSaptahikBaithak() {
  if (!isNagarAdmin()) return;
  const targetDate = document.getElementById('baithakDateInput').value || getLatestWednesdayIsoIST();
  const checkedBoxes = document.querySelectorAll('.baithak-checkbox:checked');
  const records = [];

  checkedBoxes.forEach(cb => {
    records.push({
      id: cb.dataset.id,
      name: cb.dataset.name,
      email: cb.dataset.email,
      shakha: cb.dataset.shakha,
      authorityId: cb.dataset.roleid,
      authorityName: cb.dataset.rolename
    });
  });

  if (records.length === 0) {
    if (!confirm(`दिनांक ${formatDisplayDate(targetDate)} की साप्ताहिक बैठक में किसी दायित्वधारी पर टिक नहीं है। क्या आप शून्य उपस्थिति सुरक्षित करना चाहते हैं?`)) return;
  }

  showNotice("बुधवार साप्ताहिक बैठक उपस्थिति सुरक्षित की जा रही है...", "info");
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "markSaptahikBaithak",
        records: records,
        targetDate: targetDate,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      appData.saptahikBaithak = (appData.saptahikBaithak || []).filter(
        r => normalizeClientDate(r.Date) !== targetDate
      );
      const savedList = Array.isArray(resp.savedRecords)
        ? resp.savedRecords
        : records.map(r => ({
            ID: r.id,
            Name: r.name,
            Email: r.email,
            Shakha: r.shakha,
            AuthorityID: r.authorityId,
            AuthorityName: r.authorityName,
            Date: targetDate,
            Time: ""
          }));
      appData.saptahikBaithak.push(...savedList);
      saveAppDataSnapshot(currentUser.id, appData);

      showNotice(resp.message, "success");
      renderBaithakAttendanceList();
      renderBaithakAnalytics();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

function shareBaithakOnWhatsApp() {
  const targetDate = document.getElementById('baithakDateInput').value || getLatestWednesdayIsoIST();
  const displayDate = formatDisplayDate(targetDate);
  const allBoxes = Array.from(document.querySelectorAll('.baithak-checkbox'));
  const presentList = [];
  const absentList = [];

  allBoxes.forEach(cb => {
    const entry = `${cb.dataset.name} (${cb.dataset.rolename})`;
    if (cb.checked) presentList.push(entry);
    else absentList.push(entry);
  });

  const text = `🚩 *राष्ट्रीय स्वयंसेवक संघ - जोधपुर नगर*\n` +
    `*बुधवार साप्ताहिक बैठक उपस्थिति* | *दिनांक:* ${displayDate}\n` +
    `📊 *कुल अपेक्षित:* ${allBoxes.length} | ✅ *उपस्थित:* ${presentList.length} | ❌ *अनुपस्थित:* ${absentList.length}\n\n` +
    `*उपस्थित दायित्वधारी:*\n${presentList.length > 0 ? presentList.join("\n") : "कोई नहीं"}\n\n` +
    `*अनुपस्थित दायित्वधारी:*\n${absentList.length > 0 ? absentList.join("\n") : "कोई नहीं"}`;

  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank");
}

function setBaithakQuickRange(days) {
  const toEl = document.getElementById('baithakToDate');
  const fromEl = document.getElementById('baithakFromDate');
  if (!toEl || !fromEl) return;
  toEl.value = getTodayIsoIST();
  fromEl.value = getPastIsoDate(days);
  renderBaithakAnalytics();
}

function getFilteredBaithakData() {
  const fromDate = document.getElementById('baithakFromDate')?.value || getPastIsoDate(30);
  const toDate = document.getElementById('baithakToDate')?.value || getTodayIsoIST();

  const expectedList = getExpectedBaithakAuthorities();
  const logs = (appData.saptahikBaithak || []).filter(r => {
    const d = normalizeClientDate(r.Date);
    return d && d >= fromDate && d <= toDate;
  });

  const meetingDates = Array.from(new Set(logs.map(r => normalizeClientDate(r.Date)))).sort();
  return { fromDate, toDate, expectedList, logs, meetingDates };
}

function renderBaithakAnalytics() {
  if (!isNagarAdmin()) return;
  const { fromDate, toDate, expectedList, logs, meetingDates } = getFilteredBaithakData();

  const totalExpected = expectedList.length;
  const totalMeetings = meetingDates.length;
  const avgPresent = totalMeetings > 0 ? (logs.length / totalMeetings).toFixed(1) : "0";
  const avgRate = (totalExpected > 0 && totalMeetings > 0)
    ? ((parseFloat(avgPresent) / totalExpected) * 100).toFixed(1)
    : "0";

  const kpiExp = document.getElementById('baithakKpiExpected');
  const kpiMet = document.getElementById('baithakKpiMeetings');
  const kpiAvg = document.getElementById('baithakKpiAvgPresent');
  const kpiRate = document.getElementById('baithakKpiAvgRate');

  if (kpiExp) kpiExp.textContent = totalExpected;
  if (kpiMet) kpiMet.textContent = totalMeetings;
  if (kpiAvg) kpiAvg.textContent = avgPresent;
  if (kpiRate) kpiRate.textContent = `${avgRate}%`;

  const tbody = document.getElementById('baithakSummaryTbody');
  if (tbody) {
    tbody.innerHTML = "";
    expectedList.forEach((st, idx) => {
      const attendedDates = new Set(
        logs.filter(l => String(l.ID || "").trim() === String(st.ID).trim()).map(l => normalizeClientDate(l.Date))
      );
      const attendedCount = attendedDates.size;
      const pct = totalMeetings > 0 ? Math.round((attendedCount / totalMeetings) * 100) : 0;
      const badgeClass = pct >= 80
        ? "bg-emerald-100 text-emerald-800"
        : (pct >= 50 ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-700");

      const tr = document.createElement('tr');
      tr.className = "hover:bg-orange-50/30";
      tr.innerHTML = `
        <td class="p-2.5 text-center font-bold text-stone-500">${idx + 1}</td>
        <td class="p-2.5 font-bold text-stone-800">${st['First Name']} ${st['Last Name'] || ""}</td>
        <td class="p-2.5 text-xs font-semibold text-saffron-900">${getRoleName(st.Responcibility)}</td>
        <td class="p-2.5 text-xs text-stone-600">${st.Shakha || "-"}</td>
        <td class="p-2.5 text-center font-bold text-emerald-700">${attendedCount} / ${totalMeetings}</td>
        <td class="p-2.5 text-center"><span class="${badgeClass} font-bold px-2.5 py-0.5 rounded-full text-xs">${pct}%</span></td>
      `;
      tbody.appendChild(tr);
    });
  }

  const c1El = document.getElementById('baithakChart1');
  if (c1El && typeof Chart !== "undefined") {
    if (baithakChart1Instance) baithakChart1Instance.destroy();
    const labels = meetingDates.map(d => formatDisplayDate(d));
    const counts = meetingDates.map(d => {
      const idsForDate = new Set(logs.filter(l => normalizeClientDate(l.Date) === d).map(l => String(l.ID)));
      return idsForDate.size;
    });

    baithakChart1Instance = new Chart(c1El.getContext('2d'), {
      type: 'bar',
      data: {
        labels: labels.length > 0 ? labels : ["कोई बैठक दर्ज नहीं"],
        datasets: [{
          label: 'उपस्थित दायित्वधारी संख्या',
          data: counts.length > 0 ? counts : [0],
          backgroundColor: '#ea580c',
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { beginAtZero: true, max: Math.max(totalExpected, 5) } }
      }
    });
  }

  const c2El = document.getElementById('baithakChart2');
  if (c2El && typeof Chart !== "undefined") {
    if (baithakChart2Instance) baithakChart2Instance.destroy();
    const roleGroups = {};
    expectedList.forEach(st => {
      const rName = getRoleName(st.Responcibility);
      if (!roleGroups[rName]) roleGroups[rName] = { expectedSlots: 0, attendedSlots: 0 };
      roleGroups[rName].expectedSlots += totalMeetings;
      const attendedCount = new Set(
        logs.filter(l => String(l.ID || "").trim() === String(st.ID).trim()).map(l => normalizeClientDate(l.Date))
      ).size;
      roleGroups[rName].attendedSlots += attendedCount;
    });

    const roleLabels = Object.keys(roleGroups);
    const roleRates = roleLabels.map(r => {
      const g = roleGroups[r];
      return g.expectedSlots > 0 ? Math.round((g.attendedSlots / g.expectedSlots) * 100) : 0;
    });

    baithakChart2Instance = new Chart(c2El.getContext('2d'), {
      type: 'bar',
      data: {
        labels: roleLabels,
        datasets: [{
          label: 'उपस्थिति प्रतिशत (%)',
          data: roleRates,
          backgroundColor: '#d97706',
          borderRadius: 6
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        scales: { x: { beginAtZero: true, max: 100 } }
      }
    });
  }
}

async function exportBaithakExcel() {
  if (!isNagarAdmin()) return;
  try {
    await ensureSheetJsLoaded();
  } catch (e) {
    alert("Excel लाइब्रेरी लोड नहीं हो सकी। कृपया इंटरनेट जांचें।");
    return;
  }

  const { fromDate, toDate, expectedList, logs, meetingDates } = getFilteredBaithakData();
  const totalMeetings = meetingDates.length;

  const summaryRows = expectedList.map((st, idx) => {
    const attendedDates = new Set(
      logs.filter(l => String(l.ID || "").trim() === String(st.ID).trim()).map(l => normalizeClientDate(l.Date))
    );
    const attended = attendedDates.size;
    const pct = totalMeetings > 0 ? `${Math.round((attended / totalMeetings) * 100)}%` : "0%";
    return {
      "Sr_No": idx + 1,
      "ID": st.ID,
      "Name": `${st['First Name']} ${st['Last Name'] || ""}`.trim(),
      "Dayitva": getRoleName(st.Responcibility),
      "Shakha": st.Shakha || "",
      "Prashikshan": formatPrashikshanLabel(st.Prashikshan),
      "Phone": st.Phone || "",
      "Email": st.Email || "",
      "Attended_Baithaks": attended,
      "Total_Baithaks": totalMeetings,
      "Attendance_Percentage": pct
    };
  });

  const matrixRows = expectedList.map((st, idx) => {
    const row = {
      "Sr_No": idx + 1,
      "Name": `${st['First Name']} ${st['Last Name'] || ""}`.trim(),
      "Dayitva": getRoleName(st.Responcibility),
      "Shakha": st.Shakha || ""
    };
    const attendedSet = new Set(
      logs.filter(l => String(l.ID || "").trim() === String(st.ID).trim()).map(l => normalizeClientDate(l.Date))
    );
    meetingDates.forEach(dt => {
      row[formatDisplayDate(dt)] = attendedSet.has(dt) ? "Present" : "Absent";
    });
    return row;
  });

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  const wsMatrix = XLSX.utils.json_to_sheet(matrixRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, "Baithak_Summary");
  XLSX.utils.book_append_sheet(wb, wsMatrix, "Datewise_Availability");

  XLSX.writeFile(wb, `RSS_Saptahik_Baithak_${fromDate}_to_${toDate}.xlsx`);
  showNotice("बुधवार साप्ताहिक बैठक की Excel (.xlsx) रिपोर्ट डाउनलोड हो गई है।", "success");
}

// ==========================================
// 6. EVENTS, FLYERS & YEARLY CALENDAR + WHATSAPP SHARE
// ==========================================
function switchEventSubView(viewName) {
  const isFlyers = viewName === 'flyers';
  document.getElementById('eventSubView-flyers').classList.toggle('hidden', !isFlyers);
  document.getElementById('eventSubView-calendar').classList.toggle('hidden', isFlyers);

  document.getElementById('subtab-flyers').className = isFlyers
    ? "px-4 py-2 rounded-lg bg-saffron-600 text-white shadow-sm transition flex items-center gap-1.5"
    : "px-4 py-2 rounded-lg text-stone-600 hover:text-stone-900 transition flex items-center gap-1.5";

  document.getElementById('subtab-calendar').className = !isFlyers
    ? "px-4 py-2 rounded-lg bg-saffron-600 text-white shadow-sm transition flex items-center gap-1.5"
    : "px-4 py-2 rounded-lg text-stone-600 hover:text-stone-900 transition flex items-center gap-1.5";

  if (isFlyers) renderEventsFeed();
  else renderYearlyCalendar();
}

function openEventModal(category = 'EVENT_POST', existingEvent = null) {
  const admin = isNagarAdmin();
  if (category === 'YEARLY_CALENDAR' && !admin) {
    alert("वार्षिक कैलेंडर केवल नगर प्रशासकों (3, 4, 17) द्वारा संपादित किया जा सकता है।");
    return;
  }

  document.getElementById('eventModalForm').reset();
  clearSelectedFlyer();

  document.getElementById('evId').value = existingEvent ? existingEvent.EventID : "";
  document.getElementById('evCategory').value = category;

  document.getElementById('eventModalTitle').innerHTML = category === 'YEARLY_CALENDAR'
    ? '<i class="fa-solid fa-calendar-plus text-red-700"></i> वार्षिक कैलेंडर कार्यक्रम'
    : (existingEvent
        ? '<i class="fa-solid fa-pen-to-square text-saffron-600"></i> कार्यक्रम / पोस्टर संपादन'
        : '<i class="fa-solid fa-image text-saffron-600"></i> नया कार्यक्रम / पोस्टर जोड़ें');

  document.getElementById('evAdminScopeControls').classList.toggle('hidden', !admin);
  document.getElementById('evSubAdminScopeDisplay').classList.toggle('hidden', admin);

  if (!admin) {
    document.getElementById('evLockedShakhaName').textContent = currentUser.shakha;
  } else {
    document.querySelector('input[name="evScopeRadio"][value="NAGAR"]').checked = true;
    document.getElementById('evShakhaCheckboxList').classList.add('hidden');
    document.querySelectorAll('.ev-shakha-cb').forEach(cb => cb.checked = false);
  }

  if (existingEvent) {
    document.getElementById('evTitle').value = existingEvent.Title || "";
    document.getElementById('evDate').value = normalizeClientDate(existingEvent.EventDate) || "";
    document.getElementById('evTime').value = existingEvent.EventTime || "07:00";
    document.getElementById('evAddress').value = existingEvent.Address || "";
    document.getElementById('evDescription').value = existingEvent.Description || "";

    if (existingEvent.FlyerUrl) {
      document.getElementById('evExistingFlyerUrl').value = existingEvent.FlyerUrl;
      document.getElementById('evFlyerPreviewImg').src = existingEvent.FlyerUrl;
      document.getElementById('evFlyerPreviewWrap').classList.remove('hidden');
    }

    if (admin) {
      const targetStr = String(existingEvent.TargetShakhas || "ALL").trim();
      if (targetStr === "ALL" || existingEvent.Scope === "NAGAR") {
        document.querySelector('input[name="evScopeRadio"][value="NAGAR"]').checked = true;
        document.getElementById('evShakhaCheckboxList').classList.add('hidden');
      } else {
        document.querySelector('input[name="evScopeRadio"][value="SHAKHA"]').checked = true;
        document.getElementById('evShakhaCheckboxList').classList.remove('hidden');
        const targets = targetStr.split(",").map(s => s.trim().toLowerCase());
        document.querySelectorAll('.ev-shakha-cb').forEach(cb => {
          cb.checked = targets.includes(cb.value.toLowerCase());
        });
      }
    }
  }

  document.getElementById('eventFormModal').classList.remove('hidden');
}

function closeEventModal() {
  document.getElementById('eventFormModal').classList.add('hidden');
}

function toggleEventShakhaCheckboxes() {
  const val = document.querySelector('input[name="evScopeRadio"]:checked').value;
  document.getElementById('evShakhaCheckboxList').classList.toggle('hidden', val !== 'SHAKHA');
}

function handleFlyerFileSelect(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(e) {
    const img = new Image();
    img.onload = function() {
      const canvas = document.createElement('canvas');
      const MAX_WIDTH = 1200;
      let width = img.width;
      let height = img.height;

      if (width > MAX_WIDTH) {
        height = Math.round((height * MAX_WIDTH) / width);
        width = MAX_WIDTH;
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);

      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      pendingFlyerBase64 = dataUrl.split(',')[1];
      pendingFlyerMimeType = 'image/jpeg';

      document.getElementById('evFlyerPreviewImg').src = dataUrl;
      document.getElementById('evFlyerPreviewWrap').classList.remove('hidden');
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function clearSelectedFlyer() {
  pendingFlyerBase64 = "";
  pendingFlyerMimeType = "";
  const fileInput = document.getElementById('evFlyerFile');
  if (fileInput) fileInput.value = "";
  document.getElementById('evExistingFlyerUrl').value = "";
  document.getElementById('evFlyerPreviewImg').src = "";
  document.getElementById('evFlyerPreviewWrap').classList.add('hidden');
}

async function submitEventForm() {
  const admin = isNagarAdmin();
  let scope = "SHAKHA";
  let targetShakhas = currentUser.shakha;

  if (admin) {
    scope = document.querySelector('input[name="evScopeRadio"]:checked').value;
    if (scope === "NAGAR") {
      targetShakhas = "ALL";
    } else {
      const selected = Array.from(document.querySelectorAll('.ev-shakha-cb:checked')).map(cb => cb.value);
      if (selected.length === 0) {
        alert("कृपया कम से कम एक शाखा का चयन करें।");
        return;
      }
      targetShakhas = selected.join(", ");
    }
  }

  const eventPayload = {
    eventId: document.getElementById('evId').value,
    category: document.getElementById('evCategory').value,
    title: document.getElementById('evTitle').value.trim(),
    eventDate: document.getElementById('evDate').value,
    eventTime: document.getElementById('evTime').value || "07:00",
    address: document.getElementById('evAddress').value.trim(),
    description: document.getElementById('evDescription').value.trim(),
    scope: scope,
    targetShakhas: targetShakhas,
    existingFlyerUrl: document.getElementById('evExistingFlyerUrl').value,
    flyerBase64: pendingFlyerBase64,
    flyerMimeType: pendingFlyerMimeType,
    sendImmediately: document.getElementById('evSendNow').checked
  };

  const btn = document.getElementById('evSubmitBtn');
  btn.disabled = true;
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> सहेजा जा रहा है...';
  showNotice("कार्यक्रम और पोस्टर सुरक्षित किया जा रहा है...", "info");

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "saveEvent",
        eventData: eventPayload,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      showNotice(resp.message, "success");
      closeEventModal();
      loadDataFromBackend(false);
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("अनुरोध विफल हुआ: " + err.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "कार्यक्रम सुरक्षित करें";
  }
}

function shareEventOnWhatsApp(eventId) {
  const ev = (appData.events || []).find(x => parseInt(x.EventID, 10) === parseInt(eventId, 10));
  if (!ev) return;

  const scopeLabel = (ev.TargetShakhas === "ALL" || ev.Scope === "NAGAR") ? "समस्त जोधपुर नगर" : `${ev.TargetShakhas} शाखा`;
  let msg = `🚩 *राष्ट्रीय स्वयंसेवक संघ - जोधपुर नगर*\n` +
    `*कार्यक्रम:* ${ev.Title} (${scopeLabel})\n` +
    `📅 *दिनांक:* ${formatDisplayDate(ev.EventDate)} | ⏰ *समय:* ${ev.EventTime || "07:00"}\n` +
    `📍 *स्थान:* ${ev.Address || "-"}\n`;

  if (ev.Description) msg += `\n📝 *विवरण:* ${ev.Description}\n`;
  if (ev.FlyerUrl) msg += `\n🖼️ *पोस्टर देखें:* ${ev.FlyerUrl}`;

  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank");
}

function renderEventsFeed() {
  const grid = document.getElementById('eventsFlyerGrid');
  if (!grid) return;

  const filterVal = document.getElementById('eventShakhaFilter').value || "ALL";
  const admin = isNagarAdmin();
  const subAdmin = isShakhaSubAdminUser();

  let list = [...(appData.events || [])];

  if (filterVal === "NAGAR") {
    list = list.filter(e => String(e.TargetShakhas || "").trim() === "ALL" || e.Scope === "NAGAR");
  } else if (filterVal !== "ALL") {
    list = list.filter(e => {
      const t = String(e.TargetShakhas || "").toLowerCase();
      return t === "all" || t.includes(filterVal.toLowerCase());
    });
  }

  list.sort((a, b) => String(a.EventDate || "").localeCompare(String(b.EventDate || "")));

  if (list.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full bg-white p-8 rounded-xl border border-orange-100 text-center text-stone-500">
        <i class="fa-regular fa-calendar-xmark text-4xl text-orange-300 mb-2"></i>
        <p class="font-bold text-stone-700">अभी कोई कार्यक्रम या पोस्टर उपलब्ध नहीं है।</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = "";
  list.forEach(ev => {
    const isYearly = ev.Category === "YEARLY_CALENDAR";
    const canManage = admin || (subAdmin && !isYearly && String(ev.TargetShakhas || "").trim() === currentUser.shakha.trim());
    const targetBadge = (ev.TargetShakhas === "ALL" || ev.Scope === "NAGAR")
      ? '<span class="bg-red-100 text-red-800 text-[11px] font-bold px-2.5 py-0.5 rounded-full">समस्त जोधपुर नगर</span>'
      : `<span class="bg-orange-100 text-saffron-900 text-[11px] font-bold px-2.5 py-0.5 rounded-full">${ev.TargetShakhas}</span>`;

    const reminderBadge = ev.ReminderSent === "Yes"
      ? '<span class="text-emerald-700 bg-emerald-50 border border-emerald-200 text-[11px] font-bold px-2 py-0.5 rounded"><i class="fa-solid fa-check-double"></i> CC ईमेल प्रेषित</span>'
      : '<span class="text-amber-800 bg-amber-50 border border-amber-200 text-[11px] font-bold px-2 py-0.5 rounded"><i class="fa-regular fa-clock"></i> 12 घंटे पूर्व CC ईमेल</span>';

    const flyerHtml = ev.FlyerUrl
      ? `<div class="flyer-img-container h-52 cursor-pointer" onclick="openFlyerLightbox('${escape(ev.Title)}', '${ev.FlyerUrl}')">
           <img src="${ev.FlyerUrl}" alt="${ev.Title}" class="w-full h-full object-cover">
           <span class="absolute bottom-2 right-2 bg-black/60 text-white text-[10px] px-2 py-0.5 rounded"><i class="fa-solid fa-expand"></i> बड़ा देखें</span>
         </div>`
      : `<div class="flyer-img-container h-32 flex flex-col items-center justify-center text-saffron-700">
           <span class="text-3xl mb-1">🚩</span>
           <span class="text-xs font-bold">${isYearly ? "वार्षिक उत्सव कैलेंडर" : "कार्यक्रम सूचना"}</span>
         </div>`;

    const card = document.createElement('div');
    card.className = "flyer-card bg-white rounded-xl border border-orange-100 card-shadow overflow-hidden flex flex-col";
    card.innerHTML = `
      ${flyerHtml}
      <div class="p-4 flex-grow flex flex-col justify-between space-y-3">
        <div>
          <div class="flex flex-wrap items-center justify-between gap-1.5 mb-2">
            ${targetBadge}
            ${reminderBadge}
          </div>
          <h3 class="font-bold text-base text-stone-800 leading-snug">${ev.Title}</h3>
          <div class="mt-2 space-y-1 text-xs text-stone-600">
            <p><i class="fa-regular fa-calendar text-saffron-600 w-4"></i> <strong>दिनांक:</strong> ${formatDisplayDate(ev.EventDate)} | <strong>समय:</strong> ${ev.EventTime || "07:00"}</p>
            <p><i class="fa-solid fa-location-dot text-saffron-600 w-4"></i> <strong>स्थान:</strong> ${ev.Address || "-"}</p>
          </div>
          ${ev.Description ? `<p class="mt-2.5 text-xs text-stone-700 bg-stone-50 p-2.5 rounded-lg border border-stone-100 whitespace-pre-line">${ev.Description}</p>` : ""}
        </div>

        <div class="pt-3 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1.5">
            <button onclick="shareEventOnWhatsApp(${ev.EventID})" class="text-[11px] bg-green-600 hover:bg-green-700 text-white font-bold px-2.5 py-1 rounded transition flex items-center gap-1">
              <i class="fa-brands fa-whatsapp"></i> WhatsApp
            </button>
            ${canManage ? `
              <button onclick="triggerEventMailNow(${ev.EventID})" class="text-[11px] bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold px-2.5 py-1 rounded transition">
                <i class="fa-solid fa-paper-plane"></i> CC ईमेल
              </button>
            ` : ""}
          </div>
          ${canManage ? `
            <div class="flex items-center gap-1">
              <button onclick="editEventById(${ev.EventID})" class="text-xs bg-saffron-100 hover:bg-saffron-200 text-saffron-800 font-bold px-2 py-1 rounded">
                <i class="fa-solid fa-pen"></i>
              </button>
              <button onclick="deleteEventById(${ev.EventID})" class="text-xs bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold px-2 py-1 rounded">
                <i class="fa-solid fa-trash"></i>
              </button>
            </div>
          ` : ""}
        </div>
      </div>
    `;
    grid.appendChild(card);
  });
}

function renderYearlyCalendar() {
  const grid = document.getElementById('yearlyCalendarGrid');
  if (!grid) return;

  const selectedYear = document.getElementById('calendarYearSelect').value || "2026";
  const admin = isNagarAdmin();

  const yearEvents = (appData.events || []).filter(ev => {
    const d = normalizeClientDate(ev.EventDate);
    return d.startsWith(selectedYear);
  });

  grid.innerHTML = "";
  for (let m = 0; m < 12; m++) {
    const monthPrefix = `${selectedYear}-${String(m + 1).padStart(2, '0')}`;
    const monthEvents = yearEvents
      .filter(ev => normalizeClientDate(ev.EventDate).startsWith(monthPrefix))
      .sort((a, b) => normalizeClientDate(a.EventDate).localeCompare(normalizeClientDate(b.EventDate)));

    let bodyHtml = "";
    if (monthEvents.length === 0) {
      bodyHtml = `<p class="text-xs text-stone-400 italic p-4 text-center">इस माह कोई कार्यक्रम दर्ज नहीं</p>`;
    } else {
      bodyHtml = `<div class="divide-y divide-orange-100">`;
      monthEvents.forEach(ev => {
        const dayNum = normalizeClientDate(ev.EventDate).split("-")[2] || "";
        const scopeTag = (ev.TargetShakhas === "ALL" || ev.Scope === "NAGAR") ? "नगर" : ev.TargetShakhas;
        bodyHtml += `
          <div class="p-2.5 hover:bg-orange-50/50 flex items-start justify-between gap-2 text-xs">
            <div class="flex items-start gap-2">
              <span class="bg-saffron-100 text-saffron-900 font-bold px-2 py-1 rounded text-center min-w-[34px]">${dayNum}</span>
              <div>
                <p class="font-bold text-stone-800">${ev.Title}</p>
                <p class="text-[11px] text-stone-500">${ev.EventTime || ""} • ${ev.Address || ""} <span class="text-saffron-700 font-semibold">[${scopeTag}]</span></p>
              </div>
            </div>
            ${admin ? `
              <div class="flex items-center gap-1 shrink-0">
                <button onclick="editEventById(${ev.EventID})" title="संपादन" class="text-saffron-700 hover:text-saffron-900 p-1"><i class="fa-solid fa-pen"></i></button>
                <button onclick="deleteEventById(${ev.EventID})" title="हटाएं" class="text-rose-600 hover:text-rose-800 p-1"><i class="fa-solid fa-trash"></i></button>
              </div>
            ` : ""}
          </div>
        `;
      });
      bodyHtml += `</div>`;
    }

    const card = document.createElement('div');
    card.className = "calendar-month-card card-shadow";
    card.innerHTML = `
      <div class="calendar-month-header">
        <span>${HINDI_MONTHS[m]}</span>
        <span class="text-xs bg-white/20 px-2 py-0.5 rounded-full">${monthEvents.length}</span>
      </div>
      <div class="flex-grow">${bodyHtml}</div>
    `;
    grid.appendChild(card);
  }
}

function editEventById(eventId) {
  const ev = (appData.events || []).find(x => parseInt(x.EventID, 10) === parseInt(eventId, 10));
  if (!ev) return;
  openEventModal(ev.Category || 'EVENT_POST', ev);
}

async function deleteEventById(eventId) {
  if (!confirm("क्या आप सचमुच इस कार्यक्रम को हटाना चाहते हैं?")) return;
  showNotice("कार्यक्रम हटाया जा रहा है...", "info");

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "deleteEvent",
        eventId: eventId,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      appData.events = (appData.events || []).filter(e => String(e.EventID).trim() !== String(eventId).trim());
      saveAppDataSnapshot(currentUser.id, appData);
      showNotice(resp.message, "success");
      renderEventsFeed();
      renderYearlyCalendar();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

async function triggerEventMailNow(eventId) {
  if (!confirm("क्या आप इस कार्यक्रम की सूचना अभी सभी लक्षित स्वयंसेवकों को CC में रखकर ईमेल भेजना चाहते हैं?")) return;
  showNotice("संयुक्त CC ईमेल भेजा जा रहा है...", "info");

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "sendEventReminderNow",
        eventId: eventId,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      const targetEv = (appData.events || []).find(e => String(e.EventID).trim() === String(eventId).trim());
      if (targetEv) targetEv.ReminderSent = "Yes";
      saveAppDataSnapshot(currentUser.id, appData);
      showNotice(resp.message, "success");
      renderEventsFeed();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

function openFlyerLightbox(titleEsc, url) {
  document.getElementById('lightboxTitle').textContent = unescape(titleEsc);
  document.getElementById('lightboxImg').src = url;
  document.getElementById('flyerLightboxModal').classList.remove('hidden');
}

function closeFlyerLightbox() {
  document.getElementById('flyerLightboxModal').classList.add('hidden');
}

function formatDisplayDate(isoStr) {
  const norm = normalizeClientDate(isoStr);
  if (!norm) return "-";
  const parts = norm.split("-");
  if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
  return norm;
}

// ==========================================
// 7. DYNAMIC AUTHORITY CREATION, PRAVAS ACCESS, SUB-ADMIN, PIN & AUDIT LOG (ADMINS 3, 4, 17)
// ==========================================
function renderAuthoritiesMasterTable() {
  if (!isNagarAdmin()) return;
  const tbody = document.getElementById('authoritiesMasterTbody');
  if (!tbody) return;
  tbody.innerHTML = "";

  (appData.authorities || []).forEach(a => {
    const roleId = parseInt(a.ID, 10);
    const eligible = String(a.PravasEligible || "").trim().toUpperCase() === "YES" ||
      (String(a.PravasEligible || "").trim() === "" && !PRAVAS_DEFAULT_EXCLUDED_ROLES.includes(roleId));

    const tr = document.createElement('tr');
    tr.className = "hover:bg-orange-50/40";
    tr.innerHTML = `
      <td class="p-2.5 text-center font-bold text-stone-500">${roleId}</td>
      <td class="p-2.5 font-bold text-stone-800">${a.Name}</td>
      <td class="p-2.5 text-center">
        ${eligible
          ? '<span class="bg-emerald-100 text-emerald-800 font-bold px-2.5 py-0.5 rounded-full text-xs">सक्रिय (Yes)</span>'
          : '<span class="bg-stone-100 text-stone-500 font-semibold px-2.5 py-0.5 rounded-full text-xs">निष्क्रिय (No)</span>'}
      </td>
      <td class="p-2.5 text-center">
        <button onclick="toggleAuthorityPravasStatus(${roleId}, '${eligible ? "No" : "Yes"}')" class="${eligible ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200' : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700'} border text-xs font-bold px-3 py-1 rounded transition">
          ${eligible ? 'प्रवास बंद करें' : 'प्रवास सक्रिय करें'}
        </button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

async function submitCreateAuthority() {
  if (!isNagarAdmin()) return;
  const name = document.getElementById('newAuthName').value.trim();
  const pravasEligible = document.getElementById('newAuthPravasEligible').value;
  if (!name) return;

  showNotice("नया दायित्व सुरक्षित किया जा रहा है...", "info");
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "createAuthority",
        authorityData: { name, pravasEligible },
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      if (resp.newAuthority) {
        appData.authorities.push(resp.newAuthority);
        saveAppDataSnapshot(currentUser.id, appData);
      }
      showNotice(resp.message, "success");
      document.getElementById('createAuthorityForm').reset();
      populateDropdowns();
      renderAuthoritiesMasterTable();
      renderAuthorityTable();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

async function toggleAuthorityPravasStatus(roleId, newStatus) {
  if (!isNagarAdmin()) return;
  showNotice("दायित्व की प्रवास पात्रता अपडेट की जा रही है...", "info");

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "toggleAuthorityPravas",
        roleId: roleId,
        pravasEligible: newStatus,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      const targetAuth = (appData.authorities || []).find(a => parseInt(a.ID, 10) === parseInt(roleId, 10));
      if (targetAuth) targetAuth.PravasEligible = newStatus;
      saveAppDataSnapshot(currentUser.id, appData);

      showNotice(resp.message, "success");
      renderAuthoritiesMasterTable();
      renderPravasModule();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

function renderAuthorityTable() {
  if (!isNagarAdmin()) return;

  const shakhaFilter = document.getElementById('authShakhaFilter').value;
  const search = (document.getElementById('authSearchInput').value || "").trim().toLowerCase();
  const tbody = document.getElementById('authorityTbody');
  tbody.innerHTML = "";

  let list = appData.students;
  if (shakhaFilter !== "ALL") {
    list = list.filter(s => String(s.Shakha || "").trim() === shakhaFilter.trim());
  }
  if (search) {
    list = list.filter(s => {
      const name = `${s['First Name']} ${s['Last Name']} ${s.SecondaryName || ""}`.toLowerCase();
      const phone = String(s.Phone || "");
      return name.includes(search) || phone.includes(search);
    });
  }

  list.forEach(st => {
    const currentRole = parseInt(st.Responcibility, 10);
    const currentPin = String(st.PIN || "5555").trim();
    const currentAccess = String(st.AppAccess || "").trim().toUpperCase();
    const currentPravasAccess = String(st.PravasAccess || "").trim().toUpperCase();

    const optionsHtml = appData.authorities.map(a =>
      `<option value="${a.ID}" ${parseInt(a.ID, 10) === currentRole ? 'selected' : ''}>${a.Name} (${a.ID})</option>`
    ).join("");

    const pravasOptionsHtml = `
      <option value="" ${currentPravasAccess === "" ? "selected" : ""}>डिफ़ॉल्ट (दायित्व अनुसार)</option>
      <option value="YES" ${currentPravasAccess === "YES" ? "selected" : ""}>प्रवास सक्रिय (YES)</option>
      <option value="NO" ${currentPravasAccess === "NO" ? "selected" : ""}>प्रवास बंद (NO)</option>
    `;

    const accessOptionsHtml = `
      <option value="" ${currentAccess === "" ? "selected" : ""}>डिफ़ॉल्ट (दायित्व अनुसार)</option>
      <option value="SUBADMIN" ${currentAccess === "SUBADMIN" ? "selected" : ""}>अस्थायी उप-प्रशासक (Sub-Admin)</option>
      <option value="BLOCKED" ${currentAccess === "BLOCKED" ? "selected" : ""}>ऐप एक्सेस बंद (Blocked)</option>
    `;

    const tr = document.createElement('tr');
    tr.className = "hover:bg-orange-50/40";
    tr.innerHTML = `
      <td class="p-2.5 text-center font-bold text-stone-500">${st.ID}</td>
      <td class="p-2.5 font-bold text-stone-800">${st['First Name']} ${st['Last Name'] || ""}</td>
      <td class="p-2.5"><span class="bg-orange-100 text-saffron-800 text-xs font-semibold px-2 py-0.5 rounded">${st.Shakha}</span></td>
      <td class="p-2.5 font-mono text-xs text-stone-600">${st.Phone || "-"}</td>
      <td class="p-2.5 text-center">
        <div class="flex items-center justify-center gap-1">
          <select id="role-select-${st.ID}" class="border border-stone-300 rounded px-2 py-1 text-xs bg-white">
            ${optionsHtml}
          </select>
          <button onclick="saveNewAuthority(${st.ID})" class="bg-saffron-600 hover:bg-saffron-700 text-white text-xs font-bold px-2.5 py-1 rounded transition">
            सहेजें
          </button>
        </div>
      </td>
      <td class="p-2.5 text-center">
        <div class="flex items-center justify-center gap-1">
          <select id="pravas-select-${st.ID}" class="border border-stone-300 rounded px-2 py-1 text-xs ${currentPravasAccess === 'YES' ? 'bg-emerald-50 border-emerald-400 font-bold text-emerald-900' : 'bg-white'}">
            ${pravasOptionsHtml}
          </select>
          <button onclick="saveUserPravasAccess(${st.ID})" class="bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold px-2.5 py-1 rounded transition">
            प्रवास
          </button>
        </div>
      </td>
      <td class="p-2.5 text-center">
        <div class="flex items-center justify-center gap-1">
          <select id="access-select-${st.ID}" class="border border-stone-300 rounded px-2 py-1 text-xs ${currentAccess === 'SUBADMIN' ? 'bg-emerald-50 border-emerald-400 font-bold text-emerald-900' : (currentAccess === 'BLOCKED' ? 'bg-rose-50 border-rose-300 text-rose-800' : 'bg-white')}">
            ${accessOptionsHtml}
          </select>
          <button onclick="saveUserAppAccess(${st.ID})" class="bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold px-2.5 py-1 rounded transition">
            एक्सेस
          </button>
        </div>
      </td>
      <td class="p-2.5 text-center">
        <div class="flex items-center justify-center gap-1">
          <input type="text" id="pin-input-${st.ID}" value="${currentPin}" maxlength="4" inputmode="numeric" class="w-16 border border-stone-300 rounded px-2 py-1 text-xs text-center font-mono font-bold bg-amber-50">
          <button onclick="adminSaveUserPin(${st.ID})" class="bg-stone-800 hover:bg-stone-900 text-white text-xs font-bold px-2.5 py-1 rounded transition">
            PIN सेट
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

async function saveNewAuthority(targetStudentId) {
  if (!isNagarAdmin()) return;
  const newAuthority = document.getElementById(`role-select-${targetStudentId}`).value;

  showNotice("दायित्व परिवर्तित किया जा रहा है...", "info");
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "changeAuthority",
        targetStudentId: targetStudentId,
        newAuthority: newAuthority,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      const targetSt = (appData.students || []).find(s => String(s.ID).trim() === String(targetStudentId).trim());
      if (targetSt) targetSt.Responcibility = parseInt(newAuthority, 10);
      saveAppDataSnapshot(currentUser.id, appData);

      showNotice(resp.message, "success");
      renderAuthorityTable();
      renderDirectoryTable();
      renderPravasModule();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

async function saveUserPravasAccess(targetStudentId) {
  if (!isNagarAdmin()) return;
  const pravasAccess = document.getElementById(`pravas-select-${targetStudentId}`).value;

  showNotice("प्रवास पहुँच अद्यतित की जा रही है...", "info");
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "setUserPravasAccess",
        targetStudentId: targetStudentId,
        pravasAccess: pravasAccess,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      const targetSt = (appData.students || []).find(s => String(s.ID).trim() === String(targetStudentId).trim());
      if (targetSt) targetSt.PravasAccess = pravasAccess;
      saveAppDataSnapshot(currentUser.id, appData);

      showNotice(resp.message, "success");
      renderAuthorityTable();
      renderPravasModule();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

async function saveUserAppAccess(targetStudentId) {
  if (!isNagarAdmin()) return;
  const appAccess = document.getElementById(`access-select-${targetStudentId}`).value;

  showNotice("ऐप एक्सेस अनुमति अद्यतित की जा रही है...", "info");
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "setAppAccess",
        targetStudentId: targetStudentId,
        appAccess: appAccess,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      const targetSt = (appData.students || []).find(s => String(s.ID).trim() === String(targetStudentId).trim());
      if (targetSt) targetSt.AppAccess = appAccess;
      saveAppDataSnapshot(currentUser.id, appData);

      showNotice(resp.message, "success");
      renderAuthorityTable();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

async function adminSaveUserPin(targetStudentId) {
  if (!isNagarAdmin()) return;
  const newPin = document.getElementById(`pin-input-${targetStudentId}`).value.trim();
  if (!/^\d{4}$/.test(newPin)) {
    alert("कृपया 4 अंकों का मान्य PIN लिखें (उदा. 5555)।");
    return;
  }

  showNotice("कार्यकर्ता का 4-अंकीय PIN अपडेट किया जा रहा है...", "info");
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "adminResetUserPin",
        targetStudentId: targetStudentId,
        newPin: newPin,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      const targetSt = (appData.students || []).find(s => String(s.ID).trim() === String(targetStudentId).trim());
      if (targetSt) targetSt.PIN = newPin;
      saveAppDataSnapshot(currentUser.id, appData);

      showNotice(resp.message, "success");
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

function renderAuditLogTable() {
  if (!isNagarAdmin()) return;
  const tbody = document.getElementById('auditLogTbody');
  if (!tbody) return;
  tbody.innerHTML = "";

  const logs = [...(appData.auditLogs || [])].reverse().slice(0, 50);
  if (logs.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="p-4 text-center text-stone-400">अभी कोई ऑडिट लॉग दर्ज नहीं है।</td></tr>';
    return;
  }

  logs.forEach(l => {
    const tr = document.createElement('tr');
    tr.className = "hover:bg-orange-50/30";
    tr.innerHTML = `
      <td class="p-2 font-mono text-[11px] text-stone-500">${l.Timestamp || "-"}</td>
      <td class="p-2 font-bold text-stone-800">${l.ActorName || l.ActorID || "-"}</td>
      <td class="p-2"><span class="bg-orange-100 text-saffron-900 font-bold px-2 py-0.5 rounded text-[10px]">${l.Action || "-"}</span></td>
      <td class="p-2 text-stone-700">${l.Target || "-"}</td>
      <td class="p-2 text-stone-600">${l.Details || "-"}</td>
    `;
    tbody.appendChild(tr);
  });
}

// ==========================================
// 8. SHAKHA MANAGEMENT: ADD, RENAME, DELETE (ADMINS 3, 4, 17)
// ==========================================
function renderCourseTable() {
  if (!isNagarAdmin()) return;
  const tbody = document.getElementById('courseTbody');
  tbody.innerHTML = "";

  appData.courses.forEach(c => {
    const sName = String(c.Shakha || "").trim();
    const sDesc = String(c.Description || "").trim();
    const hasCoords = Boolean(c.Latitude && c.Longitude);

    const tr = document.createElement('tr');
    tr.className = "hover:bg-orange-50/40";
    tr.innerHTML = `
      <td class="p-3 font-bold text-stone-800">${sName}</td>
      <td class="p-3 text-stone-600 text-xs">${sDesc || "जोधपुर नगर शाखा"}</td>
      <td class="p-3 text-center text-xs">
        ${hasCoords
          ? `<span class="bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full"><i class="fa-solid fa-location-dot"></i> सेट है</span>`
          : `<span class="bg-stone-100 text-stone-500 px-2 py-0.5 rounded-full">लंबित</span>`}
      </td>
      <td class="p-3 text-center">
        <div class="flex items-center justify-center gap-2">
          <button onclick="openRenameShakhaModal('${escape(sName)}', '${escape(sDesc)}')" class="text-saffron-800 hover:bg-saffron-200 text-xs font-bold px-2.5 py-1 bg-saffron-100 rounded transition">
            <i class="fa-solid fa-pen"></i> नाम बदलें
          </button>
          <button onclick="removeShakha('${escape(sName)}')" class="text-rose-700 hover:bg-rose-100 text-xs font-bold px-2.5 py-1 bg-rose-50 rounded transition">
            <i class="fa-solid fa-trash"></i> हटाएं
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

async function submitAddShakha() {
  if (!isNagarAdmin()) return;
  const shakhaName = document.getElementById('newShakhaName').value.trim();
  const shakhaDesc = document.getElementById('newShakhaDesc').value.trim();

  showNotice("नई शाखा जोड़ी जा रही है...", "info");
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({
      action: "manageCourse",
      operation: "add",
      shakhaData: { shakha: shakhaName, description: shakhaDesc },
      authorId: currentUser.id
    })
  });
  const resp = await res.json();
  if (resp.success) {
    showNotice(resp.message, "success");
    document.getElementById('newShakhaName').value = "";
    document.getElementById('newShakhaDesc').value = "";
    loadDataFromBackend(false);
  } else {
    showNotice("त्रुटि: " + resp.error, "error");
  }
}

function openRenameShakhaModal(oldNameEsc, oldDescEsc) {
  const oldName = unescape(oldNameEsc);
  const oldDesc = unescape(oldDescEsc);
  document.getElementById('renameOldShakha').value = oldName;
  document.getElementById('renameOldShakhaDisplay').textContent = oldName;
  document.getElementById('renameNewShakha').value = oldName;
  document.getElementById('renameNewDesc').value = oldDesc;
  document.getElementById('renameShakhaModal').classList.remove('hidden');
}

function closeRenameShakhaModal() {
  document.getElementById('renameShakhaModal').classList.add('hidden');
}

async function submitRenameShakha() {
  const oldShakha = document.getElementById('renameOldShakha').value.trim();
  const newShakha = document.getElementById('renameNewShakha').value.trim();
  const description = document.getElementById('renameNewDesc').value.trim();

  showNotice("शाखा का नाम परिवर्तित किया जा रहा है...", "info");
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({
      action: "manageCourse",
      operation: "rename",
      shakhaData: { oldShakha, newShakha, description },
      authorId: currentUser.id
    })
  });
  const resp = await res.json();
  if (resp.success) {
    showNotice(resp.message, "success");
    closeRenameShakhaModal();
    loadDataFromBackend(false);
  } else {
    showNotice("त्रुटि: " + resp.error, "error");
  }
}

async function removeShakha(shakhaNameEsc) {
  const shakhaName = unescape(shakhaNameEsc);
  if (!confirm(`क्या आप सचमुच शाखा "${shakhaName}" को हटाना चाहते हैं?`)) return;

  showNotice("शाखा हटाई जा रही है...", "info");
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({
      action: "manageCourse",
      operation: "remove",
      shakhaData: { shakha: shakhaName },
      authorId: currentUser.id
    })
  });
  const resp = await res.json();
  if (resp.success) {
    showNotice(resp.message, "success");
    loadDataFromBackend(false);
  } else {
    showNotice("त्रुटि: " + resp.error, "error");
  }
}

// ==========================================
// 9. DIRECTORY (ALL SHAKHAS FOR PRAVAS AUTHORITIES) & GATNAYAK SAMPARK
// ==========================================
function switchDirectorySubView(viewName) {
  const isAll = viewName === 'all';
  document.getElementById('dirSubView-all').classList.toggle('hidden', !isAll);
  document.getElementById('dirSubView-sampark').classList.toggle('hidden', isAll);

  document.getElementById('dirSubBtn-all').className = isAll
    ? "px-3.5 py-1.5 rounded-lg bg-saffron-600 text-white shadow-sm transition"
    : "px-3.5 py-1.5 rounded-lg text-stone-600 hover:text-stone-900 transition";

  document.getElementById('dirSubBtn-sampark').className = !isAll
    ? "px-3.5 py-1.5 rounded-lg bg-rose-700 text-white shadow-sm transition flex items-center gap-1.5"
    : "px-3.5 py-1.5 rounded-lg text-stone-600 hover:text-stone-900 transition flex items-center gap-1.5";
}

function renderDirectoryTable() {
  const admin = isNagarAdmin();
  const subAdmin = isShakhaSubAdminUser();
  const canViewAllShakhas = admin || isPravasEligibleUser();

  let shakhaFilter = document.getElementById('dirShakhaFilter').value;
  if (!canViewAllShakhas) shakhaFilter = currentUser.shakha;

  const search = (document.getElementById('dirSearchInput').value || "").trim().toLowerCase();
  const tbody = document.getElementById('directoryTbody');
  tbody.innerHTML = "";

  let list = appData.students;
  if (shakhaFilter && shakhaFilter !== "ALL") {
    list = list.filter(s => String(s.Shakha || "").trim() === shakhaFilter.trim());
  }

  if (search) {
    list = list.filter(s => {
      const fn = (s['First Name'] || "").toLowerCase();
      const ln = (s['Last Name'] || "").toLowerCase();
      const sn = (s.SecondaryName || "").toLowerCase();
      const ph = String(s.Phone || "");
      const pr = String(s.Prashikshan || "").toLowerCase();
      const roleStr = getRoleName(s.Responcibility).toLowerCase();
      return fn.includes(search) || ln.includes(search) || sn.includes(search) || ph.includes(search) || pr.includes(search) || roleStr.includes(search);
    });
  }

  list.forEach(st => {
    const gatObj = appData.students.find(g => String(g.ID) === String(st.Gatnayak));
    const gatName = gatObj ? (gatObj.SecondaryName || gatObj['First Name']) : "-";
    const prashikshanLabel = formatPrashikshanLabel(st.Prashikshan);
    const canEditRow = admin || (subAdmin && String(st.Shakha || "").trim() === String(currentUser.shakha || "").trim());

    const tr = document.createElement('tr');
    tr.className = "hover:bg-orange-50/40";
    tr.innerHTML = `
      <td class="p-2.5 text-center text-stone-500 font-bold">${st.ID}</td>
      <td class="p-2.5 font-bold text-stone-800">${st['First Name']} ${st['Last Name'] || ""}</td>
      <td class="p-2.5"><span class="bg-orange-100 text-saffron-800 font-semibold px-2 py-0.5 rounded text-xs">${st.Shakha}</span></td>
      <td class="p-2.5 text-xs text-stone-700 font-semibold">${getRoleName(st.Responcibility)}</td>
      <td class="p-2.5 text-xs">
        ${st.Prashikshan
          ? `<span class="bg-amber-100 text-amber-900 font-semibold px-2 py-0.5 rounded">${prashikshanLabel}</span>`
          : '<span class="text-stone-400">-</span>'}
      </td>
      <td class="p-2.5 text-xs text-stone-600">${gatName}</td>
      <td class="p-2.5 font-mono text-xs text-stone-600">${st.Phone || "-"}</td>
      <td class="p-2.5 text-center">
        ${canEditRow ? `
          <button onclick="openEditModal(${st.ID})" class="px-2.5 py-1 rounded text-xs font-bold bg-saffron-100 text-saffron-800 hover:bg-saffron-200 transition flex items-center justify-center gap-1 mx-auto">
            <i class="fa-solid fa-pen-to-square"></i>
            <span>संपादित करें</span>
          </button>
        ` : '<span class="text-[11px] text-stone-400 font-semibold">केवल दर्शन</span>'}
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function renderGatnayakSampark() {
  const container = document.getElementById('gatnayakSamparkContainer');
  const badge = document.getElementById('absenteeBadgeCount');
  if (!container) return;

  const logs = appData.attendanceLogs || [];
  const shakhaDatesMap = {};
  logs.forEach(l => {
    const s = String(l.Shakha || "").trim();
    const d = normalizeClientDate(l.Date);
    if (!s || !d) return;
    if (!shakhaDatesMap[s]) shakhaDatesMap[s] = new Set();
    shakhaDatesMap[s].add(d);
  });

  const sortedDatesByShakha = {};
  Object.keys(shakhaDatesMap).forEach(s => {
    sortedDatesByShakha[s] = Array.from(shakhaDatesMap[s]).sort().reverse();
  });

  const absentees = [];
  (appData.students || []).forEach(st => {
    const sName = String(st.Shakha || "").trim();
    const recentDates = sortedDatesByShakha[sName] || [];
    if (recentDates.length < 3) return;

    const email = String(st.Email || "").trim().toLowerCase();
    let consecutiveMissed = 0;
    for (const dt of recentDates) {
      const wasPresent = logs.some(l =>
        String(l.Shakha || "").trim() === sName &&
        normalizeClientDate(l.Date) === dt &&
        String(l.Email || "").trim().toLowerCase() === email
      );
      if (!wasPresent) consecutiveMissed++;
      else break;
    }

    if (consecutiveMissed >= 3) {
      absentees.push({ student: st, missedDays: consecutiveMissed });
    }
  });

  if (badge) badge.textContent = absentees.length;

  if (absentees.length === 0) {
    container.innerHTML = `<div class="p-6 text-center text-emerald-700 bg-emerald-50 rounded-xl border border-emerald-200 text-xs font-bold">
      <i class="fa-solid fa-circle-check text-lg mr-1"></i> वर्तमान में 3 या अधिक दिनों से लगातार अनुपस्थित कोई स्वयंसेवक नहीं है।
    </div>`;
    return;
  }

  const groups = {};
  absentees.forEach(item => {
    const gId = String(item.student.Gatnayak || "UNASSIGNED").trim() || "UNASSIGNED";
    if (!groups[gId]) groups[gId] = [];
    groups[gId].push(item);
  });

  container.innerHTML = "";
  Object.entries(groups).forEach(([gId, items]) => {
    const gatObj = appData.students.find(s => String(s.ID) === gId);
    const gatLabel = gatObj
      ? `गटनायक: ${gatObj.SecondaryName || gatObj['First Name']} ${gatObj['Last Name'] || ""} (${gatObj.Shakha})`
      : "गटनायक: अनिर्दिष्ट (Unassigned)";

    let rowsHtml = "";
    items.forEach(({ student, missedDays }) => {
      const fullName = `${student['First Name']} ${student['Last Name'] || ""}`.trim();
      const callName = student.SecondaryName || student['First Name'];
      const phoneDigits = String(student.Phone || "").replace(/\D/g, "");
      const waPhone = phoneDigits.length === 10 ? `91${phoneDigits}` : phoneDigits;
      const msg = encodeURIComponent(`🚩 नमस्ते ${callName} जी,\nआप विगत ${missedDays} दिनों से ${student.Shakha} शाखा में नहीं आ पाए हैं। आशा है आप सकुशल होंगे। कल प्रातः शाखा में अवश्य पधारें।`);

      rowsHtml += `
        <div class="p-3 flex flex-wrap items-center justify-between gap-2 hover:bg-orange-50/40">
          <div>
            <p class="font-bold text-stone-800 text-sm">${fullName} <span class="text-xs font-normal text-stone-500">(${student.Shakha})</span></p>
            <p class="text-xs text-rose-700 font-semibold">विगत ${missedDays} सत्रों से निरंतर अनुपस्थित</p>
          </div>
          <div class="flex items-center gap-1.5">
            ${phoneDigits ? `
              <a href="tel:${phoneDigits}" class="bg-stone-100 hover:bg-stone-200 text-stone-800 px-2.5 py-1.5 rounded-lg text-xs font-bold border">
                <i class="fa-solid fa-phone"></i> कॉल
              </a>
              <a href="https://wa.me/${waPhone}?text=${msg}" target="_blank" class="bg-green-600 hover:bg-green-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold shadow flex items-center gap-1">
                <i class="fa-brands fa-whatsapp"></i> संपर्क संदेश
              </a>
            ` : '<span class="text-xs text-stone-400">फ़ोन उपलब्ध नहीं</span>'}
          </div>
        </div>
      `;
    });

    const box = document.createElement('div');
    box.className = "border border-orange-200 rounded-xl overflow-hidden bg-white shadow-sm";
    box.innerHTML = `
      <div class="bg-orange-100/80 px-4 py-2.5 font-bold text-xs sm:text-sm text-saffron-950 flex justify-between items-center">
        <span><i class="fa-solid fa-user-tag text-saffron-700 mr-1.5"></i> ${gatLabel}</span>
        <span class="bg-rose-600 text-white text-[11px] px-2 py-0.5 rounded-full">${items.length} स्वयंसेवक</span>
      </div>
      <div class="divide-y divide-stone-100">${rowsHtml}</div>
    `;
    container.appendChild(box);
  });
}

function openEditModal(studentId) {
  const admin = isNagarAdmin();
  const subAdmin = isShakhaSubAdminUser();
  if (!subAdmin) return;

  const student = appData.students.find(s => parseInt(s.ID, 10) === parseInt(studentId, 10));
  if (!student) return;

  if (!admin && String(student.Shakha || "").trim() !== String(currentUser.shakha || "").trim()) {
    alert("आप केवल अपनी ही शाखा के स्वयंसेवक का विवरण संपादित कर सकते हैं।");
    return;
  }

  document.getElementById('editStudentId').value = student.ID;
  document.getElementById('editFirstName').value = student['First Name'] || "";
  document.getElementById('editLastName').value = student['Last Name'] || "";
  document.getElementById('editSecondaryName').value = student.SecondaryName || "";
  document.getElementById('editEmail').value = student.Email || "";
  document.getElementById('editShakha').value = student.Shakha || "";
  document.getElementById('editAge').value = student.Age || "";
  document.getElementById('editPhone').value = student.Phone || "";
  document.getElementById('editDob').value = student.DOB ? normalizeClientDate(student.DOB) : "";
  document.getElementById('editRole').value = student.Responcibility || 0;
  document.getElementById('editGatnayak').value = student.Gatnayak || "";
  document.getElementById('editHeadshot').value = student.Headshot || "";
  document.getElementById('editAddress').value = student.Address || "";

  const prashikshanEl = document.getElementById('editPrashikshan');
  if (prashikshanEl) prashikshanEl.value = String(student.Prashikshan || "").trim();

  document.getElementById('editRole').disabled = !admin;
  document.getElementById('editShakha').disabled = !admin;

  document.getElementById('studentEditModal').classList.remove('hidden');
}

function closeEditModal() {
  document.getElementById('studentEditModal').classList.add('hidden');
}

async function submitStudentEdit() {
  const studentId = document.getElementById('editStudentId').value;
  if (!studentId) return;

  const studentData = {
    id: studentId,
    firstName: document.getElementById('editFirstName').value.trim(),
    lastName: document.getElementById('editLastName').value.trim(),
    secondaryName: document.getElementById('editSecondaryName').value.trim(),
    email: document.getElementById('editEmail').value.trim(),
    shakha: document.getElementById('editShakha').value,
    age: document.getElementById('editAge').value,
    phone: document.getElementById('editPhone').value.trim(),
    dob: document.getElementById('editDob').value,
    responsibility: document.getElementById('editRole').value,
    prashikshan: document.getElementById('editPrashikshan')?.value || "",
    gatnayak: document.getElementById('editGatnayak').value,
    headshot: document.getElementById('editHeadshot').value.trim(),
    address: document.getElementById('editAddress').value.trim()
  };

  showNotice("स्वयंसेवक विवरण अद्यतित किया जा रहा है...", "info");

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "updateStudent",
        studentData: studentData,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      showNotice(resp.message, "success");
      closeEditModal();
      loadDataFromBackend(false);
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("अनुरोध विफल: " + err.message, "error");
  }
}

async function deleteCurrentStudent() {
  const studentId = document.getElementById('editStudentId').value;
  const sName = document.getElementById('editFirstName').value + " " + document.getElementById('editLastName').value;
  if (!studentId) return;

  if (!confirm(`क्या आप सचमुच स्वयंसेवक "${sName}" को हटाना चाहते हैं?`)) return;

  showNotice("स्वयंसेवक हटाया जा रहा है...", "info");
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "deleteStudent",
        studentId: studentId,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      appData.students = (appData.students || []).filter(s => String(s.ID).trim() !== String(studentId).trim());
      appData.uniforms = (appData.uniforms || []).filter(u => String(u.ID).trim() !== String(studentId).trim());
      saveAppDataSnapshot(currentUser.id, appData);

      showNotice(resp.message, "success");
      closeEditModal();
      renderDirectoryTable();
      renderAttendanceList();
      renderUniformTable();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

function openEnrollNewModal() {
  const admin = isNagarAdmin();
  if (!isShakhaSubAdminUser()) return;
  document.getElementById('addStudentForm').reset();
  if (!admin && currentUser.shakha) {
    document.getElementById('addShakha').value = currentUser.shakha;
    document.getElementById('addRole').value = 0;
  }
  const addPrashEl = document.getElementById('addPrashikshan');
  if (addPrashEl) addPrashEl.value = "";

  document.getElementById('addShakha').disabled = !admin;
  document.getElementById('addRole').disabled = !admin;
  document.getElementById('studentAddModal').classList.remove('hidden');
}

function closeAddModal() {
  document.getElementById('studentAddModal').classList.add('hidden');
}

async function submitStudentAdd() {
  const studentData = {
    firstName: document.getElementById('addFirstName').value.trim(),
    lastName: document.getElementById('addLastName').value.trim(),
    secondaryName: document.getElementById('addSecondaryName').value.trim(),
    email: document.getElementById('addEmail').value.trim(),
    shakha: document.getElementById('addShakha').value,
    age: document.getElementById('addAge').value,
    phone: document.getElementById('addPhone').value.trim(),
    dob: document.getElementById('addDob').value,
    responsibility: document.getElementById('addRole').value,
    prashikshan: document.getElementById('addPrashikshan')?.value || "",
    gatnayak: document.getElementById('addGatnayak').value,
    headshot: document.getElementById('addHeadshot').value.trim(),
    address: document.getElementById('addAddress').value.trim()
  };

  showNotice("नया स्वयंसेवक पंजीकृत हो रहा है...", "info");

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "enrollStudent",
        studentData: studentData,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      showNotice(resp.message, "success");
      closeAddModal();
      loadDataFromBackend(false);
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

// ==========================================
// 10. ANALYTICS, CUSTOM DATE-RANGE FILTER & EXCEL (.XLSX) REPORT
// ==========================================
function changeAnalyticsTimeframe(tf) {
  currentAnalyticsTimeframe = tf;
  ['today', 'week', 'month'].forEach(t => {
    const btn = document.getElementById(`btn-time-${t}`);
    if (btn) {
      btn.className = t === tf
        ? "px-3.5 py-1.5 rounded-lg bg-saffron-600 text-white shadow-sm transition"
        : "px-3.5 py-1.5 rounded-lg text-stone-600 hover:text-stone-900 transition";
    }
  });

  const fromEl = document.getElementById('analyticsFromDate');
  const toEl = document.getElementById('analyticsToDate');
  const todayIso = getTodayIsoIST();
  if (fromEl && toEl) {
    toEl.value = todayIso;
    if (tf === 'today') fromEl.value = todayIso;
    else if (tf === 'week') fromEl.value = getPastIsoDate(7);
    else if (tf === 'month') fromEl.value = getPastIsoDate(30);
  }

  renderAnalyticsDashboard();
}

function applyCustomAnalyticsDateRange() {
  currentAnalyticsTimeframe = "custom";
  ['today', 'week', 'month'].forEach(t => {
    const btn = document.getElementById(`btn-time-${t}`);
    if (btn) btn.className = "px-3.5 py-1.5 rounded-lg text-stone-600 hover:text-stone-900 transition";
  });
  const fromStr = document.getElementById('analyticsFromDate')?.value || getTodayIsoIST();
  ensureArchiveLogsIfNeeded(fromStr).then(() => renderAnalyticsDashboard());
}

function renderAnalyticsDashboard() {
  const admin = isNagarAdmin();
  const visibleCourses = admin
    ? appData.courses
    : appData.courses.filter(c => String(c.Shakha).trim() === currentUser.shakha.trim());

  const shakhas = visibleCourses.map(c => String(c.Shakha).trim());

  document.getElementById('analyticsSubtitle').textContent = admin
    ? "समस्त जोधपुर नगर की शाखाओं की उपस्थिति व गणवेश रिपोर्ट"
    : `केवल "${currentUser.shakha}" शाखा की उपस्थिति व गणवेश रिपोर्ट`;

  const todayIso = getTodayIsoIST();
  const fromStr = document.getElementById('analyticsFromDate')?.value || todayIso;
  const toStr = document.getElementById('analyticsToDate')?.value || todayIso;
  const isSingleDay = fromStr === toStr;

  if (isSingleDay) {
    document.getElementById('tablePeriodLabel').textContent = `दिनांक: ${formatDisplayDate(fromStr)}`;
    document.getElementById('colActiveDays').textContent = "स्थिति";
    document.getElementById('colTotalCount').textContent = "उपस्थित संख्या";
    document.getElementById('colAvgCount').textContent = "दैनिक उपस्थिति";
    document.getElementById('kpiLabelTotalPresent').textContent = "कुल उपस्थित";
  } else {
    document.getElementById('tablePeriodLabel').textContent = `${formatDisplayDate(fromStr)} से ${formatDisplayDate(toStr)}`;
    document.getElementById('colActiveDays').textContent = "शाखा कार्य दिवस";
    document.getElementById('colTotalCount').textContent = "कुल उपस्थिति योग";
    document.getElementById('colAvgCount').textContent = "दैनिक औसत उपस्थिति";
    document.getElementById('kpiLabelTotalPresent').textContent = "अवधि में कुल उपस्थिति";
  }

  const stats = {};
  shakhas.forEach(s => {
    const shakhaStudents = appData.students.filter(st => String(st.Shakha || "").trim() === s);
    const enrolled = shakhaStudents.length;
    const ganveshCount = shakhaStudents.filter(st => {
      const u = (appData.uniforms || []).find(x => String(x.ID) === String(st.ID));
      return u && (u.Status === true || u.Status === "TRUE");
    }).length;

    stats[s] = {
      shakha: s,
      enrolled: enrolled,
      ganveshCount: ganveshCount,
      totalPresent: 0,
      uniqueDays: new Set(),
      averageDaily: 0,
      attendanceRate: 0
    };
  });

  const logs = appData.attendanceLogs || [];
  logs.forEach(log => {
    if (!log.Date) return;
    const dayKey = normalizeClientDate(log.Date);
    if (!dayKey || dayKey < fromStr || dayKey > toStr) return;

    const sName = String(log.Shakha || "").trim();
    if (stats[sName]) {
      stats[sName].totalPresent++;
      stats[sName].uniqueDays.add(dayKey);
    }
  });

  let totalPresentAccum = 0;
  let totalAvgSum = 0;
  let totalEnrolledAll = 0;
  let totalGanveshAll = 0;

  Object.values(stats).forEach(st => {
    totalPresentAccum += st.totalPresent;
    totalEnrolledAll += st.enrolled;
    totalGanveshAll += st.ganveshCount;

    if (isSingleDay) {
      st.averageDaily = st.totalPresent;
      st.attendanceRate = st.enrolled > 0 ? ((st.totalPresent / st.enrolled) * 100).toFixed(1) : 0;
    } else {
      const days = st.uniqueDays.size > 0 ? st.uniqueDays.size : 1;
      st.averageDaily = (st.totalPresent / days).toFixed(1);
      st.attendanceRate = st.enrolled > 0 ? ((parseFloat(st.averageDaily) / st.enrolled) * 100).toFixed(1) : 0;
    }
    totalAvgSum += parseFloat(st.averageDaily);
  });

  document.getElementById('kpiTotalShakhas').textContent = shakhas.length;
  document.getElementById('kpiTotalAttendance').textContent = totalPresentAccum;
  document.getElementById('kpiAvgAttendance').textContent = shakhas.length > 0 ? (totalAvgSum / shakhas.length).toFixed(1) : 0;
  const ganveshPct = totalEnrolledAll > 0 ? Math.round((totalGanveshAll / totalEnrolledAll) * 100) : 0;
  document.getElementById('kpiGanveshReady').textContent = `${ganveshPct}% (${totalGanveshAll}/${totalEnrolledAll})`;

  const tbody = document.getElementById('analyticsTableTbody');
  tbody.innerHTML = "";
  Object.values(stats).forEach(st => {
    const daysDisplay = isSingleDay
      ? (st.totalPresent > 0 ? "सक्रिय" : "शून्य")
      : `${st.uniqueDays.size} दिवस`;

    const tr = document.createElement('tr');
    tr.className = "hover:bg-orange-50/30";
    tr.innerHTML = `
      <td class="p-3 font-bold text-stone-800">${st.shakha}</td>
      <td class="p-3 text-center text-stone-600">${st.enrolled}</td>
      <td class="p-3 text-center text-stone-600">${daysDisplay}</td>
      <td class="p-3 text-center font-bold text-emerald-700">${st.totalPresent}</td>
      <td class="p-3 text-center bg-orange-50 font-bold text-saffron-800">
        <span class="bg-saffron-100 px-3 py-1 rounded-full border border-saffron-200">${st.averageDaily}</span>
      </td>
      <td class="p-3 text-center font-bold text-stone-700">${st.attendanceRate}%</td>
      <td class="p-3 text-center font-bold text-purple-800">${st.ganveshCount} / ${st.enrolled}</td>
    `;
    tbody.appendChild(tr);
  });

  renderAnalyticsCharts(stats, fromStr, toStr);
  renderIndividualRegularityTable(fromStr, toStr);
}

function renderIndividualRegularityTable(fromStrParam, toStrParam) {
  const tbody = document.getElementById('regularityTbody');
  const filterEl = document.getElementById('regularityShakhaFilter');
  if (!tbody || !filterEl) return;

  const selectedShakha = filterEl.value || currentUser.shakha;
  const fromStr = fromStrParam || document.getElementById('analyticsFromDate')?.value || getPastIsoDate(30);
  const toStr = toStrParam || document.getElementById('analyticsToDate')?.value || getTodayIsoIST();

  const logs = (appData.attendanceLogs || []).filter(l => {
    if (String(l.Shakha || "").trim() !== selectedShakha.trim()) return false;
    const d = normalizeClientDate(l.Date);
    return d && d >= fromStr && d <= toStr;
  });

  const activeShakhaDays = new Set(logs.map(l => normalizeClientDate(l.Date)));
  const totalSessions = activeShakhaDays.size;

  const shakhaStudents = appData.students.filter(s => String(s.Shakha || "").trim() === selectedShakha.trim());
  const ranked = shakhaStudents.map(st => {
    const email = String(st.Email || "").trim().toLowerCase();
    const attendedDays = new Set(
      logs.filter(l => String(l.Email || "").trim().toLowerCase() === email).map(l => normalizeClientDate(l.Date))
    ).size;

    const pct = totalSessions > 0 ? Math.round((attendedDays / totalSessions) * 100) : 0;
    const u = (appData.uniforms || []).find(x => String(x.ID) === String(st.ID));
    const hasUniform = Boolean(u && (u.Status === true || u.Status === "TRUE"));

    return { student: st, attendedDays, totalSessions, pct, hasUniform };
  }).sort((a, b) => b.pct - a.pct || b.attendedDays - a.attendedDays);

  tbody.innerHTML = "";
  ranked.forEach((item, idx) => {
    const badgeClass = item.pct >= 80
      ? "bg-emerald-100 text-emerald-800"
      : (item.pct >= 50 ? "bg-amber-100 text-amber-800" : "bg-rose-50 text-rose-700");

    const tr = document.createElement('tr');
    tr.className = "hover:bg-orange-50/30";
    tr.innerHTML = `
      <td class="p-2.5 text-center font-bold text-stone-500">${idx + 1}</td>
      <td class="p-2.5 font-bold text-stone-800">${item.student['First Name']} ${item.student['Last Name'] || ""}</td>
      <td class="p-2.5 text-stone-600">${item.student.Shakha}</td>
      <td class="p-2.5 text-center font-semibold">${item.attendedDays} / ${item.totalSessions}</td>
      <td class="p-2.5 text-center"><span class="${badgeClass} font-bold px-2.5 py-0.5 rounded-full text-xs">${item.pct}%</span></td>
      <td class="p-2.5 text-center font-bold ${item.hasUniform ? 'text-emerald-600' : 'text-stone-400'}">
        ${item.hasUniform ? '<i class="fa-solid fa-circle-check"></i> पूर्ण' : 'अपूर्ण'}
      </td>
    `;
    tbody.appendChild(tr);
  });
}

async function downloadBaithakCsvReport() {
  const selectedShakha = document.getElementById('regularityShakhaFilter').value || currentUser.shakha;
  const fromStr = document.getElementById('analyticsFromDate')?.value || getPastIsoDate(30);
  const toStr = document.getElementById('analyticsToDate')?.value || getTodayIsoIST();

  const logs = (appData.attendanceLogs || []).filter(l => {
    if (String(l.Shakha || "").trim() !== selectedShakha.trim()) return false;
    const d = normalizeClientDate(l.Date);
    return d && d >= fromStr && d <= toStr;
  });

  const totalSessions = new Set(logs.map(l => normalizeClientDate(l.Date))).size;
  const shakhaStudents = appData.students.filter(s => String(s.Shakha || "").trim() === selectedShakha.trim());

  try {
    await ensureSheetJsLoaded();
  } catch (e) {}

  if (typeof XLSX !== "undefined") {
    const summaryRows = shakhaStudents.map((st, idx) => {
      const email = String(st.Email || "").trim().toLowerCase();
      const attended = new Set(logs.filter(l => String(l.Email || "").trim().toLowerCase() === email).map(l => normalizeClientDate(l.Date))).size;
      const pct = totalSessions > 0 ? `${Math.round((attended / totalSessions) * 100)}%` : "0%";
      const u = (appData.uniforms || []).find(x => String(x.ID) === String(st.ID));
      const hasUniform = (u && (u.Status === true || u.Status === "TRUE")) ? "Yes" : "No";
      return {
        "Sr_No": idx + 1,
        "ID": st.ID,
        "Name": `${st['First Name']} ${st['Last Name'] || ""}`.trim(),
        "Shakha": st.Shakha,
        "Dayitva": getRoleName(st.Responcibility),
        "Prashikshan": formatPrashikshanLabel(st.Prashikshan),
        "Phone": st.Phone || "",
        "Attended_Days": attended,
        "Total_Shakha_Days": totalSessions,
        "Regularity_Pct": pct,
        "Ganvesh_Complete": hasUniform
      };
    });

    const datewiseRows = logs.map(l => ({
      "Date": normalizeClientDate(l.Date),
      "Shakha": l.Shakha,
      "Name": l.ID,
      "Email": l.Email,
      "Time": l.Time || ""
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), "Swayamsevak_Summary");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(datewiseRows), "Datewise_Attendance");
    XLSX.writeFile(wb, `RSS_Shakha_Report_${selectedShakha}_${fromStr}_to_${toStr}.xlsx`);
    showNotice("शाखा उपस्थिति की Excel (.xlsx) रिपोर्ट डाउनलोड हो गई है।", "success");
    return;
  }

  let csv = "\uFEFFID,Name,Shakha,Responsibility,Prashikshan,Phone,Attended_Days,Total_Shakha_Days,Regularity_Pct,Ganvesh_Complete\n";
  shakhaStudents.forEach(st => {
    const email = String(st.Email || "").trim().toLowerCase();
    const attended = new Set(logs.filter(l => String(l.Email || "").trim().toLowerCase() === email).map(l => normalizeClientDate(l.Date))).size;
    const pct = totalSessions > 0 ? Math.round((attended / totalSessions) * 100) : 0;
    const u = (appData.uniforms || []).find(x => String(x.ID) === String(st.ID));
    const hasUniform = (u && (u.Status === true || u.Status === "TRUE")) ? "Yes" : "No";
    const fullName = `${st['First Name']} ${st['Last Name'] || ""}`.trim().replace(/,/g, " ");
    csv += `${st.ID},"${fullName}","${st.Shakha}","${getRoleName(st.Responcibility)}","${formatPrashikshanLabel(st.Prashikshan)}",${st.Phone || ""},${attended},${totalSessions},${pct}%,${hasUniform}\n`;
  });

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `RSS_Shakha_Report_${selectedShakha}_${fromStr}_to_${toStr}.csv`;
  link.click();
}

function renderAnalyticsCharts(stats, fromStr, toStr) {
  if (typeof Chart === "undefined") return;
  const shakhaNames = Object.keys(stats);
  const presentData = shakhaNames.map(s => stats[s].averageDaily);
  const enrolledData = shakhaNames.map(s => stats[s].enrolled);

  const ctx1 = document.getElementById('analyticsChart1').getContext('2d');
  if (chart1Instance) chart1Instance.destroy();

  chart1Instance = new Chart(ctx1, {
    type: 'bar',
    data: {
      labels: shakhaNames,
      datasets: [
        { label: 'उपस्थित संख्या (Present)', data: presentData, backgroundColor: '#ea580c', borderRadius: 6 },
        { label: 'कुल नामांकित (Enrolled)', data: enrolledData, backgroundColor: '#fed7aa', borderRadius: 6 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'top', labels: { font: { family: 'Mukta' } } } },
      scales: { y: { beginAtZero: true } }
    }
  });

  const ctx2 = document.getElementById('analyticsChart2').getContext('2d');
  if (chart2Instance) chart2Instance.destroy();

  const allowedShakhaSet = new Set(shakhaNames);
  const dateSet = new Set();
  (appData.attendanceLogs || []).forEach(l => {
    const d = normalizeClientDate(l.Date);
    if (d && d >= fromStr && d <= toStr && allowedShakhaSet.has(String(l.Shakha || "").trim())) {
      dateSet.add(d);
    }
  });

  let sortedTrendDates = Array.from(dateSet).sort();
  if (sortedTrendDates.length === 0) {
    sortedTrendDates = [toStr];
  }

  const dayLabels = sortedTrendDates.map(d => formatDisplayDate(d));
  const trendValues = sortedTrendDates.map(d =>
    (appData.attendanceLogs || []).filter(l =>
      normalizeClientDate(l.Date) === d && allowedShakhaSet.has(String(l.Shakha || "").trim())
    ).length
  );

  chart2Instance = new Chart(ctx2, {
    type: 'line',
    data: {
      labels: dayLabels,
      datasets: [{
        label: 'दैनिक उपस्थिति संख्या',
        data: trendValues,
        borderColor: '#c2410c',
        backgroundColor: 'rgba(234, 88, 12, 0.12)',
        fill: true,
        tension: 0.35,
        pointBackgroundColor: '#ea580c',
        pointRadius: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'top', labels: { font: { family: 'Mukta' } } } },
      scales: { y: { beginAtZero: true } }
    }
  });
}

// ==========================================
// 11. JODHPUR NAGAR SHAKHA MAP (LEAFLET.JS ON-DEMAND)
// ==========================================
async function initOrRenderShakhaMap() {
  try {
    await ensureLeafletLoaded();
  } catch (e) {
    return;
  }
  if (typeof L === "undefined") return;

  const mapContainer = document.getElementById('jodhpurNagarMap');
  if (!mapContainer) return;

  if (!nagarMapInstance) {
    nagarMapInstance = L.map('jodhpurNagarMap').setView(JODHPUR_NAGAR_CENTER, 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap contributors'
    }).addTo(nagarMapInstance);

    L.polygon(JODHPUR_NAGAR_BOUNDARY, {
      color: '#c2410c',
      weight: 3,
      dashArray: '6, 6',
      fillColor: '#fb923c',
      fillOpacity: 0.08
    }).addTo(nagarMapInstance).bindTooltip("जोधपुर नगर सीमा (Jodhpur Nagar Boundary)");

    nagarMarkersLayer = L.layerGroup().addTo(nagarMapInstance);
  }

  setTimeout(() => {
    nagarMapInstance.invalidateSize();
  }, 150);

  nagarMarkersLayer.clearLayers();
  const bounds = [];

  (appData.courses || []).forEach(c => {
    const sName = String(c.Shakha || "").trim();
    const lat = parseFloat(c.Latitude);
    const lng = parseFloat(c.Longitude);
    if (isNaN(lat) || isNaN(lng)) return;

    bounds.push([lat, lng]);
    const gMapUrl = c.MapLink || `https://www.google.com/maps?q=${lat},${lng}`;
    const waText = encodeURIComponent(`🚩 *राष्ट्रीय स्वयंसेवक संघ - जोधपुर नगर*\n*शाखा:* ${sName}\n📍 *स्थान:* ${c.Description || "जोधपुर नगर"}\n🗺️ *Google Maps लोकेशन:* ${gMapUrl}`);

    const bhagwaIcon = L.divIcon({
      className: 'custom-bhagwa-pin',
      html: `<div style="background:#ea580c;color:#fff;border:2px solid #fff;border-radius:9999px;padding:3px 8px;font-weight:700;font-size:11px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.35);">🚩 ${sName}</div>`,
      iconAnchor: [35, 14]
    });

    const popupHtml = `
      <div style="font-family:'Mukta',sans-serif;min-width:190px;">
        <h4 style="margin:0 0 4px 0;font-weight:700;color:#9a3412;font-size:14px;">🚩 ${sName}</h4>
        <p style="margin:0 0 8px 0;font-size:12px;color:#57534e;">${c.Description || "जोधपुर नगर शाखा"}</p>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <a href="${gMapUrl}" target="_blank" style="background:#ea580c;color:#fff;padding:4px 8px;border-radius:6px;font-size:11px;font-weight:700;text-decoration:none;">दिशा (Maps)</a>
          <a href="https://wa.me/?text=${waText}" target="_blank" style="background:#16a34a;color:#fff;padding:4px 8px;border-radius:6px;font-size:11px;font-weight:700;text-decoration:none;">WhatsApp भेजें</a>
        </div>
      </div>
    `;

    L.marker([lat, lng], { icon: bhagwaIcon })
      .addTo(nagarMarkersLayer)
      .bindPopup(popupHtml);
  });

  if (bounds.length > 0) {
    nagarMapInstance.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
  }

  renderShakhaMapList();
}

function renderShakhaMapList() {
  const container = document.getElementById('shakhaMapCardsGrid');
  if (!container) return;

  const admin = isNagarAdmin();
  const subAdmin = isShakhaSubAdminUser();
  container.innerHTML = "";

  (appData.courses || []).forEach(c => {
    const sName = String(c.Shakha || "").trim();
    const sDesc = String(c.Description || "").trim();
    const lat = parseFloat(c.Latitude);
    const lng = parseFloat(c.Longitude);
    const hasCoords = !isNaN(lat) && !isNaN(lng);
    const gMapUrl = c.MapLink || (hasCoords ? `https://www.google.com/maps?q=${lat},${lng}` : "");
    const canEditPin = admin || (subAdmin && currentUser && currentUser.shakha === sName);

    const waText = hasCoords
      ? encodeURIComponent(`🚩 *राष्ट्रीय स्वयंसेवक संघ - जोधपुर नगर*\n*शाखा:* ${sName}\n📍 *स्थान:* ${sDesc || "जोधपुर नगर"}\n🗺️ *Google Maps लोकेशन:* ${gMapUrl}`)
      : "";

    const card = document.createElement('div');
    card.className = "bg-white p-4 rounded-xl border border-orange-100 card-shadow flex flex-col justify-between gap-3";
    card.innerHTML = `
      <div>
        <div class="flex items-center justify-between gap-2 mb-1">
          <h4 class="font-bold text-stone-800 text-sm">🚩 ${sName}</h4>
          ${hasCoords
            ? `<span class="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full">पिन सेट है</span>`
            : `<span class="bg-amber-100 text-amber-800 text-[10px] font-bold px-2 py-0.5 rounded-full">पिन लंबित</span>`}
        </div>
        <p class="text-xs text-stone-600">${sDesc || "जोधपुर नगर शाखा"}</p>
        ${hasCoords ? `<p class="text-[11px] font-mono text-stone-400 mt-1">${lat.toFixed(5)}, ${lng.toFixed(5)}</p>` : ""}
      </div>

      <div class="flex flex-wrap items-center gap-1.5 pt-2 border-t border-stone-100">
        ${hasCoords ? `
          <button onclick="focusShakhaOnMap(${lat}, ${lng})" class="bg-orange-100 hover:bg-orange-200 text-saffron-900 text-xs font-bold px-2.5 py-1 rounded">
            <i class="fa-solid fa-crosshairs"></i> नक्शे पर देखें
          </button>
          <a href="${gMapUrl}" target="_blank" class="bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-bold px-2.5 py-1 rounded border">
            <i class="fa-solid fa-diamond-turn-right"></i> Maps
          </a>
          <a href="https://wa.me/?text=${waText}" target="_blank" class="bg-green-600 hover:bg-green-700 text-white text-xs font-bold px-2.5 py-1 rounded">
            <i class="fa-brands fa-whatsapp"></i> साझा करें
          </a>
        ` : ""}
        ${canEditPin ? `
          <button onclick="openPinPickerModal('${escape(sName)}')" class="bg-saffron-600 hover:bg-saffron-700 text-white text-xs font-bold px-2.5 py-1 rounded ml-auto">
            <i class="fa-solid fa-location-dot"></i> ${hasCoords ? "पिन बदलें" : "लोकेशन सेट करें"}
          </button>
        ` : ""}
      </div>
    `;
    container.appendChild(card);
  });
}

function focusShakhaOnMap(lat, lng) {
  if (!nagarMapInstance) return;
  nagarMapInstance.setView([lat, lng], 16);
  document.getElementById('jodhpurNagarMap')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function openPinPickerModal(shakhaEsc) {
  try {
    await ensureLeafletLoaded();
  } catch (e) {}

  const sName = unescape(shakhaEsc);
  const course = (appData.courses || []).find(c => String(c.Shakha || "").trim() === sName);
  const existingLat = course && !isNaN(parseFloat(course.Latitude)) ? parseFloat(course.Latitude) : JODHPUR_NAGAR_CENTER[0];
  const existingLng = course && !isNaN(parseFloat(course.Longitude)) ? parseFloat(course.Longitude) : JODHPUR_NAGAR_CENTER[1];

  document.getElementById('pinPickerShakha').value = sName;
  document.getElementById('pinPickerShakhaTitle').textContent = sName;
  document.getElementById('pinPickerDesc').value = course ? (course.Description || "") : "";
  document.getElementById('pinPickerLat').value = existingLat.toFixed(6);
  document.getElementById('pinPickerLng').value = existingLng.toFixed(6);

  document.getElementById('pinPickerModal').classList.remove('hidden');

  if (typeof L !== "undefined") {
    setTimeout(() => {
      if (!pinPickerMapInstance) {
        pinPickerMapInstance = L.map('pinPickerMapCanvas').setView([existingLat, existingLng], 15);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '© OpenStreetMap'
        }).addTo(pinPickerMapInstance);

        L.polygon(JODHPUR_NAGAR_BOUNDARY, {
          color: '#c2410c',
          weight: 2,
          dashArray: '5, 5',
          fillOpacity: 0.05
        }).addTo(pinPickerMapInstance);

        pinPickerMarker = L.marker([existingLat, existingLng], { draggable: true }).addTo(pinPickerMapInstance);
        pinPickerMarker.on('dragend', () => {
          const pos = pinPickerMarker.getLatLng();
          document.getElementById('pinPickerLat').value = pos.lat.toFixed(6);
          document.getElementById('pinPickerLng').value = pos.lng.toFixed(6);
        });

        pinPickerMapInstance.on('click', (e) => {
          pinPickerMarker.setLatLng(e.latlng);
          document.getElementById('pinPickerLat').value = e.latlng.lat.toFixed(6);
          document.getElementById('pinPickerLng').value = e.latlng.lng.toFixed(6);
        });
      } else {
        pinPickerMapInstance.invalidateSize();
        pinPickerMapInstance.setView([existingLat, existingLng], 15);
        pinPickerMarker.setLatLng([existingLat, existingLng]);
      }
    }, 150);
  }
}

function closePinPickerModal() {
  document.getElementById('pinPickerModal').classList.add('hidden');
}

function captureCurrentGpsForPin() {
  if (!navigator.geolocation) {
    alert("आपके ब्राउज़र में GPS लोकेशन समर्थित नहीं है।");
    return;
  }
  showNotice("आपकी वर्तमान GPS लोकेशन प्राप्त की जा रही है...", "info");
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      document.getElementById('pinPickerLat').value = lat.toFixed(6);
      document.getElementById('pinPickerLng').value = lng.toFixed(6);
      if (pinPickerMapInstance && pinPickerMarker) {
        pinPickerMapInstance.setView([lat, lng], 16);
        pinPickerMarker.setLatLng([lat, lng]);
      }
      hideNotice();
    },
    (err) => {
      showNotice("GPS लोकेशन प्राप्त नहीं हो सकी: " + err.message, "error");
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

async function submitShakhaPinLocation() {
  const shakha = document.getElementById('pinPickerShakha').value.trim();
  const latitude = parseFloat(document.getElementById('pinPickerLat').value);
  const longitude = parseFloat(document.getElementById('pinPickerLng').value);
  const description = document.getElementById('pinPickerDesc').value.trim();

  if (isNaN(latitude) || isNaN(longitude)) {
    alert("कृपया मानचित्र पर पिन चुनें या मान्य अक्षांश/देशांतर दर्ज करें।");
    return;
  }

  const mapLink = `https://www.google.com/maps?q=${latitude},${longitude}`;
  showNotice("शाखा की मानचित्र लोकेशन सुरक्षित की जा रही है...", "info");

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "updateShakhaLocation",
        locationData: { shakha, latitude, longitude, mapLink, description },
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      const targetCourse = (appData.courses || []).find(c => String(c.Shakha || "").trim().toLowerCase() === shakha.toLowerCase());
      if (targetCourse) {
        targetCourse.Latitude = latitude;
        targetCourse.Longitude = longitude;
        targetCourse.MapLink = mapLink;
        if (description) targetCourse.Description = description;
      }
      saveAppDataSnapshot(currentUser.id, appData);

      showNotice(resp.message, "success");
      closePinPickerModal();
      initOrRenderShakhaMap();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

// ==========================================
// 12. SAMAY SARINI, ROUTINE & UNIFORM (OPTIMISTIC STATE)
// ==========================================
function renderSamaySarini() {
  const admin = isNagarAdmin();
  let shakha = document.getElementById('samayShakhaFilter').value;
  if (!admin) shakha = currentUser.shakha;

  const tbody = document.getElementById('samayTbody');
  tbody.innerHTML = "";

  const schedules = appData.samaySarini.filter(s => String(s.Shakha || "").trim() === shakha.trim());

  schedules.forEach(s => {
    const kId = s.Karyakarta;
    const karyakartaObj = appData.students.find(st => String(st.ID) === String(kId));
    const kName = karyakartaObj ? (karyakartaObj.SecondaryName || karyakartaObj['First Name']) : `ID: ${kId}`;

    const tr = document.createElement('tr');
    tr.className = "hover:bg-orange-50/30";
    tr.innerHTML = `
      <td class="p-3 font-bold text-saffron-900">${s.Day}</td>
      <td class="p-3 text-stone-600">${s.Shakha}</td>
      <td class="p-3 font-semibold text-stone-800">${s.Karyakram}</td>
      <td class="p-3 text-stone-700">
        <span class="bg-orange-100 text-orange-800 px-2.5 py-0.5 rounded-full text-xs font-bold">${kName}</span>
      </td>
      <td class="p-3 text-center">
        <button onclick="openSamayEditModal('${s.Shakha}', '${s.Day}', '${escape(s.Karyakram)}', '${s.Karyakarta}')" class="text-xs bg-saffron-100 hover:bg-saffron-200 text-saffron-800 font-bold px-2.5 py-1 rounded">
          <i class="fa-solid fa-pen"></i> संपादन
        </button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function openSamayEditModal(shakha, day, karyakramEsc, currentKaryakartaId) {
  document.getElementById('samayEditShakha').value = shakha;
  document.getElementById('samayEditDay').value = day;
  document.getElementById('samayEditDisplay').textContent = `${day} - ${shakha} शाखा`;
  document.getElementById('samayEditKaryakram').value = unescape(karyakramEsc);

  const kSel = document.getElementById('samayEditKaryakarta');
  kSel.innerHTML = "";
  const shakhaStudents = appData.students.filter(s => String(s.Shakha || "").trim() === shakha.trim());
  shakhaStudents.forEach(st => {
    const opt = document.createElement('option');
    opt.value = st.ID;
    opt.textContent = `${st.SecondaryName || st['First Name']} ${st['Last Name'] || ""} (${getRoleName(st.Responcibility)})`;
    if (String(st.ID) === String(currentKaryakartaId)) opt.selected = true;
    kSel.appendChild(opt);
  });

  document.getElementById('samayEditModal').classList.remove('hidden');
}

function closeSamayEditModal() {
  document.getElementById('samayEditModal').classList.add('hidden');
}

async function submitSamayEdit() {
  const shakha = document.getElementById('samayEditShakha').value;
  const day = document.getElementById('samayEditDay').value;
  const karyakram = document.getElementById('samayEditKaryakram').value.trim();
  const karyakarta = document.getElementById('samayEditKaryakarta').value;

  showNotice("समय सारिणी अद्यतित की जा रही है...", "info");

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "updateSamaySariniItem",
        scheduleData: { shakha, day, karyakram, karyakarta },
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      const existing = (appData.samaySarini || []).find(
        s => String(s.Shakha || "").trim().toLowerCase() === shakha.trim().toLowerCase() && String(s.Day || "").trim() === day.trim()
      );
      if (existing) {
        existing.Karyakram = karyakram;
        existing.Karyakarta = karyakarta;
      } else {
        appData.samaySarini.push({ Shakha: shakha, Day: day, Karyakram: karyakram, Karyakarta: karyakarta });
      }
      saveAppDataSnapshot(currentUser.id, appData);

      showNotice(resp.message, "success");
      closeSamayEditModal();
      renderSamaySarini();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

async function submitDailyRoutine() {
  const shakha = document.getElementById('attendanceShakhaSelect').value;
  const routineData = {
    shakha: shakha,
    vyayam: document.getElementById('vyayam').checked,
    surya: document.getElementById('surya').checked,
    dand: document.getElementById('dand').checked,
    samata: document.getElementById('samata').checked,
    khel: document.getElementById('khel').checked,
    amrit: document.getElementById('amrit').checked,
    subhashit: document.getElementById('subhashit').checked,
    geet: document.getElementById('geet').checked,
    charcha: document.getElementById('charcha').checked,
    anya: document.getElementById('anyaNotes').value
  };

  showNotice("दैनिक गतिविधि सहेजी जा रही है...", "info");
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "saveDailyRoutine",
        routineData: routineData,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      showNotice("दैनिक गतिविधि सफलतापूर्वक दर्ज हुई!", "success");
      document.getElementById('routineForm').reset();
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

function renderUniformTable() {
  const admin = isNagarAdmin();
  let shakha = document.getElementById('uniformShakhaFilter').value;
  if (!admin) shakha = currentUser.shakha;

  const tbody = document.getElementById('uniformTbody');
  tbody.innerHTML = "";

  const shakhaStudents = appData.students.filter(s => String(s.Shakha || "").trim() === shakha.trim());

  shakhaStudents.forEach(st => {
    const u = appData.uniforms.find(x => String(x.ID) === String(st.ID)) || {};
    const isComplete = Boolean(u.Status === true || u.Status === "TRUE");

    const tr = document.createElement('tr');
    tr.className = "hover:bg-orange-50/30";
    tr.innerHTML = `
      <td class="p-2.5 font-semibold text-stone-800">${st.SecondaryName || st['First Name']}</td>
      <td class="p-2.5 text-center"><input type="checkbox" id="u-topi-${st.ID}" ${u.Topi ? 'checked' : ''}></td>
      <td class="p-2.5 text-center"><input type="checkbox" id="u-belt-${st.ID}" ${u.Belt ? 'checked' : ''}></td>
      <td class="p-2.5 text-center"><input type="checkbox" id="u-shoes-${st.ID}" ${u.Shoes ? 'checked' : ''}></td>
      <td class="p-2.5 text-center"><input type="checkbox" id="u-sox-${st.ID}" ${u.Sox ? 'checked' : ''}></td>
      <td class="p-2.5 text-center"><input type="checkbox" id="u-shirt-${st.ID}" ${u.Shirt ? 'checked' : ''}></td>
      <td class="p-2.5 text-center"><input type="checkbox" id="u-pant-${st.ID}" ${u.Pant ? 'checked' : ''}></td>
      <td class="p-2.5 text-center"><input type="checkbox" id="u-dand-${st.ID}" ${u.Dand ? 'checked' : ''}></td>
      <td class="p-2.5 text-center font-bold ${isComplete ? 'text-emerald-600' : 'text-stone-400'}">
        ${isComplete ? '<i class="fa-solid fa-circle-check text-emerald-500"></i> पूर्ण' : '<i class="fa-regular fa-circle"></i> अपूर्ण'}
      </td>
      <td class="p-2.5 text-center">
        <button onclick="saveStudentUniform(${st.ID}, '${shakha}')" class="bg-saffron-100 hover:bg-saffron-200 text-saffron-800 text-xs px-2.5 py-1 rounded font-semibold transition">
          सेव
        </button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

async function saveStudentUniform(studentId, shakha) {
  const uniformData = {
    id: studentId,
    shakha: shakha,
    topi: document.getElementById(`u-topi-${studentId}`).checked,
    belt: document.getElementById(`u-belt-${studentId}`).checked,
    shoes: document.getElementById(`u-shoes-${studentId}`).checked,
    sox: document.getElementById(`u-sox-${studentId}`).checked,
    shirt: document.getElementById(`u-shirt-${studentId}`).checked,
    pant: document.getElementById(`u-pant-${studentId}`).checked,
    dand: document.getElementById(`u-dand-${studentId}`).checked
  };

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "updateUniform",
        uniformData: uniformData,
        authorId: currentUser.id
      })
    });
    const resp = await res.json();
    if (resp.success) {
      const updated = resp.updatedUniform || {
        ID: studentId,
        Shakha: shakha,
        Topi: uniformData.topi,
        Belt: uniformData.belt,
        Shoes: uniformData.shoes,
        Sox: uniformData.sox,
        Shirt: uniformData.shirt,
        Pant: uniformData.pant,
        Dand: uniformData.dand,
        Status: Boolean(uniformData.topi && uniformData.belt && uniformData.shoes && uniformData.sox && uniformData.shirt && uniformData.pant && uniformData.dand)
      };
      const idx = (appData.uniforms || []).findIndex(u => String(u.ID).trim() === String(studentId).trim());
      if (idx >= 0) appData.uniforms[idx] = updated;
      else appData.uniforms.push(updated);
      saveAppDataSnapshot(currentUser.id, appData);

      showNotice("गणवेश स्थिति अद्यतित हुई!", "success");
      renderUniformTable();
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

// ==========================================
// 13. TAB & NOTICE HELPERS
// ==========================================
function switchTab(tabId) {
  const tabs = ['attendance', 'pravas', 'baithak', 'events', 'analytics', 'map', 'directory', 'samay', 'routine', 'uniform', 'authorities', 'courses'];
  tabs.forEach(t => {
    const sec = document.getElementById(`section-${t}`);
    const tabBtn = document.getElementById(`tab-${t}`);
    if (sec) sec.classList.add('hidden');
    if (tabBtn) tabBtn.classList.remove('tab-active');
  });

  const activeSec = document.getElementById(`section-${tabId}`);
  const activeBtn = document.getElementById(`tab-${tabId}`);
  if (activeSec) activeSec.classList.remove('hidden');
  if (activeBtn) activeBtn.classList.add('tab-active');

  if (tabId === 'pravas') {
    renderPravasModule();
  }
  if (tabId === 'baithak') {
    renderBaithakAttendanceList();
    renderBaithakAnalytics();
  }
  if (tabId === 'events') {
    renderEventsFeed();
    renderYearlyCalendar();
  }
  if (tabId === 'analytics') renderAnalyticsDashboard();
  if (tabId === 'map') initOrRenderShakhaMap();
  if (tabId === 'directory') {
    renderDirectoryTable();
    if (isShakhaSubAdminUser()) renderGatnayakSampark();
  }
  if (tabId === 'samay') renderSamaySarini();
  if (tabId === 'authorities') {
    renderAuthoritiesMasterTable();
    renderAuthorityTable();
    renderAuditLogTable();
  }
  if (tabId === 'courses') renderCourseTable();
}

function showNotice(msg, type) {
  const b = document.getElementById('noticeBanner');
  b.className = `mb-4 p-3 rounded-lg text-sm border flex items-center justify-between ${
    type === 'error' ? 'bg-red-50 text-red-700 border-red-200' :
    type === 'success' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
    'bg-orange-50 text-saffron-800 border-orange-200'
  }`;
  b.innerHTML = `<span><i class="fa-solid fa-circle-info mr-2"></i> ${msg}</span>
                 <button onclick="hideNotice()" class="font-bold text-lg leading-none">×</button>`;
  b.classList.remove('hidden');
}

function hideNotice() {
  document.getElementById('noticeBanner').classList.add('hidden');
}
