// ตรรกะหน้าจอที่ทั้ง 3 ดีไซน์ใช้ร่วมกัน — หน้าตาต่างกันที่ HTML/CSS ของแต่ละไฟล์
import * as api from './backend.js';
import { icon } from './icons.js';

const PENDING = 'ค้างรับ', RECEIVED = 'รับแล้ว';
const LIMIT_DAYS = 3;     // ต้องมารับภายใน 3 วัน
const MAX_PHOTOS = 3;
const PAGE = 60;          // จำนวนแถวที่วาดต่อครั้ง
const DAY = 864e5;

const $  = id => document.getElementById(id);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// ชื่อไทยตัดบรรทัดเฉพาะที่เว้นวรรค ไม่ตัดกลางคำ
const words = v => esc(v).split(' ').map(w => `<span class="w">${w}</span>`).join(' ');
const low = v => String(v ?? '').toLowerCase().trim();
const safeUrl = u => /^(https?:|data:image\/|blob:)/i.test(u || '') ? u : '';

// ---------- วันที่ (เวลาไทย, ปี ค.ศ. ตามข้อมูลเดิม) ----------
function formatDateTH(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(d).map(x => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}
function cleanDateTH(str) {
  if (!str || /^\d{2}\/\d{2}\/\d{4}/.test(str)) return str || '';
  const d = new Date(str);
  return isNaN(d) ? str : formatDateTH(d);
}
function parseDateTH(str) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2}))?/.exec(cleanDateTH(str));
  return m ? new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4] || '00'}:${m[5] || '00'}:00+07:00`) : null;
}
function timeOf(r) {
  if (typeof r.createdAt?.toDate === 'function') return r.createdAt.toDate().getTime();
  const t = new Date(r.timestamp || NaN).getTime();
  return isNaN(t) ? (parseDateTH(r.dateTH)?.getTime() || 0) : t;
}
const dayNo = t => Math.floor((t + 7 * 36e5) / DAY);
const daysWaiting = r => Math.max(0, dayNo(Date.now()) - dayNo(timeOf(r)));
const isPending = r => r.status === PENDING;
const isOverdue = r => isPending(r) && daysWaiting(r) > LIMIT_DAYS;
const ageText = n => n === 0 ? 'เข้าวันนี้' : `ค้าง ${n} วัน`;
const ageLevel = n => n > LIMIT_DAYS ? 'late' : n >= LIMIT_DAYS - 1 ? 'soon' : 'new';

// ---------- แจ้งเตือน / กล่องโต้ตอบ ----------
document.body.insertAdjacentHTML('beforeend', `
  <div id="ptr" class="ptr" aria-hidden="true"><span>${icon('refresh')}</span></div>
  <div id="toasts" class="toasts" role="status" aria-live="polite"></div>

  <dialog id="savedDialog" class="dlg saved" aria-labelledby="savedTitle">
    <span class="dlg-mark">${icon('check')}</span>
    <h2 id="savedTitle">บันทึกแล้ว</h2>
    <p class="saved-id" id="savedId"></p>
    <div class="barcode" id="savedBars"></div>
    <p id="savedNote"></p>
    <button class="btn primary" type="button" data-close>ลงทะเบียนชิ้นถัดไป</button>
  </dialog>

  <dialog id="receiveDialog" class="dlg" aria-labelledby="receiveTitle">
    <form id="receiveForm" novalidate>
      <header class="dlg-head"><h2 id="receiveTitle">ส่งมอบพัสดุ</h2>
        <button class="btn icon" type="button" data-close aria-label="ปิด">${icon('x')}</button></header>
      <p class="dlg-sub" id="receiveInfo"></p>
      <div class="field"><label for="receiverName">ชื่อผู้มารับ</label>
        <input id="receiverName" type="text" autocomplete="off" placeholder="เช่น สมชาย (รับแทน)">
        <button class="btn quiet" type="button" id="btnSelf">${icon('user')}ผู้รับมารับเอง</button>
        <p class="err" id="receiverNameErr" role="alert"></p></div>
      <div class="field"><span class="lab">รูปผู้มารับ</span>
        <label class="drop" for="receiverPhoto">${icon('camera')}<b>ถ่ายหรือเลือกรูป</b></label>
        <input id="receiverPhoto" class="sr" type="file" accept="image/*">
        <div class="thumbs" id="receiverThumb"></div>
        <p class="err" id="receiverPhotoErr" role="alert"></p></div>
      <button class="btn primary" id="btnReceive">${icon('check')}<span>ยืนยันส่งมอบ</span></button>
    </form>
  </dialog>

  <dialog id="photoDialog" class="dlg photo" aria-label="รูปภาพ">
    <button class="btn icon" type="button" data-close aria-label="ปิด">${icon('x')}</button><img id="photoImg" alt=""><p id="photoCap"></p>
  </dialog>`);

// ดีไซน์ที่ตั้ง <body data-card="route"> ใช้การ์ดเส้นทางและหน้ารายละเอียดพัสดุแทนตาราง
const ROUTE = document.body.dataset.card === 'route';
if (ROUTE) document.body.insertAdjacentHTML('beforeend', '<dialog id="detailDialog" class="dlg detail" aria-labelledby="detailTitle"></dialog>');

function toast(msg, kind = '', ms = 3000) {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = icon(kind === 'bad' ? 'alert' : 'check');
  el.append(msg);
  $('toasts').append(el);
  setTimeout(() => el.remove(), ms);
}
function setErr(id, msg) {
  const e = $(`${id}Err`);
  if (e) e.textContent = msg || '';
  $(id)?.setAttribute('aria-invalid', msg ? 'true' : 'false');
  return !msg;
}
async function busy(btn, label, fn) {
  const span = $$('span', btn).pop() || btn, was = span.textContent;
  btn.disabled = true; btn.classList.add('busy'); span.textContent = label;
  try { return await fn(); }
  finally { btn.disabled = false; btn.classList.remove('busy'); span.textContent = was; }
}

// ---------- บาร์โค้ด Code 39 ของเลขพัสดุ ----------
const C39 = { 0:'nnnwwnwnn',1:'wnnwnnnnw',2:'nnwwnnnnw',3:'wnwwnnnnn',4:'nnnwwnnnw',5:'wnnwwnnnn',6:'nnwwwnnnn',7:'nnnwnnwnw',8:'wnnwnnwnn',9:'nnwwnnwnn',
  C:'wnwnnwnnn',D:'nnnnwwnnw',K:'wnnnnnnww',L:'nnwnnnnww','-':'nwnnnnwnw','*':'nwnnwnwnn' };
function barcode(text) {
  let x = 0, bars = '';
  for (const ch of `*${text}*`) {
    [...(C39[ch] || '')].forEach((c, i) => {
      const w = c === 'w' ? 3 : 1;
      if (i % 2 === 0) bars += `<rect x="${x}" width="${w}" height="40"/>`;
      x += w;
    });
    x += 1;
  }
  return `<svg viewBox="0 0 ${x - 1} 40" preserveAspectRatio="none" role="img" aria-label="บาร์โค้ด ${esc(text)}" shape-rendering="crispEdges">${bars}</svg>`;
}

// ---------- ข้อมูล ----------
let packages = [], people = [], loaded = false;

async function loadPackages() {
  if (!loaded) $$('[data-list]').forEach(el => { el.innerHTML = '<div class="skel"></div>'.repeat(4); });
  try {
    packages = (await api.listPackages()).sort((a, b) => timeOf(b) - timeOf(a));
    loaded = true;
    render();
    return true;
  } catch (err) {
    console.warn(err);
    if (!loaded) $$('[data-list]').forEach(el => {
      el.innerHTML = `<div class="empty">${icon('alert')}<p>โหลดข้อมูลไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่</p><button class="btn" type="button" data-refresh>ลองใหม่</button></div>`;
    });
    return false;
  }
}
async function loadPeople() {
  const el = $('recipientSearch');
  el.placeholder = 'กำลังโหลดรายชื่อ...'; el.disabled = true;
  try {
    people = await api.listMapping();
    el.placeholder = 'พิมพ์ชื่อหรือแผนก'; el.disabled = false;
    return true;
  } catch (err) {
    console.warn(err);
    el.placeholder = 'โหลดรายชื่อไม่สำเร็จ';
    return false;
  }
}
async function refresh() {
  const ok = (await Promise.all([loadPackages(), loadPeople()])).every(Boolean);
  toast(ok ? 'อัปเดตข้อมูลล่าสุดแล้ว' : 'รีเฟรชไม่สำเร็จ', ok ? '' : 'bad', 2000);
}

// ---------- วาดหน้าจอ ----------
const shown = { dash: PAGE, report: PAGE };

function render() {
  const pend = packages.filter(isPending), late = pend.filter(isOverdue);
  const today = formatDateTH(new Date()).slice(0, 10);
  const stats = {
    pending: pend.length, overdue: late.length, received: packages.length - pend.length, total: packages.length,
    today: packages.filter(r => cleanDateTH(r.dateTH).startsWith(today)).length,
    next: `LLKDC-${String(packages.length + 1).padStart(4, '0')}`,
    updated: formatDateTH(new Date()).slice(11)
  };
  $$('[data-stat]').forEach(el => { el.textContent = stats[el.dataset.stat] ?? '-'; });
  $$('[data-point]').forEach(el => { el.textContent = pend.filter(r => r.pickupPoint === el.dataset.point).length; });
  $$('[data-nextbars]').forEach(el => { el.innerHTML = barcode(stats.next); });
  document.body.classList.toggle('has-late', late.length > 0);
  document.body.style.setProperty('--got', `${packages.length ? stats.received / packages.length * 100 : 0}%`);

  // จำนวนที่ค้าง แยกตามอายุ
  const buckets = [0, 1, 2, 3].map(n => [n === 0 ? 'เข้าวันนี้' : `${n} วัน`, pend.filter(r => daysWaiting(r) === n).length, ageLevel(n)]);
  buckets.push([`เกิน ${LIMIT_DAYS} วัน`, late.length, 'late']);
  const max = Math.max(1, ...buckets.map(b => b[1]));
  $$('[data-aging]').forEach(el => {
    el.innerHTML = buckets.map(([l, n, k]) => `<div class="age-row ${k}"><span>${l}</span><i style="--v:${n / max * 100}%"></i><b>${n}</b></div>`).join('');
  });

  // ชั้นวาง: 1 ช่อง = 1 ชิ้นที่ค้างอยู่
  $$('[data-rack]').forEach(el => {
    const points = [...new Set(pend.map(r => r.pickupPoint))];
    el.innerHTML = points.map(p => {
      const items = pend.filter(r => r.pickupPoint === p).sort((a, b) => timeOf(a) - timeOf(b));
      return `<section><h3>${esc(p || 'ไม่ระบุ')} <span>${items.length} ชิ้น</span></h3><div class="slots">${items.map(r => {
        const n = daysWaiting(r);
        return `<button type="button" class="slot ${ageLevel(n)}" data-receive="${esc(r.id)}" title="${esc(r.recipient)}" aria-label="${esc(r.trackingId)} ${esc(r.recipient)} ${ageText(n)}"><b>${esc((r.trackingId || '').replace('LLKDC-', ''))}</b><span>${n === 0 ? 'วันนี้' : n + ' วัน'}</span></button>`;
      }).join('')}</div></section>`;
    }).join('') || emptyBox('ไม่มีพัสดุค้างรับ');
  });

  // ค้างนานที่สุด
  $$('[data-oldest]').forEach(el => {
    el.innerHTML = [...pend].sort((a, b) => timeOf(a) - timeOf(b)).slice(0, +el.dataset.oldest || 5).map(ROUTE ? routeCard : pkgCard).join('') || emptyBox('ไม่มีพัสดุค้างรับ');
  });
  renderPending(); renderDash(); renderReport();
}
const emptyBox = msg => `<div class="empty">${icon('box')}<p>${esc(msg)}</p></div>`;

function pkgCard(r) {
  const n = daysWaiting(r), lv = ageLevel(n);
  return `<article class="pkg ${lv}">
    <p class="pkg-id">${esc(r.trackingId)}</p>
    <h3 class="pkg-name">${words(r.recipient || 'ไม่ระบุผู้รับ')}</h3>
    <p class="pkg-meta"><span>${esc(r.type)}</span><span>${esc(r.pickupPoint)}</span>${r.sender ? `<span>จาก ${esc(r.sender)}</span>` : ''}</p>
    <p class="pkg-age">${icon(lv === 'late' ? 'alert' : 'clock')}${ageText(n)}</p>
    <button class="btn primary" type="button" data-receive="${esc(r.id)}" aria-label="ส่งมอบ ${esc(r.trackingId)}">ส่งมอบ</button>
  </article>`;
}
// ---------- การ์ดเส้นทาง + รายละเอียดพัสดุ ----------
const TYPE_ICON = { 'พัสดุ': 'box', 'เอกสาร': 'doc', 'บิล': 'bill' };
const typeDisc = r => `<span class="disc">${icon(TYPE_ICON[r.type] || 'box')}</span>`;
const statusText = r => isPending(r) ? ageText(daysWaiting(r)) : r.status;
const statusTag = r => `<span class="tag ${isPending(r) ? ageLevel(daysWaiting(r)) : 'done'}">${isOverdue(r) ? icon('alert') : isPending(r) ? '' : icon('check')}${esc(statusText(r))}</span>`;
const receiveBtn = r => `<button class="btn primary" type="button" data-receive="${esc(r.id)}" aria-label="ส่งมอบ ${esc(r.trackingId)}">ส่งมอบ</button>`;

function routeCard(r) {
  return `<article class="route card">
    <header>${typeDisc(r)}<div><h3>${words(r.recipient || 'ไม่ระบุผู้รับ')}</h3><p>เลขพัสดุ ${esc(r.trackingId)}</p></div>
      <button class="btn icon" type="button" data-detail="${esc(r.id)}" aria-label="ดูรายละเอียด ${esc(r.trackingId)}">${icon('go')}</button></header>
    <dl class="path"><div><dt>จาก</dt><dd>${esc(r.sender || 'ไม่ระบุ')}</dd></div><div><dt>ฝากไว้ที่</dt><dd>${esc(r.pickupPoint || 'ไม่ระบุ')}</dd></div></dl>
    <footer>${statusTag(r)}${receiveBtn(r)}</footer>
  </article>`;
}
function itemCard(r, action) {
  return `<article class="item card">
    <button class="item-open" type="button" data-detail="${esc(r.id)}">${typeDisc(r)}<span class="item-main"><b>${words(r.recipient || 'ไม่ระบุผู้รับ')}</b><span>${esc(r.trackingId)}</span><span>${esc(r.pickupPoint)}</span></span>${statusTag(r)}</button>
    ${action ? receiveBtn(r) : ''}
  </article>`;
}
function openDetail(id) {
  const r = packages.find(x => x.id === id);
  if (!r) return;
  const pend = isPending(r), due = formatDateTH(new Date(timeOf(r) + LIMIT_DAYS * DAY)).slice(0, 10);
  const pics = [...(r.fileUrls || []).map((u, i) => [u, `รูปพัสดุ ${i + 1}`]), [r.receiverPhotoUrl, 'รูปผู้รับ']].filter(([u]) => safeUrl(u));
  const line = [
    ['done', 'ลงทะเบียนแล้ว', cleanDateTH(r.dateTH)],
    [pend ? 'now' : 'done', `รอผู้รับที่${r.pickupPoint || 'จุดรับ'}`, `ครบ ${LIMIT_DAYS} วัน ${due}`],
    [pend ? '' : 'done', pend ? 'ผู้รับมารับ' : 'รับแล้ว', pend ? '' : [cleanDateTH(r.receivedTH), r.receivedBy && `โดย ${r.receivedBy}`].filter(Boolean).join(' ')]
  ];
  $('detailDialog').innerHTML = `
    <header class="dlg-head"><h2 id="detailTitle">รายละเอียดพัสดุ</h2><button class="btn icon" type="button" data-close aria-label="ปิด">${icon('x')}</button></header>
    <div class="ticket"><h3>${esc(r.trackingId)}</h3><p>สถานะ</p>${statusTag(r)}<svg class="cube" viewBox="0 0 294 275" aria-hidden="true"><use href="#cube"/></svg></div>
    <dl class="info"><div class="full"><dt>ผู้รับ</dt><dd>${words(r.recipient || '-')}</dd></div><div><dt>จาก</dt><dd>${esc(r.sender || 'ไม่ระบุ')}</dd></div><div><dt>ประเภท</dt><dd>${esc(r.type || '-')}</dd></div></dl>
    <ol class="line">${line.map(([k, t, d]) => `<li class="${k}"${k === 'now' ? ' aria-current="step"' : ''}><b>${esc(t)}</b>${d ? `<span>${esc(d)}</span>` : ''}</li>`).join('')}</ol>
    ${pics.length ? `<div class="thumbs">${pics.map(([u, l]) => `<button type="button" class="shot" data-photo="${esc(u)}" data-cap="${esc(`${r.trackingId} ${l}`)}"><img src="${esc(u)}" alt="${esc(l)}" loading="lazy"></button>`).join('')}</div>` : ''}
    ${pend ? receiveBtn(r) : ''}`;
  $('detailDialog').showModal();
  $('detailDialog').scrollTop = 0;
}
const match = (r, q) => !q || ['recipient', 'sender', 'trackingId', 'pickupPoint', 'type'].some(k => low(r[k]).includes(q));

function renderPending() {
  const q = low($('searchPackage').value);
  const list = packages.filter(r => isPending(r) && match(r, q));
  $('pendingList').innerHTML = list.map(ROUTE ? r => itemCard(r, true) : pkgCard).join('') || emptyBox(q ? `ไม่พบ "${$('searchPackage').value}"` : 'ไม่มีพัสดุค้างรับ');
}

const COLS = [['id', 'เลขพัสดุ'], ['rcpt', 'ผู้รับ'], ['status', 'สถานะ'], ['type', 'ประเภท'], ['point', 'จุดรับ'], ['sender', 'ผู้ฝากส่ง'], ['date', 'วันที่เข้า'], ['recv', 'วันที่รับ'], ['pics', 'รูป']];
function tableHtml(rows, key) {
  if (!rows.length) return emptyBox('ไม่พบรายการที่ตรงกับตัวกรอง');
  const part = rows.slice(0, shown[key]);
  const more = rows.length > part.length ? `<button class="btn more" type="button" data-more="${key}">แสดงเพิ่ม (เหลือ ${rows.length - part.length} รายการ)</button>` : '';
  if (ROUTE) return `<div class="items">${part.map(r => itemCard(r)).join('')}</div>${more}`;
  return `<div class="scroll"><table class="tbl"><thead><tr>${COLS.map(([c, l]) => `<th class="c-${c}">${l}</th>`).join('')}</tr></thead><tbody>${part.map(r => {
    const n = daysWaiting(r), pend = isPending(r);
    const pics = [...(r.fileUrls || []).map((u, i) => [u, `รูปพัสดุ ${i + 1}`]), [r.receiverPhotoUrl, 'รูปผู้รับ']].filter(([u]) => safeUrl(u));
    const cell = {
      id: esc(r.trackingId), rcpt: words(r.recipient || '-'), type: `${esc(r.type)}<span class="at"> · ${esc(r.pickupPoint)}</span>`, point: esc(r.pickupPoint), sender: esc(r.sender || '-'),
      status: pend ? `<span class="tag ${ageLevel(n)}">${icon(isOverdue(r) ? 'alert' : 'clock')}${ageText(n)}</span>` : `<span class="tag done">${icon('check')}${esc(r.status)}</span>`,
      date: esc(cleanDateTH(r.dateTH)), recv: esc(cleanDateTH(r.receivedTH) || '-'),
      pics: pics.map(([u, l]) => `<button type="button" class="pic" data-photo="${esc(u)}" data-cap="${esc(`${r.trackingId} · ${l}`)}">${icon(l === 'รูปผู้รับ' ? 'user' : 'image')}<span class="sr">${l}</span></button>`).join('') || '-'
    };
    return `<tr>${COLS.map(([c, l]) => `<td class="c-${c}${cell[c] === '-' ? ' nil' : ''}" data-l="${l}">${cell[c]}</td>`).join('')}</tr>`;
  }).join('')}</tbody></table></div>${more}`;
}
const radio = name => document.querySelector(`input[name="${name}"]:checked`)?.value || '';

function renderDash() {
  const f = radio('statusFilter'), q = low($('dashSearch').value);
  const rows = packages.filter(r => match(r, q) && (!f || (f === 'late' ? isOverdue(r) : r.status === f)));
  $('dashCount').textContent = `${rows.length} รายการ`;
  $('dashList').innerHTML = tableHtml(rows, 'dash');
}
function reportRows() {
  const rc = low($('reportRecipient').value), sd = low($('reportSender').value);
  const from = $('reportFrom').value, to = $('reportTo').value;
  const a = from ? new Date(`${from}T00:00:00+07:00`) : null, b = to ? new Date(`${to}T23:59:59+07:00`) : null;
  return packages.filter(r => {
    if (rc && !low(r.recipient).includes(rc)) return false;
    if (sd && !low(r.sender).includes(sd)) return false;
    if (!a && !b) return true;
    const d = parseDateTH(r.dateTH);
    return !!d && (!a || d >= a) && (!b || d <= b);
  });
}
function renderReport() {
  const rows = reportRows();
  $('reportCount').textContent = rows.length === packages.length ? `ทั้งหมด ${rows.length} รายการ` : `พบ ${rows.length} จาก ${packages.length} รายการ`;
  $('reportList').innerHTML = tableHtml(rows, 'report');
}

// ---------- แท็บ (ใช้ hash เพื่อให้ปุ่มย้อนกลับของมือถือทำงาน) ----------
const panes = $$('[data-pane]').map(p => p.dataset.pane);
function showTab() {
  const tab = panes.includes(location.hash.slice(1)) ? location.hash.slice(1) : panes[0];
  $$('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== tab; });
  $$('a[data-tab]').forEach(a => a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  document.body.dataset.at = tab;
  window.scrollTo(0, 0);
}
addEventListener('hashchange', showTab);

// ---------- เลือกผู้รับ ----------
let person = null, cursor = -1, hits = [];
const box = $('recipientSearch'), listEl = $('recipientList');
function mark(text, q) {
  const i = q ? low(text).indexOf(q) : -1;
  return i < 0 ? esc(text) : `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + q.length))}</mark>${esc(text.slice(i + q.length))}`;
}
function openPeople() {
  const q = person ? '' : low(box.value);
  hits = people.filter(p => !q || low(p.name).includes(q) || low(p.department).includes(q));
  cursor = -1;
  listEl.innerHTML = hits.map((p, i) => `<li role="option" id="opt${i}" data-pick="${i}"><b>${mark(p.name || '', q)}</b>${p.department ? `<span>${mark(p.department, q)}</span>` : ''}</li>`).join('')
    || `<li class="none">ไม่พบ "${esc(box.value)}" ในรายชื่อ</li>`;
  listEl.hidden = false; box.setAttribute('aria-expanded', 'true');
}
function closePeople() { listEl.hidden = true; box.setAttribute('aria-expanded', 'false'); box.removeAttribute('aria-activedescendant'); }
function pick(p) {
  person = p;
  box.value = p ? `${p.name || ''}${p.department ? ` (${p.department})` : ''}`.trim() : '';
  if (p) setErr('recipientSearch', '');
  closePeople(); mirror();
}
box.addEventListener('focus', openPeople);
box.addEventListener('input', () => { person = null; openPeople(); mirror(); });
box.addEventListener('keydown', e => {
  if (e.key === 'Escape') return closePeople();
  if (e.key === 'Enter' && !listEl.hidden) { e.preventDefault(); if (hits[Math.max(0, cursor)]) pick(hits[Math.max(0, cursor)]); return; }
  if (e.key === 'Tab') return closePeople();
  if (!['ArrowDown', 'ArrowUp'].includes(e.key) || !hits.length) return;
  e.preventDefault();
  cursor = (cursor + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length;
  $$('[data-pick]', listEl).forEach((li, i) => li.setAttribute('aria-selected', i === cursor));
  box.setAttribute('aria-activedescendant', `opt${cursor}`);
  $(`opt${cursor}`).scrollIntoView({ block: 'nearest' });
});

// ---------- รูปถ่าย ----------
let photos = [], receiverPhoto = null;
function thumbs(el, files, attr) {
  $$('img', el).forEach(i => URL.revokeObjectURL(i.src));
  el.innerHTML = files.map((f, i) => `<figure><img alt="รูปที่ ${i + 1}" src="${URL.createObjectURL(f)}"><button type="button" ${attr}="${i}" aria-label="ลบรูปที่ ${i + 1}">${icon('x')}</button></figure>`).join('');
}
function drawPhotos() {
  thumbs($('photoThumbs'), photos, 'data-drop');
  $('photoDrop').hidden = photos.length >= MAX_PHOTOS;
}
$('files').addEventListener('change', e => {
  const add = [...e.target.files], room = MAX_PHOTOS - photos.length;
  if (add.length > room) toast(`แนบได้สูงสุด ${MAX_PHOTOS} รูป`, 'bad');
  photos.push(...add.slice(0, room)); e.target.value = ''; drawPhotos();
});
$('receiverPhoto').addEventListener('change', e => {
  receiverPhoto = e.target.files[0] || receiverPhoto; e.target.value = '';
  thumbs($('receiverThumb'), receiverPhoto ? [receiverPhoto] : [], 'data-dropface'); $('receiverPhotoErr').textContent = '';
});
function compress(file, max = 1200, quality = 0.75) {
  return new Promise(done => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => done(b || file), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); done(file); };
    img.src = url;
  });
}

// ---------- ลงทะเบียน ----------
const form = $('registerForm');
const steps = $$('[data-step]', form);
let step = 0;
const checks = {
  pickupPoint: () => setErr('pickupPoint', radio('pickupPoint') ? '' : 'เลือกจุดรับ'),
  packageType: () => setErr('packageType', radio('packageType') ? '' : 'เลือกประเภท'),
  recipientSearch: () => setErr('recipientSearch', person ? '' : box.value ? 'เลือกชื่อจากรายการที่ขึ้นมา' : 'เลือกผู้รับ')
};
function validate(root) {
  const bad = Object.keys(checks).filter(id => root.contains($(id)) && !checks[id]());
  if (bad.length) {
    const el = $(bad[0]);
    (el.matches('input') ? el : el.querySelector('input')).focus();
    el.scrollIntoView({ block: 'center' });
  }
  return !bad.length;
}
function goStep(n) {
  if (!steps.length) return;
  step = n;
  form.style.setProperty('--step', n);
  steps.forEach((s, i) => { s.hidden = i !== n; });
  $$('[data-stepmark]').forEach((m, i) => { m.classList.toggle('done', i < n); i === n ? m.setAttribute('aria-current', 'step') : m.removeAttribute('aria-current'); });
  mirror();
}
// แสดงค่าที่กรอกไปแล้วในหน้าสรุป
function mirror() {
  const v = { pickupPoint: radio('pickupPoint'), packageType: radio('packageType'), sender: $('sender').value.trim(), recipient: person ? box.value : '' };
  $$('[data-mirror]').forEach(el => { el.textContent = v[el.dataset.mirror] || '-'; });
}
form.addEventListener('input', mirror);
form.addEventListener('change', e => { if (checks[e.target.name]) checks[e.target.name](); mirror(); });
function resetForm() { form.reset(); person = null; photos = []; drawPhotos(); Object.keys(checks).forEach(id => setErr(id, '')); goStep(0); mirror(); }

form.addEventListener('submit', e => {
  e.preventDefault();
  if (steps.length && step < steps.length - 1) { if (validate(steps[step])) goStep(step + 1); return; }
  if (!validate(form)) return;
  busy($('btnSave'), 'กำลังบันทึก...', save);
});

async function save() {
  const who = person, files = [...photos], now = new Date(), dateTH = formatDateTH(now);
  const pickupPoint = radio('pickupPoint'), type = radio('packageType'), sender = $('sender').value.trim();
  const recipient = who.name && who.department ? `${who.name} (${who.department})` : who.name || who.department || '';
  try {
    const trackingId = await api.nextTrackingId();
    const record = { trackingId, timestamp: now.toISOString(), dateTH, pickupPoint, sender, recipient, recipientEmail: who.email || '', type,
      status: PENDING, fileUrls: [], receivedBy: '', receivedAt: '', receivedTH: '', receiverPhotoUrl: '', receiverSignUrl: '' };
    const id = await api.createPackage(record);
    const row = { id, ...record };
    packages.unshift(row); render();
    $('savedId').textContent = trackingId;
    $('savedBars').innerHTML = barcode(trackingId);
    $('savedNote').textContent = who.email ? `กำลังส่งอีเมลแจ้ง ${who.name || who.email}` : 'ผู้รับไม่มีอีเมลในระบบ จึงไม่มีการแจ้งเตือน';
    resetForm(); $('savedDialog').showModal();
    // อัปโหลดรูปและส่งอีเมลเบื้องหลัง ไม่ให้ผู้ใช้ต้องรอ
    (async () => {
      const urls = (await Promise.all(files.map(async f => api.uploadImage(await compress(f), `${trackingId}_${f.name}`)))).filter(Boolean);
      if (urls.length) { row.fileUrls = urls; await api.updatePackage(id, { fileUrls: urls }); render(); }
      if (urls.length < files.length) toast('อัปโหลดรูปบางส่วนไม่สำเร็จ', 'bad', 5000);
      if (who.email?.includes('@')) await notify(who, record, urls);
    })().catch(err => { console.warn(err); toast(`${trackingId}: ส่งอีเมลหรือรูปไม่สำเร็จ`, 'bad', 5000); });
  } catch (err) {
    toast(`บันทึกไม่สำเร็จ: ${err.message}`, 'bad', 5000);
  }
}
const notify = (who, r, urls) => api.sendEmail({
  to_email: who.email, recipient_name: who.name || who.email, tracking_id: r.trackingId, pickup_point: r.pickupPoint, type: r.type, sender: r.sender || '-', date: r.dateTH,
  photo_buttons: urls.length
    ? urls.map((u, i) => `<a href="${esc(u)}" target="_blank" style="display:inline-block;margin:0 8px 8px 0;padding:9px 18px;background:#0e2340;color:#ffffff;text-decoration:none;border-radius:6px;font-size:12.5px;font-weight:600;font-family:'Segoe UI',Arial,sans-serif;letter-spacing:0.2px">ดูรูปที่ ${i + 1}</a>`).join('')
    : '<span style="color:#9a927f;font-size:12.5px">ไม่มีรูปแนบ</span>'
});

// ---------- ส่งมอบ ----------
let current = null;
function openReceive(id) {
  current = packages.find(r => r.id === id);
  if (!current) return;
  $('receiveInfo').innerHTML = `<b>${esc(current.trackingId)}</b> ${words(current.recipient)}<br>${esc(current.type)} · ${esc(current.pickupPoint)} · ${ageText(daysWaiting(current))}`;
  $('receiverName').value = ''; receiverPhoto = null; thumbs($('receiverThumb'), [], '');
  setErr('receiverName', ''); $('receiverPhotoErr').textContent = '';
  if ($('detailDialog')?.open) $('detailDialog').close();
  $('receiveDialog').showModal();
}
$('btnSelf').addEventListener('click', () => { $('receiverName').value = current.recipient; setErr('receiverName', ''); });
$('receiveForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('receiverName').value.trim();
  const okName = setErr('receiverName', name ? '' : 'กรอกชื่อผู้มารับ');
  $('receiverPhotoErr').textContent = receiverPhoto ? '' : 'แนบรูปผู้มารับ';
  if (!okName || !receiverPhoto) return;
  busy($('btnReceive'), 'กำลังบันทึก...', async () => {
    const url = await api.uploadImage(await compress(receiverPhoto), `${current.trackingId}_receiver.jpg`);
    const now = new Date();
    const patch = { status: RECEIVED, receivedBy: name, receivedAt: now.toISOString(), receivedTH: formatDateTH(now), receiverPhotoUrl: url, receiverSignUrl: '' };
    try {
      await api.updatePackage(current.id, patch);
      Object.assign(current, patch); render();
      $('receiveDialog').close();
      toast(url ? `ส่งมอบ ${current.trackingId} แล้ว` : `ส่งมอบ ${current.trackingId} แล้ว แต่อัปโหลดรูปไม่สำเร็จ`, url ? '' : 'bad');
    } catch (err) { toast(`อัปเดตไม่สำเร็จ: ${err.message}`, 'bad', 5000); }
  });
});

// ---------- Export ----------
$('btnExport').addEventListener('click', e => {
  const rows = reportRows();
  if (!rows.length) return toast('ไม่มีข้อมูลสำหรับ Export', 'bad');
  busy(e.currentTarget, 'กำลัง Export...', async () => {
    try {
      await api.exportXlsx(rows.map((r, i) => ({
        'ลำดับ': i + 1, 'Tracking ID': r.trackingId || '', 'วันที่ลงทะเบียน': r.dateTH || '', 'จุดรับ': r.pickupPoint || '', 'ผู้ส่ง': r.sender || '',
        'ผู้รับ': r.recipient || '', 'อีเมลผู้รับ': r.recipientEmail || '', 'ประเภท': r.type || '', 'สถานะ': r.status || '', 'วันที่รับ': r.receivedTH || '',
        'ผู้กดรับ': r.receivedBy || '', 'รูปพัสดุ': (r.fileUrls || []).filter(Boolean).join(', '), 'รูปผู้รับ': r.receiverPhotoUrl || ''
      })), [6, 22, 18, 12, 16, 20, 28, 10, 10, 18, 16, 40, 40], 'รายงานพัสดุ',
      `LLKDC_พัสดุ_${new Date().toLocaleDateString('th-TH', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Bangkok' }).replace(/\//g, '-')}.xlsx`);
    } catch (err) { toast(`Export ไม่สำเร็จ: ${err.message}`, 'bad', 5000); }
  });
});

