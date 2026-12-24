// หน้าจัดการรายชื่อผู้รับ (collection "mapping" ใน Firestore)
// ?v=2 กันเบราว์เซอร์หยิบไฟล์รุ่นเก่าจากแคชมาใช้คู่กับหน้านี้
import * as api from './backend.js?v=2';
import { icon } from './icons.js?v=2';

const ADMIN_PASSWORD = 'LLKDC2026'; // เปลี่ยนรหัสผ่านได้ที่นี่
const SESSION_KEY = 'llkdc_admin_auth';

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const low = v => String(v ?? '').toLowerCase().trim();

document.querySelectorAll('i[data-i]').forEach(el => { el.outerHTML = icon(el.dataset.i); });

function toast(msg, kind = '', ms = 3000) {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = icon(kind === 'bad' ? 'alert' : 'check');
  el.append(msg);
  $('toasts').append(el);
  // ยกข้อความขึ้นเหนือกล่องโต้ตอบที่เปิดอยู่
  if ($('toasts').showPopover) { if ($('toasts').matches(':popover-open')) $('toasts').hidePopover(); $('toasts').showPopover(); }
  setTimeout(() => el.remove(), ms);
}
function setErr(id, msg) {
  $(`${id}Err`).textContent = msg || '';
  $(id).setAttribute('aria-invalid', msg ? 'true' : 'false');
  return !msg;
}
async function busy(btn, label, fn) {
  const span = btn.querySelector('span'), was = span.textContent;
  btn.disabled = true; span.textContent = label;
  try { return await fn(); }
  finally { btn.disabled = false; span.textContent = was; }
}

// ---------- เข้าสู่ระบบ ----------
$('loginForm').addEventListener('submit', e => {
  e.preventDefault();
  const ok = $('password').value === ADMIN_PASSWORD;
  $('password').value = '';
  if (!setErr('password', ok ? '' : 'รหัสผ่านไม่ถูกต้อง ลองใหม่อีกครั้ง')) return $('password').focus();
  sessionStorage.setItem(SESSION_KEY, '1');
  document.documentElement.classList.add('in');
  load();
});
$('btnLogout').addEventListener('click', () => { sessionStorage.removeItem(SESSION_KEY); location.reload(); });

// ---------- รายชื่อ ----------
let people = [], loaded = false;

async function load() {
  if (!loaded) $('list').innerHTML = '<div class="skel"></div>'.repeat(4);
  try {
    people = await api.listMapping();
    loaded = true;
    render();
    return true;
  } catch (err) {
    console.warn(err);
    if (!loaded) $('list').innerHTML = `<div class="empty">${icon('alert')}<p>โหลดรายชื่อไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่</p><button class="btn" type="button" data-reload>ลองใหม่</button></div>`;
    return false;
  }
}
async function reload() {
  const ok = await load();
  toast(ok ? 'อัปเดตรายชื่อล่าสุดแล้ว' : 'รีเฟรชไม่สำเร็จ', ok ? '' : 'bad', 2000);
}

const kind = () => document.querySelector('[name=kind]:checked').value;
function render() {
  const count = { all: people.length, email: people.filter(p => !p.email).length, department: people.filter(p => !p.department).length };
  document.querySelectorAll('[data-n]').forEach(el => { el.textContent = count[el.dataset.n]; });

  const q = low($('search').value), k = kind();
  const rows = people.filter(p => (!k || !p[k]) && (!q || [p.name, p.department, p.email].some(v => low(v).includes(q))));
  $('found').textContent = `พบ ${rows.length} คน`;
  $('list').innerHTML = rows.map(p => `<article class="item card"><button class="item-open" type="button" data-edit="${esc(p.id)}">
      <span class="disc">${icon('user')}</span>
      <span class="item-main"><b>${esc(p.name)}</b>${p.department ? `<span>${esc(p.department)}</span>` : ''}${p.email ? `<span class="mail">${esc(p.email).replace('@', '<wbr>@')}</span>` : '<span class="none">ไม่มีอีเมล</span>'}</span>
      ${icon('edit')}<span class="sr">แก้ไข</span></button></article>`).join('')
    || `<div class="empty">${icon(people.length ? 'search' : 'user')}<p>${people.length ? 'ไม่พบรายชื่อที่ตรงกับที่ค้นหา' : 'ยังไม่มีรายชื่อ กด “เพิ่มผู้รับ” เพื่อเริ่ม'}</p></div>`;
}
$('search').addEventListener('input', () => loaded && render());
document.querySelectorAll('[name=kind]').forEach(el => el.addEventListener('change', () => loaded && render()));

// ---------- เพิ่ม / แก้ไข / ลบ ----------
let editing = null; // null = เพิ่มคนใหม่

function openPerson(p) {
  editing = p;
  $('personTitle').textContent = p ? 'แก้ไขผู้รับ' : 'เพิ่มผู้รับ';
  $('btnDelete').hidden = !p;
  ['name', 'department', 'email'].forEach(k => { $(k).value = p?.[k] || ''; });
  setErr('name', ''); setErr('email', '');
  $('personDialog').showModal();
  if (!p) $('name').focus();
}

$('personForm').addEventListener('submit', async e => {
  e.preventDefault();
  const who = editing, [name, department, email] = ['name', 'department', 'email'].map(k => $(k).value.trim());
  const renamed = !who || low(who.name) !== low(name);
  const taken = renamed && people.some(p => p !== who && low(p.name) === low(name));
  const okName = setErr('name', !name ? 'ใส่ชื่อผู้รับ' : taken ? `มี “${name}” ในรายชื่ออยู่แล้ว` : '');
  const okEmail = setErr('email', email && !email.includes('@') ? 'อีเมลไม่ครบ ตรวจสอบอีกครั้ง' : '');
  if (!okName || !okEmail) return $(okName ? 'email' : 'name').focus();

  await busy($('btnSave'), 'กำลังบันทึก', async () => {
    try {
      if (who) await api.updatePerson(who.id, { name, department, email });
      else await api.addPerson({ name, department, email, nickname: '', order: Math.max(0, ...people.map(p => p.order || 0)) + 1 });
    } catch (err) { return toast(`บันทึกไม่สำเร็จ: ${err.message}`, 'bad', 5000); }
    $('personDialog').close();
    toast(who ? `บันทึก ${name} แล้ว` : `เพิ่ม ${name} แล้ว`);
    await load();
  });
});

$('btnDelete').addEventListener('click', () => {
  $('deleteTitle').textContent = `ลบ ${editing.name}?`;
  $('personDialog').close();
  $('deleteDialog').showModal();
});
$('btnConfirm').addEventListener('click', () => busy($('btnConfirm'), 'กำลังลบ', async () => {
  const who = editing;
  try { await api.deletePerson(who.id); }
  catch (err) { return toast(`ลบไม่สำเร็จ: ${err.message}`, 'bad', 5000); }
  $('deleteDialog').close();
  toast(`ลบ ${who.name} แล้ว`);
  await load();
}));

document.addEventListener('click', e => {
  const hit = s => e.target.closest(s);
  let el;
  if ((el = hit('[data-close]'))) return el.closest('dialog').close();
  if ((el = hit('[data-edit]'))) return openPerson(people.find(p => p.id === el.dataset.edit));
  if (hit('#btnAdd') && loaded) return openPerson(null);
  if (hit('#btnReload, [data-reload]')) return reload();
});

if (document.documentElement.classList.contains('in')) load();
