'use strict';

/* ========== Utilities ========== */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const iso = d => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 6e4);
  return z.toISOString().slice(0, 10);
};
const today = () => iso(new Date());
const fmtD = s => {
  if (!s) return '-';
  const p = s.split('-');
  return `${p[2]}/${p[1]}/${p[0]}`;
};
const money = n => 'RM ' + Number(n || 0).toLocaleString('en-MY', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});
const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase();
const col = n => {
  let h = 0;
  for (const c of String(n)) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h} 48% 42%)`;
};
const byName = (a, b) => a.name.localeCompare(b.name);
const ageOf = d => {
  if (!d) return '';
  const b = new Date(d), n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--;
  return a;
};
const daysTo = d => Math.ceil((new Date(d + 'T00:00') - new Date(today() + 'T00:00')) / 864e5);

const ICONS = {
  dash: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-7 7-7s7 3 7 7"/><path d="M16 4a4 4 0 010 8M22 21c0-3-2-5.5-5-6.5"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pay: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4M15 15h3"/>',
  doc: '<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>'
};
const ic = n => `<svg class="ic" viewBox="0 0 24 24">${ICONS[n]}</svg>`;

let toastT;
function toast(m) {
  const t = $('#toast');
  t.textContent = m;
  t.style.display = 'block';
  clearTimeout(toastT);
  toastT = setTimeout(() => t.style.display = 'none', 2200);
}

/* ========== IndexedDB (Upgraded to v2 with claims, overtime, assets) ========== */
let db;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('hr_offline', 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      ['employees', 'photos', 'leaves', 'attendance', 'claims', 'overtime', 'assets'].forEach(n => {
        if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: 'id' });
      });
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv', { keyPath: 'k' });
    };
    r.onsuccess = () => { db = r.result; res(); };
    r.onerror = () => rej(r.error);
  });
}
const store = (n, m) => db.transaction(n, m || 'readonly').objectStore(n);
const rq = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const dbAll = n => rq(store(n).getAll());
const dbGet = (n, k) => rq(store(n).get(k));
const dbPut = (n, v) => rq(store(n, 'readwrite').put(v));
const dbDel = (n, k) => rq(store(n, 'readwrite').delete(k));
const dbClear = n => rq(store(n, 'readwrite').clear());

function bulkPut(n, arr) {
  return new Promise((res, rej) => {
    const t = db.transaction(n, 'readwrite');
    const s = t.objectStore(n);
    arr.forEach(v => s.put(v));
    t.oncomplete = res;
    t.onerror = () => rej(t.error);
  });
}

function bulkDel(n, keys) {
  return new Promise((res, rej) => {
    const t = db.transaction(n, 'readwrite');
    const s = t.objectStore(n);
    keys.forEach(k => s.delete(k));
    t.oncomplete = res;
    t.onerror = () => rej(t.error);
  });
}

/* ========== Data & Constants ========== */
const LT = {
  AL: 'Annual Leave',
  MC: 'Medical Leave (MC)',
  ML: 'Maternity Leave',
  PT: 'Paternity Leave',
  EL: 'Emergency Leave',
  UL: 'Unpaid Leave',
  OT: 'Other Leave'
};
const CLAIM_CATS = ['Medical', 'Travel / Mileage', 'Meal / Entertainment', 'Office Supplies', 'Training', 'Other'];
const OT_RATES = {
  '1.5': 'Normal Workday (1.5×)',
  '2.0': 'Rest Day (2.0×)',
  '3.0': 'Public Holiday (3.0×)'
};
const TYPES = ['Permanent', 'Contract', 'Probation', 'Part-Time', 'Intern'];
const STATUSES = ['Active', 'Long Leave', 'Resigned'];
const ATT = {
  H: 'Present',
  L: 'Late',
  A: 'Absent',
  C: 'On Leave',
  M: 'MC',
  O: 'Outstation'
};
const REST = {
  '6,0': 'Saturday & Sunday',
  '0': 'Sunday only',
  '5,6': 'Friday & Saturday'
};

// Malaysia Public Holidays (2026 & 2027 Key National Holidays)
const MY_HOLIDAYS = {
  '2026-01-01': "New Year's Day",
  '2026-02-01': 'Federal Territory Day / Thaipusam',
  '2026-02-17': 'Chinese New Year',
  '2026-02-18': 'Chinese New Year (Day 2)',
  '2026-03-20': 'Hari Raya Aidilfitri',
  '2026-03-21': 'Hari Raya Aidilfitri (Day 2)',
  '2026-05-01': 'Labour Day',
  '2026-05-27': 'Hari Raya Haji',
  '2026-05-31': 'Wesak Day',
  '2026-06-01': "Agong's Birthday",
  '2026-06-16': 'Awal Muharram',
  '2026-08-25': 'Maulidur Rasul',
  '2026-08-31': 'Merdeka Day',
  '2026-09-16': 'Malaysia Day',
  '2026-11-08': 'Deepavali',
  '2026-12-25': 'Christmas Day',
  '2027-01-01': "New Year's Day",
  '2027-02-06': 'Chinese New Year',
  '2027-02-07': 'Chinese New Year (Day 2)',
  '2027-03-10': 'Hari Raya Aidilfitri',
  '2027-03-11': 'Hari Raya Aidilfitri (Day 2)',
  '2027-05-01': 'Labour Day',
  '2027-05-17': 'Hari Raya Haji',
  '2027-08-31': 'Merdeka Day',
  '2027-09-16': 'Malaysia Day',
  '2027-12-25': 'Christmas Day'
};

const DEF = {
  company: '',
  departments: ['Administration', 'Finance', 'Operations', 'Human Resources', 'Sales', 'IT'],
  ent: { AL: 14, MC: 14, ML: 98, PT: 7, EL: 3, UL: 0, OT: 0 },
  rest: '6,0',
  epfEmpRate: 11,
  epfErRate: 13,
  pinHash: ''
};

const LEGACY_MAP = {
  'Tetap': 'Permanent', 'Kontrak': 'Contract', 'Percubaan': 'Probation', 'Sambilan': 'Part-Time',
  'Aktif': 'Active', 'Cuti Panjang': 'Long Leave', 'Berhenti': 'Resigned',
  'Lelaki': 'Male', 'Perempuan': 'Female',
  'Bujang': 'Single', 'Berkahwin': 'Married', 'Bercerai': 'Divorced', 'Balu/Duda': 'Widowed',
  'Menunggu': 'Pending', 'Lulus': 'Approved', 'Ditolak': 'Rejected'
};
const normVal = v => LEGACY_MAP[v] || v;

const S = {
  emp: [],
  photos: {},
  leaves: [],
  claims: [],
  ot: [],
  assets: [],
  set: JSON.parse(JSON.stringify(DEF)),
  view: 'dash',
  q: '',
  fl: { dept: '', status: 'Active' },
  lf: 'All',
  lvTab: 'list',
  calYM: today().slice(0, 7),
  calSel: today(),
  attDate: today(),
  attMap: {},
  payTab: 'payslip'
};

const F_PERSONAL = [
  ['staffNo', 'Staff ID', 'text'],
  ['name', 'Full Name *', 'text'],
  ['nric', 'NRIC / Passport No.', 'text'],
  ['gender', 'Gender', 'sel', ['Male', 'Female']],
  ['dob', 'Date of Birth', 'date'],
  ['marital', 'Marital Status', 'sel', ['Single', 'Married', 'Divorced', 'Widowed']],
  ['nationality', 'Nationality', 'text'],
  ['race', 'Race', 'text'],
  ['religion', 'Religion', 'text'],
  ['phone', 'Phone Number', 'tel'],
  ['email', 'Email Address', 'email'],
  ['address', 'Address', 'area']
];
const F_JOB = [
  ['department', 'Department', 'dept'],
  ['position', 'Position / Role', 'text'],
  ['type', 'Employment Type', 'sel', TYPES],
  ['status', 'Status', 'sel', STATUSES],
  ['joinDate', 'Join Date', 'date'],
  ['confirmDate', 'Confirmation Date', 'date'],
  ['contractEnd', 'Contract End Date', 'date'],
  ['resignDate', 'Resignation Date', 'date'],
  ['manager', 'Reporting Manager', 'text']
];
const F_PAY = [
  ['salary', 'Basic Salary (RM)', 'number'],
  ['bank', 'Bank Name', 'text'],
  ['bankAcc', 'Bank Account No.', 'text'],
  ['epf', 'EPF (KWSP) No.', 'text'],
  ['socso', 'SOCSO (PERKESO) No.', 'text'],
  ['tax', 'Income Tax (LHDN) No.', 'text']
];
const F_EMG = [
  ['emName', 'Next of Kin Name', 'text'],
  ['emRel', 'Relationship', 'text'],
  ['emPhone', 'Emergency Contact No.', 'tel']
];
const F_NOTE = [
  ['notes', 'Notes', 'area']
];
const ALLF = [].concat(F_PERSONAL, F_JOB, F_PAY, F_EMG, F_NOTE);

const opts = (list, v) => list.map(o => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('');
function fld(d, val) {
  const n = d[0], l = d[1], t = d[2], v = val == null ? '' : val;
  if (t === 'sel') return `<label>${l}<select name="${n}">${opts(d[3], v)}</select></label>`;
  if (t === 'dept') {
    const L = S.set.departments.slice();
    if (v && !L.includes(v)) L.push(v);
    return `<label>${l}<select name="${n}"><option value="">-</option>${opts(L, v)}</select></label>`;
  }
  if (t === 'area') return `<label>${l}<textarea name="${n}">${esc(v)}</textarea></label>`;
  return `<label>${l}<input name="${n}" type="${t}" value="${esc(v)}"${t === 'number' ? ' step="0.01" min="0" inputmode="decimal"' : ''}${l.includes('*') ? ' required' : ''}></label>`;
}
const fv = (d, v) => d[2] === 'date'
  ? (d[0] === 'dob' ? `${fmtD(v)} (${ageOf(v)} yrs)` : fmtD(v))
  : d[0] === 'salary' ? money(v) : esc(v);

/* ========== Modal ========== */
function openModal(html, cb) {
  const m = $('#modal');
  m.innerHTML = `<div class="sheet">${html}</div>`;
  m.classList.add('on');
  document.body.classList.add('lock');
  if (cb) cb(m.firstChild);
}
function closeModal() {
  $('#modal').classList.remove('on');
  $('#modal').innerHTML = '';
  document.body.classList.remove('lock');
}
const mh = t => `<div class="mh"><h2>${t}</h2><button type="button" class="x" data-a="close">✕</button></div>`;

/* ========== Photo / Receipt Compression ========== */
async function compressImage(file, size = 320, q = 0.72) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const s = Math.min(img.width, img.height);
    const sx = (img.width - s) / 2, sy = (img.height - s) / 2;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, size, size);
    x.drawImage(img, sx, sy, s, s, 0, 0, size, size);
    return c.toDataURL('image/jpeg', q);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function compressReceipt(file, maxW = 800, q = 0.72) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const ratio = Math.min(1, maxW / Math.max(img.width, img.height));
    const w = Math.round(img.width * ratio), h = Math.round(img.height * ratio);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, w, h);
    x.drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/jpeg', q);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function av(e, s = 42) {
  const p = S.photos[e.id];
  const st = `width:${s}px;height:${s}px;font-size:${Math.round(s / 2.6)}px`;
  return p
    ? `<img class="av" style="${st}" src="${p}" alt="">`
    : `<div class="av" style="${st};background:${col(e.name)}">${esc(initials(e.name))}</div>`;
}

let formPhoto = null;
let formReceipt = null;

function phBox(name) {
  return formPhoto
    ? `<img class="av" style="width:88px;height:88px" src="${formPhoto}" alt="">`
    : `<div class="av" style="width:88px;height:88px;font-size:32px;background:${col(name || '?')}">${esc(initials(name || '?'))}</div>`;
}

/* ========== Malaysia Statutory Payroll Calculator (Module 1) ========== */
function calcMalaysiaStatutory(gross) {
  const g = Math.max(0, Number(gross) || 0);
  if (g <= 0) return { epfEmp: 0, epfEr: 0, socsoEmp: 0, socsoEr: 0, eisEmp: 0, eisEr: 0 };

  const epfEmpRate = (Number(S.set.epfEmpRate) || 11) / 100;
  const epfErRate = g <= 5000 ? 0.13 : ((Number(S.set.epfErRate) || 12) / 100);
  const epfEmp = Math.ceil(g * epfEmpRate);
  const epfEr = Math.ceil(g * epfErRate);

  // PERKESO (SOCSO) Category 1 & EIS (SIP) — Capped at RM6,000 insured wage ceiling
  const capped = Math.min(g, 6000);
  const socsoEmp = Number((capped * 0.005).toFixed(2));
  const socsoEr = Number((capped * 0.0175).toFixed(2));
  const eisEmp = Number((capped * 0.002).toFixed(2));
  const eisEr = Number((capped * 0.002).toFixed(2));

  return { epfEmp, epfEr, socsoEmp, socsoEr, eisEmp, eisEr };
}

/* ========== Leave Helpers ========== */
function calcDays(a, b) {
  if (!a || !b || b < a) return 0;
  const rest = S.set.rest.split(',').map(Number);
  let d = new Date(a + 'T00:00'), e = new Date(b + 'T00:00'), n = 0;
  while (d <= e) {
    if (!rest.includes(d.getDay())) n++;
    d.setDate(d.getDate() + 1);
  }
  return n;
}
const used = (id, type, yr) => S.leaves
  .filter(l => l.empId === id && l.type === type && l.status === 'Approved' && l.start.slice(0, 4) === String(yr))
  .reduce((a, l) => a + (+l.days || 0), 0);

const empName = id => {
  const e = S.emp.find(x => x.id === id);
  return e ? e.name : '(Deleted)';
};
const onLeave = (id, d) => S.leaves.some(l => l.empId === id && l.status === 'Approved' && l.start <= d && l.end >= d);
function nextNo() {
  let m = 0;
  S.emp.forEach(e => {
    const n = parseInt(String(e.staffNo || '').replace(/\D/g, ''));
    if (n > m) m = n;
  });
  return 'EMP' + String(m + 1).padStart(3, '0');
}

/* ========== Views ========== */
async function vDash() {
  const act = S.emp.filter(e => e.status === 'Active');
  const t = today(), ym = t.slice(0, 7), mm = t.slice(5, 7);
  const lv = S.leaves.filter(l => l.status === 'Approved' && l.start <= t && l.end >= t);
  const pend = S.leaves.filter(l => l.status === 'Pending');
  const pendClaims = S.claims.filter(c => c.status === 'Pending');
  const nw = S.emp.filter(e => (e.joinDate || '').startsWith(ym));
  const bd = act.filter(e => e.dob && e.dob.slice(5, 7) === mm).sort((a, b) => a.dob.slice(8) - b.dob.slice(8));
  const exp = act.filter(e => e.contractEnd && daysTo(e.contractEnd) <= 60).sort((a, b) => a.contractEnd.localeCompare(b.contractEnd));
  const prob = act.filter(e => e.type === 'Probation' && e.confirmDate && daysTo(e.confirmDate) <= 30).sort((a, b) => a.confirmDate.localeCompare(b.confirmDate));

  const dc = {};
  act.forEach(e => {
    const k = e.department || 'Unassigned';
    dc[k] = (dc[k] || 0) + 1;
  });
  const mx = Math.max(1, ...Object.values(dc));
  const male = act.filter(e => e.gender === 'Male').length;
  const fem = act.filter(e => e.gender === 'Female').length;
  const lst = (arr, f) => arr.length ? arr.map(f).join('') : '<div class="hint">None</div>';

  return `
    <div class="grid2">
      <div class="stat pr" data-a="tab" data-v="emp">
        <div class="stat-top"><small>Active Staff</small><span class="stat-dot"></span></div>
        <b>${act.length}</b>
      </div>
      <div class="stat" data-a="tab" data-v="leave">
        <div class="stat-top"><small>On Leave Today</small><span class="stat-dot"></span></div>
        <b>${lv.length}</b>
      </div>
      <div class="stat" data-a="goLeavePend">
        <div class="stat-top"><small>Pending Leaves</small><span class="stat-dot" style="${pend.length ? 'background:var(--wn)' : ''}"></span></div>
        <b>${pend.length}</b>
      </div>
      <div class="stat" data-a="goClaimsPend">
        <div class="stat-top"><small>Pending Claims</small><span class="stat-dot" style="${pendClaims.length ? 'background:var(--accent)' : ''}"></span></div>
        <b>${pendClaims.length}</b>
      </div>
    </div>

    <div class="qstrip">
      <button class="qbtn" data-a="goPayslip">${ic('pay')}<span>Payslip PDF</span></button>
      <button class="qbtn" data-a="goLetters">${ic('doc')}<span>HR Letters</span></button>
      <button class="qbtn" data-a="goCal">${ic('cal')}<span>Holiday Cal</span></button>
    </div>

    ${lv.length ? `<h3>On Leave Today</h3><div class="card">${lst(lv, l => `<div class="kv"><span>${esc(empName(l.empId))}</span><b>${esc(LT[l.type])} · until ${fmtD(l.end)}</b></div>`)}</div>` : ''}
    <h3>Department Allocation</h3>
    <div class="card">
      ${Object.keys(dc).length ? Object.keys(dc).sort().map(k => `<div class="dep"><span>${esc(k)}</span><div class="bar"><i style="width:${(dc[k] / mx * 100)}%"></i></div><b>${dc[k]}</b></div>`).join('') + `<div class="hint mt">Male ${male} · Female ${fem} · New Hires This Month: ${nw.length}</div>` : '<div class="hint">No employee data yet</div>'}
    </div>
    <h3>Birthdays This Month 🎂</h3>
    <div class="card">${lst(bd, e => `<div class="kv"><span>${esc(e.name)}</span><b>${e.dob.slice(8)}/${mm}</b></div>`)}</div>
    <h3>Expiring Contracts (60 Days)</h3>
    <div class="card">${lst(exp, e => {
      const d = daysTo(e.contractEnd);
      return `<div class="kv"><span>${esc(e.name)}</span><b>${fmtD(e.contractEnd)} (${d < 0 ? 'Expired' : d + 'd'})</b></div>`;
    })}</div>
    <h3>Probation Ending (30 Days)</h3>
    <div class="card">${lst(prob, e => `<div class="kv"><span>${esc(e.name)}</span><b>${fmtD(e.confirmDate)}</b></div>`)}</div>
  `;
}

async function vEmp() {
  return `
    <div class="srch">
      <input id="q" type="search" placeholder="Search name, staff ID, NRIC, phone..." value="${esc(S.q)}">
      <div class="g2">
        <select id="fdept"><option value="">All Departments</option>${opts(S.set.departments, S.fl.dept)}</select>
        <select id="fstat"><option value="">All Statuses</option>${opts(STATUSES, S.fl.status)}</select>
      </div>
    </div>
    <div class="hint" id="empCnt" style="margin:0 2px 8px"></div>
    <div id="empList"></div>
  `;
}

function drawEmp() {
  const q = S.q.toLowerCase(), d = S.fl.dept, st = S.fl.status;
  const l = S.emp.filter(e =>
    (!d || e.department === d) &&
    (!st || e.status === st) &&
    (!q || [e.name, e.staffNo, e.nric, e.phone, e.position, e.email].join(' ').toLowerCase().includes(q))
  ).sort(byName);

  $('#empCnt').textContent = `${l.length} employee${l.length === 1 ? '' : 's'}`;
  $('#empList').innerHTML = l.length
    ? l.map(e => `<div class="row" data-a="empView" data-id="${e.id}">${av(e, 42)}<div class="fl"><b>${esc(e.name)}</b><small>${esc(e.position || '-')} · ${esc(e.department || '-')}</small></div><span class="bdg ${e.status === 'Active' ? 'ok' : e.status === 'Resigned' ? 'dn' : 'wn'}">${esc(e.status)}</span></div>`).join('')
    : '<div class="empty">No employees found.<br>Tap + at the top right to add staff.</div>';
}

function empForm(id) {
  const old = id ? S.emp.find(x => x.id === id) : null;
  const e = old || {
    status: 'Active',
    type: 'Permanent',
    gender: 'Male',
    nationality: 'Malaysian',
    marital: 'Single',
    joinDate: today(),
    staffNo: nextNo()
  };
  formPhoto = S.photos[id] || null;
  openModal(`
    <form data-form="emp" data-id="${id || ''}">
      ${mh(old ? 'Edit Employee' : 'Add Employee')}
      <div class="ph">
        <div id="phBox">${phBox(e.name)}</div>
        <div class="phbtn">
          <label class="btn s" style="margin:0;color:#fff">📷 Photo<input type="file" id="phIn" accept="image/*" hidden></label>
          <button type="button" class="btn s ghost" data-a="phDel">Remove</button>
        </div>
        <small class="hint">Auto-compressed (~20 KB) for offline storage</small>
      </div>
      <h3>Personal Details</h3>${F_PERSONAL.map(d => fld(d, e[d[0]])).join('')}
      <h3>Employment</h3>${F_JOB.map(d => fld(d, e[d[0]])).join('')}
      <h3>Payroll & Statutory</h3>${F_PAY.map(d => fld(d, e[d[0]])).join('')}
      <h3>Emergency Contact</h3>${F_EMG.map(d => fld(d, e[d[0]])).join('')}
      <h3>Notes</h3>${F_NOTE.map(d => fld(d, e[d[0]])).join('')}
      <button class="btn mt">Save Employee</button>
    </form>
  `);
}

function empView(id) {
  const e = S.emp.find(x => x.id === id);
  if (!e) return;
  const yr = new Date().getFullYear();
  const sec = (t, defs) => {
    const r = defs.filter(d => e[d[0]] !== undefined && e[d[0]] !== '')
      .map(d => `<div class="kv"><span>${d[1].replace(' *', '')}</span><b>${fv(d, e[d[0]])}</b></div>`).join('');
    return r ? `<h3>${t}</h3><div class="card">${r}</div>` : '';
  };
  const bal = Object.keys(LT)
    .filter(k => S.set.ent[k] > 0 || used(id, k, yr) > 0)
    .map(k => `<div class="kv"><span>${LT[k]}</span><b>${used(id, k, yr)}${S.set.ent[k] > 0 ? ' / ' + S.set.ent[k] : ''} days</b></div>`).join('');
  const rec = S.leaves.filter(l => l.empId === id).sort((a, b) => b.start.localeCompare(a.start)).slice(0, 5);
  const empAssets = S.assets.filter(a => a.empId === id);

  openModal(`
    ${mh('Employee Details')}
    <div style="text-align:center; margin-bottom: 14px;">
      ${av(e, 88).replace('class="av"', 'class="av" style="margin:auto;"')}
      <h2 style="margin-top:10px">${esc(e.name)}</h2>
      <div class="hint">${esc(e.position || '-')} · ${esc(e.department || '-')}</div>
    </div>
    <div class="btns">
      ${e.phone ? `<a class="btn s ghost" href="tel:${esc(e.phone)}">📞 Call</a>` : ''}
      ${e.phone ? `<a class="btn s ghost" href="https://wa.me/${esc(String(e.phone).replace(/\D/g, ''))}">💬 WhatsApp</a>` : ''}
      <button class="btn s ghost" data-a="quickPayslip" data-id="${id}">🧾 Payslip</button>
      <button class="btn s ghost" data-a="quickLetter" data-id="${id}">📄 Letter</button>
    </div>

    <h3>Company Assets Assigned (${empAssets.length})</h3>
    <div class="card">
      ${empAssets.length ? empAssets.map(a => `
        <div class="kv">
          <div>
            <b style="display:block;text-align:left">${esc(a.item)}</b>
            <span style="font-size:11.5px">${esc(a.serial || 'No Serial')} · Issued ${fmtD(a.date)}</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px">
            <span class="bdg ${a.returned ? 'ok' : 'wn'}">${a.returned ? 'Returned' : 'Active'}</span>
            ${!a.returned ? `<button class="chip" data-a="assetRet" data-id="${a.id}" data-emp="${id}">Return</button>` : ''}
            <button class="chip" data-a="assetDel" data-id="${a.id}" data-emp="${id}">✕</button>
          </div>
        </div>
      `).join('') : '<div class="hint">No company assets assigned (laptop, keys, access card, etc.)</div>'}
      <button class="btn s ghost mt" data-a="assetAddForm" data-id="${id}">+ Assign Company Asset</button>
    </div>

    ${sec('Personal Details', F_PERSONAL.filter(d => d[0] !== 'name'))}
    ${sec('Employment', F_JOB)}
    ${sec('Payroll & Statutory', F_PAY)}
    ${sec('Emergency Contact', F_EMG)}
    ${sec('Notes', F_NOTE)}
    <h3>Leave Balance ${yr} (Used / Entitled)</h3>
    <div class="card">${bal || '<div class="hint">No leave entitlement configured</div>'}</div>
    ${rec.length ? `<h3>Recent Leaves</h3><div class="card">${rec.map(l => `<div class="kv"><span>${fmtD(l.start)} · ${esc(LT[l.type])}</span><b>${l.days}d · ${esc(l.status)}</b></div>`).join('')}</div>` : ''}
    <div class="btns">
      <button class="btn" data-a="empEdit" data-id="${id}">✏️ Edit</button>
      <button class="btn dn" data-a="empDel" data-id="${id}">🗑 Delete</button>
    </div>
  `);
}

function assetAddForm(empId) {
  openModal(`
    <form data-form="asset" data-emp="${empId}">
      ${mh('Assign Company Asset')}
      <label>Asset / Item Name *<input name="item" placeholder="e.g. Dell Latitude Laptop, Office Keys, Access Card" required></label>
      <label>Serial No. / Tag ID<input name="serial" placeholder="e.g. SN-99482 / TAG-04"></label>
      <label>Date Issued<input type="date" name="date" value="${today()}" required></label>
      <label>Notes<input name="notes" placeholder="Condition or accessories included"></label>
      <button class="btn">Assign Asset</button>
    </form>
  `);
}

/* ========== Leave & Visual Holiday Calendar (Module 5) ========== */
async function vLeave() {
  const modeBar = `
    <div class="chips">
      <button class="chip${S.lvTab === 'list' ? ' on' : ''}" data-a="lvTab" data-v="list">Leave Requests</button>
      <button class="chip${S.lvTab === 'cal' ? ' on' : ''}" data-a="lvTab" data-v="cal">Holiday & Leave Calendar</button>
    </div>
  `;

  if (S.lvTab === 'cal') {
    return modeBar + renderCalendar();
  }

  const fs = ['All', 'Pending', 'Approved', 'Rejected'];
  const l = S.leaves.filter(x => S.lf === 'All' || x.status === S.lf).sort((a, b) => b.start.localeCompare(a.start));

  return modeBar + `
    <div class="chips">${fs.map(f => `<button class="chip${S.lf === f ? ' on' : ''}" data-a="lf" data-v="${f}">${f}</button>`).join('')}</div>
    ${l.length ? l.map(x => `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <b>${esc(empName(x.empId))}</b>
          <span class="bdg ${x.status === 'Approved' ? 'ok' : x.status === 'Rejected' ? 'dn' : 'wn'}">${esc(x.status)}</span>
        </div>
        <div class="hint" style="margin-top:4px">${esc(LT[x.type])} · ${fmtD(x.start)} – ${fmtD(x.end)} · <b style="color:var(--tx)">${x.days} day${x.days == 1 ? '' : 's'}</b></div>
        ${x.reason ? `<div style="margin-top:6px;font-size:13.5px">${esc(x.reason)}</div>` : ''}
        <div class="btns" style="margin-bottom:0">
          ${x.status === 'Pending' ? `<button class="btn s ok" data-a="lvSet" data-id="${x.id}" data-v="Approved">Approve</button><button class="btn s dn" data-a="lvSet" data-id="${x.id}" data-v="Rejected">Reject</button>` : ''}
          <button class="btn s ghost" data-a="lvDel" data-id="${x.id}">Delete</button>
        </div>
      </div>
    `).join('') : '<div class="empty">No leave records found.</div>'}
  `;
}

function renderCalendar() {
  const [yr, mo] = S.calYM.split('-').map(Number);
  const firstDay = new Date(yr, mo - 1, 1).getDay();
  const daysInMonth = new Date(yr, mo, 0).getDate();
  const monthLabel = new Date(yr, mo - 1, 1).toLocaleDateString('en-MY', { month: 'long', year: 'numeric' });
  const t = today();

  let cells = '';
  for (let i = 0; i < firstDay; i++) {
    cells += '<div class="cal-cell empty"></div>';
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = `${yr}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const isPH = Boolean(MY_HOLIDAYS[ds]);
    const dayLeaves = S.leaves.filter(l => l.status === 'Approved' && l.start <= ds && l.end >= ds);
    const cls = ['cal-cell'];
    if (ds === t) cls.push('today');
    if (ds === S.calSel) cls.push('sel');

    cells += `
      <div class="${cls.join(' ')}" data-a="calPick" data-d="${ds}">
        <span>${d}</span>
        <div class="cal-dots">
          ${isPH ? '<i class="dot-ph"></i>' : ''}
          ${dayLeaves.length ? '<i class="dot-lv"></i>' : ''}
        </div>
      </div>
    `;
  }

  const selPH = MY_HOLIDAYS[S.calSel];
  const selLeaves = S.leaves.filter(l => l.status === 'Approved' && l.start <= S.calSel && l.end >= S.calSel);
  const monthPHs = Object.keys(MY_HOLIDAYS).filter(k => k.startsWith(S.calYM)).sort();

  return `
    <div class="card">
      <div class="cal-hdr">
        <button class="btn s ghost" data-a="calNav" data-v="-1">◀</button>
        <b>${esc(monthLabel)}</b>
        <button class="btn s ghost" data-a="calNav" data-v="1">▶</button>
      </div>
      <div class="cal-grid">
        <div class="cal-dow">Sun</div><div class="cal-dow">Mon</div><div class="cal-dow">Tue</div>
        <div class="cal-dow">Wed</div><div class="cal-dow">Thu</div><div class="cal-dow">Fri</div><div class="cal-dow">Sat</div>
        ${cells}
      </div>
      <div class="hint mt" style="display:flex;gap:14px;justify-content:center">
        <span><b style="color:#ef4444">●</b> Public Holiday</span>
        <span><b style="color:#10b981">●</b> Staff on Leave</span>
      </div>
    </div>

    <h3>Selected Date: ${fmtD(S.calSel)}</h3>
    <div class="card">
      ${selPH ? `<div class="kv"><span>Public Holiday</span><b style="color:#f87171">${esc(selPH)}</b></div>` : ''}
      ${selLeaves.length ? selLeaves.map(l => `<div class="kv"><span>${esc(empName(l.empId))}</span><b>${esc(LT[l.type])}</b></div>`).join('') : (!selPH ? '<div class="hint">No public holidays or approved staff leaves on this date.</div>' : '')}
    </div>

    ${monthPHs.length ? `<h3>Malaysia Public Holidays (${esc(monthLabel)})</h3><div class="card">${monthPHs.map(k => `<div class="kv"><span>${fmtD(k)}</span><b>${esc(MY_HOLIDAYS[k])}</b></div>`).join('')}</div>` : ''}
  `;
}

