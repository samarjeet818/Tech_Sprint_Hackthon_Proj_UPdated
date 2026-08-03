import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-analytics.js";
import {
  getAuth,
  GoogleAuthProvider,
  browserLocalPersistence,
  setPersistence,
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  getDocs,
  setDoc,
  collection,
  query,
  orderBy,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  writeBatch,
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";

if (window.location.hostname === '127.0.0.1') {
  const redirectedUrl = new URL(window.location.href);
  redirectedUrl.hostname = 'localhost';
  window.location.replace(redirectedUrl.toString());
}

const firebaseConfig = {
  apiKey: "AIzaSyC6dg600qQmX4n5APzy_O4XEG8v2EpDf8M",
  authDomain: "todolist-9e96a.firebaseapp.com",
  projectId: "todolist-9e96a",
  storageBucket: "todolist-9e96a.firebasestorage.app",
  messagingSenderId: "885025991873",
  appId: "1:885025991873:web:97f6621e120d5754c23840",
  measurementId: "G-JYDQ7J6LPB",
};

const app = initializeApp(firebaseConfig);

try {
  const isLocalHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  if ((window.location.protocol === 'http:' || window.location.protocol === 'https:') && !isLocalHost) {
    getAnalytics(app);
  }
} catch (error) {
  console.warn('Firebase Analytics skipped:', error);
}

const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();

setPersistence(auth, browserLocalPersistence).catch((error) => {
  console.warn('Firebase auth persistence could not be set:', error);
});

function userRef(userId) {
  return doc(db, 'users', userId);
}

function profileData(user, extra = {}) {
  const displayName = extra.displayName || user.displayName || (user.email ? user.email.split('@')[0] : 'User');

  return {
    uid: user.uid,
    email: user.email || '',
    displayName,
    photoURL: user.photoURL || '',
    providerIds: (user.providerData || []).map((provider) => provider.providerId),
    lastLoginAt: serverTimestamp(),
    createdAt: extra.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export async function saveUserProfile(user, extra = {}) {
  const ref = userRef(user.uid);
  const data = profileData(user, extra);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await setDoc(ref, data, { merge: true });
    } else {
      await setDoc(ref, data);
    }
  } catch (error) {
    console.warn('Firestore profile write skipped:', error);
  }

  localStorage.setItem('mt_user_uid', user.uid);
  localStorage.setItem('mt_username', data.displayName);
  return data;
}

export async function loadUserProfile(userId) {
  const snap = await getDoc(userRef(userId));
  return snap.exists() ? snap.data() : null;
}

export function tasksCollection(userId) {
  return collection(db, 'users', userId, 'tasks');
}

export async function addTaskForUser(userId, task) {
  const payload = {
    text: task.text,
    completed: Boolean(task.completed),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    source: task.source || 'manual',
  };

  if (task.date) {
    payload.date = task.date;
  }

  return addDoc(tasksCollection(userId), payload);
}

export function listenToTasks(userId, callback) {
  const q = query(tasksCollection(userId), orderBy('createdAt', 'desc'));
  return onSnapshot(q, (snapshot) => {
    const tasks = snapshot.docs.map((item) => ({
      id: item.id,
      ...item.data(),
    }));
    callback(tasks);
  });
}

export async function updateTaskForUser(userId, taskId, patch) {
  await updateDoc(doc(db, 'users', userId, 'tasks', taskId), {
    ...patch,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteTaskForUser(userId, taskId) {
  await deleteDoc(doc(db, 'users', userId, 'tasks', taskId));
}

export async function resetUserTasks(userId) {
  const snapshot = await getDocs(query(tasksCollection(userId), orderBy('createdAt', 'desc')));

  const batch = writeBatch(db);
  snapshot.docs.forEach((item) => batch.delete(item.ref));
  await batch.commit();
}

export async function deleteUserAccountData(userId) {
  await resetUserTasks(userId);
  await deleteDoc(userRef(userId));
  localStorage.removeItem('mt_user_uid');
  localStorage.removeItem('mt_username');
}

function aiStateKey(userId) {
  return `mt_${userId}_ai_state`;
}

function defaultAiState() {
  return {
    summary: '',
    emotion: 'neutral',
    chatTurns: [],
    appEvents: [],
    lastUpdated: null,
  };
}

function normalizeAiState(state = {}) {
  const base = defaultAiState();
  return {
    ...base,
    ...state,
    chatTurns: Array.isArray(state.chatTurns) ? state.chatTurns.slice(-24) : [],
    appEvents: Array.isArray(state.appEvents) ? state.appEvents.slice(-40) : [],
  };
}

export async function loadAiState(userId) {
  const key = aiStateKey(userId);
  const local = (() => {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null');
    } catch (error) {
      return null;
    }
  })();

  let remote = null;
  try {
    const snap = await getDoc(userRef(userId));
    remote = snap.exists() ? snap.data()?.aiState || null : null;
  } catch (error) {
    console.warn('Firestore AI state load skipped:', error);
  }

  const merged = normalizeAiState({
    ...remote,
    ...local,
    chatTurns: [...(remote?.chatTurns || []), ...(local?.chatTurns || [])].slice(-24),
    appEvents: [...(remote?.appEvents || []), ...(local?.appEvents || [])].slice(-40),
  });

  localStorage.setItem(key, JSON.stringify(merged));
  return merged;
}

export async function saveAiState(userId, state) {
  const key = aiStateKey(userId);
  const next = normalizeAiState(state);
  localStorage.setItem(key, JSON.stringify(next));

  try {
    await setDoc(userRef(userId), { aiState: next, updatedAt: serverTimestamp() }, { merge: true });
  } catch (error) {
    console.warn('Firestore AI state write skipped:', error);
  }

  return next;
}

export { auth, db, googleProvider };