import React, { useState, useMemo, useEffect, useCallback } from "react";
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, Platform, Alert,
  ActivityIndicator, Modal, RefreshControl,
} from "react-native";
import {
  ChevronLeft, Search, Download, SlidersHorizontal, ShieldCheck, CheckSquare,
  Square, X, Calendar, IndianRupee, Building, Pencil, Save,
} from "lucide-react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import ScreenContainer from "../components/ScreenContainer";
import DateField, { yearsAgo } from "../components/DateField";
import SelectField from "../components/SelectField";
import { INDIA_STATES, districtsOf, matchState } from "../constants/indiaLocations";
import { BASE_HOST } from "../constants/config";
import { authHeaders } from "../services/apiAuth";
import { UserSession } from "../services/UserSession";
import { useResponsive } from "../hooks/useResponsive";
import { Badge, Btn, WebPageHeader } from "../components/web/webUi";
// TODO: import your own session helper here and return the logged-in admin's emp id.
// import { UserSession } from "../utils/UserSession";

const getAdminEmpId = (): string => {
  // TODO: replace with your real source, e.g. UserSession.empId
  return UserSession.empId;
};

const API = `${BASE_HOST}/api/admin/reports/employees`;

interface Row {
  empId: string; name: string; email: string | null; mobile: string | null;
  dept: string | null; designation: string | null; joinDate: string | null;
  salary: number | null; basic: number | null; da: number | null; hra: number | null;
  pf: boolean; esi: boolean; status: "Active" | "Inactive";
}

type Detail = Record<string, any>;

const inr = (n: number | null | undefined) =>
  n === null || n === undefined ? "-" : "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });

async function api(url: string, init?: RequestInit, ms = 20000): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    let body: any = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!res.ok) throw new Error(body?.message || `Request failed (${res.status})`);
    return body;
  } catch (e: any) {
    if (e?.name === "AbortError") throw new Error("The server took too long. Try again.");
    throw e;
  } finally {
    clearTimeout(t);
  }
}

// Fields shown in the detail screen. editable ones are saved with PUT.
type FieldDef = { key: string; label: string; kind?: "text" | "date" | "money" | "num" | "flag" | "json" | "time"; edit?: boolean };
const SECTIONS: { title: string; fields: FieldDef[] }[] = [
  { title: "Job details", fields: [
    { key: "empId", label: "Employee ID" },
    { key: "name", label: "Full name", edit: true },
    { key: "department", label: "Department", edit: true },
    { key: "designation", label: "Designation", edit: true },
    { key: "doj", label: "Joining date (YYYY-MM-DD)", kind: "date", edit: true },
    { key: "role", label: "Login role" },
    { key: "isActive", label: "Active", kind: "flag", edit: true },
  ]},
  { title: "Contact", fields: [
    { key: "email", label: "Email", edit: true },
    { key: "mobile", label: "Mobile", edit: true },
    { key: "officialMobile", label: "Official mobile", edit: true },
  ]},
  { title: "Salary", fields: [
    { key: "joiningSalary", label: "Joining salary", kind: "money", edit: true },
    { key: "salary", label: "Monthly salary", kind: "money", edit: true },
    { key: "basicSalary", label: "Basic", kind: "money", edit: true },
    { key: "daAmount", label: "D.A.", kind: "money", edit: true },
    { key: "hraAmount", label: "HRA", kind: "money", edit: true },
    { key: "otherAllowances", label: 'Other allowances (JSON, e.g. {"Conveyance": 1000})', kind: "json", edit: true },
    { key: "dailyAllowance", label: "Daily allowance", kind: "money", edit: true },
    { key: "otherDeductions", label: "Other deductions (JSON)", kind: "json", edit: true },
  ]},
  { title: "PF / ESI", fields: [
    { key: "pfApplicable", label: "PF applicable", kind: "flag", edit: true },
    { key: "esiApplicable", label: "ESI applicable", kind: "flag", edit: true },
  ]},
  { title: "Personal", fields: [
    { key: "dob", label: "Date of birth (YYYY-MM-DD)", kind: "date", edit: true },
    { key: "gender", label: "Gender", edit: true },
    { key: "maritalStatus", label: "Marital status", edit: true },
    { key: "bloodGroup", label: "Blood group", edit: true },
    { key: "nationality", label: "Nationality", edit: true },
    { key: "religion", label: "Religion", edit: true },
    { key: "qualification", label: "Qualification", edit: true },
  ]},
  { title: "Leave balances", fields: [
    { key: "leaveBalances", label: 'Leave balances (JSON, e.g. {"cl": 12, "sl": 6, "ml": 0})', kind: "json", edit: true },
  ]},
  { title: "Identity (masked)", fields: [
    { key: "aadhaar", label: "Aadhaar" },
    { key: "pan", label: "PAN" },
  ]},
];
const READ_ONLY_JSON: { title: string; key: string; tab: "user" }[] = [
  { title: "Current address", key: "currentAddress", tab: "user" },
  { title: "Permanent address", key: "permanentAddress", tab: "user" },
  { title: "Bank details", key: "bank", tab: "user" },
];

const SAL_TIERS = [
  { label: "All Salaries", value: "All" },
  { label: "< ₹15,000", value: "low" },
  { label: "₹15k - ₹25k", value: "mid" },
  { label: "> ₹25,000", value: "high" },
];

const EXPORT_COLS = [
  { key: "id", label: "Employee ID", selected: true },
  { key: "name", label: "Employee Name", selected: true },
  { key: "dept", label: "Department", selected: true },
  { key: "designation", label: "Designation", selected: true },
  { key: "joinDate", label: "Joining Date", selected: true },
  { key: "salary", label: "Monthly Salary", selected: true },
  { key: "basic", label: "Basic", selected: false },
  { key: "da", label: "D.A.", selected: false },
  { key: "hra", label: "HRA", selected: false },
  { key: "pf", label: "PF Applicable", selected: false },
  { key: "esi", label: "ESI Applicable", selected: false },
  { key: "mobile", label: "Mobile", selected: false },
  { key: "email", label: "Email", selected: false },
  { key: "status", label: "Status", selected: false },
];

type AddField = { key: string; label: string; kind?: "flag" | "money" | "num" | "json" | "date"; hint?: string };
const ADD_FIELDS: AddField[] = [
  { key: "empId", label: "Employee ID *", hint: "e.g. F9101" },
  { key: "name", label: "Full name *" },
  { key: "role", label: "Login role", hint: "EMPLOYEE, MANAGER or ADMIN" },
  { key: "department", label: "Department" },
  { key: "designation", label: "Designation" },
  { key: "mobile", label: "Mobile" },
  { key: "email", label: "Email *" },
  { key: "doj", label: "Joining date", kind: "date" },
  { key: "salary", label: "Monthly salary *", kind: "money" },
  { key: "basicSalary", label: "Basic", kind: "money" },
  { key: "daAmount", label: "D.A.", kind: "money" },
  { key: "hraAmount", label: "HRA", kind: "money" },
  { key: "pfApplicable", label: "PF applicable", kind: "flag" },
  { key: "esiApplicable", label: "ESI applicable", kind: "flag" },
];
const ADD_DEFAULTS: Record<string, string> = { role: "EMPLOYEE", pfApplicable: "true", esiApplicable: "true" };