// ---------- เหตุการณ์รวม ----------
document.addEventListener('click', e => {
  const hit = sel => e.target.closest(sel);
  let el;
  if ((el = hit('[data-pick]'))) return pick(hits[+el.dataset.pick]);
  if (!hit('.combo')) closePeople();
  if ((el = hit('[data-receive]'))) return openReceive(el.dataset.receive);
  if ((el = hit('[data-detail]'))) return openDetail(el.dataset.detail);
  if ((el = hit('[data-photo]'))) { $('photoImg').src = el.dataset.photo; $('photoImg').alt = $('photoCap').textContent = el.dataset.cap; return $('photoDialog').showModal(); }
  if ((el = hit('[data-close]'))) return el.closest('dialog').close();
  if (e.target.matches('dialog')) return e.target.close();
  if ((el = hit('[data-refresh]'))) return void refresh();
  if ((el = hit('[data-more]'))) { shown[el.dataset.more] += PAGE; return el.dataset.more === 'dash' ? renderDash() : renderReport(); }
  if ((el = hit('[data-drop]'))) { photos.splice(+el.dataset.drop, 1); return drawPhotos(); }
  if (hit('[data-dropface]')) { receiverPhoto = null; return thumbs($('receiverThumb'), [], ''); }
  if (hit('[data-prev]')) return goStep(step - 1);
  if ((el = hit('[data-filter]'))) {
    const r = document.querySelector(`input[name="statusFilter"][value="${el.dataset.filter}"]`);
    r.checked = true; $('dashSearch').value = el.dataset.find || ''; shown.dash = PAGE; renderDash();
    if (el.tagName === 'BUTTON') $('dashList').scrollIntoView({ block: 'start' });
  }
});
$('searchPackage').addEventListener('input', renderPending);
$('homeSearch')?.addEventListener('submit', e => {
  e.preventDefault();
  document.querySelector('input[name="statusFilter"][value=""]').checked = true;
  $('dashSearch').value = $('homeQuery').value.trim(); shown.dash = PAGE; renderDash();
  location.hash = '#dashboard';
});
$('dashSearch').addEventListener('input', () => { shown.dash = PAGE; renderDash(); });
$$('input[name="statusFilter"]').forEach(r => r.addEventListener('change', () => { shown.dash = PAGE; renderDash(); }));
['reportRecipient', 'reportSender', 'reportFrom', 'reportTo'].forEach(id => $(id).addEventListener('input', () => { shown.report = PAGE; renderReport(); }));
$('btnReportClear').addEventListener('click', () => { ['reportRecipient', 'reportSender', 'reportFrom', 'reportTo'].forEach(id => { $(id).value = ''; }); renderReport(); });

// ---------- รูดลงเพื่อรีเฟรช ----------
{
  const ptr = $('ptr'); let y0 = null, d = 0, on = false;
  addEventListener('touchstart', e => { y0 = !on && scrollY <= 0 && e.touches.length === 1 && !document.querySelector('dialog[open]') && !e.target.closest('.combo') ? e.touches[0].clientY : null; d = 0; }, { passive: true });
  addEventListener('touchmove', e => {
    if (y0 === null) return;
    d = Math.max(0, Math.min(90, (e.touches[0].clientY - y0) * .5));
    ptr.style.setProperty('--d', `${d}px`); ptr.classList.toggle('ready', d >= 65);
  }, { passive: true });
  addEventListener('touchend', async () => {
    if (y0 === null) return;
    y0 = null;
    if (d >= 65) { on = true; ptr.classList.add('spin'); ptr.style.setProperty('--d', '56px'); await refresh(); ptr.classList.remove('spin'); on = false; }
    ptr.classList.remove('ready'); ptr.style.setProperty('--d', '0px');
  });
}

$$('[data-i]').forEach(el => { el.outerHTML = icon(el.dataset.i); });
showTab(); goStep(0); mirror(); loadPeople(); loadPackages();