function leaveForm() {
  const act = S.emp.filter(e => e.status !== 'Resigned').sort(byName);
  if (!act.length) { toast('Add an employee first'); return; }
  openModal(`
    <form data-form="leave">
      ${mh('New Leave Request')}
      <label>Employee<select name="empId">${act.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label>
      <label>Leave Type<select name="type">${Object.keys(LT).map(k => `<option value="${k}">${LT[k]}</option>`).join('')}</select></label>
      <div class="g2">
        <label>Start Date<input type="date" name="start" value="${today()}" required></label>
        <label>End Date<input type="date" name="end" value="${today()}" required></label>
      </div>
      <label>Total Days (0.5 allowed)<input type="number" name="days" step="0.5" min="0.5" required></label>
      <div id="lvBal" class="hint" style="margin:-6px 0 12px"></div>
      <label>Reason<textarea name="reason"></textarea></label>
      <label>Status<select name="status"><option>Pending</option><option>Approved</option></select></label>
      <button class="btn">Submit Request</button>
    </form>
  `, sh => {
    const f = sh.querySelector('form');
    const bal = () => {
      const k = f.type.value, en = S.set.ent[k];
      const u = used(f.empId.value, k, f.start.value.slice(0, 4) || new Date().getFullYear());
      $('#lvBal').textContent = en > 0
        ? `Remaining ${LT[k]}: ${en - u} days (Used ${u} / ${en})`
        : `Used this year: ${u} days`;
    };
    const dy = () => {
      if (f.end.value < f.start.value) f.end.value = f.start.value;
      f.days.value = calcDays(f.start.value, f.end.value) || '';
      bal();
    };
    ['start', 'end'].forEach(n => f[n].addEventListener('change', dy));
    ['empId', 'type'].forEach(n => f[n].addEventListener('change', bal));
    dy();
  });
}

