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
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s;
};
const fmtLongD = s => {
  if (!s) return '-';
  const d = new Date(s + 'T00:00');
  return d.toLocaleDateString('en-MY', { day: 'numeric', month: 'long', year: 'numeric' });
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
  wallet: '<rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M16 12h2M2 10h20"/>',
  doc: '<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  print: '<path d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>'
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

/* ========== IndexedDB (Upgraded v2 with claims, ot, letters) ========== */
let db;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('hr_offline', 5); // bumped so missing stores get created on existing browsers
    r.onupgradeneeded = () => {
      const d = r.result;
      ['employees', 'photos', 'leaves', 'attendance', 'claims', 'ot', 'letters'].forEach(n => {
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

/* ========== Constants & Malaysia Public Holidays ========== */
const LT = {
  AL: 'Annual Leave',
  MC: 'Medical Leave (MC)',
  ML: 'Maternity Leave',
  PT: 'Paternity Leave',
  EL: 'Emergency Leave',
  UL: 'Unpaid Leave',
  OT: 'Other Leave'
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
const CLAIM_CATS = ['Medical / Clinic', 'Mileage / Fuel', 'Toll & Parking', 'Meal Allowance', 'Office Supplies', 'Other'];
const OT_RATES = {
  '1.5': 'Normal Workday (1.5x)',
  '2.0': 'Rest Day (2.0x)',
  '3.0': 'Public Holiday (3.0x)'
};

const MY_HOLIDAYS = {
  '2026-01-01': 'New Year Day',
  '2026-02-01': 'Federal Territory Day / Thaipusam',
  '2026-02-17': 'Chinese New Year',
  '2026-02-18': 'Chinese New Year (Day 2)',
  '2026-03-07': 'Nuzul Al-Quran',
  '2026-03-20': 'Hari Raya Aidilfitri',
  '2026-03-21': 'Hari Raya Aidilfitri (Day 2)',
  '2026-05-01': 'Labour Day',
  '2026-05-27': 'Hari Raya Haji',
  '2026-05-31': 'Wesak Day',
  '2026-06-01': 'Agong Birthday',
  '2026-06-17': 'Awal Muharram',
  '2026-08-25': 'Maulidur Rasul',
  '2026-08-31': 'Merdeka Day',
  '2026-09-16': 'Malaysia Day',
  '2026-11-08': 'Deepavali',
  '2026-12-11': 'Sultan of Selangor Birthday',
  '2026-12-25': 'Christmas Day',
  '2027-01-01': 'New Year Day',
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
  companyAddr: '',
  departments: ['Administration', 'Finance', 'Operations', 'Human Resources', 'Sales', 'IT'],
  ent: { AL: 14, MC: 14, ML: 98, PT: 7, EL: 3, UL: 0, OT: 0 },
  rest: '6,0',
  epfEmp: 11,
  epfEr: 13,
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
  letters: [],
  set: JSON.parse(JSON.stringify(DEF)),
  view: 'dash',
  q: '',
  fl: { dept: '', status: 'Active' },
  lf: 'All',
  leaveTab: 'list', // 'list' | 'cal'
  calMonth: today().slice(0, 7),
  finTab: 'payslip', // 'payslip' | 'claims' | 'ot'
  payMonth: today().slice(0, 7),
  attDate: today(),
  attMap: {},
  hideMoney: false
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
  ['allowance', 'Fixed Allowance (RM)', 'number'],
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
const F_ASSET = [
  ['assets', 'Company Assets Assigned (e.g. Laptop, Access Card, Keys)', 'area']
];
const F_NOTE = [
  ['notes', 'Notes', 'area']
];
const ALLF = [].concat(F_PERSONAL, F_JOB, F_PAY, F_EMG, F_ASSET, F_NOTE);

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
  : (d[0] === 'salary' || d[0] === 'allowance') ? money(v) : esc(v);

/* ========== Modal & Print ========== */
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

function triggerPrint(htmlContent) {
  $('#printArea').innerHTML = htmlContent;
  setTimeout(() => window.print(), 120);
}

/* ========== Photo Compression ========== */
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

function av(e, s = 42) {
  const p = S.photos[e.id];
  const st = `width:${s}px;height:${s}px;font-size:${Math.round(s / 2.6)}px`;
  return p
    ? `<img class="av" style="${st}" src="${p}" alt="">`
    : `<div class="av" style="${st};background:${col(e.name)}">${esc(initials(e.name))}</div>`;
}

let formPhoto = null;
let claimReceipt = null;
function phBox(name) {
  return formPhoto
    ? `<img class="av" style="width:88px;height:88px" src="${formPhoto}" alt="">`
    : `<div class="av" style="width:88px;height:88px;font-size:32px;background:${col(name || '?')}">${esc(initials(name || '?'))}</div>`;
}

/* ========== Leave & Statutory Helpers ========== */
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

function calcPayroll(emp, ym) {
  const basic = Number(emp.salary || 0);
  const allow = Number(emp.allowance || 0);
  const hourly = basic > 0 ? (basic / 26 / 8) : 0;

  const empOT = S.ot.filter(o => o.empId === emp.id && o.status === 'Approved' && (o.date || '').startsWith(ym));
  const otPay = empOT.reduce((sum, o) => sum + (Number(o.hours || 0) * hourly * Number(o.rate || 1.5)), 0);

  const empClaims = S.claims.filter(c => c.empId === emp.id && c.status === 'Approved' && (c.date || '').startsWith(ym));
  const claimPay = empClaims.reduce((sum, c) => sum + Number(c.amount || 0), 0);

  const grossStatutory = basic + allow + otPay;
  const epfEmpRate = Number(S.set.epfEmp ?? 11) / 100;
  const epfErRate = Number(S.set.epfEr ?? 13) / 100;

  const epfEmp = Math.ceil(grossStatutory * epfEmpRate);
  const epfEr = Math.ceil(grossStatutory * epfErRate);
  // Standard Malaysia SOCSO & EIS approximate brackets
  const socsoEmp = grossStatutory > 0 ? Math.min(29.75, Math.round(grossStatutory * 0.005 * 20) / 20) : 0;
  const socsoEr = grossStatutory > 0 ? Math.min(104.15, Math.round(grossStatutory * 0.0175 * 20) / 20) : 0;
  const eisEmp = grossStatutory > 0 ? Math.min(11.90, Math.round(grossStatutory * 0.002 * 20) / 20) : 0;
  const eisEr = eisEmp;

  const totalDed = epfEmp + socsoEmp + eisEmp;
  const netPay = grossStatutory + claimPay - totalDed;

  return {
    basic, allow, otPay, claimPay, grossStatutory,
    epfEmp, epfEr, socsoEmp, socsoEr, eisEmp, eisEr,
    totalDed, netPay
  };
}

/* ========== VIEW 1: COMMAND CENTER (HOME) ========== */
async function vDash() {
  const act = S.emp.filter(e => e.status === 'Active');
  const t = today(), ym = t.slice(0, 7), mm = t.slice(5, 7);
  const lvToday = S.leaves.filter(l => l.status === 'Approved' && l.start <= t && l.end >= t);
  const pendLeaves = S.leaves.filter(l => l.status === 'Pending');
  const pendClaims = S.claims.filter(c => c.status === 'Pending');
  const pendOT = S.ot.filter(o => o.status === 'Pending');

  // Today attendance count
  const attToday = await rq(store('attendance').getAll(IDBKeyRange.bound(t + '|', t + '|\uffff')));
  const presentToday = attToday.filter(r => r.status === 'H' || r.status === 'L' || r.status === 'O').length;
  const attPct = act.length ? Math.round((presentToday / act.length) * 100) : 0;

  // Greeting
  const hr = new Date().getHours();
  const greet = hr < 12 ? 'Good Morning' : hr < 18 ? 'Good Afternoon' : 'Good Evening';
  const dateLabel = new Date().toLocaleDateString('en-MY', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
  const holToday = MY_HOLIDAYS[t];

  // Upcoming 7-day strip
  const weekDays = [];
  const d0 = new Date(t + 'T00:00');
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  for (let i = 0; i < 7; i++) {
    const dt = new Date(d0);
    dt.setDate(d0.getDate() + i);
    const ds = iso(dt);
    const hasHol = !!MY_HOLIDAYS[ds];
    const hasBd = act.some(e => e.dob && e.dob.slice(5) === ds.slice(5));
    const hasLv = S.leaves.some(l => l.status === 'Approved' && l.start <= ds && l.end >= ds);
    weekDays.push({ ds, day: dayNames[dt.getDay()], num: dt.getDate(), isToday: i === 0, hasHol, hasBd, hasLv });
  }

  // Last 7 days attendance chart
  const chart7 = [];
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(d0);
    dt.setDate(d0.getDate() - i);
    const ds = iso(dt);
    const recs = await rq(store('attendance').getAll(IDBKeyRange.bound(ds + '|', ds + '|\uffff')));
    const cnt = recs.filter(r => r.status === 'H' || r.status === 'L' || r.status === 'O').length;
    const pct = act.length ? Math.min(100, Math.round((cnt / act.length) * 100)) : 0;
    chart7.push({ lbl: dayNames[dt.getDay()].slice(0, 2), cnt, pct });
  }

  // Monthly Payroll & Claims estimate
  let totalNet = 0, totalClaimsMonth = 0;
  act.forEach(e => {
    const p = calcPayroll(e, ym);
    totalNet += p.netPay;
    totalClaimsMonth += p.claimPay + p.otPay;
  });

  // Expiring contracts / probation
  const exp = act.filter(e => e.contractEnd && daysTo(e.contractEnd) >= 0 && daysTo(e.contractEnd) <= 30);
  const prob = act.filter(e => e.type === 'Probation' && e.confirmDate && daysTo(e.confirmDate) >= 0 && daysTo(e.confirmDate) <= 30);
  const bd = act.filter(e => e.dob && e.dob.slice(5, 7) === mm).sort((a, b) => a.dob.slice(8) - b.dob.slice(8));

  // Department breakdown
  const dc = {};
  act.forEach(e => { const k = e.department || 'Unassigned'; dc[k] = (dc[k] || 0) + 1; });
  const mx = Math.max(1, ...Object.values(dc));

  // Action Required Items
  const inboxItems = [];
  pendLeaves.slice(0, 3).forEach(l => {
    inboxItems.push(`
      <div class="inbox-item">
        <div style="min-width:0">
          <div style="font-weight:600;font-size:13px">${esc(empName(l.empId))} · <span style="color:var(--accent)">${esc(l.type)}</span></div>
          <div class="hint">${fmtD(l.start)} (${l.days}d)</div>
        </div>
        <div style="display:flex;gap:5px">
          <button class="btn xs ok" data-a="lvSet" data-id="${l.id}" data-v="Approved">✓</button>
          <button class="btn xs dn" data-a="lvSet" data-id="${l.id}" data-v="Rejected">✕</button>
        </div>
      </div>
    `);
  });
  pendClaims.slice(0, 2).forEach(c => {
    inboxItems.push(`
      <div class="inbox-item">
        <div style="min-width:0">
          <div style="font-weight:600;font-size:13px">${esc(empName(c.empId))} · <span style="color:var(--wn)">Claim</span></div>
          <div class="hint">${esc(c.category)} · ${money(c.amount)}</div>
        </div>
        <div style="display:flex;gap:5px">
          <button class="btn xs ok" data-a="clSet" data-id="${c.id}" data-v="Approved">✓</button>
          <button class="btn xs dn" data-a="clSet" data-id="${c.id}" data-v="Rejected">✕</button>
        </div>
      </div>
    `);
  });

  // Next upcoming holiday
  const nextHolEntry = Object.entries(MY_HOLIDAYS).find(([d]) => d >= t);

  return `
    <div class="pulse-banner">
      <div class="pulse-top">
        <div>
          <div class="pulse-greet">${greet}</div>
          <div class="pulse-date">${dateLabel}</div>
        </div>
        <span class="pulse-badge">${holToday ? '🎉 ' + esc(holToday) : `${presentToday}/${act.length} Present`}</span>
      </div>
      <div class="pulse-meter">
        <div class="pulse-meter-lbl">
          <span class="hint">Daily Attendance Rate</span>
          <b>${attPct}%</b>
        </div>
        <div class="pulse-track"><div class="pulse-fill" style="width:${attPct}%"></div></div>
      </div>
    </div>

    <div class="qa-row">
      <button class="qa-btn" data-a="empNew"><div class="qa-ic">${ic('plus')}</div>+ Staff</button>
      <button class="qa-btn" data-a="leaveNew"><div class="qa-ic">${ic('cal')}</div>+ Leave</button>
      <button class="qa-btn" data-a="claimNew"><div class="qa-ic">${ic('wallet')}</div>+ Claim</button>
      <button class="qa-btn" data-a="goPayroll"><div class="qa-ic">${ic('wallet')}</div>Payslip</button>
      <button class="qa-btn" data-a="letterNew"><div class="qa-ic">${ic('doc')}</div>Letter</button>
    </div>

    <h3>This Week ${nextHolEntry ? `<span style="font-weight:500;text-transform:none;color:var(--accent)">Next Holiday: ${esc(nextHolEntry[1])} (${fmtD(nextHolEntry[0])})</span>` : ''}</h3>
    <div class="week-strip">
      ${weekDays.map(w => `
        <div class="wk-day${w.isToday ? ' today' : ''}${w.hasHol ? ' hol' : ''}">
          <span>${w.day}</span>
          <b>${w.num}</b>
          <div class="wk-dots">
            ${w.hasHol ? '<span class="wk-dot" style="background:#ef4444" title="Public Holiday"></span>' : ''}
            ${w.hasBd ? '<span class="wk-dot" style="background:#f59e0b" title="Birthday"></span>' : ''}
            ${w.hasLv ? '<span class="wk-dot" style="background:#10b981" title="Staff on Leave"></span>' : ''}
          </div>
        </div>
      `).join('')}
    </div>

    ${inboxItems.length ? `
      <h3>Action Required <span class="bdg wn">${pendLeaves.length + pendClaims.length + pendOT.length} Pending</span></h3>
      <div class="inbox-card">${inboxItems.join('')}</div>
    ` : ''}

    <div class="grid2">
      <div class="stat pr" data-a="goEmp">
        <div class="stat-top"><small>Active Staff</small><span class="stat-dot"></span></div>
        <b>${act.length}</b>
      </div>
      <div class="stat" data-a="goLeave">
        <div class="stat-top"><small>On Leave Today</small><span class="stat-dot" style="${lvToday.length ? 'background:var(--wn)' : ''}"></span></div>
        <b>${lvToday.length}</b>
      </div>
    </div>

    ${lvToday.length ? `
      <h3>Who's Away Today</h3>
      <div class="card">
        <div class="away-row">
          ${lvToday.map(l => {
            const emp = S.emp.find(x => x.id === l.empId) || { name: '?' };
            return `
              <div class="away-item">
                <div class="away-av">${av(emp, 46)}<span class="away-tag">${esc(l.type)}</span></div>
                <div class="away-name">${esc(emp.name.split(' ')[0])}</div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    ` : ''}

    <h3>7-Day Attendance Trend</h3>
    <div class="card">
      <div class="chart7">
        ${chart7.map(c => `
          <div class="c7-col">
            <div class="c7-bar-wrap"><div class="c7-bar" style="height:${Math.max(8, c.pct)}%"></div></div>
            <span class="c7-lbl">${c.lbl}</span>
          </div>
        `).join('')}
      </div>
    </div>

    <h3>Est. Monthly Payroll (${ym}) <button class="eye-btn" data-a="toggleMoney">${S.hideMoney ? '👁 Show' : '🙈 Hide'}</button></h3>
    <div class="card">
      <div class="fin-row">
        <div>
          <div class="hint">Estimated Net Payout</div>
          <div class="fin-amt">${S.hideMoney ? 'RM ••••••' : money(totalNet)}</div>
        </div>
        <button class="btn s ghost" data-a="goPayroll">Open Payroll →</button>
      </div>
      <div class="hint mt">Includes ${S.hideMoney ? 'RM •••' : money(totalClaimsMonth)} in approved OT & Claims this month.</div>
    </div>

    <h3>Department Allocation</h3>
    <div class="card">
      ${Object.keys(dc).length ? Object.keys(dc).sort().map(k => `<div class="dep"><span>${esc(k)}</span><div class="bar"><i style="width:${(dc[k] / mx * 100)}%"></i></div><b>${dc[k]}</b></div>`).join('') : '<div class="hint">No active staff yet</div>'}
    </div>

    ${(bd.length || exp.length || prob.length) ? `
      <h3>Upcoming Milestones & Alerts</h3>
      <div class="card">
        ${bd.map(e => `<div class="kv"><span>🎂 Birthday · ${esc(e.name)}</span><b>${e.dob.slice(8)}/${mm}</b></div>`).join('')}
        ${exp.map(e => `<div class="kv"><span>📄 Contract Ends · ${esc(e.name)}</span><b>${fmtD(e.contractEnd)} (${daysTo(e.contractEnd)}d)</b></div>`).join('')}
        ${prob.map(e => `<div class="kv"><span>⏳ Probation Ends · ${esc(e.name)}</span><b>${fmtD(e.confirmDate)} (${daysTo(e.confirmDate)}d)</b></div>`).join('')}
      </div>
    ` : ''}
  `;
}

/* ========== VIEW 2: EMPLOYEES ========== */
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
      <h3>Company Assets</h3>${F_ASSET.map(d => fld(d, e[d[0]])).join('')}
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
      <button class="btn s ghost" data-a="payslipView" data-id="${id}">🧾 Payslip</button>
      <button class="btn s ghost" data-a="letterNew" data-id="${id}">✉️ Letter</button>
    </div>
    ${sec('Personal Details', F_PERSONAL.filter(d => d[0] !== 'name'))}
    ${sec('Employment', F_JOB)}
    ${sec('Payroll & Statutory', F_PAY)}
    ${sec('Company Assets', F_ASSET)}
    ${sec('Emergency Contact', F_EMG)}
    ${sec('Notes', F_NOTE)}
    <h3>Leave Balance ${yr} (Used / Entitled)</h3>
    <div class="card">${bal || '<div class="hint">No leave entitlement configured</div>'}</div>
    <div class="btns">
      <button class="btn" data-a="empEdit" data-id="${id}">✏️ Edit</button>
      <button class="btn dn" data-a="empDel" data-id="${id}">🗑 Delete</button>
    </div>
  `);
}

/* ========== VIEW 3: LEAVE & PUBLIC HOLIDAY CALENDAR ========== */
async function vLeave() {
  const ym = S.calMonth || today().slice(0, 7);
  const [y, m] = ym.split('-').map(Number);
  const firstDay = new Date(y, m - 1, 1).getDay();
  const daysInMonth = new Date(y, m, 0).getDate();
  const monthName = new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const t = today();
  const monthLeaves = S.leaves.filter(l => l.status === 'Approved' && (l.start.startsWith(ym) || l.end.startsWith(ym)));
  const monthHols = Object.entries(MY_HOLIDAYS).filter(([d]) => d.startsWith(ym)).sort((a, b) => a[0].localeCompare(b[0]));

  let cells = '';
  for (let i = 0; i < firstDay; i++) cells += '<div class="cal-cell empty-c"></div>';
  for (let day = 1; day <= daysInMonth; day++) {
    const ds = `${ym}-${String(day).padStart(2, '0')}`;
    const isHol = !!MY_HOLIDAYS[ds];
    const isToday = ds === t;
    const dayLvs = monthLeaves.filter(l => l.start <= ds && l.end >= ds);
    cells += `
      <div class="cal-cell${isToday ? ' is-today' : ''}${isHol ? ' is-hol' : ''}${dayLvs.length ? ' has-lv' : ''}" style="animation-delay:${day * 14}ms" ${isHol ? `title="${esc(MY_HOLIDAYS[ds])}"` : ''}>
        <span class="cal-d">${day}</span>
        ${isHol ? '<i class="cal-hol-dot"></i>' : ''}
        ${dayLvs.length ? `<div class="cal-pips">${dayLvs.slice(0, 3).map(() => '<i class="cal-pip"></i>').join('')}</div>` : ''}
      </div>`;
  }

  const fs = ['All', 'Pending', 'Approved', 'Rejected'];
  const l = S.leaves.filter(x => S.lf === 'All' || x.status === S.lf).sort((a, b) => b.start.localeCompare(a.start));

  return `
    <div class="cal-wrap">
      <div class="cal-top">
        <button class="cal-nav" data-a="calNav" data-v="-1" aria-label="Previous month">‹</button>
        <div class="cal-title"><b>${monthName}</b><small>${monthHols.length} public holiday · ${monthLeaves.length} staff leave</small></div>
        <button class="cal-nav" data-a="calNav" data-v="1" aria-label="Next month">›</button>
      </div>
      <div class="cal-grid">
        <div class="cal-hdr">Sun</div><div class="cal-hdr">Mon</div><div class="cal-hdr">Tue</div>
        <div class="cal-hdr">Wed</div><div class="cal-hdr">Thu</div><div class="cal-hdr">Fri</div><div class="cal-hdr">Sat</div>
        ${cells}
      </div>
      <div class="cal-legend">
        <span><i class="lg hol"></i>Public Holiday</span>
        <span><i class="lg lv"></i>Staff Leave</span>
        <span><i class="lg td"></i>Today</span>
      </div>
    </div>

    <h3>Public Holidays · ${monthName}</h3>
    ${monthHols.length ? `<div class="hol-list">${monthHols.map(([d, name], i) => {
      const wd = new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'short' });
      return `<div class="hol-item" style="animation-delay:${i * 60}ms">
        <div class="hol-date"><b>${Number(d.slice(8))}</b><small>${wd}</small></div>
        <div class="hol-name">${esc(name)}</div>
      </div>`;
    }).join('')}</div>` : '<div class="card hint">No public holidays this month</div>'}

    ${monthLeaves.length ? `<h3>Staff on Leave · ${monthName}</h3>
      <div class="card">${monthLeaves.map(x => `<div class="kv"><span>${esc(empName(x.empId))} (${esc(x.type)})</span><b>${fmtD(x.start)} – ${fmtD(x.end)}</b></div>`).join('')}</div>` : ''}

    <h3>Leave Requests</h3>
    <div class="chips">${fs.map(f => `<button class="chip${S.lf === f ? ' on' : ''}" data-a="lf" data-v="${f}">${f}</button>`).join('')}</div>
    ${l.length ? l.map(x => `
      <div class="card lv-card">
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

/* ========== VIEW 4: ATTENDANCE ========== */
async function vAtt() {
  const d = S.attDate;
  const rs = await rq(store('attendance').getAll(IDBKeyRange.bound(d + '|', d + '|\uffff')));
  S.attMap = {};
  rs.forEach(r => S.attMap[r.empId] = r);
  const act = S.emp.filter(e => e.status === 'Active').sort(byName);

  return `
    <label style="margin-bottom:10px">Date<input type="date" id="attD" value="${d}" style="background:var(--surface)"></label>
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

/* ========== VIEW 5: PAYROLL, CLAIMS & OVERTIME ========== */
async function vFinance() {
  const ym = S.payMonth;
  const subTabs = `
    <div class="chips">
      <button class="chip${S.finTab === 'payslip' ? ' on' : ''}" data-a="finSub" data-v="payslip">Payslips (PDF)</button>
      <button class="chip${S.finTab === 'claims' ? ' on' : ''}" data-a="finSub" data-v="claims">Claims (${S.claims.filter(c => c.status === 'Pending').length})</button>
      <button class="chip${S.finTab === 'ot' ? ' on' : ''}" data-a="finSub" data-v="ot">Overtime (${S.ot.filter(o => o.status === 'Pending').length})</button>
    </div>
  `;

  if (S.finTab === 'claims') {
    const list = S.claims.slice().sort((a, b) => b.date.localeCompare(a.date));
    return `
      ${subTabs}
      <div class="btns" style="margin-top:0"><button class="btn s" data-a="claimNew">+ Submit Claim</button></div>
      ${list.length ? list.map(c => `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <b>${esc(empName(c.empId))}</b>
            <span class="bdg ${c.status === 'Approved' ? 'ok' : c.status === 'Rejected' ? 'dn' : 'wn'}">${esc(c.status)}</span>
          </div>
          <div class="hint" style="margin-top:4px">${esc(c.category)} · ${fmtD(c.date)} · <b style="color:var(--tx)">${money(c.amount)}</b></div>
          ${c.notes ? `<div style="margin-top:5px;font-size:13px">${esc(c.notes)}</div>` : ''}
          ${c.receipt ? `<div style="margin-top:8px"><img src="${c.receipt}" style="max-height:110px;border-radius:8px;border:1px solid var(--bd)" alt="Receipt"></div>` : ''}
          <div class="btns" style="margin-bottom:0">
            ${c.status === 'Pending' ? `<button class="btn s ok" data-a="clSet" data-id="${c.id}" data-v="Approved">Approve</button><button class="btn s dn" data-a="clSet" data-id="${c.id}" data-v="Rejected">Reject</button>` : ''}
            <button class="btn s ghost" data-a="clDel" data-id="${c.id}">Delete</button>
          </div>
        </div>
      `).join('') : '<div class="empty">No claim records yet.</div>'}
    `;
  }

  if (S.finTab === 'ot') {
    const list = S.ot.slice().sort((a, b) => b.date.localeCompare(a.date));
    return `
      ${subTabs}
      <div class="btns" style="margin-top:0"><button class="btn s" data-a="otNew">+ Log Overtime (OT)</button></div>
      ${list.length ? list.map(o => {
        const emp = S.emp.find(x => x.id === o.empId) || {};
        const hrRate = Number(emp.salary || 0) / 26 / 8;
        const est = hrRate * Number(o.hours || 0) * Number(o.rate || 1.5);
        return `
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <b>${esc(empName(o.empId))}</b>
              <span class="bdg ${o.status === 'Approved' ? 'ok' : o.status === 'Rejected' ? 'dn' : 'wn'}">${esc(o.status)}</span>
            </div>
            <div class="hint" style="margin-top:4px">${fmtD(o.date)} · ${o.hours} hrs @ ${o.rate}x · <b style="color:var(--tx)">${money(est)}</b></div>
            ${o.notes ? `<div style="margin-top:5px;font-size:13px">${esc(o.notes)}</div>` : ''}
            <div class="btns" style="margin-bottom:0">
              ${o.status === 'Pending' ? `<button class="btn s ok" data-a="otSet" data-id="${o.id}" data-v="Approved">Approve</button><button class="btn s dn" data-a="otSet" data-id="${o.id}" data-v="Rejected">Reject</button>` : ''}
              <button class="btn s ghost" data-a="otDel" data-id="${o.id}">Delete</button>
            </div>
          </div>
        `;
      }).join('') : '<div class="empty">No overtime logs yet.</div>'}
    `;
  }

  const act = S.emp.filter(e => e.status === 'Active').sort(byName);
  return `
    ${subTabs}
    <label>Payroll Month<input type="month" id="payM" value="${ym}" style="background:var(--surface)"></label>
    ${act.length ? act.map(e => {
      const p = calcPayroll(e, ym);
      return `
        <div class="row" data-a="payslipView" data-id="${e.id}">
          ${av(e, 42)}
          <div class="fl">
            <b>${esc(e.name)}</b>
            <small>Basic ${money(p.basic)} · Ded ${money(p.totalDed)}</small>
          </div>
          <div style="text-align:right">
            <b style="color:var(--accent);font-size:14px">${money(p.netPay)}</b><br>
            <small class="hint">View Slip →</small>
          </div>
        </div>
      `;
    }).join('') : '<div class="empty">No active staff to generate payslips.</div>'}
  `;
}

function payslipView(empId) {
  const e = S.emp.find(x => x.id === empId);
  if (!e) return;
  const ym = S.payMonth;
  const p = calcPayroll(e, ym);
  const co = S.set.company || 'PocketHR Organization';
  const addr = S.set.companyAddr || '';

  const slipHTML = `
    <div class="doc-paper" id="payslipDoc">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
        <div>
          <h4>${esc(co)}</h4>
          ${addr ? `<div class="doc-sub">${esc(addr)}</div>` : ''}
          <div class="doc-sub" style="margin-top:4px;font-weight:700;color:#ea580c">SALARY PAYSLIP · ${esc(ym)}</div>
        </div>
        <div style="text-align:right;font-size:11.5px">
          <b>Staff ID:</b> ${esc(e.staffNo || '-')}<br>
          <b>NRIC:</b> ${esc(e.nric || '-')}<br>
          <b>Bank:</b> ${esc(e.bank || '-')} (${esc(e.bankAcc || '-')})
        </div>
      </div>
      <hr>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;margin-bottom:10px">
        <div><b>Name:</b> ${esc(e.name)}</div>
        <div><b>Department:</b> ${esc(e.department || '-')}</div>
        <div><b>Position:</b> ${esc(e.position || '-')}</div>
        <div><b>EPF / SOCSO:</b> ${esc(e.epf || '-')} / ${esc(e.socso || '-')}</div>
      </div>
      <table class="doc-tbl">
        <thead><tr><th>Earnings</th><th class="num">Amount (RM)</th><th>Deductions</th><th class="num">Amount (RM)</th></tr></thead>
        <tbody>
          <tr><td>Basic Salary</td><td class="num">${p.basic.toFixed(2)}</td><td>EPF (KWSP Employee)</td><td class="num">${p.epfEmp.toFixed(2)}</td></tr>
          <tr><td>Fixed Allowance</td><td class="num">${p.allow.toFixed(2)}</td><td>SOCSO (PERKESO)</td><td class="num">${p.socsoEmp.toFixed(2)}</td></tr>
          <tr><td>Approved Overtime</td><td class="num">${p.otPay.toFixed(2)}</td><td>EIS (SIP)</td><td class="num">${p.eisEmp.toFixed(2)}</td></tr>
          <tr><td>Approved Claims</td><td class="num">${p.claimPay.toFixed(2)}</td><td></td><td></td></tr>
          <tr style="font-weight:700;background:#f8fafc">
            <td>Total Earnings</td><td class="num">${(p.grossStatutory + p.claimPay).toFixed(2)}</td>
            <td>Total Deductions</td><td class="num">${p.totalDed.toFixed(2)}</td>
          </tr>
        </tbody>
      </table>
      <div style="display:flex;justify-content:space-between;align-items:center;background:#fff7ed;border:1px solid #fed7aa;padding:10px 14px;border-radius:8px;margin-top:10px">
        <span style="font-weight:700;color:#9a3412">NET PAYABLE</span>
        <span style="font-size:18px;font-weight:800;color:#ea580c">${money(p.netPay)}</span>
      </div>
      <div style="font-size:11px;color:#64748b;margin-top:10px">
        Employer Contributions: EPF ${money(p.epfEr)} · SOCSO ${money(p.socsoEr)} · EIS ${money(p.eisEr)}<br>
        This is a computer-generated payslip via PocketHR. No signature is required.
      </div>
    </div>
  `;

  openModal(`
    ${mh('Payslip Preview')}
    ${slipHTML}
    <div class="btns mt">
      <button class="btn" id="printSlipBtn">🖨 Save PDF / Print</button>
    </div>
  `, sh => {
    sh.querySelector('#printSlipBtn').onclick = () => triggerPrint(slipHTML);
  });
}

function claimForm() {
  const act = S.emp.filter(e => e.status !== 'Resigned').sort(byName);
  if (!act.length) { toast('Add an employee first'); return; }
  claimReceipt = null;
  openModal(`
    <form data-form="claim">
      ${mh('Submit Expense Claim')}
      <label>Employee<select name="empId">${act.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label>
      <label>Category<select name="category">${opts(CLAIM_CATS, CLAIM_CATS[0])}</select></label>
      <div class="g2">
        <label>Date<input type="date" name="date" value="${today()}" required></label>
        <label>Amount (RM)<input type="number" name="amount" step="0.01" min="0.1" required></label>
      </div>
      <label>Description / Notes<textarea name="notes" placeholder="e.g. Client visit mileage / clinic receipt"></textarea></label>
      <div class="ph" style="padding:12px">
        <div id="rcpPreview" class="hint">No receipt image attached</div>
        <label class="btn s ghost" style="margin:0;color:var(--tx)">📎 Attach Receipt<input type="file" id="rcpIn" accept="image/*" hidden></label>
      </div>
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
      <label>Employee<select name="empId">${act.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label>
      <div class="g2">
        <label>Date<input type="date" name="date" value="${today()}" required></label>
        <label>Hours<input type="number" name="hours" step="0.5" min="0.5" required></label>
      </div>
      <label>OT Rate Multiplier<select name="rate">${Object.keys(OT_RATES).map(k => `<option value="${k}">${OT_RATES[k]}</option>`).join('')}</select></label>
      <label>Task / Reason<textarea name="notes" placeholder="e.g. Month-end closing / system maintenance"></textarea></label>
      <label>Status<select name="status"><option>Pending</option><option>Approved</option></select></label>
      <button class="btn">Save Overtime</button>
    </form>
  `);
}

/* ========== VIEW 6: OFFICIAL HR LETTERS (WITH FULL EDIT & SAVE!) ========== */
const LETTER_TEMPLATES = {
  offer: {
    title: 'Offer of Employment',
    build: (e, co) => ({
      ref: `REF/${new Date().getFullYear()}/OFF/${e.staffNo || '001'}`,
      subject: `OFFER OF EMPLOYMENT — ${String(e.position || 'EXECUTIVE').toUpperCase()}`,
      body: `Dear ${e.name},

Following our recent interview, ${co} is pleased to offer you the position of ${e.position || 'Staff'} in the ${e.department || 'Operations'} Department on a ${e.type || 'Permanent'} basis.

1. Commencement Date: Your employment will commence on ${fmtLongD(e.joinDate || today())}.
2. Remuneration: Your commencing basic monthly salary will be ${money(e.salary || 0)}${Number(e.allowance) > 0 ? ` with a fixed monthly allowance of ${money(e.allowance)}` : ''}.
3. Statutory Contributions: Your salary will be subject to statutory EPF, SOCSO, and EIS contributions in accordance with Malaysian Labour Law.
4. Working Hours & Leave: You will be entitled to annual leave and medical leave as per company policy upon confirmation.

Please sign and return a duplicate copy of this letter as acceptance of our offer. We look forward to welcoming you to our team.`
    })
  },
  confirm: {
    title: 'Confirmation of Employment',
    build: (e, co) => ({
      ref: `REF/${new Date().getFullYear()}/CNF/${e.staffNo || '001'}`,
      subject: `CONFIRMATION OF EMPLOYMENT`,
      body: `Dear ${e.name},

We are pleased to inform you that following the successful completion of your probationary period, the Management of ${co} has confirmed your appointment as ${e.position || 'Staff'} in the ${e.department || 'Operations'} Department effective ${fmtLongD(e.confirmDate || today())}.

All other terms and conditions of your employment remain unchanged. We congratulate you on your confirmation and look forward to your continued dedication and contribution to the organization.`
    })
  },
  verify: {
    title: 'Employment Verification Letter',
    build: (e, co) => ({
      ref: `REF/${new Date().getFullYear()}/VER/${e.staffNo || '001'}`,
      subject: `TO WHOM IT MAY CONCERN — CONFIRMATION OF EMPLOYMENT`,
      body: `Dear Sir/Madam,

This is to certify that ${e.name} (NRIC/Passport No: ${e.nric || '-'}) is a bona fide ${e.type || 'Permanent'} employee of ${co}.

Employee Details:
- Staff ID: ${e.staffNo || '-'}
- Designation: ${e.position || '-'}
- Department: ${e.department || '-'}
- Date Joined: ${fmtLongD(e.joinDate || today())}
- Current Monthly Basic Salary: ${money(e.salary || 0)}

This letter is issued upon the request of the employee for official verification purposes only without any financial liability on the part of the company.`
    })
  },
  warning: {
    title: 'Official Warning Letter',
    build: (e, co) => ({
      ref: `REF/${new Date().getFullYear()}/WRN/${e.staffNo || '001'}`,
      subject: `OFFICIAL WARNING LETTER — DISCIPLINARY / ATTENDANCE`,
      body: `Dear ${e.name},

This letter serves as a formal warning regarding your recent conduct / punctuality / work performance which falls below the expected standards of ${co}.

Despite prior verbal reminders, we note that the issue has persisted. Please be advised that immediate and sustained improvement is required from the date of this letter. Failure to show satisfactory improvement may result in further disciplinary action, up to and including termination of employment.

A copy of this letter will be placed in your personal HR file.`
    })
  }
};

async function vDocs() {
  const saved = S.letters.slice().sort((a, b) => (b.updatedAt || b.date).localeCompare(a.updatedAt || a.date));
  return `
    <h3>Create New HR Letter</h3>
    <div class="grid2">
      <div class="stat pr" data-a="letterNew" data-tpl="offer">
        <div class="stat-top"><small>Template</small><span class="stat-dot"></span></div>
        <b style="font-size:15px">Offer Letter</b>
      </div>
      <div class="stat" data-a="letterNew" data-tpl="confirm">
        <div class="stat-top"><small>Template</small><span class="stat-dot"></span></div>
        <b style="font-size:15px">Confirmation</b>
      </div>
      <div class="stat" data-a="letterNew" data-tpl="verify">
        <div class="stat-top"><small>Template</small><span class="stat-dot"></span></div>
        <b style="font-size:15px">Verification</b>
      </div>
      <div class="stat" data-a="letterNew" data-tpl="warning">
        <div class="stat-top"><small>Template</small><span class="stat-dot"></span></div>
        <b style="font-size:15px">Warning Letter</b>
      </div>
    </div>

    <h3>Saved & Edited Letters (${saved.length})</h3>
    ${saved.length ? saved.map(lt => `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
          <div style="min-width:0">
            <b style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(lt.subject)}</b>
            <div class="hint" style="margin-top:3px">To: ${esc(lt.recipientName)} · ${fmtD(lt.date)} · ${esc(lt.ref)}</div>
          </div>
          <span class="bdg in">Saved</span>
        </div>
        <div class="btns" style="margin-bottom:0">
          <button class="btn s" data-a="letterEdit" data-id="${lt.id}">✏️ Edit</button>
          <button class="btn s ghost" data-a="letterPreview" data-id="${lt.id}">👁 View / PDF</button>
          <button class="btn s ghost" data-a="letterDel" data-id="${lt.id}">🗑</button>
        </div>
      </div>
    `).join('') : '<div class="empty">No saved letters yet.<br>Select a template above to draft, edit, and save letters.</div>'}
  `;
}

function letterEditor({ empId = '', tplKey = 'offer', existing = null } = {}) {
  const act = S.emp.slice().sort(byName);
  const co = S.set.company || 'PocketHR Organization';
  const defaultEmp = empId ? S.emp.find(x => x.id === empId) : act[0];

  const initialData = existing || (() => {
    const e = defaultEmp || { name: 'Employee Name', position: 'Executive', department: 'Operations', salary: 2500, joinDate: today(), staffNo: 'EMP001' };
    const built = (LETTER_TEMPLATES[tplKey] || LETTER_TEMPLATES.offer).build(e, co);
    return {
      id: '',
      empId: defaultEmp ? defaultEmp.id : '',
      tplKey,
      date: today(),
      ref: built.ref,
      recipientName: e.name,
      recipientAddr: e.address || '',
      subject: built.subject,
      body: built.body,
      signatoryName: 'Human Resources Manager',
      signatoryTitle: co
    };
  })();

  openModal(`
    <form data-form="letter" data-id="${initialData.id || ''}">
      ${mh(existing ? 'Edit Saved Letter' : 'Draft & Edit Letter')}
      ${!existing && act.length ? `
        <div class="g2">
          <label>Select Staff
            <select id="ltrEmpSel">
              ${act.map(e => `<option value="${e.id}"${e.id === initialData.empId ? ' selected' : ''}>${esc(e.name)}</option>`).join('')}
            </select>
          </label>
          <label>Template
            <select id="ltrTplSel">
              ${Object.keys(LETTER_TEMPLATES).map(k => `<option value="${k}"${k === initialData.tplKey ? ' selected' : ''}>${LETTER_TEMPLATES[k].title}</option>`).join('')}
            </select>
          </label>
        </div>
      ` : ''}
      <div class="g2">
        <label>Letter Date<input type="date" name="date" value="${esc(initialData.date)}" required></label>
        <label>Reference No.<input type="text" name="ref" value="${esc(initialData.ref)}" required></label>
      </div>
      <label>Recipient Name<input type="text" name="recipientName" value="${esc(initialData.recipientName)}" required></label>
      <label>Recipient Address (Optional)<textarea name="recipientAddr" style="min-height:54px">${esc(initialData.recipientAddr)}</textarea></label>
      <label>Subject / Title<input type="text" name="subject" value="${esc(initialData.subject)}" required></label>
      <label>Letter Content (Editable)<textarea name="body" style="min-height:210px;line-height:1.6" required>${esc(initialData.body)}</textarea></label>
      <div class="g2">
        <label>Signatory Name<input type="text" name="signatoryName" value="${esc(initialData.signatoryName)}"></label>
        <label>Signatory Title / Org<input type="text" name="signatoryTitle" value="${esc(initialData.signatoryTitle)}"></label>
      </div>
      <div class="btns">
        <button type="submit" class="btn">💾 Save Letter</button>
        <button type="button" class="btn ghost" id="ltrPreviewBtn">👁 Preview & PDF</button>
      </div>
    </form>
  `, sh => {
    const f = sh.querySelector('form');
    const regen = () => {
      const eSel = sh.querySelector('#ltrEmpSel');
      const tSel = sh.querySelector('#ltrTplSel');
      if (!eSel || !tSel) return;
      const emp = S.emp.find(x => x.id === eSel.value);
      if (!emp) return;
      const built = LETTER_TEMPLATES[tSel.value].build(emp, co);
      f.ref.value = built.ref;
      f.recipientName.value = emp.name;
      f.recipientAddr.value = emp.address || '';
      f.subject.value = built.subject;
      f.body.value = built.body;
    };
    const eSel = sh.querySelector('#ltrEmpSel');
    const tSel = sh.querySelector('#ltrTplSel');
    if (eSel) eSel.addEventListener('change', regen);
    if (tSel) tSel.addEventListener('change', regen);

    sh.querySelector('#ltrPreviewBtn').onclick = () => {
      const data = Object.fromEntries(new FormData(f));
      renderLetterPreview(data, false);
    };
  });
}

function buildLetterPaperHTML(lt, editable = false) {
  const co = S.set.company || 'PocketHR Organization';
  const addr = S.set.companyAddr || '';
  const ed = (f) => editable ? ` contenteditable="true" data-f="${f}"` : '';
  return `
    <div class="doc-paper">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
        <div>
          <h4>${esc(co)}</h4>
          ${addr ? `<div class="doc-sub">${esc(addr)}</div>` : ''}
        </div>
        <div style="text-align:right;font-size:11.5px;color:#475569">
          <b>Ref:</b> <span${ed('ref')}>${esc(lt.ref)}</span><br>
          <b>Date:</b> ${fmtLongD(lt.date)}
        </div>
      </div>
      <hr>
      <div style="margin-bottom:14px;font-size:12.5px">
        <b${ed('recipientName')}>${esc(lt.recipientName)}</b>
        <div style="white-space:pre-line;color:#475569"${ed('recipientAddr')}>${esc(lt.recipientAddr || '')}</div>
      </div>
      <div style="font-weight:800;font-size:13.5px;margin-bottom:12px;text-decoration:underline"${ed('subject')}>${esc(lt.subject)}</div>
      <div style="white-space:pre-line;font-size:12.8px;line-height:1.68;color:#1e293b"${ed('body')}>${esc(lt.body)}</div>
      <div style="margin-top:28px;font-size:12.5px">
        Yours faithfully,<br><br><br>
        <b>____________________________</b><br>
        <b${ed('signatoryName')}>${esc(lt.signatoryName || 'Human Resources')}</b><br>
        <span style="color:#64748b"${ed('signatoryTitle')}>${esc(lt.signatoryTitle || co)}</span>
      </div>
    </div>
  `;
}

function renderLetterPreview(lt, canEdit = true) {
  const paper = buildLetterPaperHTML(lt, true);
  openModal(`
    ${mh('Official Letter Preview')}
    <div class="ltr-hint">✏️ Tap mana-mana teks dalam surat untuk edit terus, kemudian tekan Save Changes.</div>
    <div id="ltrPaperWrap">${paper}</div>
    <div class="btns mt">
      ${canEdit && lt.id ? `<button class="btn ghost" data-a="letterEdit" data-id="${lt.id}">✏️ Full Editor</button>` : ''}
      <button class="btn ghost" id="saveInlineBtn">💾 Save Changes</button>
      <button class="btn" id="printLtrBtn">🖨 Save PDF / Print</button>
    </div>
  `, sh => {
    const paperEl = sh.querySelector('#ltrPaperWrap .doc-paper');
    const readField = (k) => {
      const n = paperEl.querySelector(`[data-f="${k}"]`);
      if (!n) return '';
      return k === 'body' || k === 'recipientAddr' ? n.innerText.replace(/\n+$/, '') : n.textContent.trim();
    };
    sh.querySelector('#saveInlineBtn').onclick = async () => {
      const merged = Object.assign({}, lt, {
        id: lt.id || uid(),
        ref: readField('ref'),
        recipientName: readField('recipientName'),
        recipientAddr: readField('recipientAddr'),
        subject: readField('subject'),
        body: readField('body'),
        signatoryName: readField('signatoryName'),
        signatoryTitle: readField('signatoryTitle'),
        updatedAt: new Date().toISOString()
      });
      await dbPut('letters', merged);
      const idx = S.letters.findIndex(x => x.id === merged.id);
      if (idx >= 0) S.letters[idx] = merged; else S.letters.push(merged);
      closeModal();
      S.view = 'docs';
      render();
      toast('Letter saved!');
    };
    sh.querySelector('#printLtrBtn').onclick = () => {
      const clone = paperEl.cloneNode(true);
      clone.querySelectorAll('[contenteditable]').forEach(n => n.removeAttribute('contenteditable'));
      triggerPrint(clone.outerHTML);
    };
  });
}

/* ========== VIEW 7: MORE / SETTINGS ========== */
async function vMore() {
  const s = S.set;
  return `
    <h3>Organization Profile</h3>
    <div class="card">
      <label>Company / Organization Name<input data-s="company" placeholder="e.g. Madrasah Miftahul Ulum" value="${esc(s.company)}"></label>
      <label style="margin:0">Company Address (For Payslips & Letters)<textarea data-s="companyAddr" placeholder="No. 12, Jalan Utama, 43100 Hulu Langat, Selangor">${esc(s.companyAddr || '')}</textarea></label>
    </div>
    <h3>Statutory Rates (%)</h3>
    <div class="card">
      <div class="g2">
        <label style="margin:0">EPF Employee (%)<input type="number" min="0" max="30" step="0.5" data-s="epfEmp" value="${s.epfEmp ?? 11}"></label>
        <label style="margin:0">EPF Employer (%)<input type="number" min="0" max="30" step="0.5" data-s="epfEr" value="${s.epfEr ?? 13}"></label>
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
      <div class="hint">Includes employees, photos, leaves, attendance, claims, OT, and saved letters.</div>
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
  let txt = `Employees: ${S.emp.length} · Photos: ${n} (~${(ph / 1024).toFixed(0)} KB) · Saved Letters: ${S.letters.length}`;
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      txt += `<br>App usage: ${(e.usage / 1048576).toFixed(2)} MB` + (e.quota ? ` of ${Math.round(e.quota / 1048576)} MB` : '');
    }
  } catch (x) {}
  el.innerHTML = txt;
}

/* ========== Render & Navigation ========== */
const V = { dash: vDash, emp: vEmp, leave: vLeave, att: vAtt, fin: vFinance, docs: vDocs, more: vMore };
const TITLES = {
  dash: 'Command Center',
  emp: 'Staff Directory',
  leave: 'Leave & Holidays',
  att: 'Attendance',
  fin: 'Payroll & Claims',
  docs: 'HR Letters',
  more: 'Settings'
};
const TABS = [
  ['dash', 'Home', 'dash'],
  ['emp', 'Staff', 'users'],
  ['leave', 'Leave', 'cal'],
  ['att', 'Attend', 'clock'],
  ['fin', 'Payroll', 'wallet'],
  ['docs', 'Letters', 'doc'],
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
      : S.view === 'docs'
        ? '<button class="ib" data-a="letterNew" aria-label="New Letter">' + ic('plus') + '</button>'
        : '';

  $('#tabs').innerHTML = TABS.map(t => `<button data-a="tab" data-v="${t[0]}" class="${S.view === t[0] ? 'on' : ''}">${ic(t[2])}${t[1]}</button>`).join('');
  $('#app').innerHTML = await V[S.view]();
  if (S.view === 'emp') drawEmp();
  if (S.view === 'att') attSum();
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
  goEmp: () => { S.view = 'emp'; render(); },
  goLeave: () => { S.view = 'leave'; S.leaveTab = 'list'; render(); },
  calNav: el => {
    const [yy, mm] = (S.calMonth || today().slice(0, 7)).split('-').map(Number);
    const d = new Date(yy, mm - 1 + Number(el.dataset.v), 1);
    S.calMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    render();
  },
  goPayroll: () => { S.view = 'fin'; S.finTab = 'payslip'; render(); },
  toggleMoney: () => { S.hideMoney = !S.hideMoney; render(); },
  empNew: () => empForm(),
  empView: el => empView(el.dataset.id),
  empEdit: el => empForm(el.dataset.id),
  empDel: async el => {
    const id = el.dataset.id;
    if (!confirm('Delete this employee and all their records?')) return;
    await dbDel('employees', id);
    await dbDel('photos', id);
    await bulkDel('leaves', S.leaves.filter(l => l.empId === id).map(l => l.id));
    await bulkDel('claims', S.claims.filter(c => c.empId === id).map(c => c.id));
    await bulkDel('ot', S.ot.filter(o => o.empId === id).map(o => o.id));
    const at = (await dbAll('attendance')).filter(r => r.empId === id).map(r => r.id);
    await bulkDel('attendance', at);
    S.emp = S.emp.filter(e => e.id !== id);
    delete S.photos[id];
    S.leaves = S.leaves.filter(l => l.empId !== id);
    S.claims = S.claims.filter(c => c.empId !== id);
    S.ot = S.ot.filter(o => o.empId !== id);
    closeModal();
    render();
    toast('Employee deleted');
  },
  phDel: () => {
    formPhoto = null;
    $('#phBox').innerHTML = phBox($('form [name=name]').value);
  },
  lvSub: el => { S.leaveTab = el.dataset.v; render(); },
  lf: el => { S.lf = el.dataset.v; render(); },
  leaveNew: () => leaveForm(),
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
  finSub: el => { S.finTab = el.dataset.v; render(); },
  payslipView: el => payslipView(el.dataset.id),
  claimNew: () => claimForm(),
  clSet: async el => {
    const c = S.claims.find(x => x.id === el.dataset.id);
    c.status = el.dataset.v;
    await dbPut('claims', c);
    render();
    toast(`Claim ${c.status.toLowerCase()}`);
  },
  clDel: async el => {
    if (!confirm('Delete this claim?')) return;
    await dbDel('claims', el.dataset.id);
    S.claims = S.claims.filter(x => x.id !== el.dataset.id);
    render();
    toast('Claim deleted');
  },
  otNew: () => otForm(),
  otSet: async el => {
    const o = S.ot.find(x => x.id === el.dataset.id);
    o.status = el.dataset.v;
    await dbPut('ot', o);
    render();
    toast(`Overtime ${o.status.toLowerCase()}`);
  },
  otDel: async el => {
    if (!confirm('Delete this OT record?')) return;
    await dbDel('ot', el.dataset.id);
    S.ot = S.ot.filter(x => x.id !== el.dataset.id);
    render();
    toast('OT deleted');
  },
  letterNew: el => letterEditor({ empId: el.dataset.id || '', tplKey: el.dataset.tpl || 'offer' }),
  letterEdit: el => {
    const lt = S.letters.find(x => x.id === el.dataset.id);
    if (lt) letterEditor({ existing: lt });
  },
  letterPreview: el => {
    const lt = S.letters.find(x => x.id === el.dataset.id);
    if (lt) renderLetterPreview(lt, true);
  },
  letterDel: async el => {
    if (!confirm('Delete this saved letter?')) return;
    await dbDel('letters', el.dataset.id);
    S.letters = S.letters.filter(x => x.id !== el.dataset.id);
    render();
    toast('Letter deleted');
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
  deptAdd: async () => {
    const v = $('#newDept').value.trim();
    if (!v || S.set.departments.includes(v)) return;
    S.set.departments.push(v);
    await saveSet();
    render();
  },
  deptDel: async el => {
    const d = S.set.departments[+el.dataset.i];
    if (S.emp.some(e => e.department === d) && !confirm('Employees are assigned to this department. Remove anyway?')) return;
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
      ot: await dbAll('ot'),
      letters: await dbAll('letters')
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
    for (const n of ['employees', 'photos', 'leaves', 'attendance', 'claims', 'ot', 'letters', 'kv']) await dbClear(n);
    S.emp = []; S.photos = {}; S.leaves = []; S.claims = []; S.ot = []; S.letters = [];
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
  else if (t.id === 'calM') { S.calMonth = t.value || today().slice(0, 7); render(); }
  else if (t.id === 'payM') { S.payMonth = t.value || today().slice(0, 7); render(); }
  else if (t.id === 'phIn' && t.files[0]) {
    try {
      formPhoto = await compressImage(t.files[0]);
      $('#phBox').innerHTML = phBox();
      toast(`Photo ~${Math.round(formPhoto.length * 0.75 / 1024)} KB`);
    } catch (x) { toast('Could not read image'); }
    t.value = '';
  }
  else if (t.id === 'rcpIn' && t.files[0]) {
    try {
      claimReceipt = await compressImage(t.files[0], 480, 0.72);
      $('#rcpPreview').innerHTML = `<img src="${claimReceipt}" style="max-height:90px;border-radius:8px" alt="Receipt">`;
      toast('Receipt attached');
    } catch (x) { toast('Could not read receipt'); }
    t.value = '';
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

    const emp = Object.assign({}, old || {}, v, {
      id: old ? old.id : uid(),
      salary: +v.salary || 0,
      allowance: +v.allowance || 0
    });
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
    toast('Employee saved');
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
    S.leaveTab = 'list';
    S.lf = 'All';
    render();
    toast('Leave saved');
  }
  else if (f.dataset.form === 'claim') {
    const v = Object.fromEntries(new FormData(f));
    v.amount = +v.amount;
    if (!(v.amount > 0)) { toast('Invalid claim amount'); return; }
    const c = Object.assign({ id: uid(), receipt: claimReceipt || '', created: today() }, v);
    await dbPut('claims', c);
    S.claims.push(c);
    closeModal();
    S.view = 'fin';
    S.finTab = 'claims';
    render();
    toast('Claim saved');
  }
  else if (f.dataset.form === 'ot') {
    const v = Object.fromEntries(new FormData(f));
    v.hours = +v.hours;
    if (!(v.hours > 0)) { toast('Invalid OT hours'); return; }
    const o = Object.assign({ id: uid(), created: today() }, v);
    await dbPut('ot', o);
    S.ot.push(o);
    closeModal();
    S.view = 'fin';
    S.finTab = 'ot';
    render();
    toast('Overtime logged');
  }
  else if (f.dataset.form === 'letter') {
    const id = f.dataset.id;
    const v = Object.fromEntries(new FormData(f));
    const lt = Object.assign({}, v, {
      id: id || uid(),
      updatedAt: new Date().toISOString()
    });
    await dbPut('letters', lt);
    const idx = S.letters.findIndex(x => x.id === lt.id);
    if (idx >= 0) S.letters[idx] = lt;
    else S.letters.push(lt);
    closeModal();
    S.view = 'docs';
    render();
    toast('Letter saved!');
  }
});

/* ========== Settings, Restore & Lock ========== */
const saveSet = () => dbPut('kv', { k: 'settings', v: S.set });

async function restore(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== 'hr-offline') throw 0;
    if (!confirm(`Overwrite all current data with backup (${(d.employees || []).length} employees)?`)) return;

    for (const n of ['employees', 'photos', 'leaves', 'attendance', 'claims', 'ot', 'letters']) await dbClear(n);
    await bulkPut('employees', d.employees || []);
    await bulkPut('photos', d.photos || []);
    await bulkPut('leaves', d.leaves || []);
    await bulkPut('attendance', d.attendance || []);
    await bulkPut('claims', d.claims || []);
    await bulkPut('ot', d.ot || []);
    await bulkPut('letters', d.letters || []);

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
  S.leaves = (await dbAll('leaves')).map(l => ({ ...l, status: normVal(l.status) }));
  S.claims = await dbAll('claims');
  S.ot = await dbAll('ot');
  S.letters = await dbAll('letters');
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
