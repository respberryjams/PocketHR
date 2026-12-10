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
  return `hsl(${h} 46% 40%)`;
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

/* ========== IndexedDB Storage ========== */
let db;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('hr_offline', 1);
    r.onupgradeneeded = () => {
      ['employees', 'photos', 'leaves', 'attendance'].forEach(n => r.result.createObjectStore(n, { keyPath: 'id' }));
      r.result.createObjectStore('kv', { keyPath: 'k' });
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

/* ========== Data Structures & Normalization ========== */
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
const DEF = {
  company: 'Royal Group HR',
  departments: ['Executive Office', 'Finance', 'Operations', 'Human Resources', 'Sales & Marketing', 'Engineering'],
  ent: { AL: 14, MC: 14, ML: 98, PT: 7, EL: 3, UL: 0, OT: 0 },
  rest: '6,0',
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
  set: JSON.parse(JSON.stringify(DEF)),
  view: 'dash',
  q: '',
  fl: { dept: '', status: 'Active' },
  lf: 'All',
  attDate: today(),
  attMap: {}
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
  ['address', 'Home Address', 'area']
];
const F_JOB = [
  ['department', 'Department', 'dept'],
  ['position', 'Job Title / Position', 'text'],
  ['type', 'Employment Type', 'sel', TYPES],
  ['status', 'Employment Status', 'sel', STATUSES],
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
  ['notes', 'Executive Notes', 'area']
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

/* ========== Modal Handling ========== */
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

/* ========== Image Handling ========== */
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

function av(e, s = 44) {
  const p = S.photos[e.id];
  const st = `width:${s}px;height:${s}px;font-size:${Math.round(s / 2.6)}px`;
  return p
    ? `<img class="av" style="${st}" src="${p}" alt="">`
    : `<div class="av" style="${st};background:${col(e.name)}">${esc(initials(e.name))}</div>`;
}

let formPhoto = null;
function phBox(name) {
  return formPhoto
    ? `<img class="av" style="width:96px;height:96px" src="${formPhoto}" alt="">`
    : `<div class="av" style="width:96px;height:96px;font-size:36px;background:${col(name || '?')}">${esc(initials(name || '?'))}</div>`;
}

/* ========== Leave Calculation ========== */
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
  const lst = (arr, f) => arr.length ? arr.map(f).join('') : '<div class="hint" style="padding:4px 0">No records</div>';

  return `
    <div class="grid2">
      <div class="stat pr"><b>${act.length}</b><small>Active Staff</small></div>
      <div class="stat"><b>${lv.length}</b><small>On Leave Today</small></div>
      <div class="stat" data-a="goLeavePend"><b>${pend.length}</b><small>Pending Approval</small></div>
      <div class="stat"><b>${nw.length}</b><small>New Hires (Month)</small></div>
    </div>
    ${lv.length ? `<h3>On Leave Today</h3><div class="card">${lst(lv, l => `<div class="kv"><span>${esc(empName(l.empId))}</span><b>${esc(LT[l.type])} · until ${fmtD(l.end)}</b></div>`)}</div>` : ''}
    <h3>Department Allocation</h3>
    <div class="card">
      ${Object.keys(dc).length ? Object.keys(dc).sort().map(k => `<div class="dep"><span>${esc(k)}</span><div class="bar"><i style="width:${(dc[k] / mx * 100)}%"></i></div><b>${dc[k]}</b></div>`).join('') + `<div class="hint mt">Male ${male} · Female ${fem}</div>` : '<div class="hint">No employee data yet</div>'}
    </div>
    <h3>Birthdays This Month 🎂</h3>
    <div class="card">${lst(bd, e => `<div class="kv"><span>${esc(e.name)}</span><b>${e.dob.slice(8)}/${mm}</b></div>`)}</div>
    <h3>Expiring Contracts (60 Days)</h3>
    <div class="card">${lst(exp, e => {
      const d = daysTo(e.contractEnd);
      return `<div class="kv"><span>${esc(e.name)}</span><b>${fmtD(e.contractEnd)} (${d < 0 ? 'Expired' : d + ' days left'})</b></div>`;
    })}</div>
    <h3>Probation Completion (30 Days)</h3>
    <div class="card">${lst(prob, e => `<div class="kv"><span>${esc(e.name)}</span><b>${fmtD(e.confirmDate)}</b></div>`)}</div>
  `;
}

async function vEmp() {
  return `
    <div class="srch">
      <input id="q" type="search" placeholder="Search staff, position, NRIC..." value="${esc(S.q)}">
      <div class="g2">
        <select id="fdept"><option value="">All Departments</option>${opts(S.set.departments, S.fl.dept)}</select>
        <select id="fstat"><option value="">All Statuses</option>${opts(STATUSES, S.fl.status)}</select>
      </div>
    </div>
    <div class="hint" id="empCnt" style="margin:0 4px 8px"></div>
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
    ? l.map(e => `<div class="row" data-a="empView" data-id="${e.id}">${av(e, 46)}<div class="fl"><b>${esc(e.name)}</b><small>${esc(e.position || '-')} · ${esc(e.department || '-')}</small></div><span class="bdg ${e.status === 'Active' ? 'ok' : e.status === 'Resigned' ? 'dn' : 'wn'}">${esc(e.status)}</span></div>`).join('')
    : '<div class="empty">No employees found.<br>Tap + to enroll new executive.</div>';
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
      ${mh(old ? 'Edit Executive Profile' : 'Enroll New Executive')}
      <div class="ph">
        <div id="phBox">${phBox(e.name)}</div>
        <div class="phbtn">
          <label class="btn s" style="margin:0;color:#080c14">📷 Take / Upload Photo<input type="file" id="phIn" accept="image/*" hidden></label>
          <button type="button" class="btn s ghost" data-a="phDel">Remove</button>
        </div>
        <small>Automatically optimized for offline suite storage (~20 KB)</small>
      </div>
      <h3>Personal Credentials</h3>${F_PERSONAL.map(d => fld(d, e[d[0]])).join('')}
      <h3>Employment Profile</h3>${F_JOB.map(d => fld(d, e[d[0]])).join('')}
      <h3>Compensation & Statutory</h3>${F_PAY.map(d => fld(d, e[d[0]])).join('')}
      <h3>Emergency Contact</h3>${F_EMG.map(d => fld(d, e[d[0]])).join('')}
      <h3>Executive Notes</h3>${F_NOTE.map(d => fld(d, e[d[0]])).join('')}
      <button class="btn mt">Save Executive Profile</button>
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

  openModal(`
    ${mh('Executive Profile')}
    <div style="text-align:center; margin-bottom: 16px;">
      ${av(e, 96).replace('class="av"', 'class="av" style="margin:auto; border: 2px solid var(--gold);')}
      <h2 style="margin-top:12px">${esc(e.name)}</h2>
      <div class="hint">${esc(e.position || '-')} · ${esc(e.department || '-')}</div>
    </div>
    <div class="btns">
      ${e.phone ? `<a class="btn s ghost" href="tel:${esc(e.phone)}">📞 Call</a>` : ''}
      ${e.phone ? `<a class="btn s ghost" href="https://wa.me/${esc(String(e.phone).replace(/\D/g, ''))}">💬 WhatsApp</a>` : ''}
      ${e.email ? `<a class="btn s ghost" href="mailto:${esc(e.email)}">✉️ Email</a>` : ''}
    </div>
    ${sec('Personal Credentials', F_PERSONAL.filter(d => d[0] !== 'name'))}
    ${sec('Employment Profile', F_JOB)}
    ${sec('Compensation & Statutory', F_PAY)}
    ${sec('Emergency Contact', F_EMG)}
    ${sec('Executive Notes', F_NOTE)}
    <h3>Leave Entitlement & Balances (${yr})</h3>
    <div class="card">${bal || '<div class="hint">No leave entitlement assigned</div>'}</div>
    ${rec.length ? `<h3>Recent Leaves</h3><div class="card">${rec.map(l => `<div class="kv"><span>${fmtD(l.start)} · ${esc(LT[l.type])}</span><b>${l.days}d · ${esc(l.status)}</b></div>`).join('')}</div>` : ''}
    <div class="btns">
      <button class="btn" data-a="empEdit" data-id="${id}">✏️ Edit Profile</button>
      <button class="btn dn" data-a="empDel" data-id="${id}">🗑 Delete Profile</button>
    </div>
  `);
}

async function vLeave() {
  const fs = ['All', 'Pending', 'Approved', 'Rejected'];
  const l = S.leaves.filter(x => S.lf === 'All' || x.status === S.lf).sort((a, b) => b.start.localeCompare(a.start));

  return `
    <div class="chips">${fs.map(f => `<button class="chip${S.lf === f ? ' on' : ''}" data-a="lf" data-v="${f}">${f}</button>`).join('')}</div>
    ${l.length ? l.map(x => `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <b>${esc(empName(x.empId))}</b>
          <span class="bdg ${x.status === 'Approved' ? 'ok' : x.status === 'Rejected' ? 'dn' : 'wn'}">${esc(x.status)}</span>
        </div>
        <div class="hint" style="margin-top:4px">${esc(LT[x.type])} · ${fmtD(x.start)} – ${fmtD(x.end)} · <b>${x.days} day${x.days == 1 ? '' : 's'}</b></div>
        ${x.reason ? `<div style="margin-top:8px;font-size:13.5px">${esc(x.reason)}</div>` : ''}
        <div class="btns" style="margin-bottom:0">
          ${x.status === 'Pending' ? `<button class="btn s ok" data-a="lvSet" data-id="${x.id}" data-v="Approved">Approve</button><button class="btn s dn" data-a="lvSet" data-id="${x.id}" data-v="Rejected">Reject</button>` : ''}
          <button class="btn s ghost" data-a="lvDel" data-id="${x.id}">Delete</button>
        </div>
      </div>
    `).join('') : '<div class="empty">No leave requests logged.</div>'}
  `;
}

function leaveForm() {
  const act = S.emp.filter(e => e.status !== 'Resigned').sort(byName);
  if (!act.length) { toast('Register an employee first'); return; }
  openModal(`
    <form data-form="leave">
      ${mh('Request Executive Leave')}
      <label>Executive<select name="empId">${act.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label>
      <label>Leave Type<select name="type">${Object.keys(LT).map(k => `<option value="${k}">${LT[k]}</option>`).join('')}</select></label>
      <div class="g2">
        <label>Start Date<input type="date" name="start" value="${today()}" required></label>
        <label>End Date<input type="date" name="end" value="${today()}" required></label>
      </div>
      <label>Days Count (half days allowed)<input type="number" name="days" step="0.5" min="0.5" required></label>
      <div id="lvBal" class="hint" style="margin:-6px 0 12px"></div>
      <label>Remarks / Purpose<textarea name="reason"></textarea></label>
      <label>Initial Status<select name="status"><option>Pending</option><option>Approved</option></select></label>
      <button class="btn">Submit Leave Request</button>
    </form>
  `, sh => {
    const f = sh.querySelector('form');
    const bal = () => {
      const k = f.type.value, en = S.set.ent[k];
      const u = used(f.empId.value, k, f.start.value.slice(0, 4) || new Date().getFullYear());
      $('#lvBal').textContent = en > 0
        ? `Balance ${LT[k]}: ${en - u} days (Used ${u} of ${en})`
        : `Logged this year: ${u} days`;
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

async function vAtt() {
  const d = S.attDate;
  const rs = await rq(store('attendance').getAll(IDBKeyRange.bound(d + '|', d + '|\uffff')));
  S.attMap = {};
  rs.forEach(r => S.attMap[r.empId] = r);
  const act = S.emp.filter(e => e.status === 'Active').sort(byName);

  return `
    <label style="margin-bottom:12px">Attendance Roster Date<input type="date" id="attD" value="${d}"></label>
    <div class="card" id="attSum"></div>
    <div class="btns" style="margin-top:0"><button class="btn s ghost" data-a="attAll">✔ Mark All Present</button></div>
    ${act.length ? act.map(e => {
      const r = S.attMap[e.id] || {};
      const ol = !r.status && onLeave(e.id, d);
      return `
        <div class="att" data-row="${e.id}">
          <div class="top">
            ${av(e, 38)}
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
    }).join('') : '<div class="empty">No active executives found.</div>'}
  `;
}

function attSum() {
  const c = {};
  Object.values(S.attMap).forEach(r => { if (r.status) c[r.status] = (c[r.status] || 0) + 1; });
  const el = $('#attSum');
  if (el) el.innerHTML = '<b>Summary:</b> ' + Object.keys(ATT).map(k => `${ATT[k]} ${c[k] || 0}`).join(' · ');
}

async function vMore() {
  const s = S.set;
  return `
    <h3>Corporate Information</h3>
    <div class="card"><label style="margin:0">Company Name<input data-s="company" value="${esc(s.company)}"></label></div>
    <h3>Executive Departments</h3>
    <div class="card">
      ${s.departments.map((d, i) => `<div class="kv"><span style="color:var(--tx)">${esc(d)}</span><button class="chip" data-a="deptDel" data-i="${i}">Remove</button></div>`).join('')}
      <div class="g2 mt" style="grid-template-columns:1fr auto">
        <input id="newDept" placeholder="Department name" style="margin:0">
        <button class="btn s" data-a="deptAdd">Add</button>
      </div>
    </div>
    <h3>Annual Entitlements (0 = No limit)</h3>
    <div class="card">
      ${Object.keys(LT).map(k => `<label style="margin-bottom:8px">${LT[k]}<input type="number" min="0" data-ent="${k}" value="${s.ent[k] || 0}"></label>`).join('')}
      <label style="margin:0">Weekly Rest Days<select data-s="rest">${Object.keys(REST).map(k => `<option value="${k}"${s.rest === k ? ' selected' : ''}>${REST[k]}</option>`).join('')}</select></label>
    </div>
    <h3>Data Export</h3>
    <div class="card">
      <div class="btns" style="margin-top:0">
        <button class="btn s ghost" data-a="csvEmp">Export Employee Roster</button>
        <button class="btn s ghost" data-a="csvLeave">Export Leaves Ledger</button>
      </div>
      <label style="margin:0">Attendance Month<input type="month" id="attM" value="${today().slice(0, 7)}"></label>
      <button class="btn s ghost mt" data-a="csvAtt">Export Monthly Attendance</button>
    </div>
    <h3>Security & Encryption</h3>
    <div class="card">
      <div class="hint">Enable a private security passcode to lock the suite.</div>
      <div class="btns">
        <button class="btn s ghost" data-a="pinSet">${s.pinHash ? 'Change Passcode' : 'Set Passcode'}</button>
        ${s.pinHash ? '<button class="btn s ghost" data-a="pinOff">Remove Passcode</button><button class="btn s ghost" data-a="lockNow">Lock Now</button>' : ''}
      </div>
    </div>
    <h3>Backup & Migration</h3>
    <div class="card">
      <div class="hint">Your executive database is 100% localized. Backup regularly to cloud or cold storage.</div>
      <div class="btns">
        <button class="btn" data-a="backup">⬇ Download JSON Backup</button>
        <label class="btn ghost" style="margin:0;color:var(--tx)">⬆ Restore Backup<input type="file" id="restoreIn" accept=".json,application/json" hidden></label>
      </div>
    </div>
    <h3>Device Storage</h3>
    <div class="card" id="stor">Analyzing...</div>
    <h3>Suite Installation</h3>
    <div class="card hint">
      <b style="color:var(--gold)">iOS Safari:</b> Tap Share → <i>Add to Home Screen</i>.<br>
      <b style="color:var(--gold)">Android Chrome:</b> Tap Menu ⋮ → <i>Install App</i>.<br>
      Fully functional offline.
    </div>
    <button class="btn dn" data-a="wipe" style="margin-top:14px">Wipe Local Database</button>
    <div class="hint" style="text-align:center;margin-top:12px">HR Executive Suite v2.0</div>
  `;
}

async function drawStor() {
  const el = $('#stor');
  if (!el) return;
  let ph = 0, n = 0;
  Object.values(S.photos).forEach(p => { ph += p.length * 0.75; n++; });
  let txt = `Executives: ${S.emp.length} · Media: ${n} (~${(ph / 1024).toFixed(0)} KB)`;
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      txt += `<br>Suite Storage: ${(e.usage / 1048576).toFixed(2)} MB` + (e.quota ? ` of ${Math.round(e.quota / 1048576)} MB allocation` : '');
    }
  } catch (x) {}
  el.innerHTML = txt;
}

/* ========== Render Controller ========== */
const V = { dash: vDash, emp: vEmp, leave: vLeave, att: vAtt, more: vMore };
const TITLES = { dash: 'Dashboard', emp: 'Executives', leave: 'Leave Ledger', att: 'Attendance', more: 'Settings' };
const TABS = [
  ['dash', 'Home', 'dash'],
  ['emp', 'Staff', 'users'],
  ['leave', 'Leaves', 'cal'],
  ['att', 'Attendance', 'clock'],
  ['more', 'More', 'more']
];

async function render() {
  $('#ttl').textContent = S.view === 'dash' ? (S.set.company || 'HR Executive') : TITLES[S.view];
  $('#act').innerHTML = S.view === 'emp'
    ? '<button class="ib" data-a="empNew">' + ic('plus') + '</button>'
    : S.view === 'leave'
      ? '<button class="ib" data-a="leaveNew">' + ic('plus') + '</button>'
      : '';
  $('#tabs').innerHTML = TABS.map(t => `<button data-a="tab" data-v="${t[0]}" class="${S.view === t[0] ? 'on' : ''}">${ic(t[2])}${t[1]}</button>`).join('');
  $('#app').innerHTML = await V[S.view]();
  if (S.view === 'emp') drawEmp();
  if (S.view === 'att') attSum();
  if (S.view === 'more') drawStor();
}

/* ========== Data Porting / CSV ========== */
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
    if (!confirm('Permanently delete this executive profile and all history?')) return;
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
    toast('Profile deleted');
  },
  phDel: () => {
    formPhoto = null;
    $('#phBox').innerHTML = phBox($('form [name=name]').value);
  },
  lf: el => { S.lf = el.dataset.v; render(); },
  leaveNew: () => leaveForm(),
  goLeavePend: () => { S.view = 'leave'; S.lf = 'Pending'; render(); },
  lvSet: async el => {
    const l = S.leaves.find(x => x.id === el.dataset.id);
    l.status = el.dataset.v;
    l.decided = today();
    await dbPut('leaves', l);
    render();
    toast(`Leave ${l.status}`);
  },
  lvDel: async el => {
    if (!confirm('Delete this leave log?')) return;
    await dbDel('leaves', el.dataset.id);
    S.leaves = S.leaves.filter(x => x.id !== el.dataset.id);
    render();
    toast('Log deleted');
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
    if (S.emp.some(e => e.department === d) && !confirm('Active executives are in this department. Remove from settings anyway?')) return;
    S.set.departments.splice(+el.dataset.i, 1);
    await saveSet();
    render();
  },
  csvEmp: () => saveFile(
    `executives-${today()}.csv`,
    csv([['No.'].concat(ALLF.map(d => d[1].replace(' *', '')))].concat(
      S.emp.slice().sort(byName).map((e, i) => [i + 1].concat(ALLF.map(d => e[d[0]])))
    )),
    'text/csv'
  ),
  csvLeave: () => saveFile(
    `leaves-${today()}.csv`,
    csv([['Executive', 'Type', 'Start', 'End', 'Days', 'Status', 'Reason']].concat(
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
      csv([['Date', 'Executive', 'Status', 'In', 'Out']].concat(
        rs.sort((a, b) => a.id.localeCompare(b.id)).map(r => [r.date, empName(r.empId), ATT[r.status] || '', r.in, r.out])
      )),
      'text/csv'
    );
  },
  backup: async () => {
    const data = {
      app: 'hr-offline',
      v: 2,
      exported: new Date().toISOString(),
      settings: S.set,
      employees: await dbAll('employees'),
      photos: await dbAll('photos'),
      leaves: await dbAll('leaves'),
      attendance: await dbAll('attendance')
    };
    saveFile(`hr-executive-backup-${today()}.json`, JSON.stringify(data), 'application/json');
  },
  pinSet: () => openModal(
    mh('Set Access Passcode') +
    '<label>Numeric Passcode (4–8 digits)<input id="pinNew" type="password" inputmode="numeric" maxlength="8" placeholder="••••"></label>' +
    '<button class="btn gold-btn" data-a="pinSave">Save Passcode</button>'
  ),
  pinSave: async () => {
    const v = $('#pinNew').value;
    if (!/^\d{4,8}$/.test(v)) { toast('Passcode must be 4–8 digits'); return; }
    S.set.pinHash = await hashPin(v);
    await saveSet();
    closeModal();
    render();
    toast('Passcode active');
  },
  pinOff: async () => {
    if (!confirm('Deactivate passcode protection?')) return;
    S.set.pinHash = '';
    await saveSet();
    render();
    toast('Passcode removed');
  },
  lockNow: () => showLock(),
  wipe: async () => {
    if (!confirm('ERASE ENTIRE DATABASE? This will wipe all data.')) return;
    if (!confirm('Are you absolutely sure? Backup first.')) return;
    for (const n of ['employees', 'photos', 'leaves', 'attendance', 'kv']) await dbClear(n);
    S.emp = [];
    S.photos = {};
    S.leaves = [];
    S.set = JSON.parse(JSON.stringify(DEF));
    render();
    toast('Suite database wiped');
  }
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]');
  if (!el || el.tagName === 'A') return;
  const f = A[el.dataset.a];
  if (f) { e.preventDefault(); f(el); }
});
document.addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