/* ========== Attendance ========== */
async function vAtt() {
  const d = S.attDate;
  const rs = await rq(store('attendance').getAll(IDBKeyRange.bound(d + '|', d + '|\uffff')));
  S.attMap = {};
  rs.forEach(r => S.attMap[r.empId] = r);
  const act = S.emp.filter(e => e.status === 'Active').sort(byName);
  const ph = MY_HOLIDAYS[d];

  return `
    <label style="margin-bottom:10px">Date<input type="date" id="attD" value="${d}" style="background:var(--surface)"></label>
    ${ph ? `<div class="card" style="border-color:rgba(239,68,68,0.35)"><b style="color:#f87171">Public Holiday:</b> ${esc(ph)}</div>` : ''}
    <div class="card" id="attSum"></div>
    <div class="btns" style="margin-top:0"><button class="btn s ghost" data-a="attAll">✔ Mark All Present</button></div>
    ${act.length ? act.map(e => {
      const r = S.attMap[e.id] || {};
      const ol = !r.status && onLeave(e.id, d);
      return `
        <div class="att" data-row="${e.id}">
          <div class="top">
            ${av(e, 36)}
            <div class="fl" style="flex:1;min-width:0">
              <b>${esc(e.name)}</b>
              ${ol ? '<br><span class="bdg ok">Approved Leave</span>' : ''}
            </div>
          </div>
          <div class="tm">
            <select data-att="st">
              <option value="">— Status —</option>
              ${Object.keys(ATT).map(k => `<option value="${k}"${r.status === k ? ' selected' : ''}>${ATT[k]}</option>`).join('')}
            </select>
            <input type="time" data-att="in" value="${r.in || ''}" title="Clock In">
            <input type="time" data-att="out" value="${r.out || ''}" title="Clock Out">
          </div>
        </div>
      `;
    }).join('') : '<div class="empty">No active employees.</div>'}
  `;
}

