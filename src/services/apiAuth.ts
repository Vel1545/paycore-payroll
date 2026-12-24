// Login token for every call to our server.
//
// installAuthFetch() (called once in App.tsx) wraps the global fetch, so EVERY existing
// fetch(`${BASE_HOST}/api/...`) automatically sends "Authorization: Bearer <token>" - no screen needs to change.
// When the server answers 401 (token expired), the token is renewed silently with the verified device
// (same call as the auto-login) and the request is sent once more. If the server refuses the renewal,
// listeners from onSessionExpired() are told, and App.tsx logs the user out.
//
// Links that open outside fetch (browser downloads, Linking.openURL, FileSystem.downloadAsync)
// use withAuthToken(url) or authHeaders().
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { BASE_HOST } from "../constants/config";
import { getClientInfo } from "./clientInfo";
import { appHeaders, notifyUpdateRequired } from "./appUpdate";

const TOKEN_KEY = "jwt_token";
const REMEMBERED_EMP_KEY = "paycore_remembered_emp_id";

let memToken: string | null = null;
let loaded = false;
let loading: Promise<string | null> | null = null;

// ------------------------------- token storage -------------------------------
// Phone: the token lives in the encrypted store (iOS Keychain / Android Keystore), not in plain AsyncStorage.
// Web: there is no secure store, so it stays in AsyncStorage (localStorage).
//
// expo-secure-store is a native module. It is loaded lazily because runtimeVersion is "appVersion":
// an OTA update can reach a build made before the module was added, where a normal import would crash
// at start. On such a build getSecureStore() returns null and the old AsyncStorage path is used.
type SecureStoreModule = typeof import("expo-secure-store");
let secureStore: SecureStoreModule | null | undefined;

function getSecureStore(): SecureStoreModule | null {
  if (secureStore !== undefined) return secureStore;
  secureStore = null;
  if (Platform.OS === "web") return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    secureStore = require("expo-secure-store") as SecureStoreModule;
  } catch {
    secureStore = null; // build without the native module
  }
  return secureStore;
}

// AFTER_FIRST_UNLOCK: shift location tracking calls the API in the background while the phone is locked,
// so the token must stay readable then (the default WHEN_UNLOCKED would not be on iOS).
function secureOptions(store: SecureStoreModule) {
  return { keychainAccessible: store.AFTER_FIRST_UNLOCK };
}

async function readStoredToken(): Promise<string | null> {
  const store = getSecureStore();
  if (!store) return AsyncStorage.getItem(TOKEN_KEY);

  try {
    const secure = await store.getItemAsync(TOKEN_KEY, secureOptions(store));
    if (secure) return secure;
  } catch {
    /* fall through to the old location */
  }

  // one-time move: a token saved in AsyncStorage by an older version goes to the secure store
  const legacy = await AsyncStorage.getItem(TOKEN_KEY);
  if (legacy) {
    try {
      await store.setItemAsync(TOKEN_KEY, legacy, secureOptions(store));
      await AsyncStorage.removeItem(TOKEN_KEY);
    } catch {
      /* move failed: keep the old copy so the user stays logged in; it is retried on the next start */
    }
  }
  return legacy;
}

async function writeStoredToken(token: string | null): Promise<void> {
  const store = getSecureStore();
  if (!store) {
    if (token) await AsyncStorage.setItem(TOKEN_KEY, token);
    else await AsyncStorage.removeItem(TOKEN_KEY);
    return;
  }
  if (!token) {
    // logout: remove both copies
    await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
    await store.deleteItemAsync(TOKEN_KEY, secureOptions(store));
    return;
  }
  try {
    await store.setItemAsync(TOKEN_KEY, token, secureOptions(store));
  } catch {
    // Secure store refused the write (keystore reset, size limit...). Keep a plain copy so the next (offline)
    // start still finds a token; readStoredToken moves it to the secure store on a later start.
    // The older secure token is removed first so it cannot win over the new one.
    await store.deleteItemAsync(TOKEN_KEY, secureOptions(store)).catch(() => {});
    await AsyncStorage.setItem(TOKEN_KEY, token);
    return;
  }
  // saved securely: only now drop any plain copy left on the phone
  await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
}

