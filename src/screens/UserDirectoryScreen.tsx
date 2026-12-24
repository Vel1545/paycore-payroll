import React, { useState, useMemo, useEffect, useCallback } from "react";
import {
  View, TextInput, TouchableOpacity, ScrollView, Platform, Alert,
  ActivityIndicator, Modal, RefreshControl, Pressable,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import {
  ChevronLeft, Search, Download, SlidersHorizontal, ShieldCheck, CheckSquare,
  Square, X, Calendar, IndianRupee, Building, Pencil, Save, Phone, Mail,
  UserPlus, Users, ArrowUp, ArrowDown, RefreshCw, KeyRound, LogOut, FileSpreadsheet,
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
import { useCanEdit } from "../services/Access";
import { EMP_ID_RE, EMAIL_RE, cleanMobile } from "../utils/requiredFields";

// Same format rules as the Add / Edit User form (src/utils/requiredFields.ts), for the fields given here
const formatProblems = (f: Record<string, any>): string[] => {
  const out: string[] = [];
  if ("name" in f && String(f.name ?? "").trim().length < 2) out.push("Full name is required.");
  if ("email" in f) {
    const e = String(f.email ?? "").trim();
    if (!e) out.push("Email is required.");
    else if (!EMAIL_RE.test(e)) out.push("Email is not a valid e-mail address.");
  }
  if ("mobile" in f && String(f.mobile ?? "").trim() && !/^[6-9]\d{9}$/.test(cleanMobile(String(f.mobile)))) {
    out.push("Mobile number must be 10 digits (starting with 6, 7, 8 or 9).");
  }
  return out;
};
import { useResponsive } from "../hooks/useResponsive";

const getAdminEmpId = (): string => UserSession.empId;

// Alert.alert does nothing on react-native-web, so the browser uses window.alert / window.confirm.
const notify = (title: string, message: string) => {
  if (Platform.OS === "web") window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
};
const confirmAsk = (title: string, message: string, okLabel: string, cancelLabel: string, onOk: () => void) => {
  if (Platform.OS === "web") {
    if (window.confirm(`${title}\n\n${message}`)) onOk();
    return;
  }
  Alert.alert(title, message, [
    { text: cancelLabel, style: "cancel" },
    { text: okLabel, style: "destructive", onPress: onOk },
  ]);
};

// Readable names for the stored keys shown in the read-only blocks (bank, address).
const KEY_LABELS: Record<string, string> = {
  accountHolderName: "Account holder", bankName: "Bank", branchName: "Branch", branch: "Branch",
  account_number: "Account number", accountNumber: "Account number",
  ifscOrRoutingCode: "IFSC code", ifscCode: "IFSC code",
  street: "Door no & street", village: "Village / area", city: "City", district: "District",
  state: "State", pincode: "Pincode", zipCode: "Pincode",
};
const humanKey = (k: string) =>
  KEY_LABELS[k] ?? k.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2023-03-12" -> "12 Mar 2023" (anything else is shown as it is) */
const fmtDate = (d: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || "");
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : d || "-";
};
/** time since joining: "2y 3m", "5m", "New" */
const tenure = (d: string | null): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || "");
  if (!m) return "";
  const now = new Date();
  let months = (now.getFullYear() - Number(m[1])) * 12 + (now.getMonth() + 1 - Number(m[2]));
  if (now.getDate() < Number(m[3])) months -= 1;
  if (months < 0) return "";
  if (months === 0) return "New";
  const y = Math.floor(months / 12), mo = months % 12;
  return [y ? `${y}y` : "", mo ? `${mo}m` : ""].filter(Boolean).join(" ");
};

function YesNo({ label, on }: { label: string; on: boolean }) {
  return (
    <View className={`px-1.5 py-0.5 rounded-md border ${on ? "bg-[#E8F7EE] border-[#15803D]/20" : "bg-brand-canvas border-brand-border"}`}
      accessibilityLabel={`${label} ${on ? "applicable" : "not applicable"}`}>
      <Text className={`text-[11px] font-black ${on ? "text-[#15803D]" : "text-brand-muted line-through"}`}>{label}</Text>
    </View>
  );
}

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
  const bt = useBrand();
  const card = [{ backgroundColor: bt.card, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 4 }, finish(bt).card];
  const input = (value: string, onChange: (v: string) => void, opts?: { placeholder?: string; numeric?: boolean; caps?: boolean; secure?: boolean }) => (
    <TextInput value={value} onChangeText={onChange} placeholder={opts?.placeholder} placeholderTextColor={bt.low}
      keyboardType={opts?.numeric ? "number-pad" : "default"} autoCapitalize={opts?.caps ? "characters" : "words"}
      secureTextEntry={opts?.secure}
      style={{ fontFamily: fontFamilyFor(bt.font, "600"), fontWeight: "normal", fontSize: 13.5, ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null) }}
      className="bg-brand-canvas border border-brand-border rounded-xl px-3 py-2.5 text-brand-dark" />
  );
  const addrBlock = (which: "cur" | "perm") => (
    <View style={card}>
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
              boxClassName="bg-brand-canvas border border-brand-border rounded-xl px-3 py-2.5"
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
              boxClassName="bg-brand-canvas border border-brand-border rounded-xl px-3 py-2.5"
              onChange={set}
            />
          );
        } else {
          control = input(pd[which][k], set, { numeric: k === "pincode" });
        }
        return (
          <View key={k} className="py-2.5 border-b border-brand-border/60">
            <Text className="text-xs font-bold text-brand-muted mb-1.5">{ADDR_LABELS[k]}</Text>
            {control}
          </View>
        );
      })}
    </View>
  );
  const bankRow = (key: keyof BankDraft, label: string, opts?: { numeric?: boolean; caps?: boolean; secure?: boolean; placeholder?: string }) => (
    <View key={key} className="py-2.5 border-b border-brand-border/60">
      <Text className="text-xs font-bold text-brand-muted mb-1.5">{label}</Text>
      {input(pd.bank[key], (v) => setPd((p) => ({ ...p, bank: { ...p.bank, [key]: opts?.numeric ? v.replace(/\D/g, "").slice(0, 18) : v } })), opts)}
    </View>
  );
  return (
    <View>
      <Text className="text-[11.5px] font-extrabold text-brand-primary uppercase tracking-wider mb-1">Current address</Text>
      <View className="mb-4">{addrBlock("cur")}</View>

      <View className="flex-row items-center justify-between mb-1">
        <Text className="text-[11.5px] font-extrabold text-brand-primary uppercase tracking-wider">Permanent address</Text>
        <TouchableOpacity onPress={() => setPd((p) => ({ ...p, same: !p.same }))} className="flex-row items-center">
          {pd.same ? <CheckSquare size={16} color={bt.primary} /> : <Square size={16} color={bt.low} />}
          <Text className="text-[11px] font-bold text-brand-muted ml-1.5">Same as current address</Text>
        </TouchableOpacity>
      </View>
      <View className="mb-4">{pd.same ? (
        <View style={[card, { paddingVertical: 14 }]}>
          <Text className="text-[11px] font-semibold text-brand-muted">Same as the current address.</Text>
        </View>
      ) : addrBlock("perm")}</View>

      <Text className="text-[11.5px] font-extrabold text-brand-primary uppercase tracking-wider mb-1">Bank details</Text>
      <View style={[card, { marginBottom: 16 }]}>
        {bankRow("accountHolderName", "Account holder name *")}
        {bankRow("bankName", "Bank name *")}
        {bankRow("branchName", "Branch")}
        {bankRow("ifscOrRoutingCode", "IFSC code *", { caps: true, placeholder: "e.g. UCBA0002935" })}
        <View className="py-2.5 border-b border-brand-border/60">
          <Text className="text-[11px] font-bold text-brand-muted">Account number</Text>
          <Text className="text-xs font-black text-brand-dark mt-0.5">
            {pd.maskedAcc ? `Saved: ${pd.maskedAcc}` : "Not saved yet"}
          </Text>
        </View>
        {bankRow("newAccountNumber", pd.maskedAcc ? "New account number (leave empty to keep)" : "Account number *", { numeric: true })}
        {!!pd.bank.newAccountNumber && bankRow("confirmAccountNumber", "Confirm account number *", { numeric: true })}
      </View>
      <Text className="text-[11px] font-semibold text-brand-low mb-4">Only an admin can change the address and bank details.</Text>
    </View>
  );
}