function attSum() {
  const c = {};
  Object.values(S.attMap).forEach(r => { if (r.status) c[r.status] = (c[r.status] || 0) + 1; });
  const el = $('#attSum');
  if (el) el.innerHTML = '<b>Summary:</b> ' + Object.keys(ATT).map(k => `${ATT[k]} ${c[k] || 0}`).join(' · ');
}

/* ========== Payroll, Claims & Overtime (Modules 1 & 2) ========== */
async function vPay() {
  const tabs = `
    <div class="chips">
      <button class="chip${S.payTab === 'payslip' ? ' on' : ''}" data-a="payTab" data-v="payslip">Payslip & Statutory</button>
      <button class="chip${S.payTab === 'claims' ? ' on' : ''}" data-a="payTab" data-v="claims">Claims (${S.claims.filter(c => c.status === 'Pending').length})</button>
      <button class="chip${S.payTab === 'ot' ? ' on' : ''}" data-a="payTab" data-v="ot">Overtime (${S.ot.filter(o => o.status === 'Pending').length})</button>
    </div>
  `;

  if (S.payTab === 'claims') {
    const list = S.claims.slice().sort((a, b) => b.date.localeCompare(a.date));
    return tabs + `
      <div class="btns" style="margin-top:0"><button class="btn" data-a="claimNew">+ Submit Expense Claim</button></div>
      ${list.length ? list.map(c => `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <b>${esc(empName(c.empId))}</b>
            <span class="bdg ${c.status === 'Approved' ? 'ok' : c.status === 'Rejected' ? 'dn' : 'wn'}">${esc(c.status)}</span>
          </div>
          <div class="hint" style="margin-top:4px">${esc(c.category)} · ${fmtD(c.date)} · <b style="color:var(--accent)">${money(c.amount)}</b></div>
          ${c.desc ? `<div style="margin-top:6px;font-size:13.5px">${esc(c.desc)}</div>` : ''}
          ${c.receipt ? `<button class="btn s ghost mt" data-a="viewReceipt" data-id="${c.id}">🧾 View Receipt</button>` : ''}
          <div class="btns" style="margin-bottom:0">
            ${c.status === 'Pending' ? `<button class="btn s ok" data-a="claimSet" data-id="${c.id}" data-v="Approved">Approve</button><button class="btn s dn" data-a="claimSet" data-id="${c.id}" data-v="Rejected">Reject</button>` : ''}
            <button class="btn s ghost" data-a="claimDel" data-id="${c.id}">Delete</button>
          </div>
        </div>
      `).join('') : '<div class="empty">No expense claims recorded yet.</div>'}
    `;
  }

  if (S.payTab === 'ot') {
    const list = S.ot.slice().sort((a, b) => b.date.localeCompare(a.date));
    return tabs + `
      <div class="btns" style="margin-top:0"><button class="btn" data-a="otNew">+ Log Overtime (OT)</button></div>
      ${list.length ? list.map(o => `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <b>${esc(empName(o.empId))}</b>
            <span class="bdg ${o.status === 'Approved' ? 'ok' : o.status === 'Rejected' ? 'dn' : 'wn'}">${esc(o.status)}</span>
          </div>
          <div class="hint" style="margin-top:4px">${fmtD(o.date)} · ${o.hours} hrs @ ${o.rate}× · <b style="color:var(--accent)">${money(o.pay)}</b></div>
          ${o.notes ? `<div style="margin-top:6px;font-size:13.5px">${esc(o.notes)}</div>` : ''}
          <div class="btns" style="margin-bottom:0">
            ${o.status === 'Pending' ? `<button class="btn s ok" data-a="otSet" data-id="${o.id}" data-v="Approved">Approve</button><button class="btn s dn" data-a="otSet" data-id="${o.id}" data-v="Rejected">Reject</button>` : ''}
            <button class="btn s ghost" data-a="otDel" data-id="${o.id}">Delete</button>
          </div>
        </div>
      `).join('') : '<div class="empty">No overtime logs recorded yet.</div>'}
    `;
  }

  // Payslip & Statutory Calculator View
  const act = S.emp.filter(e => e.status !== 'Resigned').sort(byName);
  if (!act.length) return tabs + '<div class="empty">Add an employee first to generate payslips.</div>';

  return tabs + `
    <div class="card">
      <label>Select Employee<select id="psEmp">${act.map(e => `<option value="${e.id}">${esc(e.name)} (${money(e.salary)})</option>`).join('')}</select></label>
      <div class="g2">
        <label>Salary Month<input type="month" id="psMonth" value="${today().slice(0, 7)}"></label>
        <label>Fixed Allowance (RM)<input type="number" id="psAllow" value="0" min="0" step="0.01"></label>
      </div>
      <div class="g2">
        <label>Bonus / Commission (RM)<input type="number" id="psBonus" value="0" min="0" step="0.01"></label>
        <label>Other Deductions (RM)<input type="number" id="psDed" value="0" min="0" step="0.01"></label>
      </div>
      <div class="hint" id="psAutoInfo" style="margin-bottom:10px"></div>
      <button class="btn" data-a="genPayslip">Generate Payslip & Print / PDF</button>
    </div>
    <div id="psPreview"></div>
  `;
}