/* ---- Input Handlers ---- */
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
      toast(`Photo optimized (~${Math.round(formPhoto.length * 0.75 / 1024)} KB)`);
    } catch (x) {
      toast('Could not process photo');
    }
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
    if (v.nric && S.emp.some(x => x.nric && x.nric === v.nric && x.id !== id) && !confirm('This NRIC/Passport already exists. Save anyway?')) return;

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
    toast('Profile saved');
  }
  else if (f.dataset.form === 'leave') {
    const v = Object.fromEntries(new FormData(f));
    v.days = +v.days;
    if (!(v.days > 0)) { toast('Invalid days value'); return; }
    const ov = S.leaves.some(l => l.empId === v.empId && l.status !== 'Rejected' && l.start <= v.end && l.end >= v.start);
    if (ov && !confirm('Overlap with an existing leave record. Save anyway?')) return;

    const en = S.set.ent[v.type], u = used(v.empId, v.type, v.start.slice(0, 4));
    if (en > 0 && u + v.days > en && !confirm(`Exceeds annual entitlement (${u + v.days}/${en} days). Continue?`)) return;

    const l = Object.assign({ id: uid(), created: today() }, v);
    await dbPut('leaves', l);
    S.leaves.push(l);
    closeModal();
    S.view = 'leave';
    S.lf = 'All';
    render();
    toast('Leave logged');
  }
});

