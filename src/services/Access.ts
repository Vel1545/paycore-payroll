// Which pages the logged-in person may open.
// Source of truth: the backend (table user_roles, company-based) sends "roles" + "features" in the login response,
// stored in UserSession. The ROLE_FEATURES map and EMP_ROLE_OVERRIDES below are only a FALLBACK for an old
// backend that does not send them yet - delete them once every server runs the new build.
// Keep ROLE_FEATURES equal to Accessservice.DEFAULTS in the backend.
import { UserSession } from "../services/UserSession";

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

/** The first page this role should land on (route names are yours: adjust the map). */
export function homeRoute(isAdminFlag?: boolean): string {
  const f = roleFeatures(isAdminFlag)[0];
  const map: Record<string, string> = { HOME: "Home", LIVE_TRACKING: "LiveTracking", LEAVE_APPROVALS: "Approvals" };
  return map[f] ?? "Home";
}