export async function loadAuthToken(): Promise<string | null> {
  if (loaded) return memToken;
  // many requests at start must share one storage read
  if (!loading) {
    loading = (async () => {
      try {
        const stored = await readStoredToken();
        // a login that finished while we were reading wins
        if (!loaded) memToken = stored;
      } catch {
        if (!loaded) memToken = null;
      }
      loaded = true;
      loading = null;
      return memToken;
    })();
  }
  return loading;
}

export async function setAuthToken(token: string | null): Promise<void> {
  memToken = token || null;
  loaded = true;
  try {
    await writeStoredToken(memToken);
  } catch {
    /* storage unavailable: the in-memory token still works for this session,
       and after a restart the silent renewal gets a new one */
  }
}

/** The token known right now (sync). loadAuthToken() runs at app start, so this is filled after login / restart. */
export function currentAuthToken(): string | null {
  return memToken;
}

const isOurApi = (url: string) => url.startsWith(`${BASE_HOST}/api/`);
const isAuthApi = (url: string) => url.startsWith(`${BASE_HOST}/api/auth/`);
const isPlatformApi = (url: string) => url.startsWith(`${BASE_HOST}/api/platform/`);

/** For URLs opened outside fetch (browser download, Linking.openURL, <Image>): adds ?access_token=... */
export function withAuthToken(url: string): string {
  if (!url || !memToken || !isOurApi(url) || isPlatformApi(url) || /[?&]access_token=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(memToken)}`;
}

/** Headers for FileSystem.downloadAsync and similar. */
export function authHeaders(extra?: Record<string, string>): Record<string, string> {
  return memToken ? { ...(extra || {}), Authorization: `Bearer ${memToken}` } : { ...(extra || {}) };
}

// ------------------------------- session expired -------------------------------
/** reason: ACCOUNT_INACTIVE / COMPANY_BLOCKED / TOKEN_INVALID ...; message: the server's text, when it sent one. */
type ExpiredListener = (reason: string, message?: string) => void;
const expiredListeners = new Set<ExpiredListener>();

/** App.tsx: log out when the server no longer accepts this login. Returns an unsubscribe function. */
export function onSessionExpired(listener: ExpiredListener): () => void {
  expiredListeners.add(listener);
  return () => {
    expiredListeners.delete(listener);
  };
}

let lastExpiredNotice = 0;
function notifyExpired(reason: string, message?: string) {
  // many requests can fail together: tell the app once
  if (Date.now() - lastExpiredNotice < 5000) return;
  lastExpiredNotice = Date.now();
  expiredListeners.forEach((l) => {
    try {
      l(reason, message);
    } catch {
      /* a listener must not break the request */
    }
  });
}

// ------------------------------- fresh user details -------------------------------
// The silent renewal's answer also carries the user's current roles / access / modules:
// App.tsx applies them, so a change made in Company Settings reaches people who are already logged in.
type UserListener = (empId: string, user: any) => void;
const userListeners = new Set<UserListener>();

/** App.tsx: called with the server's user after a silent renewal. Returns an unsubscribe function. */
export function onUserRefreshed(listener: UserListener): () => void {
  userListeners.add(listener);
  return () => {
    userListeners.delete(listener);
  };
}

// ------------------------------- silent renewal -------------------------------
type RefreshResult = { token: string | null; denied: boolean };
let refreshing: Promise<RefreshResult> | null = null;

async function rememberedEmpId(): Promise<string | null> {
  try {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      return window.localStorage.getItem(REMEMBERED_EMP_KEY);
    }
    return await AsyncStorage.getItem(REMEMBERED_EMP_KEY);
  } catch {
    return null;
  }
}

function refreshToken(rawFetch: typeof fetch): Promise<RefreshResult> {
  if (refreshing) return refreshing;
  refreshing = (async (): Promise<RefreshResult> => {
    try {
      const empId = await rememberedEmpId();
      if (!empId) return { token: null, denied: true }; // logged out
      const client = await getClientInfo(empId);
      const res = await rawFetch(`${BASE_HOST}/api/auth/direct-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empId, deviceId: client.deviceId, platform: client.platform }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data?.token) {
        // logged out (or another ID logged in) while the renewal was on the network: do not bring the token back
        if ((await rememberedEmpId()) !== empId) return { token: null, denied: false };
        await setAuthToken(String(data.token));
        if (data.user) {
          userListeners.forEach((l) => {
            try {
              l(empId, data.user);
            } catch {
              /* a listener must not break the request */
            }
          });
        }
        return { token: String(data.token), denied: false };
      }
      // the server answered and said no (device no longer verified, account inactive...): log out
      // a 5xx is a server problem, not a refusal: keep the user logged in
      return { token: null, denied: res.status < 500 };
    } catch {
      return { token: null, denied: false }; // offline: keep the user logged in
    } finally {
      // let a later expiry renew again
      setTimeout(() => {
        refreshing = null;
      }, 0);
    }
  })();
  return refreshing;
}

