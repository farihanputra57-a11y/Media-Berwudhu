// Firebase Web SDK (v11 Modular CDN) — Media Adab Wudhu Multi-Sensory
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  query,
  where,
  orderBy,
  doc,
  getDoc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDyh6FRzzS_ANgaBH9RkKbfZaFwSe5hMUE",
  authDomain: "media-adab-wudhu-uir.firebaseapp.com",
  projectId: "media-adab-wudhu-uir",
  storageBucket: "media-adab-wudhu-uir.firebasestorage.app",
  messagingSenderId: "401434258529",
  appId: "1:401434258529:web:c569a4af1282f5b24cce20"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

const authListeners = new Set();
let currentUser = null;
let resolveReady;
const readyPromise = new Promise((resolve) => {
  resolveReady = resolve;
});

onAuthStateChanged(auth, (user) => {
  currentUser = user || null;
  if (resolveReady) {
    resolveReady(currentUser);
    resolveReady = null;
  }
  authListeners.forEach((cb) => {
    try {
      cb(currentUser);
    } catch (e) {}
  });
});

function mapAuthError(err) {
  const code = (err && err.code) || "";
  if (code === "auth/popup-closed-by-user") return "Jendela login Google ditutup sebelum selesai.";
  if (code === "auth/unauthorized-domain") return "Domain ini belum terdaftar di Authorized Domains Firebase Console.";
  if (code === "auth/invalid-email") return "Format alamat email tidak valid.";
  if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
    return "Email atau kata sandi salah. Jika belum punya akun, pilih tab Daftar Akun Guru.";
  }
  if (code === "auth/email-already-in-use") return "Email ini sudah terdaftar. Silakan masuk melalui tab Login Email.";
  if (code === "auth/weak-password") return "Kata sandi minimal 6 karakter.";
  return (err && err.message) || "Terjadi kesalahan autentikasi Firebase.";
}

function normalizeSession(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (s.includes("pre")) return "Pretest";
  if (s.includes("latih")) return "Latihan";
  return "Posttest";
}

const LOCAL_TEACHER_CACHE_KEY = "adab_wudhu_teacher_profiles_v1";

function readLocalTeacherProfile(uid, email) {
  try {
    const map = JSON.parse(localStorage.getItem(LOCAL_TEACHER_CACHE_KEY) || "{}");
    const emailKey = String(email || "").trim().toLowerCase();
    return (uid && map[uid]) || (emailKey && map[emailKey]) || null;
  } catch (e) {
    return null;
  }
}

function writeLocalTeacherProfile(uid, email, prof) {
  try {
    const map = JSON.parse(localStorage.getItem(LOCAL_TEACHER_CACHE_KEY) || "{}");
    if (uid) map[uid] = prof;
    const emailKey = String(email || "").trim().toLowerCase();
    if (emailKey) map[emailKey] = prof;
    localStorage.setItem(LOCAL_TEACHER_CACHE_KEY, JSON.stringify(map));
  } catch (e) {}
}