const valueOf = (d: Detail | null, key: string): any => (d ? d[key] : null);

// ---------------------------------------------------------------- address + bank (admin edit)
// Saved like the existing rows: users.bank_details =
// {"accountHolderName","bankName","account_number","branchName","ifscOrRoutingCode"}; address = {street, village, city, district, state, pincode}
// state before district: the district list depends on the chosen state
const ADDR_KEYS = ["street", "village", "city", "state", "district", "pincode"] as const;
type AddrKey = (typeof ADDR_KEYS)[number];
type Addr = Record<AddrKey, string>;
const ADDR_LABELS: Record<AddrKey, string> = {
  street: "Door no & street", village: "Village / area", city: "City *", district: "District *", state: "State", pincode: "Pincode",
};
type BankDraft = { accountHolderName: string; bankName: string; branchName: string; ifscOrRoutingCode: string; newAccountNumber: string; confirmAccountNumber: string };
type PersonalDraft = { cur: Addr; perm: Addr; same: boolean; bank: BankDraft; maskedAcc: string };

const s = (v: any) => (v === null || v === undefined ? "" : String(v).trim());
const asObj = (v: any): Record<string, any> => {
  if (v && typeof v === "object") return v;
  if (typeof v === "string" && v.trim().startsWith("{")) { try { return JSON.parse(v); } catch { return {}; } }
  return {};
};
const toAddr = (v: any): Addr => {
  const o = asObj(v);
  return { street: s(o.street), village: s(o.village), city: s(o.city), district: s(o.district), state: s(o.state), pincode: s(o.pincode || o.zipCode) };
};
const addrOut = (a: Addr): Record<string, string> | null => {
  const o: Record<string, string> = {};
  ADDR_KEYS.forEach((k) => { const v = a[k].trim(); if (v) o[k] = v; });
  return Object.keys(o).length ? o : null;
};
const toBank = (v: any): BankDraft => {
  const o = asObj(v);
  return {
    accountHolderName: s(o.accountHolderName), bankName: s(o.bankName),
    branchName: s(o.branchName || o.branch), ifscOrRoutingCode: s(o.ifscOrRoutingCode || o.ifscCode),
    newAccountNumber: "", confirmAccountNumber: "",
  };
};
const bankOut = (b: BankDraft) => ({
  accountHolderName: b.accountHolderName.trim(), bankName: b.bankName.trim(), branchName: b.branchName.trim(),
  ifscOrRoutingCode: b.ifscOrRoutingCode.replace(/\s/g, "").toUpperCase(), newAccountNumber: b.newAccountNumber.replace(/[\s-]/g, ""),
});
const EMPTY_ADDR: Addr = { street: "", village: "", city: "", district: "", state: "", pincode: "" };
const EMPTY_PERSONAL: PersonalDraft = {
  cur: EMPTY_ADDR, perm: EMPTY_ADDR, same: false, maskedAcc: "",
  bank: { accountHolderName: "", bankName: "", branchName: "", ifscOrRoutingCode: "", newAccountNumber: "", confirmAccountNumber: "" },
};
const personalFrom = (d: Detail | null): PersonalDraft => {
  if (!d) return EMPTY_PERSONAL;
  const cur = toAddr(d.currentAddress), perm = toAddr(d.permanentAddress);
  const c = addrOut(cur), p = addrOut(perm);
  const b = asObj(d.bank);
  return { cur, perm, same: !!c && JSON.stringify(c) === JSON.stringify(p), bank: toBank(d.bank), maskedAcc: s(b.account_number || b.accountNumber) };
};
/** What to send for address / bank. start = null when adding a new employee. */
function personalPayload(pd: PersonalDraft, start: PersonalDraft | null): { fields: Record<string, any>; error?: string } {
  const cur = addrOut(pd.cur);
  const perm = pd.same ? cur : addrOut(pd.perm);
  for (const [label, a] of [["Current address", cur], ["Permanent address", perm]] as const) {
    if (a && (!a.city || !a.district)) return { fields: {}, error: `${label}: city and district are required.` };
    if (a && a.pincode && !/^\d{6}$/.test(a.pincode)) return { fields: {}, error: `${label}: pincode must be 6 digits.` };
  }
  const b = bankOut(pd.bank);
  const confirm = pd.bank.confirmAccountNumber.replace(/[\s-]/g, "");
  if (b.newAccountNumber && !/^\d{9,18}$/.test(b.newAccountNumber)) return { fields: {}, error: "Account number must be 9 to 18 digits." };
  if (b.newAccountNumber && b.newAccountNumber !== confirm) return { fields: {}, error: "The two account numbers do not match." };
  if (b.ifscOrRoutingCode && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(b.ifscOrRoutingCode))
    return { fields: {}, error: "IFSC code is not valid (11 characters, example: UCBA0002935)." };

  const out: Record<string, any> = {};
  const same = (x: any, y: any) => JSON.stringify(x) === JSON.stringify(y);
  const bankFilled = Object.values(b).some(Boolean);
  if (!start) {
    if (cur) out.currentAddress = cur;
    if (perm) out.permanentAddress = perm;
    if (bankFilled) out.bankDetails = b;
  } else {
    const sCur = addrOut(start.cur), sPerm = start.same ? sCur : addrOut(start.perm);
    if (!same(cur, sCur)) out.currentAddress = cur ?? "";
    if (!same(perm, sPerm)) out.permanentAddress = perm ?? "";
    if (b.newAccountNumber || !same({ ...b, newAccountNumber: "" }, { ...bankOut(start.bank), newAccountNumber: "" })) out.bankDetails = b;
  }
  return { fields: out };
}

