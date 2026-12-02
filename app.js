// =========================================================================
// CONFIGURATION: Deployed Google Apps Script Web App URL
// =========================================================================
const API_URL = "https://script.google.com/macros/s/AKfycbzWuFpX56td3SUPN8BhfmWUlfF9FMdqCT6aP9Wv6gMBRpySHsbUqc_O9bqdd7mrbo7NRQ/exec";

const OFFLINE_QUEUE_KEY = "rss_jodhpur_offline_attendance_v1";

let currentUser = null;
let appData = {
  todayDate: "",
  students: [],
  courses: [],
  authorities: [],
  routines: [],
  uniforms: [],
  samaySarini: [],
  todayAttendance: [],
  attendanceLogs: [],
  events: [],
  auditLogs: []
};

let currentAnalyticsTimeframe = "today";
let chart1Instance = null;
let chart2Instance = null;
let pendingFlyerBase64 = "";
let pendingFlyerMimeType = "";
let deferredInstallPrompt = null;
let birthdayShownThisSession = false;

const HINDI_MONTHS = [
  "जनवरी (January)", "फ़रवरी (February)", "मार्च (March)", "अप्रैल (April)",
  "मई (May)", "जून (June)", "जुलाई (July)", "अगस्त (August)",
  "सितंबर (September)", "अक्टूबर (October)", "नवंबर (November)", "दिसंबर (December)"
];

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
  document.getElementById('pwaHelpModal').classList.remove('hidden');
}

function closePwaInstallHelp() {
  document.getElementById('pwaHelpModal').classList.add('hidden');
}

// ==========================================
// LIVE CLOCK & INITIALIZATION
// ==========================================
setInterval(() => {
  const clockEl = document.getElementById('clockDisplay');
  if (clockEl) clockEl.textContent = new Date().toLocaleTimeString('hi-IN');
}, 1000);

window.addEventListener('online', () => {
  updateOfflineStatusBar();
  syncOfflineQueueNow();
});

window.addEventListener('offline', () => {
  updateOfflineStatusBar();
});