// ------------------------------- fetch wrapper -------------------------------
function withAuth(init: RequestInit | undefined, token: string | null): RequestInit | undefined {
  if (!token) return init;
  const headers = new Headers(init?.headers || undefined);
  if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
  return { ...(init || {}), headers };
}

async function errorBody(res: Response): Promise<{ code: string; message: string }> {
  try {
    const j: any = await res.clone().json();
    return { code: String(j?.code || ""), message: String(j?.message || "") };
  } catch {
    return { code: "", message: "" };
  }
}

function withAppHeaders(init: RequestInit | undefined): RequestInit | undefined {
  const extra = appHeaders();
  const keys = Object.keys(extra);
  if (keys.length === 0) return init;
  const headers = new Headers(init?.headers || undefined);
  keys.forEach((k) => {
    if (!headers.has(k)) headers.set(k, extra[k]);
  });
  return { ...(init || {}), headers };
}

function checkOutdated(res: Response): Response {
  if (res.status === 426) notifyUpdateRequired();
  return res;
}

let installed = false;

export function installAuthFetch(): void {
  if (installed || typeof globalThis.fetch !== "function") return;
  installed = true;
  const rawFetch: typeof fetch = globalThis.fetch.bind(globalThis);

  const authFetch = async (input: any, rawInit?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : "";
    // only plain string / URL calls to our own API get the token (never third-party URLs)
    if (!url || !isOurApi(url)) return rawFetch(input, rawInit);
    // PayCore console (/api/platform): its own login and token (src/platform/platformApi.ts). Never add the
    // company token, never renew or log out the company session because of a console 401.
    if (isPlatformApi(url)) return rawFetch(input, rawInit);

    // phone app: tell the server which build is calling (an outdated build gets 426)
    const init = withAppHeaders(rawInit);
    if (isAuthApi(url)) return checkOutdated(await rawFetch(input, init));

    const used = await loadAuthToken();
    const res = checkOutdated(await rawFetch(input, withAuth(init, used)));
    if (res.status !== 401) return res;

    const { code, message } = await errorBody(res);
    // refusals a token renewal cannot fix: log out at once, with the server's reason
    if (code === "ACCOUNT_INACTIVE" || code === "COMPANY_BLOCKED") {
      notifyExpired(code, message || undefined);
      return res;
    }

    // another request may already have renewed the token
    if (memToken && memToken !== used) return rawFetch(input, withAuth(init, memToken));

    const fresh = await refreshToken(rawFetch);
    if (fresh.token) return rawFetch(input, withAuth(init, fresh.token));
    if (fresh.denied) notifyExpired(code || "TOKEN_INVALID");
    return res;
  };

  globalThis.fetch = authFetch as typeof fetch;
}