/* ========== System Security & Portability ========== */
const saveSet = () => dbPut('kv', { k: 'settings', v: S.set });

async function restore(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== 'hr-offline') throw 0;
    if (!confirm(`Overwrite all current data with backup (${(d.employees || []).length} executives)?`)) return;

    for (const n of ['employees', 'photos', 'leaves', 'attendance']) await dbClear(n);
    await bulkPut('employees', d.employees || []);
    await bulkPut('photos', d.photos || []);
    await bulkPut('leaves', d.leaves || []);
    await bulkPut('attendance', d.attendance || []);

    S.set = Object.assign(JSON.parse(JSON.stringify(DEF)), d.settings || {});
    S.set.ent = Object.assign({}, DEF.ent, S.set.ent);
    await saveSet();
    await load();
    render();
    toast('Database restored');
  } catch (e) {
    toast('Invalid database file');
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
    $('#pinErr').textContent = 'Invalid Passcode';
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
  S.photos = {};
  (await dbAll('photos')).forEach(p => S.photos[p.id] = p.d);

  const kv = await dbGet('kv', 'settings');
  if (kv) {
    S.set = Object.assign(JSON.parse(JSON.stringify(DEF)), kv.v);
    S.set.ent = Object.assign({}, DEF.ent, kv.v.ent);
  }
}

/* ========== Suite Bootstrap ========== */
(async () => {
  try {
    await openDB();
    await load();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if (S.set.pinHash) showLock();
    render();
  } catch (e) {
    $('#app').innerHTML = `<div class="empty">Suite storage unavailable.<br>${esc(e && e.message || e)}<br><small>Do not use Incognito/Private mode.</small></div>`;
  }
  if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
