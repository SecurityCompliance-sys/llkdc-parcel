// การเชื่อมต่อภายนอกทั้งหมด (Firestore, Cloudinary, EmailJS, Excel) แยกจากหน้าจอ
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getFirestore, collection, doc, getDocs, addDoc, updateDoc, deleteDoc, query, orderBy, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';

const db = getFirestore(initializeApp({
  apiKey:            'AIzaSyBjkH6IbKE7blC69WVf_PzxM2WRPSkzYqg',
  authDomain:        'llkdc-parcel.firebaseapp.com',
  projectId:         'llkdc-parcel',
  storageBucket:     'llkdc-parcel.firebasestorage.app',
  messagingSenderId: '151622901641',
  appId:             '1:151622901641:web:375fe3fcf1bf1b7d484b58'
}));

const EMAILJS = { service: 'service_x1ikhw4', template: 'template_kd34iqm', key: 'jlcMr7JQb8exygtzY' };
const CLOUDINARY = { cloud: 'diiqvxqqd', preset: 'llkdc_parcel' };

const loadScript = src => new Promise((ok, fail) => {
  const s = document.createElement('script');
  s.src = src; s.onload = ok; s.onerror = () => fail(new Error('โหลดไลบรารีไม่สำเร็จ'));
  document.head.append(s);
});

export async function listPackages() {
  const snap = await getDocs(collection(db, 'packages'));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function listMapping() {
  const snap = await getDocs(query(collection(db, 'mapping'), orderBy('order')));
  return snap.docs.map(d => ({ ...d.data(), id: d.id }));
}
export const addPerson = data => addDoc(collection(db, 'mapping'), data);
export const updatePerson = (id, data) => updateDoc(doc(db, 'mapping', id), data);
export const deletePerson = id => deleteDoc(doc(db, 'mapping', id));

export async function nextTrackingId() {
  try {
    const snap = await getDocs(collection(db, 'packages'));
    return `LLKDC-${String(snap.size + 1).padStart(4, '0')}`;
  } catch {
    return `LLKDC-${Math.floor(Math.random() * 9000) + 1000}`;
  }
}

export async function createPackage(data) {
  const ref = await addDoc(collection(db, 'packages'), { ...data, createdAt: serverTimestamp() });
  return ref.id;
}

export const updatePackage = (id, data) => updateDoc(doc(db, 'packages', id), data);

export async function uploadImage(blob, filename) {
  try {
    const body = new FormData();
    body.append('file', blob);
    body.append('upload_preset', CLOUDINARY.preset);
    body.append('public_id', filename.replace(/\.[^.]+$/, ''));
    const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY.cloud}/image/upload`, { method: 'POST', body });
    const data = await res.json();
    if (data.error) { console.warn('Cloudinary error:', data.error.message); return ''; }
    return data.secure_url || '';
  } catch (err) {
    console.warn('Cloudinary upload exception:', err);
    return '';
  }
}

export async function sendEmail(params) {
  if (!window.emailjs) {
    await loadScript('https://cdn.jsdelivr.net/npm/@emailjs/browser@4/dist/email.min.js');
    window.emailjs.init(EMAILJS.key);
  }
  return window.emailjs.send(EMAILJS.service, EMAILJS.template, params);
}

export async function exportXlsx(rows, widths, sheet, filename) {
  if (!window.XLSX) await loadScript('https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js');
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = widths.map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(wb, ws, sheet);
  XLSX.writeFile(wb, filename);
}