function PersonalEditor({ pd, setPd }: { pd: PersonalDraft; setPd: React.Dispatch<React.SetStateAction<PersonalDraft>> }) {
  const input = (value: string, onChange: (v: string) => void, opts?: { placeholder?: string; numeric?: boolean; caps?: boolean; secure?: boolean }) => (
    <TextInput value={value} onChangeText={onChange} placeholder={opts?.placeholder} placeholderTextColor="#A6A2CE"
      keyboardType={opts?.numeric ? "number-pad" : "default"} autoCapitalize={opts?.caps ? "characters" : "words"}
      secureTextEntry={opts?.secure}
      className="bg-brand-canvas border border-brand-border rounded-lg px-3 py-2 text-xs font-bold text-brand-dark" />
  );
  const addrBlock = (which: "cur" | "perm") => (
    <View className="bg-white border border-brand-border rounded-2xl px-4 py-1">
      {ADDR_KEYS.map((k) => {
        const set = (v: string) => setPd((p) => ({ ...p, [which]: { ...p[which], [k]: k === "pincode" ? v.replace(/\D/g, "").slice(0, 6) : v } }));
        const districts = districtsOf(pd[which].state);
        let control: React.ReactNode;
        if (k === "state") {
          control = (
            <SelectField
              value={pd[which].state}
              title="State"
              placeholder="Select state"
              options={INDIA_STATES}
              allowCustom
              boxClassName="bg-brand-canvas border border-brand-border rounded-lg px-3 py-2"
              onChange={(v) =>
                setPd((p) => {
                  const list = districtsOf(v);
                  const keep = !list.length || list.some((d) => d.toLowerCase() === p[which].district.trim().toLowerCase());
                  return { ...p, [which]: { ...p[which], state: v, district: keep ? p[which].district : "" } };
                })
              }
            />
          );
        } else if (k === "district" && districts.length) {
          control = (
            <SelectField
              value={pd[which].district}
              title={`District (${matchState(pd[which].state)})`}
              placeholder="Select district"
              options={districts}
              allowCustom
              boxClassName="bg-brand-canvas border border-brand-border rounded-lg px-3 py-2"
              onChange={set}
            />
          );
        } else {
          control = input(pd[which][k], set, { numeric: k === "pincode" });
        }
        return (
          <View key={k} className="py-2 border-b border-brand-cardTint">
            <Text className="text-[10px] font-bold text-brand-muted mb-1">{ADDR_LABELS[k]}</Text>
            {control}
          </View>
        );
      })}
    </View>
  );
  const bankRow = (key: keyof BankDraft, label: string, opts?: { numeric?: boolean; caps?: boolean; secure?: boolean; placeholder?: string }) => (
    <View key={key} className="py-2 border-b border-brand-cardTint">
      <Text className="text-[10px] font-bold text-brand-muted mb-1">{label}</Text>
      {input(pd.bank[key], (v) => setPd((p) => ({ ...p, bank: { ...p.bank, [key]: opts?.numeric ? v.replace(/\D/g, "").slice(0, 18) : v } })), opts)}
    </View>
  );
  return (
    <View>
      <Text className="text-[11px] font-black text-brand-primary uppercase tracking-wider mb-1">Current address</Text>
      <View className="mb-4">{addrBlock("cur")}</View>

      <View className="flex-row items-center justify-between mb-1">
        <Text className="text-[11px] font-black text-brand-primary uppercase tracking-wider">Permanent address</Text>
        <TouchableOpacity onPress={() => setPd((p) => ({ ...p, same: !p.same }))} className="flex-row items-center">
          {pd.same ? <CheckSquare size={16} color="#5B4FD1" /> : <Square size={16} color="#CBD5E1" />}
          <Text className="text-[10.5px] font-bold text-brand-muted ml-1.5">Same as current address</Text>
        </TouchableOpacity>
      </View>
      <View className="mb-4">{pd.same ? (
        <View className="bg-white border border-brand-border rounded-2xl px-4 py-3">
          <Text className="text-[11px] font-semibold text-brand-muted">Same as the current address.</Text>
        </View>
      ) : addrBlock("perm")}</View>

      <Text className="text-[11px] font-black text-brand-primary uppercase tracking-wider mb-1">Bank details</Text>
      <View className="bg-white border border-brand-border rounded-2xl px-4 py-1 mb-4">
        {bankRow("accountHolderName", "Account holder name *")}
        {bankRow("bankName", "Bank name *")}
        {bankRow("branchName", "Branch")}
        {bankRow("ifscOrRoutingCode", "IFSC code *", { caps: true, placeholder: "e.g. UCBA0002935" })}
        <View className="py-2 border-b border-brand-cardTint">
          <Text className="text-[10px] font-bold text-brand-muted">Account number</Text>
          <Text className="text-xs font-black text-brand-dark mt-0.5">
            {pd.maskedAcc ? `Saved: ${pd.maskedAcc}` : "Not saved yet"}
          </Text>
        </View>
        {bankRow("newAccountNumber", pd.maskedAcc ? "New account number (leave empty to keep)" : "Account number *", { numeric: true })}
        {!!pd.bank.newAccountNumber && bankRow("confirmAccountNumber", "Confirm account number *", { numeric: true })}
      </View>
      <Text className="text-[10px] font-semibold text-brand-low mb-4">Only an admin can change the address and bank details.</Text>
    </View>
  );
}

const toText = (v: any, kind?: string): string => {
  if (v === null || v === undefined) return "";
  if (kind === "flag") return v ? "Yes" : "No";
  if (kind === "json") return typeof v === "string" ? v : JSON.stringify(v);
  return String(v);
};