window.addEventListener('DOMContentLoaded', () => {
  initAttendanceDatePicker();
  updateOfflineStatusBar();

  const savedSession = sessionStorage.getItem("rss_jodhpur_user");
  if (savedSession) {
    try {
      currentUser = JSON.parse(savedSession);
      if (currentUser && [1, 2, 3, 4].includes(parseInt(currentUser.authority, 10))) {
        enterAuthenticatedApp();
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

function initAttendanceDatePicker() {
  const dateInput = document.getElementById('attendanceDateInput');
  if (!dateInput) return;
  const todayIso = getTodayIsoIST();
  dateInput.value = todayIso;
  dateInput.max = todayIso;

  if (currentUser && !isNagarAdmin()) {
    const minD = new Date();
    minD.setDate(minD.getDate() - 3);
    const minIso = `${minD.getFullYear()}-${String(minD.getMonth() + 1).padStart(2, '0')}-${String(minD.getDate()).padStart(2, '0')}`;
    dateInput.min = minIso;
  } else {
    dateInput.removeAttribute('min');
  }
}

// ==========================================
// 1. 4-DIGIT PIN LOGIN, LOGOUT & SELF PIN CHANGE
// ==========================================
function togglePinVisibility() {
  const input = document.getElementById('loginPin');
  const icon = document.getElementById('pinEyeIcon');
  if (input.type === 'password') {
    input.type = 'text';
    icon.className = 'fa-solid fa-eye-slash';
  } else {
    input.type = 'password';
    icon.className = 'fa-solid fa-eye';
  }
}

function showLoginGate() {
  document.getElementById('loginGateScreen').classList.remove('hidden');
  document.getElementById('authenticatedApp').classList.add('hidden');
}

function enterAuthenticatedApp() {
  document.getElementById('loginGateScreen').classList.add('hidden');
  document.getElementById('authenticatedApp').classList.remove('hidden');
  applyRolePermissionsUI();
  initAttendanceDatePicker();
  updateOfflineStatusBar();
  loadDataFromBackend(true);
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
      enterAuthenticatedApp();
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

function logoutUser() {
  sessionStorage.removeItem("rss_jodhpur_user");
  currentUser = null;
  document.getElementById('loginUserId').value = "";
  document.getElementById('loginPin').value = "";
  showLoginGate();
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
  return currentUser && [3, 4].includes(parseInt(currentUser.authority, 10));
}

function applyRolePermissionsUI() {
  const admin = isNagarAdmin();
  document.getElementById('currentUserName').textContent = currentUser.secondaryName || currentUser.name;
  const badgeLabel = admin ? "प्रशासक (Admin)" : "शाखा उप-प्रशासक (Sub-Admin)";
  document.getElementById('currentUserRole').textContent = `${badgeLabel} • ${currentUser.shakha || "नगर"}`;

  document.getElementById('tab-authorities').classList.toggle('hidden', !admin);
  document.getElementById('tab-courses').classList.toggle('hidden', !admin);
  document.getElementById('adminCombinedMailFooter').classList.toggle('hidden', !admin);
  document.getElementById('btnCreateYearlyEvent').classList.toggle('hidden', !admin);

  document.getElementById('directoryScopeDesc').textContent = admin
    ? "प्रशासक दृश्य: आप जोधपुर नगर की सभी शाखाओं के स्वयंसेवकों को देख, जोड़, संपादित या हटा सकते हैं।"
    : `उप-प्रशासक दृश्य: आप केवल "${currentUser.shakha}" शाखा के स्वयंसेवकों को देख व संपादित कर सकते हैं।`;
}

// ==========================================
// 2. DATA SYNC & IN-APP BIRTHDAY POPUP (NO EMAIL)
// ==========================================
async function loadDataFromBackend(showLoading = false) {
  if (!currentUser) return;
  if (showLoading) showNotice("Google Sheet से ताज़ा डेटा लोड हो रहा है...", "info");

  try {
    const res = await fetch(`${API_URL}?action=getInitialData&authorId=${encodeURIComponent(currentUser.id)}&_t=${Date.now()}`);
    const data = await res.json();

    if (data && data.success) {
      appData = data;
      if (!Array.isArray(appData.events)) appData.events = [];
      if (!Array.isArray(appData.auditLogs)) appData.auditLogs = [];
      if (data.currentUser) {
        currentUser = data.currentUser;
        sessionStorage.setItem("rss_jodhpur_user", JSON.stringify(currentUser));
        applyRolePermissionsUI();
        initAttendanceDatePicker();
      }
      hideNotice();
      setupUI();
      checkTodayBirthdaysPopup();
    } else {
      showNotice("त्रुटि: " + (data.error || "डेटा लोड नहीं हो सका"), "error");
    }
  } catch (err) {
    showNotice("नेटवर्क त्रुटि: " + err.message, "error");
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
      const wishMsg = encodeURIComponent(`🚩 नमस्ते ${callName} जी,
राष्ट्रीय स्वयंसेवक संघ, जोधपुर नगर परिवार की ओर से आपको जन्मदिवस की हार्दिक शुभकामनाएँ! ईश्वर आपको उत्तम स्वास्थ्य, दीर्घायु एवं राष्ट्र सेवा की ऊर्जा प्रदान करें। 🎂🙏`);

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
  renderAttendanceList();
  renderEventsFeed();
  renderYearlyCalendar();
  renderDirectoryTable();
  renderGatnayakSampark();
  renderSamaySarini();
  renderUniformTable();
  if (isNagarAdmin()) {
    renderAuthorityTable();
    renderAuditLogTable();
    renderCourseTable();
  }
  renderAnalyticsDashboard();
}

function getRoleName(roleId) {
  const found = appData.authorities.find(a => parseInt(a.ID, 10) === parseInt(roleId, 10));
  return found ? found.Name : `दायित्व ${roleId}`;
}

function populateDropdowns() {
  const admin = isNagarAdmin();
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

  ['dirShakhaFilter', 'authShakhaFilter'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const prev = el.value;
    el.innerHTML = admin ? '<option value="ALL">समस्त जोधपुर नगर</option>' : '';
    visibleCourses.forEach(c => {
      const opt = document.createElement('option');
      opt.value = String(c.Shakha).trim();
      opt.textContent = String(c.Shakha).trim();
      el.appendChild(opt);
    });
    if (!admin && currentUser.shakha) {
      el.value = currentUser.shakha.trim();
    } else if (prev) {
      el.value = prev;
    }
  });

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
// 3. ATTENDANCE (BACKDATED PICKER + OFFLINE SYNC + WHATSAPP)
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

  // Match logs for the selected Shakha AND selected Date (supports backdated view/edit)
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
  document.getElementById('attendanceCounter').textContent = `उपस्थिति: ${checked.length} / ${all.length}`;
}

document.addEventListener('change', (e) => {
  if (e.target.classList.contains('att-checkbox')) updateCounter();
});

// Offline Queue Helpers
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

  // Save locally if offline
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
      showNotice(resp.message, "success");
      loadDataFromBackend(false);
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    // Fallback to offline queue on network failure
    const q = getOfflineQueue().filter(x => !(x.shakha === shakha && x.targetDate === targetDate));
    q.push(payload);
    saveOfflineQueue(q);
    showNotice("नेटवर्क अवरोध के कारण उपस्थिति ऑफ़लाइन कतार में सुरक्षित कर ली गई है।", "info");
  }
}

// One-Tap WhatsApp Share for Attendance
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

  const text = `🚩 *राष्ट्रीय स्वयंसेवक संघ - जोधपुर नगर*
` +
    `*शाखा:* ${shakha} | *दिनांक:* ${displayDate}
` +
    `📊 *कुल संख्या:* ${allBoxes.length} | ✅ *उपस्थित:* ${presentNames.length} | ❌ *अनुपस्थित:* ${absentNames.length}

` +
    `*उपस्थित स्वयंसेवक:* ${presentNames.length > 0 ? presentNames.join(", ") : "कोई नहीं"}

` +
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
  if (!confirm("क्या आप समस्त नगर की संयुक्त उपस्थिति रिपोर्ट दायित्व 3 और 4 को भेजना चाहते हैं?")) return;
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
// 4. EVENTS, FLYERS & YEARLY CALENDAR + WHATSAPP SHARE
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
    alert("वार्षिक कैलेंडर केवल नगर कार्यवाह (3) और नगर सह कार्यवाह (4) द्वारा संपादित किया जा सकता है।");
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
  let msg = `🚩 *राष्ट्रीय स्वयंसेवक संघ - जोधपुर नगर*
` +
    `*कार्यक्रम:* ${ev.Title} (${scopeLabel})
` +
    `📅 *दिनांक:* ${formatDisplayDate(ev.EventDate)} | ⏰ *समय:* ${ev.EventTime || "07:00"}
` +
    `📍 *स्थान:* ${ev.Address || "-"}
`;

  if (ev.Description) msg += `
📝 *विवरण:* ${ev.Description}
`;
  if (ev.FlyerUrl) msg += `
🖼️ *पोस्टर देखें:* ${ev.FlyerUrl}`;

  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank");
}

function renderEventsFeed() {
  const grid = document.getElementById('eventsFlyerGrid');
  if (!grid) return;

  const filterVal = document.getElementById('eventShakhaFilter').value || "ALL";
  const admin = isNagarAdmin();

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
    const canManage = admin || (!isYearly && String(ev.TargetShakhas || "").trim() === currentUser.shakha.trim());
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
      showNotice(resp.message, "success");
      loadDataFromBackend(false);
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
      showNotice(resp.message, "success");
      loadDataFromBackend(false);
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
// 5. AUTHORITY, PIN & AUDIT LOG MANAGEMENT (ADMIN 3 & 4 ONLY)
// ==========================================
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
    const optionsHtml = appData.authorities.map(a =>
      `<option value="${a.ID}" ${parseInt(a.ID, 10) === currentRole ? 'selected' : ''}>${a.Name} (${a.ID})</option>`
    ).join("");

    const tr = document.createElement('tr');
    tr.className = "hover:bg-orange-50/40";
    tr.innerHTML = `
      <td class="p-2.5 text-center font-bold text-stone-500">${st.ID}</td>
      <td class="p-2.5 font-bold text-stone-800">${st['First Name']} ${st['Last Name'] || ""}</td>
      <td class="p-2.5"><span class="bg-orange-100 text-saffron-800 text-xs font-semibold px-2 py-0.5 rounded">${st.Shakha}</span></td>
      <td class="p-2.5 font-mono text-xs text-stone-600">${st.Phone || "-"}</td>
      <td class="p-2.5 text-xs font-bold text-stone-700">${getRoleName(currentRole)}</td>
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
      showNotice(resp.message, "success");
      loadDataFromBackend(false);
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
      showNotice(resp.message, "success");
      loadDataFromBackend(false);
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
// 6. SHAKHA MANAGEMENT: ADD, RENAME, DELETE (ADMIN 3 & 4 ONLY)
// ==========================================
function renderCourseTable() {
  if (!isNagarAdmin()) return;
  const tbody = document.getElementById('courseTbody');
  tbody.innerHTML = "";

  appData.courses.forEach(c => {
    const sName = String(c.Shakha || "").trim();
    const sDesc = String(c.Description || "").trim();

    const tr = document.createElement('tr');
    tr.className = "hover:bg-orange-50/40";
    tr.innerHTML = `
      <td class="p-3 font-bold text-stone-800">${sName}</td>
      <td class="p-3 text-stone-600 text-xs">${sDesc || "जोधपुर नगर शाखा"}</td>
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
// 7. DIRECTORY & GATNAYAK 3+ DAYS ABSENTEE SAMPARK TRACKER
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
  let shakhaFilter = document.getElementById('dirShakhaFilter').value;
  if (!admin) shakhaFilter = currentUser.shakha;

  const search = (document.getElementById('dirSearchInput').value || "").trim().toLowerCase();
  const tbody = document.getElementById('directoryTbody');
  tbody.innerHTML = "";

  let list = appData.students;
  if (shakhaFilter !== "ALL") {
    list = list.filter(s => String(s.Shakha || "").trim() === shakhaFilter.trim());
  }

  if (search) {
    list = list.filter(s => {
      const fn = (s['First Name'] || "").toLowerCase();
      const ln = (s['Last Name'] || "").toLowerCase();
      const sn = (s.SecondaryName || "").toLowerCase();
      const ph = String(s.Phone || "");
      return fn.includes(search) || ln.includes(search) || sn.includes(search) || ph.includes(search);
    });
  }

  list.forEach(st => {
    const gatObj = appData.students.find(g => String(g.ID) === String(st.Gatnayak));
    const gatName = gatObj ? (gatObj.SecondaryName || gatObj['First Name']) : "-";

    const tr = document.createElement('tr');
    tr.className = "hover:bg-orange-50/40";
    tr.innerHTML = `
      <td class="p-2.5 text-center text-stone-500 font-bold">${st.ID}</td>
      <td class="p-2.5 font-bold text-stone-800">${st['First Name']} ${st['Last Name'] || ""}</td>
      <td class="p-2.5"><span class="bg-orange-100 text-saffron-800 font-semibold px-2 py-0.5 rounded text-xs">${st.Shakha}</span></td>
      <td class="p-2.5 text-xs text-stone-700">${getRoleName(st.Responcibility)}</td>
      <td class="p-2.5 text-xs text-stone-600">${gatName}</td>
      <td class="p-2.5 font-mono text-xs text-stone-600">${st.Phone || "-"}</td>
      <td class="p-2.5 text-center">
        <button onclick="openEditModal(${st.ID})" class="px-2.5 py-1 rounded text-xs font-bold bg-saffron-100 text-saffron-800 hover:bg-saffron-200 transition flex items-center justify-center gap-1 mx-auto">
          <i class="fa-solid fa-pen-to-square"></i>
          <span>संपादित करें</span>
        </button>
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
  // Group recorded Shakha dates per Shakha
  const shakhaDatesMap = {};
  logs.forEach(l => {
    const s = String(l.Shakha || "").trim();
    const d = normalizeClientDate(l.Date);
    if (!s || !d) return;
    if (!shakhaDatesMap[s]) shakhaDatesMap[s] = new Set();
    shakhaDatesMap[s].add(d);
  });

  // Sort unique dates descending per Shakha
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

  // Group by Gatnayak ID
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
      const msg = encodeURIComponent(`🚩 नमस्ते ${callName} जी,
आप विगत ${missedDays} दिनों से ${student.Shakha} शाखा में नहीं आ पाए हैं। आशा है आप सकुशल होंगे। कल प्रातः शाखा में अवश्य पधारें।`);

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
  const student = appData.students.find(s => parseInt(s.ID, 10) === parseInt(studentId, 10));
  if (!student) return;

  const admin = isNagarAdmin();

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
      showNotice(resp.message, "success");
      closeEditModal();
      loadDataFromBackend(false);
    } else {
      showNotice("त्रुटि: " + resp.error, "error");
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

function openEnrollNewModal() {
  const admin = isNagarAdmin();
  document.getElementById('addStudentForm').reset();
  if (!admin && currentUser.shakha) {
    document.getElementById('addShakha').value = currentUser.shakha;
    document.getElementById('addRole').value = 0;
  }
  document.getElementById('addShakha').disabled = !admin;
  document.getElementById('addRole').disabled = !admin;
  document.getElementById('studentAddModal').classList.remove('hidden');
}

function closeAddModal() {
  document.getElementById('studentAddModal').classList.add('hidden');
}

async function submitStudentAdd() {
  const firstName = document.getElementById('addFirstName').value.trim();
  const lastName = document.getElementById('addLastName').value.trim();
  const phone = document.getElementById('addPhone').value.trim();

  const studentData = {
    firstName: firstName,
    lastName: lastName,
    secondaryName: document.getElementById('addSecondaryName').value.trim(),
    email: document.getElementById('addEmail').value.trim(),
    shakha: document.getElementById('addShakha').value,
    age: document.getElementById('addAge').value,
    phone: phone,
    dob: document.getElementById('addDob').value,
    responsibility: document.getElementById('addRole').value,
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
// 8. ANALYTICS, GANVESH READINESS & BAITHAK CSV REPORT
// ==========================================
function changeAnalyticsTimeframe(tf) {
  currentAnalyticsTimeframe = tf;
  ['today', 'week', 'month'].forEach(t => {
    const btn = document.getElementById(`btn-time-${t}`);
    btn.className = t === tf
      ? "px-3.5 py-1.5 rounded-lg bg-saffron-600 text-white shadow-sm transition"
      : "px-3.5 py-1.5 rounded-lg text-stone-600 hover:text-stone-900 transition";
  });
  renderAnalyticsDashboard();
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

  const now = new Date();
  let startDate = new Date();
  if (currentAnalyticsTimeframe === 'today') {
    startDate.setHours(0, 0, 0, 0);
    document.getElementById('tablePeriodLabel').textContent = "आज: " + now.toLocaleDateString('hi-IN');
    document.getElementById('colActiveDays').textContent = "स्थिति";
    document.getElementById('colTotalCount').textContent = "आज उपस्थित संख्या";
    document.getElementById('colAvgCount').textContent = "आज की उपस्थिति";
    document.getElementById('kpiLabelTotalPresent').textContent = "आज कुल उपस्थित";
  } else if (currentAnalyticsTimeframe === 'week') {
    startDate.setDate(now.getDate() - 7);
    startDate.setHours(0, 0, 0, 0);
    document.getElementById('tablePeriodLabel').textContent = "विगत 7 दिवस";
    document.getElementById('colActiveDays').textContent = "शाखा कार्य दिवस";
    document.getElementById('colTotalCount').textContent = "कुल उपस्थिति योग";
    document.getElementById('colAvgCount').textContent = "दैनिक औसत उपस्थिति";
    document.getElementById('kpiLabelTotalPresent').textContent = "सप्ताह में कुल उपस्थिति";
  } else {
    startDate.setDate(now.getDate() - 30);
    startDate.setHours(0, 0, 0, 0);
    document.getElementById('tablePeriodLabel').textContent = "विगत 30 दिवस";
    document.getElementById('colActiveDays').textContent = "शाखा कार्य दिवस";
    document.getElementById('colTotalCount').textContent = "कुल उपस्थिति योग";
    document.getElementById('colAvgCount').textContent = "दैनिक औसत उपस्थिति";
    document.getElementById('kpiLabelTotalPresent').textContent = "माह में कुल उपस्थिति";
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
  const todayStr = getTodayIsoIST();

  logs.forEach(log => {
    if (!log.Date) return;
    const dayKey = normalizeClientDate(log.Date);
    const logDate = new Date(dayKey);
    if (isNaN(logDate.getTime())) return;

    const sName = String(log.Shakha || "").trim();

    if (stats[sName]) {
      if (currentAnalyticsTimeframe === 'today') {
        if (dayKey === todayStr) {
          stats[sName].totalPresent++;
          stats[sName].uniqueDays.add(dayKey);
        }
      } else if (logDate >= startDate && logDate <= now) {
        stats[sName].totalPresent++;
        stats[sName].uniqueDays.add(dayKey);
      }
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

    if (currentAnalyticsTimeframe === 'today') {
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
    const daysDisplay = currentAnalyticsTimeframe === 'today'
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

  renderAnalyticsCharts(stats);
  renderIndividualRegularityTable();
}

function renderIndividualRegularityTable() {
  const tbody = document.getElementById('regularityTbody');
  const filterEl = document.getElementById('regularityShakhaFilter');
  if (!tbody || !filterEl) return;

  const selectedShakha = filterEl.value || currentUser.shakha;
  const now = new Date();
  const cutoff = new Date();
  cutoff.setDate(now.getDate() - 30);

  const logs = (appData.attendanceLogs || []).filter(l => {
    if (String(l.Shakha || "").trim() !== selectedShakha.trim()) return false;
    const dt = new Date(normalizeClientDate(l.Date));
    return !isNaN(dt.getTime()) && dt >= cutoff && dt <= now;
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

function downloadBaithakCsvReport() {
  const selectedShakha = document.getElementById('regularityShakhaFilter').value || currentUser.shakha;
  const now = new Date();
  const cutoff = new Date();
  cutoff.setDate(now.getDate() - 30);

  const logs = (appData.attendanceLogs || []).filter(l => {
    if (String(l.Shakha || "").trim() !== selectedShakha.trim()) return false;
    const dt = new Date(normalizeClientDate(l.Date));
    return !isNaN(dt.getTime()) && dt >= cutoff && dt <= now;
  });

  const totalSessions = new Set(logs.map(l => normalizeClientDate(l.Date))).size;
  const shakhaStudents = appData.students.filter(s => String(s.Shakha || "").trim() === selectedShakha.trim());

  let csv = "﻿ID,Name,Shakha,Responsibility,Phone,Attended_Days_30D,Total_Shakha_Days,Regularity_Pct,Ganvesh_Complete
";
  shakhaStudents.forEach(st => {
    const email = String(st.Email || "").trim().toLowerCase();
    const attended = new Set(logs.filter(l => String(l.Email || "").trim().toLowerCase() === email).map(l => normalizeClientDate(l.Date))).size;
    const pct = totalSessions > 0 ? Math.round((attended / totalSessions) * 100) : 0;
    const u = (appData.uniforms || []).find(x => String(x.ID) === String(st.ID));
    const hasUniform = (u && (u.Status === true || u.Status === "TRUE")) ? "Yes" : "No";
    const fullName = `${st['First Name']} ${st['Last Name'] || ""}`.trim().replace(/,/g, " ");

    csv += `${st.ID},"${fullName}","${st.Shakha}","${getRoleName(st.Responcibility)}",${st.Phone || ""},${attended},${totalSessions},${pct}%,${hasUniform}
`;
  });

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `RSS_Baithak_Report_${selectedShakha}_${getTodayIsoIST()}.csv`;
  link.click();
}

function renderAnalyticsCharts(stats) {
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

  const daysCount = currentAnalyticsTimeframe === 'today' ? 1 : (currentAnalyticsTimeframe === 'week' ? 7 : 14);
  const dayLabels = [];
  const trendValues = [];
  const allowedShakhaSet = new Set(shakhaNames);

  for (let i = daysCount - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    dayLabels.push(d.toLocaleDateString('hi-IN', { weekday: 'short', day: 'numeric' }));

    const count = (appData.attendanceLogs || []).filter(l => {
      if (!l.Date || !allowedShakhaSet.has(String(l.Shakha || "").trim())) return false;
      return normalizeClientDate(l.Date) === dayStr;
    }).length;

    trendValues.push(count);
  }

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
// 9. SAMAY SARINI, ROUTINE & UNIFORM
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
      showNotice(resp.message, "success");
      closeSamayEditModal();
      loadDataFromBackend(false);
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
      showNotice("गणवेश स्थिति अद्यतित हुई!", "success");
      loadDataFromBackend(false);
    }
  } catch (err) {
    showNotice("त्रुटि: " + err.message, "error");
  }
}

// ==========================================
// 10. TAB & NOTICE HELPERS
// ==========================================
function switchTab(tabId) {
  const tabs = ['attendance', 'events', 'analytics', 'directory', 'samay', 'routine', 'uniform', 'authorities', 'courses'];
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

  if (tabId === 'events') {
    renderEventsFeed();
    renderYearlyCalendar();
  }
  if (tabId === 'analytics') renderAnalyticsDashboard();
  if (tabId === 'directory') renderGatnayakSampark();
  if (tabId === 'samay') renderSamaySarini();
  if (tabId === 'authorities') {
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
                 <button onclick="hideNotice()" class="font-bold text-lg leading-none">&times;</button>`;
  b.classList.remove('hidden');
}

function hideNotice() {
  document.getElementById('noticeBanner').classList.add('hidden');
}
