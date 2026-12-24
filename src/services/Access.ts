// Which pages the logged-in person may open.
// Source of truth: the backend (table user_roles, company-based) sends "roles" + "features" in the login response,
// stored in UserSession. The ROLE_FEATURES map and EMP_ROLE_OVERRIDES below are only a FALLBACK for an old
// backend that does not send them yet - delete them once every server runs the new build.
// Keep ROLE_FEATURES equal to Accessservice.DEFAULTS in the backend.
import { useSyncExternalStore } from "react";
import { UserSession } from "../services/UserSession";

const subscribeSession = (fn: () => void) => UserSession.subscribe(fn);
const sessionVersion = () => UserSession.version;

/**
 * Re-renders the calling component whenever the roles / access levels / module switches change
 * (login, silent token renewal, logout). Call it at the top of any component that uses can / canView / canEdit.
 */
export function useAccessVersion(): number {
  return useSyncExternalStore(subscribeSession, sessionVersion, sessionVersion);
}

export type FeatureKey =
  | "HOME" | "ATTENDANCE" | "APPLY" | "PAYSLIP" | "MY_HUB"
  | "LEAVE_APPROVALS" | "OT_APPROVALS" | "CHECKOUT_APPROVALS" | "ATTENDANCE_AUDIT" | "SALARY_VIEW" | "LIVE_TRACKING"
  | "MONTHLY_ATTENDANCE";

const EMPLOYEE: FeatureKey[] = ["HOME", "ATTENDANCE", "APPLY", "PAYSLIP", "MY_HUB"];
const ADMIN_ONLY: FeatureKey[] = ["LEAVE_APPROVALS", "OT_APPROVALS", "CHECKOUT_APPROVALS", "ATTENDANCE_AUDIT", "SALARY_VIEW", "LIVE_TRACKING",
  "MONTHLY_ATTENDANCE"];
const SALES_HEAD:FeatureKey[] = ["HOME", "ATTENDANCE", "APPLY", "PAYSLIP", "MY_HUB","LIVE_TRACKING"];
// Account head: normal employee pages + salary page (view / edit / download all employees) + live tracking. No other admin pages.
const ACCOUNT_HEAD: FeatureKey[] = [...EMPLOYEE, "SALARY_VIEW", "LIVE_TRACKING"];

const ROLE_FEATURES: Record<string, FeatureKey[]> = {
  EMPLOYEE: EMPLOYEE,
  ADMIN: [...EMPLOYEE, ...ADMIN_ONLY],   // normal app + admin pages (today's admin)
  SUPER_ADMIN: ADMIN_ONLY,               // admin pages only, no user pages
  SALES_HEAD: SALES_HEAD,         // employee pages + live tracking
  ACCOUNT_HEAD: ACCOUNT_HEAD,     // employee pages + salary page + live tracking
};