// JSON fields in read mode: "Conveyance: ₹1,000 · Uniform: ₹500", leave balances as "CL 12 · SL 6"
const jsonText = (key: string, raw: any): string => {
  const o = asObj(raw);
  const entries = Object.entries(o);
  if (!entries.length) return typeof raw === "string" && raw.trim() && !raw.trim().startsWith("{") ? raw : "-";
  if (key === "leaveBalances") return entries.map(([k, v]) => `${k.toUpperCase()} ${v ?? 0}`).join(" · ");
  return entries
    .map(([k, v]) => `${k}: ${typeof v === "number" || (typeof v === "string" && v.trim() !== "" && !isNaN(Number(v))) ? inr(Number(v)) : String(v ?? "-")}`)
    .join(" · ");
};

const toText = (v: any, kind?: string): string => {
  if (v === null || v === undefined) return "";
  if (kind === "flag") return v ? "Yes" : "No";
  if (kind === "json") return typeof v === "string" ? v : JSON.stringify(v);
  return String(v);
};

export default function UserDirectoryScreen({ navigation, route }: any) {
  const { isWebDesktop } = useResponsive();
  const insets = useSafeAreaInsets();
  const bt = useBrand();
  const f = finish(bt);
  const tabSpace = useTabBarSpace();
  const adminEmpId = getAdminEmpId();
  // full-screen popups: header clears the status bar / notch; on desktop the content is a centred column
  const modalHeaderTop = Platform.OS === "web" ? 16 : insets.top + 12;
  const modalCol = isWebDesktop ? ({ width: "100%", maxWidth: 720, alignSelf: "center" } as const) : undefined;

  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDept, setSelectedDept] = useState("All");
  const [selectedSalRange, setSelectedSalRange] = useState("All");
  const [selectedYear, setSelectedYear] = useState("All");
  const [selectedStatus, setSelectedStatus] = useState<"All" | "Active" | "Inactive">("All");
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
  // Company Settings > Modules & Access: EMPLOYEES = VIEW opens the directory read only (same check as Admin Hub)
  const mayEdit = useCanEdit("EMPLOYEES");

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
        || (r.designation || "").toLowerCase().includes(q)
        || (r.mobile || "").replace(/\D/g, "").includes(q.replace(/\D/g, "") || "\u0000")
        || (r.email || "").toLowerCase().includes(q);
      const okStatus = selectedStatus === "All" || r.status === selectedStatus;
      const okDept = selectedDept === "All" || r.dept === selectedDept;
      const okYear = selectedYear === "All" || (r.joinDate || "").startsWith(selectedYear);
      const okSal = selectedSalRange === "All"
        || (selectedSalRange === "low" && s < 15000)
        || (selectedSalRange === "mid" && s >= 15000 && s <= 25000)
        || (selectedSalRange === "high" && s > 25000);
      return okSearch && okDept && okYear && okSal && okStatus;
    }).sort((a, b) => {
      let c = 0;
      if (sortBy === "name") c = (a.name || "").localeCompare(b.name || "");
      else if (sortBy === "salary") c = (a.salary ?? 0) - (b.salary ?? 0);
      else c = (a.joinDate || "").localeCompare(b.joinDate || "");
      return sortOrder === "asc" ? c : -c;
    });
  }, [rows, searchQuery, selectedDept, selectedYear, selectedSalRange, selectedStatus, sortBy, sortOrder]);

  const counts = useMemo(() => ({
    active: rows.filter(r => r.status === "Active").length,
    inactive: rows.filter(r => r.status !== "Active").length,
  }), [rows]);

  const handleSortToggle = (f: "name" | "salary" | "joinDate") => {
    if (sortBy === f) setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    else { setSortBy(f); setSortOrder("asc"); }
  };

  // ---------------------------------------------------------------- login (password set? locks, unlock, sign out)
  // No admin password reset: the employee sets a new password with "Forgot password" on the login screen.
  const [pwInfo, setPwInfo] = useState<{
    passwordSet: boolean; passwordSetAt?: string | null; lockedUntil?: string | null;
    otpLockedUntil?: string | null; activeDevices?: number;
  } | null>(null);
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

  const runLoginAction = async (empId: string, action: "unlock-login" | "sign-out-devices", done: string) => {
    if (!mayEdit || pwBusy) return;
    setPwBusy(true);
    try {
      const r = await api(`${PW_API}/${encodeURIComponent(empId)}/${action}?adminEmpId=${encodeURIComponent(adminEmpId)}`,
        { method: "POST" });
      notify(done, r?.message || done);
      await loadPwInfo(empId);
    } catch (e: any) {
      notify("Could not complete", e.message || "Please try again.");
    } finally {
      setPwBusy(false);
    }
  };

  const unlockLogin = (empId: string) =>
    confirmAsk(
      "Unlock login",
      `Clear the login locks of ${empId} (too many wrong OTPs or passwords)? They can sign in again at once.`,
      "Unlock", "Cancel", () => runLoginAction(empId, "unlock-login", "Login unlocked"),
    );

  const signOutDevices = (empId: string) =>
    confirmAsk(
      "Sign out all devices",
      `Sign ${empId} out of every phone and browser now? Use this for a lost or shared phone. They must log in again with the e-mail OTP.`,
      "Sign out", "Cancel", () => runLoginAction(empId, "sign-out-devices", "Signed out"),
    );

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
    if (hasUnsaved()) {
      confirmAsk("Discard changes?", "You have unsaved changes.", "Discard", "Keep editing", finishClose);
      return;
    }
    finishClose();
  };

  // Cancel in edit mode: ask first when something was changed, like closing does
  const cancelEdit = () => {
    if (saving) return;
    if (hasUnsaved()) {
      confirmAsk("Discard changes?", "You have unsaved changes.", "Discard", "Keep editing", () => setEditing(false));
      return;
    }
    setEditing(false);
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
    if (!detail || !mayEdit) return;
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

  // includes the address / bank editor, not only the plain fields
  const hasUnsaved = (): boolean => {
    if (!editing) return false;
    if (Object.keys(changedFields()).length > 0) return true;
    const p = personalPayload(pd, pdStart);
    return !!p.error || Object.keys(p.fields).length > 0;
  };

  const save = async () => {
    if (!openId || !mayEdit) return;
    const personal = personalPayload(pd, pdStart);
    if (personal.error) { notify("Check the details", personal.error); return; }
    const fields = { ...changedFields(), ...personal.fields };
    if (Object.keys(fields).length === 0) { setEditing(false); return; }
    // only the changed fields are checked: an old value nobody touched never blocks the save
    const problems = formatProblems(fields);
    if (problems.length) { notify("Check the details", problems.join("\n")); return; }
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
      notify("Saved", "Employee details updated.");
    } catch (e: any) {
      notify("Could not save", e.message || "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  // ---------------------------------------------------------------- add employee
  const submitAdd = async () => {
    if (!mayEdit) return;
    const empId = (addDraft.empId || "").trim();
    if (!empId || !(addDraft.name || "").trim() || !(addDraft.email || "").trim() || !(addDraft.salary || "").trim()) {
      notify("Missing details", "Employee ID, full name, email and monthly salary are required.");
      return;
    }
    const problems = [
      ...(EMP_ID_RE.test(empId.toUpperCase()) ? [] : ["Employee ID: 2–20 letters, numbers, - or _ only (no spaces)."]),
      ...formatProblems({ name: addDraft.name, email: addDraft.email, mobile: addDraft.mobile }),
    ];
    if (problems.length) { notify("Check the details", problems.join("\n")); return; }
    const fields: Record<string, any> = {};
    ADD_FIELDS.forEach(f => {
      if (f.key === "empId" || f.key === "role") return;
      const v = (addDraft[f.key] ?? "").trim();
      if (f.kind === "flag") fields[f.key] = v === "true";
      else if (v !== "") fields[f.key] = v;
    });
    const personal = personalPayload(addPd, null);
    if (personal.error) { notify("Check the details", personal.error); return; }
    if (personal.fields.bankDetails && !personal.fields.bankDetails.newAccountNumber) {
      notify("Check the details", "Enter the bank account number (or leave all bank fields empty).");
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
      notify("Employee added", `${created?.name || empId} was added. Set their login password separately.`);
      openDetail(created?.empId || empId);
    } catch (e: any) {
      notify("Could not add", e.message || "Please try again.");
    } finally {
      setAdding(false);
    }
  };

  // ---------------------------------------------------------------- export
  const toggleColumn = (key: string) =>
    setExportColumns(p => p.map(c => (c.key === key ? { ...c, selected: !c.selected } : c)));

  const handleExport = async () => {
    const keys = exportColumns.filter(c => c.selected).map(c => c.key);
    if (keys.length === 0) { notify("Selection Required", "Please select at least one column."); return; }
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
          } else notify("Saved", `Report downloaded to: ${r.uri}`);
        } else notify("Error", "Could not generate the report.");
      }
    } catch {
      notify("Export Failed", "Unable to download the Excel report.");
    } finally {
      setIsExporting(false);
    }
  };

  // ---------------------------------------------------------------- pieces
  const wide = isWebDesktop;
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const inputFont = { fontFamily: fontFamilyFor(bt.font, "600"), fontWeight: "normal" as const };
  const fieldBox = {
    backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 13.5, color: bt.dark, ...inputFont,
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null),
  };
  const capStyle = { fontSize: 11, fontWeight: "700" as const, letterSpacing: 0.7, color: bt.muted };
  const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("Home"));
  const filtersOn = selectedDept !== "All" || selectedSalRange !== "All" || selectedYear !== "All" || selectedStatus !== "All";
  const shownSalary = filtered.reduce((n, r) => n + (Number(r.salary) || 0), 0);

  const Chip = ({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={(s: any) => [{ height: 34, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, alignItems: "center", justifyContent: "center",
        borderColor: on ? bt.primary : f.hairline, backgroundColor: on ? bt.primary : s.hovered ? bt.canvas : bt.card }, on ? f.primaryGlow : null]}>
      <Text style={{ fontSize: 12.5, fontWeight: "700", color: on ? "#FFFFFF" : bt.muted }}>{label}</Text>
    </Pressable>
  );
  const Check = ({ on, size = 18 }: { on: boolean; size?: number }) =>
    on ? <CheckSquare size={size} color={bt.primary} /> : <Square size={size} color={bt.low} />;
  const SectionTitle = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8, marginTop: 4 }}>
      <Text style={{ fontSize: 11.5, fontWeight: "800", letterSpacing: 0.8, color: bt.primary }}>{String(children).toUpperCase()}</Text>
      {right}
    </View>
  );
  const sectionCard = [{ backgroundColor: bt.card, borderRadius: 20, paddingHorizontal: 16, marginBottom: 16, overflow: "hidden" as const }, f.card];
  const rowLine = { borderBottomWidth: 1, borderBottomColor: f.hairline };

  const renderField = (fd: FieldDef) => {
    const raw = valueOf(detail, fd.key);
    if (editing && fd.edit) {
      if (fd.kind === "flag") {
        const on = draft[fd.key] === "true";
        return (
          <Pressable key={fd.key} onPress={() => setDraft(d => ({ ...d, [fd.key]: on ? "false" : "true" }))}
            style={[{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 13 }, rowLine]}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: bt.muted }}>{fd.label}</Text>
            <Check on={on} />
          </Pressable>
        );
      }
      if (fd.kind === "date") {
        const dob = fd.key === "dob";
        return (
          <View key={fd.key} style={[{ paddingVertical: 10 }, rowLine]}>
            <Text style={{ fontSize: 12, fontWeight: "700", color: bt.muted, marginBottom: 6 }}>{fd.label.replace(" (YYYY-MM-DD)", "")}</Text>
            <DateField
              value={draft[fd.key] ?? ""}
              onChange={(v: string) => setDraft(d => ({ ...d, [fd.key]: v }))}
              title={fd.label.replace(" (YYYY-MM-DD)", "")}
              clearable
              maximumDate={dob ? new Date() : undefined}
              openAt={dob ? yearsAgo(25) : undefined}
              boxClassName="bg-brand-canvas border border-brand-border rounded-xl px-3 py-2.5"
            />
          </View>
        );
      }
      return (
        <View key={fd.key} style={[{ paddingVertical: 10 }, rowLine]}>
          <Text style={{ fontSize: 12, fontWeight: "700", color: bt.muted, marginBottom: 6 }}>{fd.label}</Text>
          <TextInput
            value={draft[fd.key] ?? ""}
            onChangeText={(v: string) => setDraft(d => ({ ...d, [fd.key]: v }))}
            keyboardType={fd.kind === "money" || fd.kind === "num" ? "decimal-pad" : "default"}
            multiline={fd.kind === "json"}
            autoCapitalize="none"
            style={fieldBox}
          />
        </View>
      );
    }
    let shown = "-";
    if (fd.kind === "flag") shown = raw ? "Yes" : "No";
    else if (fd.kind === "money") shown = inr(raw);
    else if (fd.kind === "num") shown = raw === null || raw === undefined ? "-" : String(raw);
    else if (fd.kind === "json") shown = jsonText(fd.key, raw);
    else if (raw !== null && raw !== undefined && raw !== "") shown = String(raw);
    return (
      <View key={fd.key} style={[{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 12 }, rowLine]}>
        <Text style={{ fontSize: 13, fontWeight: "600", color: bt.muted, width: "42%" }}>{fd.label.replace(/ \(.*\)$/, "")}</Text>
        <Text style={{ fontSize: 13, fontWeight: "800", color: shown === "-" ? bt.low : bt.dark, flex: 1, textAlign: "right" }}>{shown}</Text>
      </View>
    );
  };

  const renderJsonBlock = (title: string, value: any) => {
    const obj = asObj(value);
    const entries = Object.entries(obj).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "");
    if (!entries.length) return null;
    return (
      <View key={title}>
        <SectionTitle>{title}</SectionTitle>
        <View style={sectionCard}>
          {entries.map(([k, v], i) => (
            <View key={k} style={[{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 12 }, i === entries.length - 1 ? null : rowLine]}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: bt.muted, width: "42%" }}>{humanKey(k)}</Text>
              <Text style={{ fontSize: 13, fontWeight: "800", color: bt.dark, flex: 1, textAlign: "right" }}>
                {v !== null && typeof v === "object" ? JSON.stringify(v) : String(v ?? "-")}
              </Text>
            </View>
          ))}
        </View>
      </View>
    );
  };

  const btn = (label: string, onPress: () => void, opts?: { kind?: "primary" | "secondary" | "danger" | "soft"; icon?: React.ReactNode; busy?: boolean; disabled?: boolean; grow?: boolean }) => {
    const kind = opts?.kind ?? "primary";
    const fg = kind === "primary" ? "#FFFFFF" : kind === "danger" ? "#C2352C" : kind === "soft" ? bt.primary : bt.dark;
    return (
      <Pressable onPress={onPress} disabled={opts?.busy || opts?.disabled} accessibilityRole="button" accessibilityLabel={label}
        style={(s: any) => [{
          flex: opts?.grow ? 1 : undefined, height: 46, paddingHorizontal: 18, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
          opacity: opts?.disabled ? 0.55 : 1,
          borderWidth: kind === "secondary" || kind === "danger" ? 1 : 0,
          borderColor: kind === "danger" ? alpha("#C2352C", 0.3) : bt.border,
          backgroundColor: kind === "primary" ? (s.hovered ? bt.primaryDark : bt.primary) : kind === "danger" ? "#FDF0EF" : kind === "soft" ? bt.cardTint : s.hovered ? bt.canvas : bt.card,
        }, kind === "primary" ? f.primaryGlow : null]}>
        {opts?.busy ? <ActivityIndicator size="small" color={fg} /> : opts?.icon}
        <Text style={{ fontSize: 13.5, fontWeight: "800", color: fg }}>{label}</Text>
      </Pressable>
    );
  };

  // ---------------------------------------------------------------- header
  const heroBtn = (label: string, short: string, onPress: () => void, icon: React.ReactNode, white?: boolean, opts?: { busy?: boolean; disabled?: boolean }) => (
    <Pressable onPress={onPress} disabled={opts?.busy || opts?.disabled} accessibilityRole="button" accessibilityLabel={label}
      style={(s: any) => [{ height: wide ? 46 : 42, paddingHorizontal: wide ? 16 : 13, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 7, opacity: opts?.disabled ? 0.6 : 1 },
        white ? { backgroundColor: s.hovered ? "rgba(255,255,255,0.9)" : "#FFFFFF" } : [glass, s.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]]}>
      {opts?.busy ? <ActivityIndicator size="small" color={white ? bt.hero : "#FFFFFF"} /> : icon}
      <Text style={{ fontSize: 13.5, fontWeight: "800", color: white ? bt.hero : "#FFFFFF" }}>{wide ? label : short}</Text>
    </Pressable>
  );
  const backBtn = (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"
      style={(s: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass, s.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  );
  const adminPill = (
    <View style={{ height: wide ? 36 : 32, paddingHorizontal: 12, borderRadius: 999, flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: "rgba(52,211,153,0.45)", backgroundColor: "rgba(52,211,153,0.16)" }}>
      <ShieldCheck size={13} color="#6EE7B7" />
      <Text style={{ fontSize: 12, fontWeight: "800", color: "#A7F3D0" }}>Admin only</Text>
    </View>
  );
  const heroActions = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      {mayEdit ? heroBtn("Add employee", "Add", () => { setAddDraft(ADD_DEFAULTS); setShowAdd(true); }, <UserPlus size={16} color="#FFFFFF" />) : null}
      {heroBtn("Export to Excel", "Export", () => setShowExportModal(true), <Download size={16} color={bt.hero} />, true, { busy: isExporting, disabled: rows.length === 0 })}
    </View>
  );
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>Employee directory</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={1}>
        {loading ? "Loading employees…" : `${filtered.length} of ${rows.length} employees`}
        {!loading && shownSalary > 0 ? ` · ${inr(shownSalary)} / month` : ""}
      </Text>
    </View>
  );
  const hero = (
    <LinearGradient colors={f.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
      style={wide
        ? { borderRadius: 28, paddingTop: 26, paddingBottom: 96, paddingHorizontal: 26, overflow: "hidden" }
        : { paddingTop: 14, paddingBottom: 86, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }}>
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      {wide ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 16 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 16, flex: 1, minWidth: 320 }}>
            {backBtn}
            {heroTitle}
          </View>
          {adminPill}
          {heroActions}
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {backBtn}
            <View style={{ flex: 1 }} />
            {adminPill}
          </View>
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 10, marginTop: 16 }}>
            {heroTitle}
          </View>
          <View style={{ marginTop: 14 }}>{heroActions}</View>
        </>
      )}
    </LinearGradient>
  );

  // floats over the bottom of the header: search + status
  const statusSeg = (
    <View style={{ flexDirection: "row", gap: 4, padding: 4, borderRadius: 14, backgroundColor: bt.canvas, borderWidth: 1, borderColor: f.hairline }}>
      {([["All", rows.length], ["Active", counts.active], ["Inactive", counts.inactive]] as const).map(([k, n]) => {
        const on = selectedStatus === k;
        return (
          <Pressable key={k} onPress={() => setSelectedStatus(k)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${k} (${n})`}
            style={(s: any) => [{ flex: wide ? undefined : 1, height: 38, paddingHorizontal: wide ? 16 : 6, borderRadius: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
              backgroundColor: on ? bt.card : s.hovered ? alpha(bt.hero, 0.04) : "transparent" }, on ? f.card : null]}>
            {k !== "All" ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: k === "Active" ? "#1B7A4A" : "#C2352C" }} /> : null}
            <Text style={{ fontSize: 13, fontWeight: on ? "800" : "700", color: on ? bt.dark : bt.muted }}>{k}</Text>
            <Text style={{ fontSize: 12, fontWeight: "700", color: on ? bt.primary : bt.low }}>{n}</Text>
          </Pressable>
        );
      })}
    </View>
  );
  const searchFloat = (
    <View style={[{ marginTop: wide ? -70 : -62, marginHorizontal: wide ? 18 : 16, padding: wide ? 14 : 12, borderRadius: RADIUS.card, backgroundColor: bt.card,
      flexDirection: wide ? "row" : "column", alignItems: wide ? "center" : "stretch", gap: wide ? 14 : 10 }, f.float]}>
      <View style={{ flex: wide ? 1 : undefined, height: 48, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas, flexDirection: "row", alignItems: "center", paddingHorizontal: 14 }}>
        <Search size={17} color={bt.low} />
        <TextInput value={searchQuery} onChangeText={setSearchQuery}
          placeholder={wide ? "Search by ID, name, designation, mobile or email…" : "Search ID, name, mobile, email…"} placeholderTextColor={bt.low}
          accessibilityLabel="Search employees"
          style={[{ flex: 1, marginLeft: 10, fontSize: 14, color: bt.dark }, inputFont, Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null]} />
        {searchQuery.length > 0 && (
          <Pressable onPress={() => setSearchQuery("")} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8}>
            <X size={16} color={bt.muted} />
          </Pressable>
        )}
      </View>
      {statusSeg}
    </View>
  );

  // ---------------------------------------------------------------- filters + sort
  const filterRow = (icon: React.ReactNode, label: string, chips: React.ReactNode) => (
    <View style={{ flexDirection: wide ? "row" : "column", alignItems: wide ? "center" : "stretch", gap: wide ? 14 : 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7, width: wide ? 150 : undefined }}>
        {icon}
        <Text style={capStyle}>{label}</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: wide ? 1 : undefined }} contentContainerStyle={{ gap: 8, paddingRight: 4 }}>
        {chips}
      </ScrollView>
    </View>
  );
  const filtersCard = (
    <View style={[{ backgroundColor: bt.card, borderRadius: RADIUS.card, padding: wide ? 20 : 16, gap: wide ? 14 : 16, marginTop: 20 }, f.card]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>
          <SlidersHorizontal size={17} color={bt.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 15, fontWeight: "800", color: bt.dark }}>Filters</Text>
          <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted }}>Narrow the list by department, joining year or salary</Text>
        </View>
        {filtersOn ? (
          <Pressable onPress={() => { setSelectedDept("All"); setSelectedSalRange("All"); setSelectedYear("All"); setSelectedStatus("All"); }}
            accessibilityRole="button" accessibilityLabel="Reset filters" hitSlop={8}
            style={{ height: 32, paddingHorizontal: 12, borderRadius: 999, backgroundColor: "#FDF0EF", justifyContent: "center" }}>
            <Text style={{ fontSize: 12, fontWeight: "800", color: "#C2352C" }}>Reset</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={{ height: 1, backgroundColor: f.hairline }} />
      {filterRow(<Building size={13} color={bt.muted} />, "DEPARTMENT",
        departments.map(d => <Chip key={d} on={selectedDept === d} label={d} onPress={() => setSelectedDept(d)} />))}
      {filterRow(<Calendar size={13} color={bt.muted} />, "JOINING YEAR",
        joinYears.map(y => <Chip key={y} on={selectedYear === y} label={y} onPress={() => setSelectedYear(y)} />))}
      {filterRow(<IndianRupee size={13} color={bt.muted} />, "MONTHLY SALARY",
        SAL_TIERS.map(t => <Chip key={t.value} on={selectedSalRange === t.value} label={t.label} onPress={() => setSelectedSalRange(t.value)} />))}
    </View>
  );
  const sortBar = (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 22, marginBottom: 12, paddingHorizontal: 2 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Users size={16} color={bt.primary} />
        <Text style={{ fontSize: 15, fontWeight: "800", color: bt.dark }}>Employees</Text>
        <View style={{ minWidth: 24, height: 22, paddingHorizontal: 8, borderRadius: 11, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: 11.5, fontWeight: "800", color: bt.primary }}>{filtered.length}</Text>
        </View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={capStyle}>SORT</Text>
        <View style={[{ flexDirection: "row", gap: 3, padding: 3, borderRadius: 12, backgroundColor: bt.card }, f.card]}>
          {([["name", "Name"], ["salary", "Salary"], ["joinDate", "Joining"]] as const).map(([k, l]) => {
            const on = sortBy === k;
            const Arrow = sortOrder === "asc" ? ArrowUp : ArrowDown;
            return (
              <Pressable key={k} onPress={() => handleSortToggle(k)} accessibilityRole="button"
                accessibilityLabel={`Sort by ${l}${on ? (sortOrder === "asc" ? ", ascending" : ", descending") : ""}`}
                style={(s: any) => ({ height: 32, paddingHorizontal: 12, borderRadius: 9, flexDirection: "row", alignItems: "center", gap: 4,
                  backgroundColor: on ? bt.primary : s.hovered ? bt.canvas : "transparent" })}>
                <Text style={{ fontSize: 12.5, fontWeight: "800", color: on ? "#FFFFFF" : bt.muted }}>{l}</Text>
                {on ? <Arrow size={13} color="#FFFFFF" strokeWidth={2.6} /> : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );

  // ---------------------------------------------------------------- table (same columns, same order)
  const COLS = [
    { key: "id", label: "EMP ID", w: 96, flex: 0.9 },
    { key: "emp", label: "EMPLOYEE", w: 210, flex: 2.2 },
    { key: "contact", label: "CONTACT", w: 200, flex: 2 },
    { key: "dept", label: "DEPARTMENT", w: 124, flex: 1.1 },
    { key: "join", label: "JOINING", w: 112, flex: 1 },
    { key: "sal", label: "SALARY", w: 176, flex: 1.6, align: "right" as const },
    { key: "pf", label: "PF / ESI", w: 104, flex: 0.9, align: "center" as const },
    { key: "status", label: "STATUS", w: 100, flex: 0.9, align: "center" as const },
  ];
  const tableWidth = COLS.reduce((n, c) => n + c.w, 0) + 32;
  const cell = (c: (typeof COLS)[number]) => ({
    ...(wide ? { flex: c.flex, minWidth: 0 } : { width: c.w }),
    paddingRight: c.key === "status" ? 0 : 10,
    alignItems: c.align === "right" ? ("flex-end" as const) : c.align === "center" ? ("center" as const) : ("flex-start" as const),
  });
  const initials = (n?: string | null) => String(n || "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join("") || "?";

  const table = (
    <View style={[{ backgroundColor: bt.card, borderRadius: RADIUS.card, overflow: "hidden", marginBottom: wide ? 14 : 20 }, f.card]}>
      {loading ? (
        <View style={{ paddingVertical: 64, alignItems: "center" }}><ActivityIndicator color={bt.primary} /></View>
      ) : loadError ? (
        <View style={{ paddingVertical: 44, paddingHorizontal: 24, alignItems: "center" }}>
          <View style={{ width: 54, height: 54, borderRadius: 18, backgroundColor: "#FDF0EF", alignItems: "center", justifyContent: "center" }}>
            <X size={22} color="#C2352C" />
          </View>
          <Text style={{ fontSize: 14.5, fontWeight: "800", color: bt.dark, marginTop: 12 }}>Could not load the employees</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, marginTop: 3, textAlign: "center" }}>{loadError}</Text>
          <View style={{ marginTop: 14 }}>{btn("Try again", () => loadList())}</View>
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={!wide} contentContainerStyle={wide ? { minWidth: "100%" } : undefined}>
          <View style={wide ? { flex: 1 } : { width: tableWidth }}>
            <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, backgroundColor: bt.canvas, borderBottomWidth: 1, borderBottomColor: f.hairline }}>
              {COLS.map(c => (
                <View key={c.key} style={cell(c)}>
                  <Text style={capStyle}>{c.label}</Text>
                </View>
              ))}
            </View>
            {filtered.length > 0 ? filtered.map((r, idx) => {
              const active = r.status === "Active";
              return (
                <Pressable key={r.empId} onPress={() => openDetail(r.empId)}
                  accessibilityRole="button" accessibilityLabel={`Open ${r.name || r.empId}`}
                  style={(s: any) => [{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 13,
                    borderBottomWidth: idx === filtered.length - 1 ? 0 : 1, borderBottomColor: f.hairline,
                    backgroundColor: s.hovered || s.pressed ? alpha(bt.primary, 0.05) : bt.card }, Platform.OS === "web" ? ({ transition: "background-color 120ms ease", cursor: "pointer" } as any) : null]}>
                  <View style={cell(COLS[0])}>
                    <Text style={{ fontSize: 13, fontWeight: "800", color: bt.primary }} numberOfLines={1}>{r.empId}</Text>
                  </View>
                  <View style={[cell(COLS[1]), { flexDirection: "row", alignItems: "center", gap: 10 }]}>
                    <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>
                      <Text style={{ fontSize: 12.5, fontWeight: "800", color: bt.primary }}>{initials(r.name)}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{r.name}</Text>
                      <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted }} numberOfLines={1}>{r.designation || "-"}</Text>
                    </View>
                  </View>
                  <View style={cell(COLS[2])}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Phone size={12} color={bt.low} />
                      <Text style={{ fontSize: 13, fontWeight: "700", color: bt.dark }} numberOfLines={1}>{r.mobile || "-"}</Text>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2, maxWidth: "100%" }}>
                      <Mail size={12} color={bt.low} />
                      <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted, flexShrink: 1 }} numberOfLines={1}>{r.email || "-"}</Text>
                    </View>
                  </View>
                  <View style={cell(COLS[3])}>
                    {r.dept ? (
                      <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: bt.cardTint, maxWidth: "100%" }}>
                        <Text style={{ fontSize: 12, fontWeight: "700", color: bt.primary }} numberOfLines={1}>{r.dept}</Text>
                      </View>
                    ) : <Text style={{ fontSize: 13, color: bt.low }}>-</Text>}
                  </View>
                  <View style={cell(COLS[4])}>
                    <Text style={{ fontSize: 13, fontWeight: "700", color: bt.dark }} numberOfLines={1}>{fmtDate(r.joinDate)}</Text>
                    {!!tenure(r.joinDate) && <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted }}>{tenure(r.joinDate)}</Text>}
                  </View>
                  <View style={cell(COLS[5])}>
                    <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{inr(r.salary)}</Text>
                    {(r.basic != null || r.da != null || r.hra != null) && (
                      <Text style={{ fontSize: 11.5, fontWeight: "500", color: bt.muted }} numberOfLines={1}>
                        {[["B", r.basic], ["DA", r.da], ["HRA", r.hra]]
                          .filter(([, v]) => v != null)
                          .map(([l, v]) => `${l} ${Number(v).toLocaleString("en-IN")}`)
                          .join(" · ")}
                      </Text>
                    )}
                  </View>
                  <View style={[cell(COLS[6]), { flexDirection: "row", justifyContent: "center", gap: 4 }]}>
                    <YesNo label="PF" on={r.pf} />
                    <YesNo label="ESI" on={r.esi} />
                  </View>
                  <View style={cell(COLS[7])}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: active ? "#E4F6EC" : "#FDF0EF" }}>
                      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: active ? "#1B7A4A" : "#C2352C" }} />
                      <Text style={{ fontSize: 12, fontWeight: "800", color: active ? "#1B7A4A" : "#C2352C" }}>{r.status}</Text>
                    </View>
                  </View>
                </Pressable>
              );
            }) : (
              <View style={{ paddingVertical: 44, alignItems: "center", width: wide ? "100%" : Math.min(tableWidth, 360) }}>
                <View style={{ width: 52, height: 52, borderRadius: 17, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>
                  <Search size={21} color={bt.primary} />
                </View>
                <Text style={{ fontSize: 14.5, fontWeight: "800", color: bt.dark, marginTop: 12 }}>No employees match your filters</Text>
                <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, marginTop: 3 }}>Try another search or reset the filters.</Text>
              </View>
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );

  // phones use pull-to-refresh; the browser has no pull gesture, so it keeps the link
  const refreshLink = Platform.OS === "web" && !loading && !loadError ? (
    <Pressable onPress={() => loadList(true)} disabled={refreshing} accessibilityRole="button"
      style={{ alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 6, height: 36, paddingHorizontal: 14, borderRadius: 999, marginBottom: 24 }}>
      {refreshing ? <ActivityIndicator size="small" color={bt.primary} /> : <RefreshCw size={14} color={bt.primary} />}
      <Text style={{ fontSize: 12.5, fontWeight: "800", color: bt.primary }}>{refreshing ? "Refreshing..." : "Refresh list"}</Text>
    </Pressable>
  ) : null;

  const page = (
    <>
      {hero}
      {searchFloat}
      <View style={{ paddingHorizontal: wide ? 0 : 16 }}>
        {filtersCard}
        {sortBar}
        {table}
        {refreshLink}
      </View>
    </>
  );

  // ---------------------------------------------------------------- full-screen popups (detail, add)
  const popupHeader = (title: string, sub: string | null, onClose: () => void, icon?: React.ReactNode) => (
    <LinearGradient colors={f.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
      style={{ paddingTop: modalHeaderTop, paddingBottom: 18, paddingHorizontal: 18, overflow: "hidden" }}>
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.22), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      <View style={[{ flexDirection: "row", alignItems: "center", gap: 12 }, modalCol]}>
        {icon}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 18, fontWeight: "800", color: "#FFFFFF", letterSpacing: -0.2 }} numberOfLines={1}>{title}</Text>
          {sub ? <Text style={{ fontSize: 12.5, fontWeight: "600", color: "rgba(255,255,255,0.78)" }} numberOfLines={1}>{sub}</Text> : null}
        </View>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close"
          style={(s: any) => [{ width: 40, height: 40, borderRadius: 13, alignItems: "center", justifyContent: "center" }, glass, s.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]}>
          <X size={18} color="#FFFFFF" />
        </Pressable>
      </View>
    </LinearGradient>
  );
  const popupFooter = (children: React.ReactNode) => (
    <View style={[{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: bt.card, borderTopWidth: 1, borderTopColor: f.hairline, padding: 14, paddingBottom: 14 + insets.bottom }, f.float]}>
      <View style={[{ flexDirection: "row", gap: 10 }, modalCol]}>{children}</View>
    </View>
  );
  const note = (text: string) => (
    <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted, textAlign: "center", lineHeight: 18, paddingHorizontal: 8 }}>{text}</Text>
  );

  const detailPopup = (
    <Modal visible={openId !== null} animationType="slide" onRequestClose={closeDetail} statusBarTranslucent>
      <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
        {popupHeader(
          detail?.name || openId || "",
          `${openId ?? ""} · ${detail?.designation || "Employee"}${editing ? " · editing" : ""}`,
          closeDetail,
          <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 16, fontWeight: "800", color: bt.hero }}>{initials(detail?.name || openId)}</Text>
          </View>,
        )}

        {detailLoading ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color={bt.primary} /></View>
        ) : detailError ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 }}>
            <Text style={{ fontSize: 14, fontWeight: "800", color: bt.dark }}>Could not open this employee</Text>
            <Text style={{ fontSize: 12.5, fontWeight: "500", color: "#C2352C", textAlign: "center", marginTop: 4, marginBottom: 14 }}>{detailError}</Text>
            {btn("Try again", () => { if (openId) openDetail(openId); })}
          </View>
        ) : detail ? (
          <>
            <ScrollView contentContainerStyle={[{ padding: 16, paddingTop: 20, paddingBottom: 120 + insets.bottom }, modalCol]} keyboardShouldPersistTaps="handled">
              {SECTIONS.map(sec => (
                <View key={sec.title}>
                  <SectionTitle>{sec.title}</SectionTitle>
                  <View style={sectionCard}><View style={{ marginBottom: -1 }}>{sec.fields.map(renderField)}</View></View>
                </View>
              ))}
              {editing
                ? <PersonalEditor pd={pd} setPd={setPd} />
                : READ_ONLY_JSON.map(b => renderJsonBlock(b.title, detail[b.key]))}
              {pwInfo && openId && (
                <View>
                  <SectionTitle>Login</SectionTitle>
                  <View style={[sectionCard, { paddingVertical: 14 }]}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>
                        <KeyRound size={18} color={bt.primary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.dark }}>
                          {pwInfo.passwordSet ? "Password set" : "No password yet"}
                          {pwInfo.lockedUntil ? " • locked (wrong passwords)" : ""}
                          {pwInfo.otpLockedUntil ? " • locked (wrong OTPs)" : ""}
                        </Text>
                        <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted, marginTop: 1 }}>
                          {pwInfo.passwordSet
                            ? `Since ${String(pwInfo.passwordSetAt || "").slice(0, 16).replace("T", " ")}`
                            : "Sets it at the next login with the OTP"}
                          {typeof pwInfo.activeDevices === "number"
                            ? ` • ${pwInfo.activeDevices} signed-in device${pwInfo.activeDevices === 1 ? "" : "s"}`
                            : ""}
                        </Text>
                      </View>
                    </View>
                    {mayEdit && (
                      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 12 }}>
                        {(pwInfo.lockedUntil || pwInfo.otpLockedUntil) ? (
                          <View style={{ flexGrow: 1 }}>{btn("Unlock login", () => unlockLogin(openId), { kind: "soft", disabled: pwBusy, icon: <KeyRound size={15} color={bt.primary} /> })}</View>
                        ) : null}
                        {(pwInfo.activeDevices ?? 1) > 0 ? (
                          <View style={{ flexGrow: 1 }}>{btn("Sign out all devices", () => signOutDevices(openId), { kind: "danger", disabled: pwBusy, icon: <LogOut size={15} color="#C2352C" /> })}</View>
                        ) : null}
                        {pwBusy ? <ActivityIndicator size="small" color="#C2352C" /> : null}
                      </View>
                    )}
                  </View>
                </View>
              )}
              {note("Role is view-only here. Employees change a forgotten password themselves with \"Forgot password\" on the login screen. Work settings (shift, leave quota) are on the Add / Edit User page.")}
            </ScrollView>

            {popupFooter(
              editing ? (
                <>
                  {btn("Cancel", cancelEdit, { kind: "secondary", disabled: saving, grow: true })}
                  {btn("Save changes", save, { busy: saving, grow: true, icon: <Save size={15} color="#FFFFFF" /> })}
                </>
              ) : mayEdit ? (
                btn("Edit details", startEdit, { grow: true, icon: <Pencil size={15} color="#FFFFFF" /> })
              ) : (
                <View style={{ flex: 1, height: 46, borderRadius: 14, backgroundColor: bt.canvas, alignItems: "center", justifyContent: "center" }}>
                  <Text style={{ fontSize: 12.5, fontWeight: "700", color: bt.muted }}>View only: you cannot edit employee details</Text>
                </View>
              ),
            )}
          </>
        ) : null}
      </View>
    </Modal>
  );

  const addPopup = (
    <Modal visible={showAdd} animationType="slide" onRequestClose={() => !adding && setShowAdd(false)} statusBarTranslucent>
      <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
        {popupHeader("Add new employee", "Official, salary, address and bank details", () => !adding && setShowAdd(false),
          <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" }}>
            <UserPlus size={20} color={bt.hero} />
          </View>,
        )}
        <ScrollView contentContainerStyle={[{ padding: 16, paddingTop: 20, paddingBottom: 120 + insets.bottom }, modalCol]} keyboardShouldPersistTaps="handled">
          <SectionTitle>Employee details</SectionTitle>
          <View style={sectionCard}><View style={{ marginBottom: -1 }}>
            {ADD_FIELDS.map(fd => fd.kind === "flag" ? (
              <Pressable key={fd.key}
                onPress={() => setAddDraft(d => ({ ...d, [fd.key]: d[fd.key] === "true" ? "false" : "true" }))}
                style={[{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 13 }, rowLine]}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: bt.muted }}>{fd.label}</Text>
                <Check on={addDraft[fd.key] === "true"} />
              </Pressable>
            ) : fd.kind === "date" ? (
              <View key={fd.key} style={[{ paddingVertical: 10 }, rowLine]}>
                <Text style={{ fontSize: 12, fontWeight: "700", color: bt.muted, marginBottom: 6 }}>{fd.label}</Text>
                <DateField
                  value={addDraft[fd.key] ?? ""}
                  onChange={(v: string) => setAddDraft(d => ({ ...d, [fd.key]: v }))}
                  title={fd.label}
                  clearable
                  boxClassName="bg-brand-canvas border border-brand-border rounded-xl px-3 py-2.5"
                />
              </View>
            ) : (
              <View key={fd.key} style={[{ paddingVertical: 10 }, rowLine]}>
                <Text style={{ fontSize: 12, fontWeight: "700", color: bt.muted, marginBottom: 6 }}>{fd.label}</Text>
                <TextInput value={addDraft[fd.key] ?? ""} placeholder={fd.hint} placeholderTextColor={bt.low}
                  onChangeText={(v: string) => setAddDraft(d => ({ ...d, [fd.key]: v }))}
                  keyboardType={fd.kind === "money" ? "decimal-pad" : "default"} autoCapitalize="none"
                  style={fieldBox} />
              </View>
            ))}
</View>          </View>

          <PersonalEditor pd={addPd} setPd={setAddPd} />

          {note("Work settings are added on the Add / Edit User page. The login password is not set here.")}
        </ScrollView>
        {popupFooter(btn("Add employee", submitAdd, { busy: adding, grow: true, icon: <UserPlus size={15} color="#FFFFFF" /> }))}
      </View>
    </Modal>
  );

  const exportPopup = (
    <Modal visible={showExportModal} transparent animationType="fade" onRequestClose={() => setShowExportModal(false)} statusBarTranslucent>
      <View nativeID="paycore-themed" style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 16 }}>
        {/* backdrop is a sibling of the card, so taps inside the card never close it */}
        <Pressable onPress={() => setShowExportModal(false)} accessibilityLabel="Close"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: alpha(bt.heroDeep, 0.5) }} />
        <View style={[{ width: "100%", maxWidth: 460, maxHeight: "86%", backgroundColor: bt.card, borderRadius: RADIUS.card, overflow: "hidden" }, f.float]}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 20, paddingBottom: 16 }}>
            <LinearGradient colors={[bt.primary, bt.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
              style={[{ width: 46, height: 46, borderRadius: RADIUS.tile, alignItems: "center", justifyContent: "center" }, f.primaryGlow]}>
              <FileSpreadsheet size={20} color="#FFFFFF" />
            </LinearGradient>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 17, fontWeight: "800", color: bt.dark }}>Select columns</Text>
              <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted, marginTop: 1 }}>
                {selectedStatus === "All"
                  ? "Uses the filters you set above"
                  : "Uses department, year and salary filters. The Status filter is not applied: add the Status column to see it."}
              </Text>
            </View>
            <Pressable onPress={() => setShowExportModal(false)} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8}
              style={(s: any) => ({ width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: s.hovered ? bt.canvas : "transparent" })}>
              <X size={18} color={bt.muted} />
            </Pressable>
          </View>
          <View style={{ height: 1, backgroundColor: f.hairline }} />
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 16 }}>
            {exportColumns.map(col => (
              <Pressable key={col.key} onPress={() => toggleColumn(col.key)} accessibilityRole="checkbox" accessibilityState={{ checked: col.selected }}
                style={(s: any) => ({ flexGrow: 1, flexBasis: "45%", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8,
                  paddingVertical: 12, paddingHorizontal: 13, borderRadius: 13, borderWidth: 1,
                  borderColor: col.selected ? alpha(bt.primary, 0.35) : f.hairline, backgroundColor: col.selected ? bt.cardTint : s.hovered ? bt.canvas : bt.card })}>
                <Text style={{ fontSize: 13, fontWeight: "700", color: col.selected ? bt.primary : bt.dark, flexShrink: 1 }} numberOfLines={1}>{col.label}</Text>
                <Check on={col.selected} size={17} />
              </Pressable>
            ))}
          </ScrollView>
          <View style={{ padding: 16, paddingTop: 4 }}>
            {btn("Download Excel file", handleExport, { grow: false, icon: <Download size={15} color="#FFFFFF" /> })}
          </View>
        </View>
      </View>
    </Modal>
  );

  // ---------------------------------------------------------------- screen
  return (
    <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
      {wide ? (
        <ScreenContainer>{page}</ScreenContainer>
      ) : (
        <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: bt.primaryDark }}>
          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ flexGrow: 1, backgroundColor: bt.canvas, paddingBottom: tabSpace.contentPadding }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadList(true)} tintColor="#FFFFFF" colors={[bt.primary]} />}
          >
            {page}
          </ScrollView>
        </SafeAreaView>
      )}
      {detailPopup}
      {addPopup}
      {exportPopup}
    </View>
  );
}