function updatePayslipPreview() {
  const empEl = $('#psEmp');
  if (!empEl) return;
  const emp = S.emp.find(x => x.id === empEl.value);
  if (!emp) return;
  const ym = $('#psMonth').value || today().slice(0, 7);
  const allow = Math.max(0, Number($('#psAllow').value) || 0);
  const bonus = Math.max(0, Number($('#psBonus').value) || 0);
  const otherDed = Math.max(0, Number($('#psDed').value) || 0);

  // Pull Approved Claims & Approved OT for this employee in selected month
  const monthClaims = S.claims
    .filter(c => c.empId === emp.id && c.status === 'Approved' && c.date.startsWith(ym))
    .reduce((s, c) => s + Number(c.amount || 0), 0);
  const monthOT = S.ot
    .filter(o => o.empId === emp.id && o.status === 'Approved' && o.date.startsWith(ym))
    .reduce((s, o) => s + Number(o.pay || 0), 0);

  const basic = Number(emp.salary || 0);
  const statutoryBase = basic + allow + bonus + monthOT;
  const stat = calcMalaysiaStatutory(statutoryBase);
  const totalEarnings = statutoryBase + monthClaims;
  const totalDeductions = stat.epfEmp + stat.socsoEmp + stat.eisEmp + otherDed;
  const netPay = Math.max(0, totalEarnings - totalDeductions);

  $('#psAutoInfo').innerHTML = `Auto-included for <b>${ym}</b>: Approved OT <b>${money(monthOT)}</b> · Approved Claims <b>${money(monthClaims)}</b>`;

  const coName = (S.set.company || 'PocketHR Organization').trim();
  const monthTitle = new Date(ym + '-01T00:00').toLocaleDateString('en-MY', { month: 'long', year: 'numeric' });

  const docHtml = `
    <div class="doc-paper" id="printableDoc">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:14px">
        <div>
          <h2 style="font-size:17px;font-weight:800">${esc(coName)}</h2>
          <div style="font-size:11.5px;color:#475569">SALARY PAYSLIP · ${esc(monthTitle.toUpperCase())}</div>
        </div>
        <div style="text-align:right;font-size:11.5px;color:#475569">
          <b>CONFIDENTIAL</b><br>Generated: ${fmtD(today())}
        </div>
      </div>

      <table class="doc-tbl" style="margin-bottom:14px">
        <tr><td><b>Employee Name</b></td><td>${esc(emp.name)}</td><td><b>Staff ID</b></td><td>${esc(emp.staffNo || '-')}</td></tr>
        <tr><td><b>NRIC / Passport</b></td><td>${esc(emp.nric || '-')}</td><td><b>Department</b></td><td>${esc(emp.department || '-')}</td></tr>
        <tr><td><b>Position</b></td><td>${esc(emp.position || '-')}</td><td><b>Bank / Acc</b></td><td>${esc(emp.bank || '-')} ${esc(emp.bankAcc || '')}</td></tr>
        <tr><td><b>EPF No.</b></td><td>${esc(emp.epf || '-')}</td><td><b>SOCSO / Tax</b></td><td>${esc(emp.socso || '-')} / ${esc(emp.tax || '-')}</td></tr>
      </table>

      <table class="doc-tbl">
        <thead>
          <tr><th>Earnings</th><th class="r">Amount (RM)</th><th>Deductions</th><th class="r">Amount (RM)</th></tr>
        </thead>
        <tbody>
          <tr><td>Basic Salary</td><td class="r">${basic.toFixed(2)}</td><td>EPF (KWSP Employee)</td><td class="r">${stat.epfEmp.toFixed(2)}</td></tr>
          <tr><td>Fixed Allowance</td><td class="r">${allow.toFixed(2)}</td><td>SOCSO (PERKESO)</td><td class="r">${stat.socsoEmp.toFixed(2)}</td></tr>
          <tr><td>Overtime (Approved)</td><td class="r">${monthOT.toFixed(2)}</td><td>EIS (SIP)</td><td class="r">${stat.eisEmp.toFixed(2)}</td></tr>
          <tr><td>Bonus / Commission</td><td class="r">${bonus.toFixed(2)}</td><td>Other Deductions</td><td class="r">${otherDed.toFixed(2)}</td></tr>
          <tr><td>Expense Claims (Reimb.)</td><td class="r">${monthClaims.toFixed(2)}</td><td></td><td></td></tr>
          <tr style="font-weight:700;background:#f8fafc">
            <td>Total Earnings</td><td class="r">${totalEarnings.toFixed(2)}</td>
            <td>Total Deductions</td><td class="r">${totalDeductions.toFixed(2)}</td>
          </tr>
        </tbody>
      </table>

      <div style="display:flex;justify-content:space-between;align-items:center;background:#0f172a;color:#fff;padding:12px 14px;border-radius:8px;margin-top:12px">
        <span style="font-weight:600;font-size:13px">NET PAYABLE SALARY</span>
        <span style="font-weight:800;font-size:18px;color:#fbbf24">${money(netPay)}</span>
      </div>

      <div style="margin-top:12px;font-size:11px;color:#475569;display:flex;justify-content:space-between">
        <span>Employer Contributions: EPF RM ${stat.epfEr.toFixed(2)} · SOCSO RM ${stat.socsoEr.toFixed(2)} · EIS RM ${stat.eisEr.toFixed(2)}</span>
        <span>Computer-generated payslip</span>
      </div>
    </div>
    <div class="btns">
      <button class="btn" data-a="printDoc">🖨 Print / Save as PDF</button>
    </div>
  `;

  $('#psPreview').innerHTML = docHtml;
}

function claimForm() {
  const act = S.emp.filter(e => e.status !== 'Resigned').sort(byName);
  if (!act.length) { toast('Add an employee first'); return; }
  formReceipt = null;
  openModal(`
    <form data-form="claim">
      ${mh('Submit Expense Claim')}
      <label>Employee<select name="empId">${act.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label>
      <div class="g2">
        <label>Category<select name="category">${opts(CLAIM_CATS, 'Medical')}</select></label>
        <label>Date<input type="date" name="date" value="${today()}" required></label>
      </div>
      <label>Amount (RM) *<input type="number" name="amount" step="0.01" min="0.1" required></label>
      <label>Description / Purpose<textarea name="desc" placeholder="e.g. Clinic visit receipt or client travel mileage"></textarea></label>
      <label>Receipt Photo (Optional)
        <input type="file" id="rcptIn" accept="image/*">
      </label>
      <div id="rcptPreview"></div>
      <label>Status<select name="status"><option>Pending</option><option>Approved</option></select></label>
      <button class="btn">Save Claim</button>
    </form>
  `);
}

function otForm() {
  const act = S.emp.filter(e => e.status !== 'Resigned').sort(byName);
  if (!act.length) { toast('Add an employee first'); return; }
  openModal(`
    <form data-form="ot">
      ${mh('Log Overtime (OT)')}
      <label>Employee<select name="empId">${act.map(e => `<option value="${e.id}">${esc(e.name)} (${money(e.salary)})</option>`).join('')}</select></label>
      <div class="g2">
        <label>Date<input type="date" name="date" value="${today()}" required></label>
        <label>Hours Worked *<input type="number" name="hours" step="0.5" min="0.5" value="2" required></label>
      </div>
      <label>OT Multiplier Rate<select name="rate">${Object.keys(OT_RATES).map(k => `<option value="${k}">${OT_RATES[k]}</option>`).join('')}</select></label>
      <div id="otCalcInfo" class="hint" style="margin:-6px 0 12px"></div>
      <label>Task / Reason<input name="notes" placeholder="e.g. Server maintenance / Stock count"></label>
      <label>Status<select name="status"><option>Pending</option><option>Approved</option></select></label>
      <button class="btn">Save Overtime</button>
    </form>
  `, sh => {
    const f = sh.querySelector('form');
    const calc = () => {
      const emp = S.emp.find(x => x.id === f.empId.value);
      const basic = Number(emp && emp.salary || 0);
      const hrRate = basic / 26 / 8; // Standard Malaysia Employment Act ORP/HRP formula
      const hrs = Number(f.hours.value) || 0;
      const mult = Number(f.rate.value) || 1.5;
      const pay = hrRate * hrs * mult;
      $('#otCalcInfo').innerHTML = `Hourly Rate: <b>${money(hrRate)}/hr</b> · Estimated OT Pay: <b style="color:var(--accent)">${money(pay)}</b>`;
    };
    ['empId', 'hours', 'rate'].forEach(n => f[n].addEventListener('change', calc));
    f.hours.addEventListener('input', calc);
    calc();
  });
}

