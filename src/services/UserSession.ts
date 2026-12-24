import AsyncStorage from "@react-native-async-storage/async-storage";

export interface UserData {
  empId: string;
  name: string;
  email: string;
  role: string;
  designation: string;
  /** Every active role from the server (user_roles). Missing = old server. */
  roles?: string[];
  /** Pages this person may open, decided by the server. Missing = old server: Access.ts uses its built-in defaults. */
  features?: string[];
  /** Feature -> "NONE" | "VIEW" | "EDIT" (Company Settings > Modules & Access). Missing = older server. */
  access?: Record<string, string>;
  /** Company module switches, e.g. { SHIFT: false }. Missing = older server (every module on). */
  modules?: Record<string, boolean>;
}

const strList = (v: unknown): string[] | null =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()) : null;

const levelMap = (v: unknown): Record<string, string> | null => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === "string") out[k.toUpperCase()] = val.toUpperCase();
  }
  return Object.keys(out).length ? out : null;
};

const boolMap = (v: unknown): Record<string, boolean> | null => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<string, boolean> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === "boolean") out[k.toUpperCase()] = val;
  }
  return Object.keys(out).length ? out : null;
};

// In-memory constant reference
class SessionManager {
  private _empId: string = "";
  private _name: string = "";
  private _email: string = "";
  private _role: string = "";
  private _designation: string ="";
  private _roles: string[] | null = null;
  private _features: string[] | null = null;
  private _access: Record<string, string> | null = null;
  private _modules: Record<string, boolean> | null = null;
  // Bumped whenever the session data changes (login, silent renewal, logout) so screens can re-render.
  private _version = 0;
  private _listeners = new Set<() => void>();

  /** Changes every time the session data changes. */
  get version(): number {
    return this._version;
  }

  /** Call fn whenever the session data changes. Returns the unsubscribe function. */
  subscribe(fn: () => void): () => void {
    this._listeners.add(fn);
    return () => { this._listeners.delete(fn); };
  }

  private changed() {
    this._version++;
    this._listeners.forEach((fn) => { try { fn(); } catch { /* one listener must not break the others */ } });
  }

  /** null when the server did not send roles (old backend). */
  get roles(): string[] | null {
    return this._roles;
  }

  /** null when the server did not send a page list (old backend). */
  get features(): string[] | null {
    return this._features;
  }

  /** null when the server did not send levels (older backend): Access.ts works them out from features. */
  get access(): Record<string, string> | null {
    return this._access;
  }

  /** null when the server did not send module switches (older backend): every module on. */
  get modules(): Record<string, boolean> | null {
    return this._modules;
  }

  // Direct getters — access them like regular constants: UserSession.empId
  get empId(): string {
    return this._empId;
  }

  get name(): string {
    return this._name;
  }

  get email(): string {
    return this._email;
  }

  get role(): string {
    return this._role;
  }

    get designation(): string {
    return this._designation;
  }

  private apply(data: UserData) {
    this._empId = data.empId;
    this._name = data.name;
    this._email = data.email;
    this._role = data.role;
    this._designation = data.designation;
    this._roles = strList(data.roles);
    this._features = strList(data.features);
    this._access = levelMap(data.access);
    this._modules = boolMap(data.modules);
    this.changed();
  }

  // Call once at login
  async setUser(data: UserData) {
    this.apply(data);
    await AsyncStorage.setItem("@session_user", JSON.stringify(data));
  }

  // After the employee edits their own profile: new name / e-mail here and in the saved session
  async updateDetails(changes: { name?: string; email?: string }) {
    if (changes.name !== undefined) this._name = changes.name;
    if (changes.email !== undefined) this._email = changes.email;
    this.changed();
    try {
      const stored = await AsyncStorage.getItem("@session_user");
      if (stored) await AsyncStorage.setItem("@session_user", JSON.stringify({ ...JSON.parse(stored), ...changes }));
    } catch {
      // the server has the new values; the next login brings them back anyway
    }
  }

  // Call once on app startup (e.g. in App.tsx / splash screen)
  async init(): Promise<boolean> {
    try {
      const stored = await AsyncStorage.getItem("@session_user");
      if (stored) {
        this.apply(JSON.parse(stored));
        return true;
      }
    } catch (e) {
      console.error("Session load error", e);
    }
    return false;
  }

  // Call on logout
  async clear() {
    this._empId = "";
    this._name = "";
    this._email = "";
    this._role = "";
     this._designation="";
    this._roles = null;
    this._features = null;
    this._access = null;
    this._modules = null;
    this.changed();
    await AsyncStorage.removeItem("@session_user");
  }
}

export const UserSession = new SessionManager();