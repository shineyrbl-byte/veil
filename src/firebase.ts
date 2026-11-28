// Firebase setup: App Check (required by AI Logic), anonymous Auth, Firestore for privacy
// receipts, and Remote Config for model and routing settings.
import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";
import { getAuth, signInAnonymously, onAuthStateChanged, type User } from "firebase/auth";
import { getFirestore, collection, addDoc, query, orderBy, limit, getDocs, serverTimestamp } from "firebase/firestore";
import { getRemoteConfig, fetchAndActivate, getValue } from "firebase/remote-config";

// A Firebase web config identifies the project; it isn't a secret.
export const app = initializeApp({
  apiKey: "AIzaSyDhwgkpH0pIfJf4ujKdC5OMzS3pQXXJGRQ",
  authDomain: "veil-hybrid-3b8d.firebaseapp.com",
  projectId: "veil-hybrid-3b8d",
  storageBucket: "veil-hybrid-3b8d.firebasestorage.app",
  messagingSenderId: "607519242179",
  appId: "1:607519242179:web:e980716d4658121cfeaf76",
});

// App Check: reCAPTCHA v3 in production. A debug token (allowed for this hackathon) can be set
// with VITE_APPCHECK_DEBUG_TOKEN for local development and automated testing.
const debugToken = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN as string | undefined;
if (debugToken) (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: string }).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
const siteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined;
export const appCheckOn = Boolean(siteKey || debugToken);
if (appCheckOn) {
  initializeAppCheck(app, { provider: new ReCaptchaV3Provider(siteKey || "debug"), isTokenAutoRefreshEnabled: true });
}

export const auth = getAuth(app);
export const db = getFirestore(app);

export function whenSignedIn(): Promise<User | null> {
  return new Promise((resolve) => {
    const stop = onAuthStateChanged(auth, (u) => {
      if (u) { stop(); resolve(u); }
    });
    signInAnonymously(auth).catch(() => { stop(); resolve(null); });
  });
}

// Remote Config: lets us change the cloud model or the on-device routing limit without a release.
export const settings = { cloudModel: "gemini-flash-lite-latest", localWordLimit: 180 };
export async function loadSettings() {
  try {
    const rc = getRemoteConfig(app);
    rc.settings.minimumFetchIntervalMillis = 60 * 60 * 1000;
    rc.defaultConfig = { cloud_model: settings.cloudModel, local_word_limit: settings.localWordLimit };
    await fetchAndActivate(rc);
    // Only take values set in the Remote Config console, not stale cached defaults
    const model = getValue(rc, "cloud_model"), limit = getValue(rc, "local_word_limit");
    if (model.getSource() === "remote" && model.asString()) settings.cloudModel = model.asString();
    if (limit.getSource() === "remote" && limit.asNumber()) settings.localWordLimit = limit.asNumber();
  } catch {
    /* offline or not configured: keep defaults */
  }
}

/**
 * A privacy receipt: exactly what left the device, and where each step ran.
 * It stores the veiled text only. The vault of real values is never written anywhere.
 */
export interface Receipt {
  task: string;
  route: "local" | "veiled-cloud";
  sentText: string | null;
  veiledCount: number;
  kinds: Record<string, number>;
  detectSource: string;
  answerSource: string;
  at?: unknown;
}

export async function saveReceipt(uid: string, r: Receipt) {
  try {
    await addDoc(collection(db, "users", uid, "receipts"), { ...r, at: serverTimestamp() });
  } catch {
    /* receipts are a convenience; the app works without them */
  }
}

export async function recentReceipts(uid: string): Promise<(Receipt & { id: string })[]> {
  try {
    const snap = await getDocs(query(collection(db, "users", uid, "receipts"), orderBy("at", "desc"), limit(10)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Receipt) }));
  } catch {
    return [];
  }
}