export default function UserDirectoryScreen({ navigation, route }: any) {
  const { isWebDesktop } = useResponsive();
  const adminEmpId = getAdminEmpId();

  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDept, setSelectedDept] = useState("All");
  const [selectedSalRange, setSelectedSalRange] = useState("All");
  const [selectedYear, setSelectedYear] = useState("All");
  const [sortBy, setSortBy] = useState<"name" | "salary" | "joinDate">("name");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");

  const [isExporting, setIsExporting] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportColumns, setExportColumns] = useState(EXPORT_COLS);

  // detail popup
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // add-employee form
  const [showAdd, setShowAdd] = useState(false);
  const [addDraft, setAddDraft] = useState<Record<string, string>>(ADD_DEFAULTS);
  // address + bank: edit draft (with its starting values) and the add-employee draft
  const [pd, setPd] = useState<PersonalDraft>(EMPTY_PERSONAL);
  const [pdStart, setPdStart] = useState<PersonalDraft>(EMPTY_PERSONAL);
  const [addPd, setAddPd] = useState<PersonalDraft>(EMPTY_PERSONAL);
  const [adding, setAdding] = useState(false);


  const loadList = useCallback(async (pull = false) => {
    pull ? setRefreshing(true) : setLoading(true);
    setLoadError(null);
    try {
      const data = await api(`${API}?adminEmpId=${encodeURIComponent(adminEmpId)}`);
      setRows(Array.isArray(data) ? data : []);
    } catch (e: any) {
      setLoadError(e.message || "Could not load the employees");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [adminEmpId]);

  useEffect(() => { loadList(); }, [loadList]);

  const departments = useMemo(
    () => ["All", ...Array.from(new Set(rows.map(r => r.dept).filter(Boolean) as string[])).sort()], [rows]);
  const joinYears = useMemo(
    () => ["All", ...Array.from(new Set(rows.map(r => (r.joinDate || "").slice(0, 4)).filter(Boolean))).sort().reverse()], [rows]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter(r => {
      const s = r.salary ?? 0;
      const okSearch = !q || (r.name || "").toLowerCase().includes(q) || r.empId.toLowerCase().includes(q)
        || (r.designation || "").toLowerCase().includes(q);
      const okDept = selectedDept === "All" || r.dept === selectedDept;
      const okYear = selectedYear === "All" || (r.joinDate || "").startsWith(selectedYear);
      const okSal = selectedSalRange === "All"
        || (selectedSalRange === "low" && s < 15000)
        || (selectedSalRange === "mid" && s >= 15000 && s <= 25000)
        || (selectedSalRange === "high" && s > 25000);
      return okSearch && okDept && okYear && okSal;
    }).sort((a, b) => {
      let c = 0;
      if (sortBy === "name") c = (a.name || "").localeCompare(b.name || "");
      else if (sortBy === "salary") c = (a.salary ?? 0) - (b.salary ?? 0);
      else c = (a.joinDate || "").localeCompare(b.joinDate || "");
      return sortOrder === "asc" ? c : -c;
    });
  }, [rows, searchQuery, selectedDept, selectedYear, selectedSalRange, sortBy, sortOrder]);

  const handleSortToggle = (f: "name" | "salary" | "joinDate") => {
    if (sortBy === f) setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    else { setSortBy(f); setSortOrder("asc"); }
  };

  // ---------------------------------------------------------------- login password (set? reset)
  const [pwInfo, setPwInfo] = useState<{ passwordSet: boolean; passwordSetAt?: string | null; lockedUntil?: string | null } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);
  const PW_API = `${BASE_HOST}/api/admin/users`;

  const loadPwInfo = async (empId: string) => {
    setPwInfo(null);
    try {
      setPwInfo(await api(`${PW_API}/${encodeURIComponent(empId)}/password`));
    } catch {
      setPwInfo(null); // older server: the password line is simply not shown
    }
  };

  const doResetPassword = async (empId: string) => {
    setPwBusy(true);
    try {
      const r = await api(`${PW_API}/${encodeURIComponent(empId)}/reset-password?adminEmpId=${encodeURIComponent(adminEmpId)}`,
        { method: "POST" });
      const m = r?.message || "Password reset.";
      if (Platform.OS === "web") window.alert(m); else Alert.alert("Password reset", m);
      await loadPwInfo(empId);
    } catch (e: any) {
      const m = e.message || "Please try again.";
      if (Platform.OS === "web") window.alert(m); else Alert.alert("Could not reset", m);
    } finally {
      setPwBusy(false);
    }
  };

  const resetPassword = (empId: string) => {
    const msg = `Reset the login password of ${empId}? At the next login they verify with the OTP (e-mail / screen) and choose a new password. A phone that is already verified keeps working.`;
    if (Platform.OS === "web") {
      if (window.confirm(msg)) doResetPassword(empId);
    } else {
      Alert.alert("Reset password", msg, [
        { text: "Cancel", style: "cancel" },
        { text: "Reset", style: "destructive", onPress: () => doResetPassword(empId) },
      ]);
    }
  };

  // ---------------------------------------------------------------- detail popup
  const openDetail = async (empId: string) => {
    setOpenId(empId);
    setDetail(null);
    setDetailError(null);
    setEditing(false);
    setDetailLoading(true);
    loadPwInfo(empId);
    try {
      setDetail(await api(`${API}/${encodeURIComponent(empId)}?adminEmpId=${encodeURIComponent(adminEmpId)}`));
    } catch (e: any) {
      setDetailError(e.message || "Could not load this employee");
    } finally {
      setDetailLoading(false);
    }
  };

  // Opened from Admin -> Add / Edit user ("Salary, bank & full details"): closing returns there
  const fromAdmin = React.useRef(false);
  const pendingEdit = React.useRef<string | null>(null);

  const finishClose = () => {
    setEditing(false);
    setOpenId(null);
    if (fromAdmin.current) {
      fromAdmin.current = false;
      if (navigation?.canGoBack?.()) navigation.goBack();
    }
  };

  const closeDetail = () => {
    if (saving) return;
    if (editing && Object.keys(changedFields()).length > 0) {
      if (Platform.OS === "web") {
        if (window.confirm("Discard changes? You have unsaved changes.")) finishClose();
        return;
      }
      Alert.alert("Discard changes?", "You have unsaved changes.", [
        { text: "Keep editing", style: "cancel" },
        { text: "Discard", style: "destructive", onPress: finishClose },
      ]);
      return;
    }
    finishClose();
  };

  // { openEmpId, edit } from the Admin page: open that employee, straight in edit mode
  const wantEmpId: string | undefined = route?.params?.openEmpId;
  const wantEdit: boolean = !!route?.params?.edit;
  useEffect(() => {
    if (!wantEmpId) return;
    fromAdmin.current = true;
    pendingEdit.current = wantEdit ? wantEmpId : null;
    openDetail(wantEmpId);
    navigation?.setParams?.({ openEmpId: undefined, edit: undefined }); // handled once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantEmpId]);

  const startEdit = () => {
    if (!detail) return;
    const d: Record<string, string> = {};
    SECTIONS.forEach(s => s.fields.forEach(f => {
      if (!f.edit) return;
      d[f.key] = f.kind === "flag" ? String(!!valueOf(detail, f.key)) : toText(valueOf(detail, f.key), f.kind);
    }));
    setDraft(d);
    const p = personalFrom(detail);
    setPd(p);
    setPdStart(p);
    setEditing(true);
  };

  // the employee asked for by the Admin page has loaded: switch to edit mode
  useEffect(() => {
    if (detail && pendingEdit.current && String(detail.empId || openId) === pendingEdit.current) {
      pendingEdit.current = null;
      startEdit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  // only the fields the admin really changed
  const changedFields = (): Record<string, any> => {
    const out: Record<string, any> = {};
    if (!detail) return out;
    SECTIONS.forEach(s => s.fields.forEach(f => {
      if (!f.edit) return;
      const before = f.kind === "flag" ? String(!!valueOf(detail, f.key)) : toText(valueOf(detail, f.key), f.kind);
      const now = (draft[f.key] ?? "").trim();
      if (before !== now) out[f.key] = f.kind === "flag" ? (now === "true") : now;
    }));
    return out;
  };

  const save = async () => {
    if (!openId) return;
    const personal = personalPayload(pd, pdStart);
    if (personal.error) { Alert.alert("Check the details", personal.error); return; }
    const fields = { ...changedFields(), ...personal.fields };
    if (Object.keys(fields).length === 0) { setEditing(false); return; }
    setSaving(true);
    try {
      const updated = await api(`${API}/${encodeURIComponent(openId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adminEmpId, fields }),
      });
      setDetail(updated);
      setEditing(false);
      loadList(true); // refresh the table behind the popup
      Alert.alert("Saved", "Employee details updated.");
    } catch (e: any) {
      Alert.alert("Could not save", e.message || "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  // ---------------------------------------------------------------- add employee
  const submitAdd = async () => {
    const empId = (addDraft.empId || "").trim();
    if (!empId || !(addDraft.name || "").trim() || !(addDraft.email || "").trim() || !(addDraft.salary || "").trim()) {
      Alert.alert("Missing details", "Employee ID, full name, email and monthly salary are required.");
      return;
    }
    const fields: Record<string, any> = {};
    ADD_FIELDS.forEach(f => {
      if (f.key === "empId" || f.key === "role") return;
      const v = (addDraft[f.key] ?? "").trim();
      if (f.kind === "flag") fields[f.key] = v === "true";
      else if (v !== "") fields[f.key] = v;
    });
    const personal = personalPayload(addPd, null);
    if (personal.error) { Alert.alert("Check the details", personal.error); return; }
    if (personal.fields.bankDetails && !personal.fields.bankDetails.newAccountNumber) {
      Alert.alert("Check the details", "Enter the bank account number (or leave all bank fields empty).");
      return;
    }
    Object.assign(fields, personal.fields);
    setAdding(true);
    try {
      const created = await api(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          adminEmpId, empId, role: (addDraft.role || "").trim(), fields, createConfig: false,
        }),
      });
      setShowAdd(false);
      setAddDraft(ADD_DEFAULTS);
      setAddPd(EMPTY_PERSONAL);
      await loadList(true);
      Alert.alert("Employee added", `${created?.name || empId} was added. Set their login password separately.`);
      openDetail(created?.empId || empId);
    } catch (e: any) {
      Alert.alert("Could not add", e.message || "Please try again.");
    } finally {
      setAdding(false);
    }
  };

  // ---------------------------------------------------------------- export
  const toggleColumn = (key: string) =>
    setExportColumns(p => p.map(c => (c.key === key ? { ...c, selected: !c.selected } : c)));

  const handleExport = async () => {
    const keys = exportColumns.filter(c => c.selected).map(c => c.key);
    if (keys.length === 0) { Alert.alert("Selection Required", "Please select at least one column."); return; }
    setShowExportModal(false);
    try {
      setIsExporting(true);
      const qs = `?adminEmpId=${encodeURIComponent(adminEmpId)}&columns=${encodeURIComponent(keys.join(","))}`
        + `&dept=${encodeURIComponent(selectedDept)}&year=${encodeURIComponent(selectedYear)}&salary=${encodeURIComponent(selectedSalRange)}`;
      const url = `${API}/excel${qs}`;
      if (Platform.OS === "web") {
        const res = await fetch(url);
        if (!res.ok) throw new Error("Failed");
        const blob = await res.blob();
        const href = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = href;
        a.setAttribute("download", `Employee_Directory_${Date.now()}.xlsx`);
        document.body.appendChild(a); a.click(); a.remove();
        window.URL.revokeObjectURL(href);
      } else {
        const fileUri = `${FileSystem.documentDirectory}Employee_Directory.xlsx`;
        const r = await FileSystem.downloadAsync(url, fileUri, { headers: authHeaders() });
        if (r.status === 200) {
          if (await Sharing.isAvailableAsync()) {
            await Sharing.shareAsync(r.uri, {
              mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              dialogTitle: "Employee Directory",
              UTI: "com.microsoft.excel.xlsx",
            });
          } else Alert.alert("Saved", `Report downloaded to: ${r.uri}`);
        } else Alert.alert("Error", "Could not generate the report.");
      }
    } catch {
      Alert.alert("Export Failed", "Unable to download the Excel report.");
    } finally {
      setIsExporting(false);
    }
  };

  // ---------------------------------------------------------------- pieces
  const Chip = ({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) => (
    <TouchableOpacity onPress={onPress}
      className={`px-3.5 py-2 rounded-xl border ${on ? "bg-brand-primary border-brand-primary" : "bg-brand-canvas border-brand-border"}`}>
      <Text className={`text-xs font-bold ${on ? "text-white" : "text-brand-dark"}`}>{label}</Text>
    </TouchableOpacity>
  );

  const renderField = (f: FieldDef) => {
    const raw = valueOf(detail, f.key);
    if (editing && f.edit) {
      if (f.kind === "flag") {
        const on = draft[f.key] === "true";
        return (
          <TouchableOpacity key={f.key} onPress={() => setDraft(d => ({ ...d, [f.key]: on ? "false" : "true" }))}
            className="flex-row items-center justify-between py-2.5 border-b border-brand-cardTint">
            <Text className="text-xs font-bold text-brand-muted">{f.label}</Text>
            {on ? <CheckSquare size={18} color="#5B4FD1" /> : <Square size={18} color="#CBD5E1" />}
          </TouchableOpacity>
        );
      }
      if (f.kind === "date") {
        const dob = f.key === "dob";
        return (
          <View key={f.key} className="py-2 border-b border-brand-cardTint">
            <Text className="text-[10px] font-bold text-brand-muted mb-1">{f.label.replace(" (YYYY-MM-DD)", "")}</Text>
            <DateField
              value={draft[f.key] ?? ""}
              onChange={(v: string) => setDraft(d => ({ ...d, [f.key]: v }))}
              title={f.label.replace(" (YYYY-MM-DD)", "")}
              clearable
              maximumDate={dob ? new Date() : undefined}
              openAt={dob ? yearsAgo(25) : undefined}
              boxClassName="bg-brand-canvas border border-brand-border rounded-lg px-3 py-2"
            />
          </View>
        );
      }
      return (
        <View key={f.key} className="py-2 border-b border-brand-cardTint">
          <Text className="text-[10px] font-bold text-brand-muted mb-1">{f.label}</Text>
          <TextInput
            value={draft[f.key] ?? ""}
            onChangeText={(v: string) => setDraft(d => ({ ...d, [f.key]: v }))}
            keyboardType={f.kind === "money" || f.kind === "num" ? "decimal-pad" : "default"}
            multiline={f.kind === "json"}
            autoCapitalize="none"
            className="bg-brand-canvas border border-brand-border rounded-lg px-3 py-2 text-xs font-bold text-brand-dark"
          />
        </View>
      );
    }
    let shown = "-";
    if (f.kind === "flag") shown = raw ? "Yes" : "No";
    else if (f.kind === "money") shown = inr(raw);
    else if (f.kind === "num") shown = raw === null || raw === undefined ? "-" : String(raw);
    else if (f.kind === "json") shown = raw ? JSON.stringify(raw) : "-";
    else if (raw !== null && raw !== undefined && raw !== "") shown = String(raw);
    return (
      <View key={f.key} className="flex-row justify-between py-2.5 border-b border-brand-cardTint">
        <Text className="text-xs font-bold text-brand-muted w-5/12">{f.label.replace(/ \(.*\)$/, "")}</Text>
        <Text className="text-xs font-black text-brand-dark w-7/12 text-right">{shown}</Text>
      </View>
    );
  };

  const renderJsonBlock = (title: string, value: any) => {
    if (value === null || value === undefined || (typeof value === "object" && Object.keys(value).length === 0)) return null;
    const entries = typeof value === "object" ? Object.entries(value) : [["value", value]];
    return (
      <View key={title} className="mb-4">
        <Text className="text-[11px] font-black text-brand-primary uppercase tracking-wider mb-1">{title}</Text>
        <View className="bg-white border border-brand-border rounded-2xl px-4">
          {entries.map(([k, v]) => (
            <View key={k} className="flex-row justify-between py-2.5 border-b border-brand-cardTint">
              <Text className="text-xs font-bold text-brand-muted w-5/12">{k}</Text>
              <Text className="text-xs font-black text-brand-dark w-7/12 text-right">
                {v !== null && typeof v === "object" ? JSON.stringify(v) : String(v ?? "-")}
              </Text>
            </View>
          ))}
        </View>
      </View>
    );
  };

  // ---------------------------------------------------------------- screen
  return (
    <ScreenContainer webHeader={<WebPageHeader title="Employee Directory" subtitle={`${filtered.length} of ${rows.length} employees`} onBack={() => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("Home"))}><Badge label="Admin only" tone="primary" /><Btn label="Add" variant="secondary" onPress={() => { setAddDraft(ADD_DEFAULTS); setShowAdd(true); }} /><Btn label="Export" onPress={() => setShowExportModal(true)} disabled={rows.length === 0} busy={isExporting} icon={<Download size={15} color="#FFFFFF" />} /></WebPageHeader>}>
      {/* header */}
      {!isWebDesktop && (
      <View className="bg-brand-primary rounded-3xl pt-4 pb-6 px-5 mb-4 relative overflow-hidden">
        <View className="flex-row items-center justify-between mb-3">
          <TouchableOpacity
            onPress={() => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("Home"))}
            className="w-9 h-9 rounded-xl bg-white/20 items-center justify-center active:opacity-80">
            <ChevronLeft size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <View className="bg-white/20 px-3 py-1 rounded-full border border-white/25 flex-row items-center">
            <ShieldCheck size={12} color="#FFFFFF" />
            <Text className="text-[10px] font-black text-white ml-1 uppercase tracking-wider">Admin Only</Text>
          </View>
        </View>
        <View className="flex-row items-center justify-between">
          <View>
            <Text className="text-xl font-black text-white tracking-tight">Employee Directory</Text>
            <Text className="text-xs font-semibold text-white/80 mt-0.5">
              {filtered.length} of {rows.length} employees
            </Text>
          </View>
          <View className="flex-row gap-2">
          <TouchableOpacity onPress={() => { setAddDraft(ADD_DEFAULTS); setShowAdd(true); }}
            className="bg-white/20 border border-white/30 px-4 py-2.5 rounded-xl flex-row items-center active:opacity-90">
            <Text className="text-white text-xs font-black uppercase">+ Add</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setShowExportModal(true)} disabled={isExporting || rows.length === 0}
            className="bg-white px-4 py-2.5 rounded-xl flex-row items-center active:opacity-90">
            {isExporting ? <ActivityIndicator size="small" color="#5B4FD1" /> : (
              <>
                <Download size={14} color="#5B4FD1" />
                <Text className="text-brand-primary text-xs font-black ml-1.5 uppercase">Export</Text>
              </>
            )}
          </TouchableOpacity>
          </View>
        </View>
      </View>
      )}

      {/* search */}
      <View className="bg-white border border-brand-border rounded-2xl px-4 py-3 flex-row items-center mb-4">
        <Search size={18} color="#7A76A6" />
        <TextInput value={searchQuery} onChangeText={setSearchQuery}
          placeholder="Search by ID, name or designation..." placeholderTextColor="#A6A2CE"
          className="flex-1 ml-2.5 text-xs font-bold text-brand-dark" />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery("")}><X size={16} color="#7A76A6" /></TouchableOpacity>
        )}
      </View>

      {/* filters */}
      <View className="bg-white border border-brand-border rounded-3xl p-4 mb-4 gap-4">
        <View className="flex-row items-center justify-between pb-2 border-b border-slate-100">
          <View className="flex-row items-center gap-2">
            <SlidersHorizontal size={15} color="#5B4FD1" />
            <Text className="text-xs font-black text-brand-dark uppercase tracking-wider">Filters</Text>
          </View>
          {(selectedDept !== "All" || selectedSalRange !== "All" || selectedYear !== "All") && (
            <TouchableOpacity onPress={() => { setSelectedDept("All"); setSelectedSalRange("All"); setSelectedYear("All"); }}>
              <Text className="text-[11px] font-black text-[#E4453C]">Reset</Text>
            </TouchableOpacity>
          )}
        </View>
        <View className="gap-1.5">
          <View className="flex-row items-center gap-1.5">
            <Building size={12} color="#7A76A6" />
            <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider">Department</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {departments.map(d => <Chip key={d} on={selectedDept === d} label={d} onPress={() => setSelectedDept(d)} />)}
          </ScrollView>
        </View>
        <View className="gap-1.5">
          <View className="flex-row items-center gap-1.5">
            <Calendar size={12} color="#7A76A6" />
            <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider">Joining year</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {joinYears.map(y => <Chip key={y} on={selectedYear === y} label={y} onPress={() => setSelectedYear(y)} />)}
          </ScrollView>
        </View>
        <View className="gap-1.5">
          <View className="flex-row items-center gap-1.5">
            <IndianRupee size={12} color="#7A76A6" />
            <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider">Monthly salary</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {SAL_TIERS.map(s => <Chip key={s.value} on={selectedSalRange === s.value} label={s.label} onPress={() => setSelectedSalRange(s.value)} />)}
          </ScrollView>
        </View>
      </View>

      {/* sort */}
      <View className="flex-row items-center justify-between mb-3 px-1">
        <Text className="text-[11px] font-black text-brand-dark uppercase tracking-wider">Sort ({sortOrder.toUpperCase()}):</Text>
        <View className="flex-row gap-2">
          {([["name", "Name"], ["salary", "Salary"], ["joinDate", "Joining"]] as const).map(([k, l]) => (
            <TouchableOpacity key={k} onPress={() => handleSortToggle(k)}
              className={`px-3 py-1 rounded-lg border ${sortBy === k ? "bg-brand-primary border-brand-primary" : "bg-white border-brand-border"}`}>
              <Text className={`text-[10px] font-black ${sortBy === k ? "text-white" : "text-brand-dark"}`}>
                {l} {sortBy === k ? (sortOrder === "asc" ? "↑" : "↓") : ""}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* table */}
      <View className="bg-white border border-brand-border rounded-3xl overflow-hidden mb-8">
        {loading ? (
          <View className="py-16 items-center"><ActivityIndicator color="#5B4FD1" /></View>
        ) : loadError ? (
          <View className="py-12 items-center px-6">
            <Text className="text-xs font-bold text-[#E4453C] text-center mb-3">{loadError}</Text>
            <TouchableOpacity onPress={() => loadList()} className="bg-brand-primary px-5 py-2.5 rounded-xl">
              <Text className="text-white text-xs font-black">Try again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={Platform.OS === "web" ? { minWidth: "100%" } : undefined}>
            <View className="web:lg:flex-1">
              <View className="flex-row bg-brand-hero px-4 py-3.5 items-center">
                <Text className="text-white text-[11px] font-black uppercase tracking-wider w-24 web:lg:flex-1">Emp ID</Text>
                <Text className="text-white text-[11px] font-black uppercase tracking-wider w-44 web:lg:flex-[2]">Employee</Text>
                <Text className="text-white text-[11px] font-black uppercase tracking-wider w-28 web:lg:flex-1">Department</Text>
                <Text className="text-white text-[11px] font-black uppercase tracking-wider w-28 web:lg:flex-1">Joining</Text>
                <Text className="text-white text-[11px] font-black uppercase tracking-wider w-28 web:lg:flex-1 text-right">Salary</Text>
                <Text className="text-white text-[11px] font-black uppercase tracking-wider w-24 web:lg:flex-1 text-center ml-4">Status</Text>
              </View>
              {filtered.length > 0 ? filtered.map((r, idx) => (
                <TouchableOpacity key={r.empId} onPress={() => openDetail(r.empId)} activeOpacity={0.7}
                  className={`flex-row px-4 py-3.5 items-center border-b border-brand-border ${idx % 2 === 1 ? "bg-brand-canvas" : "bg-white"}`}>
                  <Text className="text-xs font-black text-brand-primary w-24 web:lg:flex-1">{r.empId}</Text>
                  <View className="w-44 web:lg:flex-[2] pr-2">
                    <Text className="text-xs font-black text-brand-dark" numberOfLines={1}>{r.name}</Text>
                    <Text className="text-[10px] font-semibold text-brand-muted" numberOfLines={1}>{r.designation || "-"}</Text>
                  </View>
                  <View className="w-28 web:lg:flex-1">
                    <View className="bg-brand-cardTint border border-brand-primary/20 self-start px-2.5 py-0.5 rounded-md">
                      <Text className="text-[10px] font-bold text-brand-primary">{r.dept || "-"}</Text>
                    </View>
                  </View>
                  <Text className="text-xs font-semibold text-brand-muted w-28 web:lg:flex-1">{r.joinDate || "-"}</Text>
                  <Text className="text-xs font-black text-brand-dark w-28 web:lg:flex-1 text-right">{inr(r.salary)}</Text>
                  <View className="w-24 web:lg:flex-1 items-center ml-4">
                    <View className={`px-2.5 py-0.5 rounded-full border ${r.status === "Active" ? "bg-[#E7FAEE] border-[#1FAE5C]/20" : "bg-[#FDECEA] border-[#E4453C]/20"}`}>
                      <Text className={`text-[9.5px] font-black ${r.status === "Active" ? "text-[#1FAE5C]" : "text-[#E4453C]"}`}>{r.status}</Text>
                    </View>
                  </View>
                </TouchableOpacity>
              )) : (
                <View className="py-12 items-center justify-center w-[700px] web:lg:w-full">
                  <Text className="text-xs font-bold text-brand-muted">No employees match your filters.</Text>
                </View>
              )}
            </View>
          </ScrollView>
        )}
      </View>
      {!loading && !loadError && (
        <TouchableOpacity onPress={() => loadList(true)} disabled={refreshing} className="items-center mb-8 -mt-4">
          <Text className="text-[11px] font-black text-brand-primary">{refreshing ? "Refreshing..." : "Refresh list"}</Text>
        </TouchableOpacity>
      )}

      {/* ============ employee detail popup ============ */}
      <Modal visible={openId !== null} animationType="slide" onRequestClose={closeDetail}>
        <View className="flex-1 bg-brand-canvas">
          <View className="bg-brand-primary pt-12 pb-4 px-5 flex-row items-center justify-between">
            <View className="flex-1 pr-3">
              <Text className="text-white text-base font-black" numberOfLines={1}>{detail?.name || openId}</Text>
              <Text className="text-white/80 text-[11px] font-semibold">{openId} · {detail?.designation || "Employee"}</Text>
            </View>
            <TouchableOpacity onPress={closeDetail} className="w-9 h-9 rounded-xl bg-white/20 items-center justify-center">
              <X size={18} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          {detailLoading ? (
            <View className="flex-1 items-center justify-center"><ActivityIndicator color="#5B4FD1" /></View>
          ) : detailError ? (
            <View className="flex-1 items-center justify-center px-6">
              <Text className="text-xs font-bold text-[#E4453C] text-center mb-3">{detailError}</Text>
              <TouchableOpacity onPress={() => openId && openDetail(openId)} className="bg-brand-primary px-5 py-2.5 rounded-xl">
                <Text className="text-white text-xs font-black">Try again</Text>
              </TouchableOpacity>
            </View>
          ) : detail ? (
            <>
              <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }} keyboardShouldPersistTaps="handled">
                {SECTIONS.map(sec => (
                  <View key={sec.title} className="mb-4">
                    <Text className="text-[11px] font-black text-brand-primary uppercase tracking-wider mb-1">{sec.title}</Text>
                    <View className="bg-white border border-brand-border rounded-2xl px-4">
                      {sec.fields.map(renderField)}
                    </View>
                  </View>
                ))}
                {editing
                  ? <PersonalEditor pd={pd} setPd={setPd} />
                  : READ_ONLY_JSON.map(b => renderJsonBlock(b.title, detail[b.key]))}
                {pwInfo && openId && (
                  <View className="mb-4">
                    <Text className="text-[11px] font-black text-brand-primary uppercase tracking-wider mb-1">Login password</Text>
                    <View className="bg-white border border-brand-border rounded-2xl p-4 flex-row items-center justify-between">
                      <View className="flex-1 pr-3">
                        <Text className="text-xs font-black text-brand-dark">
                          {pwInfo.passwordSet ? "Password set" : "No password yet"}
                          {pwInfo.lockedUntil ? " • locked (wrong passwords)" : ""}
                        </Text>
                        <Text className="text-[10.5px] font-semibold text-brand-muted mt-0.5">
                          {pwInfo.passwordSet
                            ? `Since ${String(pwInfo.passwordSetAt || "").slice(0, 16).replace("T", " ")}`
                            : "Sets it at the next login with the OTP"}
                        </Text>
                      </View>
                      {pwInfo.passwordSet && (
                        <TouchableOpacity onPress={() => resetPassword(openId)} disabled={pwBusy}
                          className="border border-rose-200 bg-rose-50 rounded-xl px-3 py-2">
                          {pwBusy ? <ActivityIndicator size="small" color="#BE123C" />
                            : <Text className="text-[11px] font-black text-rose-700">Reset password</Text>}
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                )}
                <Text className="text-[10px] font-semibold text-brand-muted text-center">
                  Address and bank details are edited with "Edit details" (admin only). Role and password are view-only here. Work settings (shift, leave quota) are on the Add / Edit User page.
                </Text>
              </ScrollView>

              <View className="absolute bottom-0 left-0 right-0 bg-white border-t border-brand-border p-4 flex-row gap-3">
                {editing ? (
                  <>
                    <TouchableOpacity onPress={() => setEditing(false)} disabled={saving}
                      className="flex-1 py-3.5 rounded-xl items-center border border-brand-border">
                      <Text className="text-xs font-black text-brand-dark">Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={save} disabled={saving}
                      className="flex-1 py-3.5 rounded-xl items-center bg-brand-primary flex-row justify-center">
                      {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : (
                        <>
                          <Save size={14} color="#FFFFFF" />
                          <Text className="text-xs font-black text-white ml-1.5">Save changes</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </>
                ) : (
                  <TouchableOpacity onPress={startEdit}
                    className="flex-1 py-3.5 rounded-xl items-center bg-brand-primary flex-row justify-center">
                    <Pencil size={14} color="#FFFFFF" />
                    <Text className="text-xs font-black text-white ml-1.5">Edit details</Text>
                  </TouchableOpacity>
                )}
              </View>
            </>
          ) : null}
        </View>
      </Modal>

      {/* ============ add employee ============ */}
      <Modal visible={showAdd} animationType="slide" onRequestClose={() => !adding && setShowAdd(false)}>
        <View className="flex-1 bg-brand-canvas">
          <View className="bg-brand-primary pt-12 pb-4 px-5 flex-row items-center justify-between">
            <Text className="text-white text-base font-black">Add new employee</Text>
            <TouchableOpacity onPress={() => !adding && setShowAdd(false)} className="w-9 h-9 rounded-xl bg-white/20 items-center justify-center">
              <X size={18} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }} keyboardShouldPersistTaps="handled">
            <View className="bg-white border border-brand-border rounded-2xl px-4 mb-4">
              {ADD_FIELDS.map(f => f.kind === "flag" ? (
                <TouchableOpacity key={f.key}
                  onPress={() => setAddDraft(d => ({ ...d, [f.key]: d[f.key] === "true" ? "false" : "true" }))}
                  className="flex-row items-center justify-between py-2.5 border-b border-brand-cardTint">
                  <Text className="text-xs font-bold text-brand-muted">{f.label}</Text>
                  {addDraft[f.key] === "true" ? <CheckSquare size={18} color="#5B4FD1" /> : <Square size={18} color="#CBD5E1" />}
                </TouchableOpacity>
              ) : f.kind === "date" ? (
                <View key={f.key} className="py-2 border-b border-brand-cardTint">
                  <Text className="text-[10px] font-bold text-brand-muted mb-1">{f.label}</Text>
                  <DateField
                    value={addDraft[f.key] ?? ""}
                    onChange={(v: string) => setAddDraft(d => ({ ...d, [f.key]: v }))}
                    title={f.label}
                    clearable
                    boxClassName="bg-brand-canvas border border-brand-border rounded-lg px-3 py-2"
                  />
                </View>
              ) : (
                <View key={f.key} className="py-2 border-b border-brand-cardTint">
                  <Text className="text-[10px] font-bold text-brand-muted mb-1">{f.label}</Text>
                  <TextInput value={addDraft[f.key] ?? ""} placeholder={f.hint} placeholderTextColor="#A6A2CE"
                    onChangeText={(v: string) => setAddDraft(d => ({ ...d, [f.key]: v }))}
                    keyboardType={f.kind === "money" ? "decimal-pad" : "default"} autoCapitalize="none"
                    className="bg-brand-canvas border border-brand-border rounded-lg px-3 py-2 text-xs font-bold text-brand-dark" />
                </View>
              ))}
            </View>

            <PersonalEditor pd={addPd} setPd={setAddPd} />

            <Text className="text-[10px] font-semibold text-brand-muted text-center">
              Work settings are added on the Add / Edit User page. The login password is not set here.
            </Text>
          </ScrollView>
          <View className="absolute bottom-0 left-0 right-0 bg-white border-t border-brand-border p-4">
            <TouchableOpacity onPress={submitAdd} disabled={adding}
              className="py-3.5 rounded-xl items-center bg-brand-primary flex-row justify-center">
              {adding ? <ActivityIndicator size="small" color="#FFFFFF" /> : (
                <Text className="text-xs font-black text-white">Add employee</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ============ export modal ============ */}
      <Modal visible={showExportModal} transparent animationType="fade">
        <TouchableOpacity activeOpacity={1} onPress={() => setShowExportModal(false)}
          className="flex-1 bg-black/40 justify-center items-center p-4">
          <View className="w-full max-w-md bg-white border border-brand-border rounded-3xl p-6 gap-4 max-h-[85%]">
            <View className="flex-row items-center justify-between pb-3 border-b border-slate-100">
              <View>
                <Text className="text-base font-black text-brand-dark">Select Columns</Text>
                <Text className="text-[11px] font-semibold text-brand-muted">Uses the filters you set above</Text>
              </View>
              <TouchableOpacity onPress={() => setShowExportModal(false)}><X size={18} color="#7A76A6" /></TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 4 }}>
              {exportColumns.map(col => (
                <TouchableOpacity key={col.key} onPress={() => toggleColumn(col.key)}
                  className="flex-row items-center justify-between bg-brand-canvas border border-brand-border p-3.5 rounded-xl">
                  <Text className="text-xs font-black text-brand-dark">{col.label}</Text>
                  {col.selected ? <CheckSquare size={18} color="#5B4FD1" /> : <Square size={18} color="#CBD5E1" />}
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity onPress={handleExport} className="bg-brand-primary py-4 rounded-xl items-center">
              <Text className="text-white text-xs font-black uppercase tracking-wider">Download Excel File</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </ScreenContainer>
  );
}