/* ========== Official HR Letter Generator (Module 4) ========== */
function openLetterModal(preEmpId) {
  const act = S.emp.slice().sort(byName);
  if (!act.length) { toast('Add an employee first'); return; }
  openModal(`
    ${mh('Official HR Letter Generator')}
    <label>Select Employee<select id="ltrEmp">${act.map(e => `<option value="${e.id}"${e.id === preEmpId ? ' selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>
    <label>Letter Template
      <select id="ltrType">
        <option value="offer">Offer of Employment (Surat Tawaran)</option>
        <option value="confirm">Confirmation of Employment (Pengesahan Jawatan)</option>
        <option value="verify">Employment Verification (Pengesahan Majikan / Bank)</option>
        <option value="warning">Official Warning Letter (Surat Amaran)</option>
      </select>
    </label>
    <label>Custom Clause / Reason (Optional)<textarea id="ltrNote" placeholder="e.g. Probation period 3 months, or reason for warning letter..."></textarea></label>
    <div id="ltrPreview"></div>
    <div class="btns">
      <button class="btn" data-a="printDoc">🖨 Print / Save as PDF</button>
    </div>
  `, () => {
    const renderLtr = () => {
      const emp = S.emp.find(x => x.id === $('#ltrEmp').value);
      if (!emp) return;
      const type = $('#ltrType').value;
      const note = ($('#ltrNote').value || '').trim();
      const co = (S.set.company || 'PocketHR Organization').trim();
      const dt = fmtD(today());

      let subject = '', body = '';
      if (type === 'offer') {
        subject = 'OFFER OF EMPLOYMENT';
        body = `
          <p>Dear <b>${esc(emp.name)}</b> (NRIC/Passport: ${esc(emp.nric || '-')}),</p>
          <p>We are pleased to offer you employment with <b>${esc(co)}</b> on the following terms and conditions:</p>
          <ul>
            <li><b>Position:</b> ${esc(emp.position || '-')} (${esc(emp.department || '-')})</li>
            <li><b>Employment Type:</b> ${esc(emp.type || 'Permanent')}</li>
            <li><b>Commencement Date:</b> ${fmtD(emp.joinDate || today())}</li>
            <li><b>Monthly Basic Salary:</b> ${money(emp.salary)} (subject to statutory EPF, SOCSO & EIS deductions)</li>
          </ul>
          ${note ? `<p><b>Additional Terms:</b> ${esc(note)}</p>` : ''}
          <p>Please sign and return a copy of this letter to confirm your acceptance.</p>
        `;
      } else if (type === 'confirm') {
        subject = 'CONFIRMATION OF EMPLOYMENT';
        body = `
          <p>Dear <b>${esc(emp.name)}</b> (Staff ID: ${esc(emp.staffNo || '-')}),</p>
          <p>Following the successful completion of your probationary period, the management of <b>${esc(co)}</b> is pleased to confirm your appointment as <b>${esc(emp.position || '-')}</b> in the <b>${esc(emp.department || '-')}</b> department effective <b>${fmtD(emp.confirmDate || today())}</b>.</p>
          ${note ? `<p>${esc(note)}</p>` : ''}
          <p>We congratulate you on your confirmation and look forward to your continued contribution to the organization.</p>
        `;
      } else if (type === 'verify') {
        subject = 'TO WHOM IT MAY CONCERN: CONFIRMATION OF EMPLOYMENT';
        body = `
          <p>This is to certify that <b>${esc(emp.name)}</b> (NRIC/Passport No: <b>${esc(emp.nric || '-')}</b>) is a bona fide employee of <b>${esc(co)}</b>.</p>
          <ul>
            <li><b>Staff ID:</b> ${esc(emp.staffNo || '-')}</li>
            <li><b>Designation:</b> ${esc(emp.position || '-')} (${esc(emp.department || '-')})</li>
            <li><b>Date Joined:</b> ${fmtD(emp.joinDate)}</li>
            <li><b>Employment Status:</b> ${esc(emp.status)} (${esc(emp.type)})</li>
            <li><b>Current Monthly Basic Salary:</b> ${money(emp.salary)}</li>
          </ul>
          <p>${note ? esc(note) : 'This letter is issued upon the request of the employee for official purposes.'}</p>
        `;
      } else {
        subject = 'OFFICIAL WARNING LETTER';
        body = `
          <p>Dear <b>${esc(emp.name)}</b> (Staff ID: ${esc(emp.staffNo || '-')}),</p>
          <p>This letter serves as an official warning regarding your conduct/work performance as <b>${esc(emp.position || '-')}</b> at <b>${esc(co)}</b>.</p>
          <p><b>Details of Concern:</b> ${note ? esc(note) : 'Failure to adhere to company attendance and operational standards.'}</p>
          <p>You are required to take immediate corrective action. Please be advised that any recurrence may result in further disciplinary action, up to and including termination of employment.</p>
        `;
      }

      $('#ltrPreview').innerHTML = `
        <div class="doc-paper" id="printableDoc">
          <div style="border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:14px">
            <h2 style="font-size:17px;font-weight:800">${esc(co)}</h2>
            <div style="font-size:11.5px;color:#475569">Human Resources Department · Ref: HR/${new Date().getFullYear()}/${esc(emp.staffNo || '001')}</div>
          </div>
          <div style="margin-bottom:14px;font-size:12.5px;color:#334155">Date: <b>${dt}</b></div>
          <div style="font-weight:800;font-size:14px;text-decoration:underline;margin-bottom:12px">${subject}</div>
          ${body}
          <div style="margin-top:28px;display:flex;justify-content:space-between;gap:20px;font-size:12px">
            <div>_________________________<br><b>Authorized Signatory</b><br>${esc(co)}</div>
            <div>_________________________<br><b>Employee Acknowledgment</b><br>${esc(emp.name)}</div>
          </div>
        </div>
      `;
    };

    $('#ltrEmp').addEventListener('change', renderLtr);
    $('#ltrType').addEventListener('change', renderLtr);
    $('#ltrNote').addEventListener('input', renderLtr);
    renderLtr();
  });
}

/* ========== More / Settings ========== */
async function vMore() {
  const s = S.set;
  return `
    <h3>Organization</h3>
    <div class="card"><label style="margin:0">Company / Organization Name<input data-s="company" placeholder="e.g. Madrasah Miftahul Ulum" value="${esc(s.company)}"></label></div>
    <h3>HR Tools</h3>
    <div class="card">
      <div class="btns" style="margin:0">
        <button class="btn s ghost" data-a="goLetters">📄 Official HR Letters</button>
        <button class="btn s ghost" data-a="goCal">📅 Holiday Calendar</button>
      </div>
    </div>
    <h3>Payroll & Statutory Rates (%)</h3>
    <div class="card">
      <div class="g2">
        <label style="margin:0">Employee EPF (%)<input type="number" min="0" max="20" step="0.5" data-s="epfEmpRate" value="${s.epfEmpRate || 11}"></label>
        <label style="margin:0">Employer EPF (%)<input type="number" min="0" max="20" step="0.5" data-s="epfErRate" value="${s.epfErRate || 13}"></label>
      </div>
    </div>
    <h3>Departments</h3>
    <div class="card">
      ${s.departments.map((d, i) => `<div class="kv"><span style="color:var(--tx)">${esc(d)}</span><button class="chip" data-a="deptDel" data-i="${i}">Remove</button></div>`).join('')}
      <div class="g2 mt" style="grid-template-columns:1fr auto">
        <input id="newDept" placeholder="New department" style="margin:0">
        <button class="btn s" data-a="deptAdd">Add</button>
      </div>
    </div>
    <h3>Annual Leave Entitlement (0 = Unlimited)</h3>
    <div class="card">
      ${Object.keys(LT).map(k => `<label style="margin-bottom:8px">${LT[k]}<input type="number" min="0" data-ent="${k}" value="${s.ent[k] || 0}"></label>`).join('')}
      <label style="margin:0">Weekly Rest Days<select data-s="rest">${Object.keys(REST).map(k => `<option value="${k}"${s.rest === k ? ' selected' : ''}>${REST[k]}</option>`).join('')}</select></label>
    </div>
    <h3>Export Reports (CSV / Excel)</h3>
    <div class="card">
      <div class="btns" style="margin-top:0">
        <button class="btn s ghost" data-a="csvEmp">Employee List</button>
        <button class="btn s ghost" data-a="csvLeave">Leave Records</button>
      </div>
      <label style="margin:0">Attendance Month<input type="month" id="attM" value="${today().slice(0, 7)}"></label>
      <button class="btn s ghost mt" data-a="csvAtt">Export Monthly Attendance</button>
    </div>
    <h3>Backup & Restore</h3>
    <div class="card">
      <div class="hint">Data is stored locally on this device. Export regular backups to Google Drive, iCloud, or email.</div>
      <div class="btns">
        <button class="btn" data-a="backup">⬇ Backup (JSON)</button>
        <label class="btn ghost" style="margin:0;color:var(--tx)">⬆ Restore<input type="file" id="restoreIn" accept=".json,application/json" hidden></label>
      </div>
    </div>
    <h3>Security</h3>
    <div class="card">
      <div class="hint">PIN provides a local screen lock on this device.</div>
      <div class="btns">
        <button class="btn s ghost" data-a="pinSet">${s.pinHash ? 'Change PIN' : 'Set PIN'}</button>
        ${s.pinHash ? '<button class="btn s ghost" data-a="pinOff">Remove PIN</button><button class="btn s ghost" data-a="lockNow">Lock Now</button>' : ''}
      </div>
    </div>
    <h3>Storage</h3>
    <div class="card" id="stor">Calculating...</div>
    <button class="btn dn" data-a="wipe" style="margin-top:14px">Erase All Data</button>
    <div class="hint" style="text-align:center;margin-top:12px">PocketHR v3.0 Executive Suite</div>
  `;
}

async function drawStor() {
  const el = $('#stor');
  if (!el) return;
  let ph = 0, n = 0;
  Object.values(S.photos).forEach(p => { ph += p.length * 0.75; n++; });
  let txt = `Employees: ${S.emp.length} · Claims: ${S.claims.length} · OT: ${S.ot.length} · Assets: ${S.assets.length}`;
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      txt += `<br>App usage: ${(e.usage / 1048576).toFixed(2)} MB` + (e.quota ? ` of ${Math.round(e.quota / 1048576)} MB` : '');
    }
  } catch (x) {}
  el.innerHTML = txt;
}

/* ========== Render ========== */
const V = { dash: vDash, emp: vEmp, leave: vLeave, att: vAtt, pay: vPay, more: vMore };
const TITLES = { dash: 'Dashboard', emp: 'Employees', leave: 'Leave & Calendar', att: 'Attendance', pay: 'Payroll & Claims', more: 'Settings' };
const TABS = [
  ['dash', 'Home', 'dash'],
  ['emp', 'Staff', 'users'],
  ['leave', 'Leave', 'cal'],
  ['att', 'Attend', 'clock'],
  ['pay', 'Payroll', 'pay'],
  ['more', 'More', 'more']
];

async function render() {
  const co = (S.set.company || '').trim();
  if (co) {
    $('#brandMain').innerHTML = esc(co);
    $('#ttl').textContent = `PocketHR · ${TITLES[S.view]}`;
  } else {
    $('#brandMain').innerHTML = 'Pocket<span>HR</span>';
    $('#ttl').textContent = TITLES[S.view];
  }

  $('#act').innerHTML = S.view === 'emp'
    ? '<button class="ib" data-a="empNew" aria-label="Add Employee">' + ic('plus') + '</button>'
    : S.view === 'leave'
      ? '<button class="ib" data-a="leaveNew" aria-label="New Leave">' + ic('plus') + '</button>'
      : '';
  $('#tabs').innerHTML = TABS.map(t => `<button data-a="tab" data-v="${t[0]}" class="${S.view === t[0] ? 'on' : ''}">${ic(t[2])}${t[1]}</button>`).join('');
  $('#app').innerHTML = await V[S.view]();
  if (S.view === 'emp') drawEmp();
  if (S.view === 'att') attSum();
  if (S.view === 'pay' && S.payTab === 'payslip') {
    updatePayslipPreview();
    ['#psEmp', '#psMonth', '#psAllow', '#psBonus', '#psDed'].forEach(sel => {
      const el = $(sel);
      if (el) el.addEventListener('input', updatePayslipPreview);
      if (el) el.addEventListener('change', updatePayslipPreview);
    });
  }
  if (S.view === 'more') drawStor();
}

/* ========== File Export / CSV ========== */
async function saveFile(name, text, mime) {
  const blob = new Blob([text], { type: mime });
  const file = new File([blob], name, { type: mime });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

const csv = rows => '\ufeff' + rows.map(r => r.map(c => {
  c = String(c == null ? '' : c);
  return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
}).join(',')).join('\r\n');

/* ========== Actions ========== */
const A = {
  close: closeModal,
  tab: el => { S.view = el.dataset.v; render(); window.scrollTo(0, 0); },
  empNew: () => empForm(),
  empView: el => empView(el.dataset.id),
  empEdit: el => empForm(el.dataset.id),
  empDel: async el => {
    const id = el.dataset.id;
    if (!confirm('Delete this employee and all their records?')) return;
    await dbDel('employees', id);
    await dbDel('photos', id);
    const lv = S.leaves.filter(l => l.empId === id).map(l => l.id);
    await bulkDel('leaves', lv);
    const at = (await dbAll('attendance')).filter(r => r.empId === id).map(r => r.id);
    await bulkDel('attendance', at);
    S.emp = S.emp.filter(e => e.id !== id);
    delete S.photos[id];
    S.leaves = S.leaves.filter(l => l.empId !== id);
    closeModal();
    render();
    toast('Employee deleted');
  },
  phDel: () => {
    formPhoto = null;
    $('#phBox').innerHTML = phBox($('form [name=name]').value);
  },
  assetAddForm: el => assetAddForm(el.dataset.id),
  assetRet: async el => {
    const a = S.assets.find(x => x.id === el.dataset.id);
    if (a) { a.returned = today(); await dbPut('assets', a); empView(el.dataset.emp); toast('Asset marked returned'); }
  },
  assetDel: async el => {
    await dbDel('assets', el.dataset.id);
    S.assets = S.assets.filter(x => x.id !== el.dataset.id);
    empView(el.dataset.emp);
    toast('Asset removed');
  },
  lf: el => { S.lf = el.dataset.v; render(); },
  lvTab: el => { S.lvTab = el.dataset.v; render(); },
  calNav: el => {
    const [y, m] = S.calYM.split('-').map(Number);
    const d = new Date(y, m - 1 + Number(el.dataset.v), 1);
    S.calYM = iso(d).slice(0, 7);
    S.calSel = S.calYM + '-01';
    render();
  },
  calPick: el => { S.calSel = el.dataset.d; render(); },
  goCal: () => { S.view = 'leave'; S.lvTab = 'cal'; render(); },
  leaveNew: () => leaveForm(),
  goLeavePend: () => { S.view = 'leave'; S.lvTab = 'list'; S.lf = 'Pending'; render(); },
  lvSet: async el => {
    const l = S.leaves.find(x => x.id === el.dataset.id);
    l.status = el.dataset.v;
    l.decided = today();
    await dbPut('leaves', l);
    render();
    toast(`Leave ${l.status.toLowerCase()}`);
  },
  lvDel: async el => {
    if (!confirm('Delete this leave record?')) return;
    await dbDel('leaves', el.dataset.id);
    S.leaves = S.leaves.filter(x => x.id !== el.dataset.id);
    render();
    toast('Leave deleted');
  },
  attAll: async () => {
    const d = S.attDate, arr = [];
    S.emp.filter(e => e.status === 'Active').forEach(e => {
      if (!S.attMap[e.id] && !onLeave(e.id, d)) {
        arr.push({ id: d + '|' + e.id, empId: e.id, date: d, status: 'H', in: '', out: '' });
      }
    });
    if (arr.length) await bulkPut('attendance', arr);
    render();
    toast(`${arr.length} marked Present`);
  },
  payTab: el => { S.payTab = el.dataset.v; render(); },
  goPayslip: () => { S.view = 'pay'; S.payTab = 'payslip'; render(); },
  goClaimsPend: () => { S.view = 'pay'; S.payTab = 'claims'; render(); },
  quickPayslip: el => {
    const id = el.dataset.id;
    closeModal();
    S.view = 'pay';
    S.payTab = 'payslip';
    render().then(() => {
      const sel = $('#psEmp');
      if (sel) { sel.value = id; updatePayslipPreview(); }
    });
  },
  genPayslip: () => updatePayslipPreview(),
  claimNew: () => claimForm(),
  claimSet: async el => {
    const c = S.claims.find(x => x.id === el.dataset.id);
    c.status = el.dataset.v;
    await dbPut('claims', c);
    render();
    toast(`Claim ${c.status.toLowerCase()}`);
  },
  claimDel: async el => {
    if (!confirm('Delete this claim?')) return;
    await dbDel('claims', el.dataset.id);
    S.claims = S.claims.filter(x => x.id !== el.dataset.id);
    render();
    toast('Claim deleted');
  },
  viewReceipt: el => {
    const c = S.claims.find(x => x.id === el.dataset.id);
    if (!c || !c.receipt) return;
    openModal(`${mh('Receipt Image')}<img src="${c.receipt}" style="width:100%;border-radius:10px">`);
  },
  otNew: () => otForm(),
  otSet: async el => {
    const o = S.ot.find(x => x.id === el.dataset.id);
    o.status = el.dataset.v;
    await dbPut('overtime', o);
    render();
    toast(`Overtime ${o.status.toLowerCase()}`);
  },
  otDel: async el => {
    if (!confirm('Delete this overtime record?')) return;
    await dbDel('overtime', el.dataset.id);
    S.ot = S.ot.filter(x => x.id !== el.dataset.id);
    render();
    toast('Overtime deleted');
  },
  goLetters: () => openLetterModal(),
  quickLetter: el => {
    const id = el.dataset.id;
    openLetterModal(id);
  },
  printDoc: () => {
    const doc = $('#printableDoc');
    if (!doc) return;
    $('#printArea').innerHTML = doc.outerHTML;
    window.print();
  },
  deptAdd: async () => {
    const v = $('#newDept').value.trim();
    if (!v || S.set.departments.includes(v)) return;
    S.set.departments.push(v);
    await saveSet();
    render();
  },
  deptDel: async el => {
    const d = S.set.departments[+el.dataset.i];
    if (S.emp.some(e => e.department === d) && !confirm('Employees are assigned to this department. Remove from list anyway?')) return;
    S.set.departments.splice(+el.dataset.i, 1);
    await saveSet();
    render();
  },
  csvEmp: () => saveFile(
    `employees-${today()}.csv`,
    csv([['No.'].concat(ALLF.map(d => d[1].replace(' *', '')))].concat(
      S.emp.slice().sort(byName).map((e, i) => [i + 1].concat(ALLF.map(d => e[d[0]])))
    )),
    'text/csv'
  ),
  csvLeave: () => saveFile(
    `leaves-${today()}.csv`,
    csv([['Employee', 'Type', 'Start', 'End', 'Days', 'Status', 'Reason']].concat(
      S.leaves.slice().sort((a, b) => b.start.localeCompare(a.start)).map(l => [empName(l.empId), LT[l.type], l.start, l.end, l.days, l.status, l.reason])
    )),
    'text/csv'
  ),
  csvAtt: async () => {
    const m = $('#attM').value;
    if (!m) return;
    const rs = await rq(store('attendance').getAll(IDBKeyRange.bound(m + '-01', m + '-31|\uffff')));
    saveFile(
      `attendance-${m}.csv`,
      csv([['Date', 'Employee', 'Status', 'In', 'Out']].concat(
        rs.sort((a, b) => a.id.localeCompare(b.id)).map(r => [r.date, empName(r.empId), ATT[r.status] || '', r.in, r.out])
      )),
      'text/csv'
    );
  },
  backup: async () => {
    const data = {
      app: 'hr-offline',
      v: 3,
      exported: new Date().toISOString(),
      settings: S.set,
      employees: await dbAll('employees'),
      photos: await dbAll('photos'),
      leaves: await dbAll('leaves'),
      attendance: await dbAll('attendance'),
      claims: await dbAll('claims'),
      overtime: await dbAll('overtime'),
      assets: await dbAll('assets')
    };
    saveFile(`pockethr-backup-${today()}.json`, JSON.stringify(data), 'application/json');
  },
  pinSet: () => openModal(
    mh('Set Security PIN') +
    '<label>New PIN (4–8 digits)<input id="pinNew" type="password" inputmode="numeric" maxlength="8" placeholder="••••"></label>' +
    '<button class="btn" data-a="pinSave">Save PIN</button>'
  ),
  pinSave: async () => {
    const v = $('#pinNew').value;
    if (!/^\d{4,8}$/.test(v)) { toast('PIN must be 4–8 digits'); return; }
    S.set.pinHash = await hashPin(v);
    await saveSet();
    closeModal();
    render();
    toast('PIN saved');
  },
  pinOff: async () => {
    if (!confirm('Remove security PIN?')) return;
    S.set.pinHash = '';
    await saveSet();
    render();
    toast('PIN removed');
  },
  lockNow: () => showLock(),
  wipe: async () => {
    if (!confirm('ERASE ALL DATA? This action cannot be undone.')) return;
    if (!confirm('Are you sure? Export a backup first.')) return;
    for (const n of ['employees', 'photos', 'leaves', 'attendance', 'claims', 'overtime', 'assets', 'kv']) await dbClear(n);
    S.emp = [];
    S.photos = {};
    S.leaves = [];
    S.claims = [];
    S.ot = [];
    S.assets = [];
    S.set = JSON.parse(JSON.stringify(DEF));
    render();
    toast('All data erased');
  }
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]');
  if (!el || el.tagName === 'A') return;
  const f = A[el.dataset.a];
  if (f) { e.preventDefault(); f(el); }
});
document.addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

/* ---- Input & Change Handlers ---- */
document.addEventListener('input', e => {
  if (e.target.id === 'q') { S.q = e.target.value; drawEmp(); }
});

document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'fdept') { S.fl.dept = t.value; drawEmp(); }
  else if (t.id === 'fstat') { S.fl.status = t.value; drawEmp(); }
  else if (t.id === 'attD') { S.attDate = t.value || today(); render(); }
  else if (t.id === 'phIn' && t.files[0]) {
    try {
      formPhoto = await compressImage(t.files[0]);
      $('#phBox').innerHTML = phBox();
      toast(`Photo ~${Math.round(formPhoto.length * 0.75 / 1024)} KB`);
    } catch (x) {
      toast('Could not read image');
    }
    t.value = '';
  }
  else if (t.id === 'rcptIn' && t.files[0]) {
    try {
      formReceipt = await compressReceipt(t.files[0]);
      $('#rcptPreview').innerHTML = `<img src="${formReceipt}" class="rcpt-img">`;
      toast(`Receipt attached (~${Math.round(formReceipt.length * 0.75 / 1024)} KB)`);
    } catch (x) {
      toast('Could not read receipt image');
    }
  }
  else if (t.id === 'restoreIn' && t.files[0]) { restore(t.files[0]); t.value = ''; }
  else if (t.dataset.s) {
    S.set[t.dataset.s] = t.value;
    await saveSet();
    if (t.dataset.s === 'company') render();
    toast('Saved');
  }
  else if (t.dataset.ent) {
    S.set.ent[t.dataset.ent] = Math.max(0, +t.value || 0);
    await saveSet();
    toast('Saved');
  }
  else if (t.dataset.att) {
    const row = t.closest('[data-row]');
    const id = row.dataset.row, d = S.attDate;
    const st = row.querySelector('[data-att=st]').value;
    const tin = row.querySelector('[data-att=in]').value;
    const tout = row.querySelector('[data-att=out]').value;
    if (t.dataset.att === 'in' && tin && !st) row.querySelector('[data-att=st]').value = 'H';
    const status = row.querySelector('[data-att=st]').value;
    if (!status && !tin && !tout) {
      await dbDel('attendance', d + '|' + id);
      delete S.attMap[id];
    } else {
      const r = { id: d + '|' + id, empId: id, date: d, status, in: tin, out: tout };
      await dbPut('attendance', r);
      S.attMap[id] = r;
    }
    attSum();
  }
});

/* ---- Form Submissions ---- */
document.addEventListener('submit', async e => {
  const f = e.target;
  if (!f.dataset.form) return;
  e.preventDefault();

  if (f.dataset.form === 'emp') {
    const id = f.dataset.id, old = id ? S.emp.find(x => x.id === id) : null;
    const v = Object.fromEntries(new FormData(f));
    v.name = (v.name || '').trim();
    if (!v.name) { toast('Full name is required'); return; }
    if (v.nric && S.emp.some(x => x.nric && x.nric === v.nric && x.id !== id) && !confirm('This NRIC/Passport already exists. Continue anyway?')) return;

    const emp = Object.assign({}, old || {}, v, { id: old ? old.id : uid(), salary: +v.salary || 0 });
    if (!emp.staffNo) emp.staffNo = nextNo();
    await dbPut('employees', emp);

    if (formPhoto) {
      await dbPut('photos', { id: emp.id, d: formPhoto });
      S.photos[emp.id] = formPhoto;
    } else {
      await dbDel('photos', emp.id);
      delete S.photos[emp.id];
    }

    const i = S.emp.findIndex(x => x.id === emp.id);
    if (i >= 0) S.emp[i] = emp;
    else S.emp.push(emp);
    closeModal();
    render();
    toast('Saved');
  }
  else if (f.dataset.form === 'leave') {
    const v = Object.fromEntries(new FormData(f));
    v.days = +v.days;
    if (!(v.days > 0)) { toast('Invalid number of days'); return; }
    const ov = S.leaves.some(l => l.empId === v.empId && l.status !== 'Rejected' && l.start <= v.end && l.end >= v.start);
    if (ov && !confirm('Overlaps with existing leave dates. Continue?')) return;

    const en = S.set.ent[v.type], u = used(v.empId, v.type, v.start.slice(0, 4));
    if (en > 0 && u + v.days > en && !confirm(`Exceeds annual entitlement (${u + v.days}/${en} days). Continue?`)) return;

    const l = Object.assign({ id: uid(), created: today() }, v);
    await dbPut('leaves', l);
    S.leaves.push(l);
    closeModal();
    S.view = 'leave';
    S.lvTab = 'list';
    S.lf = 'All';
    render();
    toast('Saved');
  }
  else if (f.dataset.form === 'claim') {
    const v = Object.fromEntries(new FormData(f));
    v.amount = +v.amount;
    if (!(v.amount > 0)) { toast('Invalid claim amount'); return; }
    const c = Object.assign({ id: uid(), receipt: formReceipt || '' }, v);
    await dbPut('claims', c);
    S.claims.push(c);
    closeModal();
    render();
    toast('Claim submitted');
  }
  else if (f.dataset.form === 'ot') {
    const v = Object.fromEntries(new FormData(f));
    const emp = S.emp.find(x => x.id === v.empId);
    const basic = Number(emp && emp.salary || 0);
    const hrRate = basic / 26 / 8;
    const hours = +v.hours || 0;
    const rate = +v.rate || 1.5;
    const pay = Number((hrRate * hours * rate).toFixed(2));
    const o = Object.assign({ id: uid(), hours, rate, pay }, v);
    await dbPut('overtime', o);
    S.ot.push(o);
    closeModal();
    render();
    toast('Overtime logged');
  }
  else if (f.dataset.form === 'asset') {
    const empId = f.dataset.emp;
    const v = Object.fromEntries(new FormData(f));
    const a = Object.assign({ id: uid(), empId, returned: '' }, v);
    await dbPut('assets', a);
    S.assets.push(a);
    empView(empId);
    toast('Asset assigned');
  }
});

/* ========== Settings, Restore & Lock ========== */
const saveSet = () => dbPut('kv', { k: 'settings', v: S.set });

async function restore(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== 'hr-offline') throw 0;
    if (!confirm(`Overwrite all current data with backup (${(d.employees || []).length} employees)?`)) return;

    for (const n of ['employees', 'photos', 'leaves', 'attendance', 'claims', 'overtime', 'assets']) await dbClear(n);
    await bulkPut('employees', d.employees || []);
    await bulkPut('photos', d.photos || []);
    await bulkPut('leaves', d.leaves || []);
    await bulkPut('attendance', d.attendance || []);
    await bulkPut('claims', d.claims || []);
    await bulkPut('overtime', d.overtime || []);
    await bulkPut('assets', d.assets || []);

    S.set = Object.assign(JSON.parse(JSON.stringify(DEF)), d.settings || {});
    S.set.ent = Object.assign({}, DEF.ent, S.set.ent);
    await saveSet();
    await load();
    render();
    toast('Backup restored');
  } catch (e) {
    toast('Invalid backup file');
  }
}

async function hashPin(p) {
  try {
    if (window.crypto && crypto.subtle) {
      const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hr:' + p));
      return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
    }
  } catch (e) {}
  let h = 5381;
  for (const c of 'hr:' + p) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0;
  return 'x' + h;
}

function showLock() {
  $('#lock').style.display = 'flex';
  $('#pinIn').value = '';
  $('#pinErr').textContent = '';
  document.body.classList.add('lock');
  setTimeout(() => $('#pinIn').focus(), 50);
}

async function tryPin() {
  const h = await hashPin($('#pinIn').value);
  if (h === S.set.pinHash) {
    $('#lock').style.display = 'none';
    document.body.classList.remove('lock');
  } else {
    $('#pinErr').textContent = 'Incorrect PIN';
    $('#pinIn').value = '';
  }
}
$('#pinBtn').onclick = tryPin;
$('#pinIn').addEventListener('keydown', e => { if (e.key === 'Enter') tryPin(); });

async function load() {
  S.emp = (await dbAll('employees')).map(e => ({
    ...e,
    status: normVal(e.status),
    type: normVal(e.type),
    gender: normVal(e.gender),
    marital: normVal(e.marital)
  }));
  S.leaves = (await dbAll('leaves')).map(l => ({
    ...l,
    status: normVal(l.status)
  }));
  S.claims = await dbAll('claims');
  S.ot = await dbAll('overtime');
  S.assets = await dbAll('assets');
  S.photos = {};
  (await dbAll('photos')).forEach(p => S.photos[p.id] = p.d);

  const kv = await dbGet('kv', 'settings');
  if (kv) {
    S.set = Object.assign(JSON.parse(JSON.stringify(DEF)), kv.v);
    S.set.ent = Object.assign({}, DEF.ent, kv.v.ent);
  }
}

/* ========== Bootstrap ========== */
(async () => {
  try {
    await openDB();
    await load();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if (S.set.pinHash) showLock();
    render();
  } catch (e) {
    $('#app').innerHTML = `<div class="empty">Browser storage unavailable.<br>${esc(e && e.message || e)}<br><small>Avoid Private/Incognito mode.</small></div>`;
  }
  if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