/** "Super Admin", "superadmin" -> SUPER_ADMIN;  "Sales", "Sales Head" -> SALES_HEAD;  "User" -> EMPLOYEE */
export function normalizeRole(raw?: string | null, isAdminFlag?: boolean): string {
  const r = String(raw ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  const flat = r.replace(/_/g, "");
  if (flat === "SUPERADMIN") return "SUPER_ADMIN";
  if (flat === "SALES" || flat === "SALESHEAD") return "SALES_HEAD";
  if (flat === "ACCOUNTS" || flat === "ACCOUNTHEAD" || flat === "ACCOUNTSHEAD") return "ACCOUNT_HEAD";
  if (flat === "ADMIN" || flat === "ADMINISTRATOR") return "ADMIN";
  if (flat === "USER" || flat === "EMPLOYEE" || flat === "STAFF") return "EMPLOYEE";
  if (!r) return isAdminFlag ? "ADMIN" : "EMPLOYEE";
  return r;
}
// FALLBACK ONLY (old backend without "roles"/"features"). The real assignment is in user_roles.
const EMP_ROLE_OVERRIDES: Record<string, string> = {
  F9CEO: "SUPER_ADMIN",
  F9CAO: "SUPER_ADMIN",
  F9005: "SALES_HEAD",
  F9002: "ACCOUNT_HEAD",
};

const ALL_FEATURES = new Set<string>([...EMPLOYEE, ...ADMIN_ONLY]);

export function currentRole(isAdminFlag?: boolean) {
  const fromServer = UserSession.roles;
  if (fromServer && fromServer.length > 0) return normalizeRole(fromServer[0], isAdminFlag);
  const empId = String(UserSession.empId ?? "").toUpperCase();
  const raw = EMP_ROLE_OVERRIDES[empId] ?? UserSession.role;
  return normalizeRole(raw, isAdminFlag);
}

export function roleFeatures(isAdminFlag?: boolean): FeatureKey[] {
  // 1. the server's list (unknown keys from a newer server are ignored)
  const fromServer = UserSession.features;
  if (fromServer && fromServer.length > 0) {
    const known = fromServer.filter((f): f is FeatureKey => ALL_FEATURES.has(f));
    if (known.length > 0) return known;
  }
  // 2. old server: built-in map
  return ROLE_FEATURES[currentRole(isAdminFlag)] ?? EMPLOYEE;
}

/** can("LIVE_TRACKING") */
export function can(feature: FeatureKey, isAdminFlag?: boolean): boolean {
  return roleFeatures(isAdminFlag).includes(feature);
}

// ============================================================================================
// Company Settings > Modules & Access: NONE / VIEW (read only) / EDIT per feature.
// Keys = backend FeatureCatalog. The server sends "access" + "modules" at login (UserSession);
// an older server does not, then the levels are worked out from the old "features" list below.
// ============================================================================================

export type Level = "NONE" | "VIEW" | "EDIT";

export type AccessFeature =
  // employee self-service (every employee)
  | "PUNCH" | "LEAVE" | "REQUESTS" | "PAYSLIP"
  // admin features, given per role
  | "EMPLOYEES" | "ONBOARDING" | "HR_POLICY"
  | "DAILY_ATTENDANCE" | "MONTHLY_ATTENDANCE" | "HOLIDAYS" | "WEEKOFF_APPROVALS"
  | "LEAVE_APPROVALS" | "OT_APPROVALS" | "PUNCH_APPROVALS" | "CLAIM_APPROVALS"
  | "SHIFT_MANAGEMENT" | "LOCATION_TRACKING"
  | "SALARY" | "PAYROLL_RULES" | "LEAVE_POLICY"
  | "REPORTS" | "DATA_BACKUPS"
  | "COMPANY_SETTINGS";

export type ModuleKey =
  | "PUNCH" | "LEAVE" | "REQUESTS" | "PAYSLIP"
  | "PEOPLE" | "ATTENDANCE" | "APPROVALS" | "SHIFT" | "LIVE_TRACKING" | "PAYROLL" | "REPORTS" | "SETTINGS";

/** Which company module each feature belongs to (same as the backend). */
export const FEATURE_MODULE: Record<AccessFeature, ModuleKey> = {
  PUNCH: "PUNCH", LEAVE: "LEAVE", REQUESTS: "REQUESTS", PAYSLIP: "PAYSLIP",
  EMPLOYEES: "PEOPLE", ONBOARDING: "PEOPLE", HR_POLICY: "PEOPLE",
  DAILY_ATTENDANCE: "ATTENDANCE", MONTHLY_ATTENDANCE: "ATTENDANCE", HOLIDAYS: "ATTENDANCE", WEEKOFF_APPROVALS: "ATTENDANCE",
  LEAVE_APPROVALS: "APPROVALS", OT_APPROVALS: "APPROVALS", PUNCH_APPROVALS: "APPROVALS", CLAIM_APPROVALS: "APPROVALS",
  SHIFT_MANAGEMENT: "SHIFT", LOCATION_TRACKING: "LIVE_TRACKING",
  SALARY: "PAYROLL", PAYROLL_RULES: "PAYROLL", LEAVE_POLICY: "PAYROLL",
  REPORTS: "REPORTS", DATA_BACKUPS: "REPORTS",
  COMPANY_SETTINGS: "SETTINGS",
};

const ADMIN_FEATURES = (Object.keys(FEATURE_MODULE) as AccessFeature[])
  .filter((f) => !["PUNCH", "LEAVE", "REQUESTS", "PAYSLIP"].includes(f));

/** Roles that see every admin page on an older server (= backend app.security.api-auth.privileged-roles). */
const PRIVILEGED_ROLES = ["ADMIN", "SUPER_ADMIN", "MANAGER", "HR"];

const rank = (l?: string | null) => (l === "EDIT" ? 2 : l === "VIEW" ? 1 : 0);

/** Older server: old page keys -> levels (same conversion as backend FeatureCatalog.fromLegacy). */
function levelsFromOldFeatures(isAdminFlag?: boolean): Partial<Record<AccessFeature, Level>> {
  const out: Partial<Record<AccessFeature, Level>> = {};
  const put = (f: AccessFeature, l: Level) => { if (rank(l) > rank(out[f])) out[f] = l; };
  for (const k of roleFeatures(isAdminFlag)) {
    switch (k) {
      case "ATTENDANCE": put("PUNCH", "EDIT"); break;
      case "APPLY": put("LEAVE", "EDIT"); put("REQUESTS", "EDIT"); break;
      case "PAYSLIP": put("PAYSLIP", "VIEW"); break;
      case "LEAVE_APPROVALS": put("LEAVE_APPROVALS", "EDIT"); break;
      case "OT_APPROVALS": put("OT_APPROVALS", "EDIT"); break;
      case "MONTHLY_ATTENDANCE": put("MONTHLY_ATTENDANCE", "EDIT"); break;
      case "CHECKOUT_APPROVALS": put("PUNCH_APPROVALS", "EDIT"); break;
      case "ATTENDANCE_AUDIT": put("DAILY_ATTENDANCE", "EDIT"); break;
      case "SALARY_VIEW": put("SALARY", "EDIT"); break;
      case "LIVE_TRACKING": put("LOCATION_TRACKING", "EDIT"); break;
    }
  }
  const roles = (UserSession.roles?.length ? UserSession.roles : [currentRole(isAdminFlag)]).map((r) => normalizeRole(r, isAdminFlag));
  if (isAdminFlag || roles.some((r) => PRIVILEGED_ROLES.includes(r))) {
    for (const f of ADMIN_FEATURES) out[f] = "EDIT";
  }
  return out;
}

/** Is this company module switched on? (missing = on; Company settings is always on) */
export function moduleOn(module: ModuleKey): boolean {
  if (module === "SETTINGS") return true;
  const m = UserSession.modules;
  return !m || m[module] !== false;
}

/** The logged-in person's level on a feature: NONE / VIEW / EDIT. */
export function levelOf(feature: AccessFeature, isAdminFlag?: boolean): Level {
  if (!moduleOn(FEATURE_MODULE[feature])) return "NONE";
  const fromServer = UserSession.access;
  const l = fromServer ? fromServer[feature] : levelsFromOldFeatures(isAdminFlag)[feature];
  return l === "EDIT" || l === "VIEW" ? l : "NONE";
}

/** May open the page (read only or more): canView("SHIFT_MANAGEMENT") */
export function canView(feature: AccessFeature, isAdminFlag?: boolean): boolean {
  return rank(levelOf(feature, isAdminFlag)) >= 1;
}

/** May change things on the page (show Save / Add / Delete buttons): canEdit("SHIFT_MANAGEMENT") */
export function canEdit(feature: AccessFeature, isAdminFlag?: boolean): boolean {
  return levelOf(feature, isAdminFlag) === "EDIT";
}

/** canEdit as a hook: also re-renders when the access levels change while the page is open. */
export function useCanEdit(feature: AccessFeature): boolean {
  useAccessVersion();
  return canEdit(feature);
}

/** The first page this role should land on (route names are yours: adjust the map). */
export function homeRoute(isAdminFlag?: boolean): string {
  const f = roleFeatures(isAdminFlag)[0];
  const map: Record<string, string> = { HOME: "Home", LIVE_TRACKING: "LiveTracking", LEAVE_APPROVALS: "Approvals" };
  return map[f] ?? "Home";
}