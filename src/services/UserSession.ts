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
}

const strList = (v: unknown): string[] | null =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()) : null;

// In-memory constant reference
class SessionManager {
  private _empId: string = "";
  private _name: string = "";
  private _email: string = "";
  private _role: string = "";
  private _designation: string ="";
  private _roles: string[] | null = null;
  private _features: string[] | null = null;

  /** null when the server did not send roles (old backend). */
  get roles(): string[] | null {
    return this._roles;
  }

  /** null when the server did not send a page list (old backend). */
  get features(): string[] | null {
    return this._features;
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

  // Call once at login
  async setUser(data: UserData) {
    this._empId = data.empId;
    this._name = data.name;
    this._email = data.email;
    this._role = data.role;
    this._designation =data.designation;
    this._roles = strList(data.roles);
    this._features = strList(data.features);
    await AsyncStorage.setItem("@session_user", JSON.stringify(data));
  }

  // Call once on app startup (e.g. in App.tsx / splash screen)
  async init(): Promise<boolean> {
    try {
      const stored = await AsyncStorage.getItem("@session_user");
      if (stored) {
        const data: UserData = JSON.parse(stored);
        this._empId = data.empId;
        this._name = data.name;
        this._email = data.email;
        this._role = data.role;
        this._designation = data.designation;
        this._roles = strList(data.roles);
        this._features = strList(data.features);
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
    await AsyncStorage.removeItem("@session_user");
  }
}

export const UserSession = new SessionManager();