window.FirebaseWudhu = {
  projectId: firebaseConfig.projectId,
  ready: readyPromise,
  getCurrentUser() {
    return currentUser;
  },
  onAuthChange(cb) {
    if (typeof cb === "function") {
      authListeners.add(cb);
      cb(currentUser);
    }
    return () => authListeners.delete(cb);
  },
  async signInWithGoogle() {
    try {
      const res = await signInWithPopup(auth, googleProvider);
      return { ok: true, user: res.user };
    } catch (err) {
      return { ok: false, error: mapAuthError(err), code: err && err.code };
    }
  },
  async signInWithEmail(email, password) {
    try {
      const res = await signInWithEmailAndPassword(auth, String(email || "").trim(), String(password || ""));
      return { ok: true, user: res.user };
    } catch (err) {
      return { ok: false, error: mapAuthError(err), code: err && err.code };
    }
  },
  async registerWithEmail(email, password) {
    try {
      const res = await createUserWithEmailAndPassword(auth, String(email || "").trim(), String(password || ""));
      return { ok: true, user: res.user };
    } catch (err) {
      return { ok: false, error: mapAuthError(err), code: err && err.code };
    }
  },
  async signOutTeacher() {
    await signOut(auth);
  },
  async getTeacherProfile() {
    if (!auth.currentUser) return null;
    const uid = auth.currentUser.uid;
    const email = auth.currentUser.email || "";
    try {
      const snap = await getDoc(doc(db, "teachers", uid));
      if (snap.exists()) {
        const data = snap.data();
        writeLocalTeacherProfile(uid, email, data);
        return data;
      }
    } catch (err) {
      console.warn("[FirebaseWudhu] getTeacherProfile Firestore error:", err);
    }
    // Fallback ke cache lokal jika belum sempat tersinkron ke Firestore
    const localProf = readLocalTeacherProfile(uid, email);
    if (localProf && localProf.school && localProf.kelas) {
      // Sinkronkan ulang ke Firestore di latar belakang
      this.saveTeacherProfile(localProf).catch(() => {});
      return localProf;
    }
    return null;
  },
  async saveTeacherProfile({ name, school, kelas, level }) {
    if (!auth.currentUser) return { ok: false, error: "Belum login Firebase." };
    const uid = auth.currentUser.uid;
    const email = String(auth.currentUser.email || "");
    const cleanData = {
      name: String(name || auth.currentUser.displayName || "Guru PAI").trim().slice(0, 100),
      email,
      school: String(school || "").trim(),
      kelas: String(kelas || "").trim().toUpperCase().slice(0, 10),
      level: level === "smp" ? "smp" : "sd"
    };
    writeLocalTeacherProfile(uid, email, cleanData);
    try {
      await setDoc(doc(db, "teachers", uid), {
        ...cleanData,
        updatedAt: serverTimestamp()
      });
      return { ok: true };
    } catch (err) {
      console.warn("[FirebaseWudhu] saveTeacherProfile error:", err);
      return { ok: false, error: err && err.message };
    }
  },
  async saveStudentRosterName(school, kelas, studentName) {
    const cleanSchool = String(school || "").trim();
    const cleanClass = String(kelas || "").trim().toUpperCase().slice(0, 8);
    const cleanName = String(studentName || "").trim().slice(0, 100);
    if (!cleanSchool || !cleanClass || !cleanName) return { ok: false };
    const slug = `${cleanSchool}_${cleanClass}_${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}`.slice(0, 120);
    try {
      await setDoc(doc(db, "student_roster", slug), {
        studentName: cleanName,
        studentSchool: cleanSchool,
        studentClass: cleanClass,
        createdAt: serverTimestamp()
      });
      return { ok: true };
    } catch (err) {
      // Jika dokumen sudah ada (aturan update: false), berarti nama sudah terdaftar di Firestore — aman diabaikan
      return { ok: true, existed: true };
    }
  },
  async fetchStudentRosterNames(school, kelas) {
    const cleanSchool = String(school || "").trim();
    const cleanClass = String(kelas || "").trim().toUpperCase();
    if (!cleanSchool || !cleanClass) return [];
    try {
      const q = query(
        collection(db, "student_roster"),
        where("studentSchool", "==", cleanSchool),
        where("studentClass", "==", cleanClass)
      );
      const snap = await getDocs(q);
      const names = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data() || {};
        if (d.studentName) names.push(String(d.studentName).trim());
      });
      return names.sort((a, b) => a.localeCompare(b, "id"));
    } catch (err) {
      console.warn("[FirebaseWudhu] fetchStudentRosterNames error:", err);
      return [];
    }
  },
  async saveQuizResult({
    level,
    studentName,
    studentSchool,
    studentClass,
    studentSession,
    score,
    total,
    pct,
    kategori,
    time
  }) {
    try {
      const cleanScore = Math.max(0, Math.min(100, parseInt(score, 10) || 0));
      const cleanTotal = Math.max(1, Math.min(100, parseInt(total, 10) || 10));
      const cleanPct = Math.max(0, Math.min(100, parseInt(pct, 10) || Math.round((cleanScore / cleanTotal) * 100)));
      const cleanSession = normalizeSession(studentSession);
      const cleanName = String(studentName || "Siswa").trim().slice(0, 100);
      const cleanSchool = String(studentSchool || "").trim();
      const cleanClass = String(studentClass || "").trim().toUpperCase().slice(0, 8);
      const payload = {
        level: level === "SMP/MTs" ? "SMP/MTs" : "SD/MI",
        studentName: cleanName,
        studentSchool: cleanSchool,
        studentClass: cleanClass,
        studentSession: cleanSession,
        score: cleanScore,
        total: cleanTotal,
        pct: cleanPct,
        kategori: String(kategori || (cleanPct >= 80 ? "Sangat Baik" : cleanPct >= 60 ? "Baik" : "Perlu Pendampingan")).slice(0, 50),
        time: String(time || new Date().toLocaleString("id-ID")).slice(0, 60),
        createdAt: serverTimestamp()
      };

      // Anti-duplikasi untuk Pretest & Posttest: 1 siswa hanya tercatat 1 kali per sesi agar N-Gain valid
      if (cleanSession === "Pretest" || cleanSession === "Posttest") {
        const nameSlug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
        const docId = `${cleanSchool}_${cleanClass}_${nameSlug}_${cleanSession}`.slice(0, 140);
        try {
          await setDoc(doc(db, "quiz_results", docId), payload);
          return { ok: true, id: docId };
        } catch (err) {
          // Jika ditolak karena dokumen sudah ada (update: false), berarti sesi siswa sudah tercatat sebelumnya
          return { ok: true, id: docId, duplicatePrevented: true };
        }
      }

      const ref = await addDoc(collection(db, "quiz_results"), payload);
      return { ok: true, id: ref.id };
    } catch (err) {
      console.warn("[FirebaseWudhu] saveQuizResult error:", err);
      return { ok: false, error: err && err.message };
    }
  },
  async fetchAllQuizResults() {
    if (!auth.currentUser) {
      throw new Error("Silakan login menggunakan Akun Admin untuk membaca seluruh data Firestore.");
    }
    const q = query(collection(db, "quiz_results"), orderBy("createdAt", "desc"));
    const snap = await getDocs(q);
    const items = [];
    let idx = 1;
    snap.forEach((docSnap) => {
      const d = docSnap.data() || {};
      items.push({
        id: docSnap.id,
        no: idx++,
        level: d.level || "-",
        name: d.studentName || "-",
        school: d.studentSchool || "-",
        kelas: String(d.studentClass || "-").toUpperCase(),
        sesi: d.studentSession || "Posttest",
        score: Number(d.score) || 0,
        total: Number(d.total) || 10,
        pct: Number(d.pct) || 0,
        kategori: d.kategori || "-",
        waktu: d.time || "-"
      });
    });
    return items;
  },
  async fetchQuizResultsBySchool(schoolName) {
    if (!auth.currentUser) {
      throw new Error("Silakan login menggunakan Akun Guru (Google / Email) untuk membaca data Firestore.");
    }
    const q = query(
      collection(db, "quiz_results"),
      where("studentSchool", "==", String(schoolName || "").trim()),
      orderBy("createdAt", "desc")
    );
    const snap = await getDocs(q);
    const items = [];
    let idx = 1;
    snap.forEach((docSnap) => {
      const d = docSnap.data() || {};
      items.push({
        id: docSnap.id,
        no: idx++,
        level: d.level || "-",
        name: d.studentName || "-",
        school: d.studentSchool || schoolName,
        kelas: String(d.studentClass || "-").toUpperCase(),
        sesi: d.studentSession || "Posttest",
        score: Number(d.score) || 0,
        total: Number(d.total) || 10,
        pct: Number(d.pct) || 0,
        kategori: d.kategori || "-",
        waktu: d.time || "-"
      });
    });
    return items;
  }
};
