import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, TouchableOpacity, TextInput, ActivityIndicator, Alert, Platform, Modal, Switch, ScrollView, Pressable } from "react-native";
import { ChevronLeft, CalendarCheck, CheckCircle2, Clock, Gift, Layers, RefreshCw, Save, Play, Search, Users, X, Pencil } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import ScreenContainer from "../components/ScreenContainer";
import { BASE_HOST } from "../constants/config";
import { useResponsive } from "../hooks/useResponsive";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { useCanEdit } from "../services/Access";
import ViewOnlyNote, { VIEW_ONLY_MSG } from "../components/ui/ViewOnlyNote";

const API = `${BASE_HOST}/api/admin/leave-policy`;

type Policy = {
  enabled: boolean;
  mode: "FIXED" | "VARIABLE";
  effectiveFrom?: string;
  yearStartMonth: number;
  cycleMonths: number;
  credit: Record<string, number>;
  maxBalance: Record<string, number>;
  permissionHoursPerMonth?: number | null;
};
type Emp = {
  empId: string; name?: string; department?: string; status?: string;
  leaveEnabled: boolean; lastCredited?: string | null; creditOverride: Record<string, number>;
  balanceCl?: number; balanceSl?: number; balancePermissionHours?: number; lopDays?: number;
};
type EmpDetail = Emp & { creditedThisYearCl?: number; creditedThisYearSl?: number; history?: any[] };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CYCLES = [1, 2, 3, 4, 6, 12];

const notify = (t: string, m: string) => (Platform.OS === "web" ? window.alert(`${t}\n\n${m}`) : Alert.alert(t, m));
const n2 = (v?: number | null) => (v == null || isNaN(Number(v)) ? "-" : String(Number(Number(v).toFixed(2))));
const numOrNull = (s: string) => {
  const t = s.trim();
  if (!t) return null;
  const v = Number(t);
  return isNaN(v) ? NaN : v;
};
const monthNice = (ym?: string | null) => {
  if (!ym) return "-";
  const [y, m] = ym.split("-").map(Number);
  return m ? `${MONTHS[m - 1]} ${y}` : ym;
};
const nextMonth = () => {
  const d = new Date();
  d.setMonth(d.getMonth() + 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || (j && (j.success === false || j.status === "FAILED"))) throw new Error(j?.message || `Request failed (${res.status})`);
  return j;
}

const Field = ({ label, value, onChange, placeholder, hint, white }: {
  label: string; value: string; onChange: (s: string) => void; placeholder?: string; hint?: string; white?: boolean;
}) => {
  const bt = useBrand();
  return (
    <View style={{ width: "100%" }}>
      <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 7 }} numberOfLines={2}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={bt.low}
        keyboardType={Platform.OS === "web" ? "default" : "decimal-pad"}
        accessibilityLabel={label}
        style={[{ height: 46, paddingHorizontal: 14, borderRadius: 14, backgroundColor: white ? bt.card : bt.canvas, borderWidth: 1, borderColor: bt.border,
          fontSize: 14, color: bt.dark, fontFamily: fontFamilyFor(bt.font, "800"), fontWeight: "normal" }, Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null]}
      />
      {hint ? <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.low, marginTop: 5, lineHeight: 16 }}>{hint}</Text> : null}
    </View>
  );
};

const Chips = <T extends string | number>({ options, value, onChange, label }: {
  options: { v: T; l: string }[]; value: T; onChange: (v: T) => void; label: (o: { v: T; l: string }) => string;
}) => {
  const bt = useBrand();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {options.map((o) => {
        const on = value === o.v;
        return (
          <TouchableOpacity key={String(o.v)} onPress={() => onChange(o.v)} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={{ height: 36, minWidth: 46, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center",
              borderColor: on ? bt.primary : bt.border, backgroundColor: on ? bt.primary : bt.card }}>
            <Text style={{ fontSize: 12.5, fontWeight: on ? "900" : "700", color: on ? "#FFFFFF" : bt.muted }}>{label(o)}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

// Admin: company leave policy (FIXED yearly / VARIABLE cycle credit) and each employee's leave switch, own credit and balances.
export default function LeavePolicyScreen({ navigation }: { navigation?: any }) {
  const { isWebDesktop } = useResponsive();
  const bt = useBrand();
  const fin = finish(bt);
  const tabSpace = useTabBarSpace();
  const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("AdminHub"));
  // Company Settings > Modules & Access: VIEW = see the policy and balances, EDIT = change them
  const mayEdit = useCanEdit("LEAVE_POLICY");
  const blocked = () => { notify("View only", VIEW_ONLY_MSG); };

  // ---- policy form
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [currentCycle, setCurrentCycle] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [mode, setMode] = useState<"FIXED" | "VARIABLE">("VARIABLE");
  const [effectiveFrom, setEffectiveFrom] = useState(nextMonth());
  const [yearStart, setYearStart] = useState(1);
  const [cycleMonths, setCycleMonths] = useState(3);
  const [cl, setCl] = useState("");
  const [sl, setSl] = useState("");
  const [el, setEl] = useState("");
  const [maxCl, setMaxCl] = useState("");
  const [maxSl, setMaxSl] = useState("");
  const [permHours, setPermHours] = useState("");
  const [runResult, setRunResult] = useState<Record<string, number> | null>(null);

  // ---- employees
  const [emps, setEmps] = useState<Emp[]>([]);
  const [query, setQuery] = useState("");
  const [busyEmp, setBusyEmp] = useState<string | null>(null);
  const [editing, setEditing] = useState<EmpDetail | null>(null);
  const [eCl, setECl] = useState("");
  const [eSl, setESl] = useState("");
  const [ePerm, setEPerm] = useState("");
  const [oCl, setOCl] = useState("");
  const [oSl, setOSl] = useState("");

  const applyPolicy = (p: Policy, cycle: string | null) => {
    setEnabled(!!p.enabled);
    setMode(p.mode === "FIXED" ? "FIXED" : "VARIABLE");
    setEffectiveFrom(p.effectiveFrom || nextMonth());
    setYearStart(p.yearStartMonth || 1);
    setCycleMonths(p.mode === "FIXED" ? 3 : p.cycleMonths || 1);
    setCl(p.credit?.CL != null ? String(p.credit.CL) : "");
    setSl(p.credit?.SL != null ? String(p.credit.SL) : "");
    setEl("");
    setMaxCl(p.maxBalance?.CL != null ? String(p.maxBalance.CL) : "");
    setMaxSl(p.maxBalance?.SL != null ? String(p.maxBalance.SL) : "");
    setPermHours(p.permissionHoursPerMonth != null ? String(p.permissionHoursPerMonth) : "");
    setCurrentCycle(cycle);
  };

  // true only after the company's saved policy really loaded: Save never overwrites it with the empty defaults
  const [policyLoaded, setPolicyLoaded] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // policy and employee list load separately: one failing does not hide the other
      const [p, e] = await Promise.allSettled([call(API), call(`${API}/employees`)]);
      if (p.status === "fulfilled") {
        applyPolicy(p.value.policy as Policy, p.value.currentCycle ?? null);
        setPolicyLoaded(true);
      }
      if (e.status === "fulfilled") setEmps(Array.isArray(e.value) ? e.value : []);
      const failed = p.status === "rejected" ? p.reason : e.status === "rejected" ? e.reason : null;
      if (failed) notify("Could not load", failed?.message || "Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!mayEdit) { blocked(); return; }
    if (!policyLoaded) {
      notify("Policy not loaded", "The saved leave policy could not be loaded, so saving now could overwrite it. Pull down / reload the page and try again.");
      return;
    }
    const vals = { cl: numOrNull(cl), sl: numOrNull(sl), el: numOrNull(el), maxCl: numOrNull(maxCl), maxSl: numOrNull(maxSl), perm: numOrNull(permHours) };
    if (Object.values(vals).some((v) => typeof v === "number" && isNaN(v))) {
      notify("Check the numbers", "Credits, caps and hours must be numbers (for example 3 or 0.5).");
      return;
    }
    if (!/^\d{4}-\d{2}$/.test(effectiveFrom.trim())) {
      notify("Start month", "Starts from must be a month like 2027-01.");
      return;
    }
    const credit: Record<string, number> = {};
    if (vals.cl != null) credit.CL = vals.cl;
    if (vals.sl != null) credit.SL = vals.sl;
    if (vals.el != null) credit.EL = vals.el;
    const maxBalance: Record<string, number> = {};
    if (vals.maxCl != null) maxBalance.CL = vals.maxCl;
    if (vals.maxSl != null) maxBalance.SL = vals.maxSl;
    const body: any = {
      enabled, mode, effectiveFrom: effectiveFrom.trim(), yearStartMonth: yearStart,
      cycleMonths: mode === "FIXED" ? 12 : cycleMonths, credit, maxBalance,
    };
    if (vals.perm != null) body.permissionHoursPerMonth = vals.perm;

    const run = async () => {
      setSaving(true);
      try {
        const j = await call(API, { method: "PUT", body: JSON.stringify(body) });
        notify("Saved", j.message || "Leave policy saved.");
        await load();
      } catch (err: any) {
        notify("Not saved", err.message);
      } finally {
        setSaving(false);
      }
    };
    const warn = enabled
      ? `From ${monthNice(effectiveFrom)}, CL and SL balances are set by this policy. Balances from before are not carried over.\n\nSave the policy?`
      : "Save the policy (switched off: nothing is credited)?";
    if (Platform.OS === "web") { if (window.confirm(warn)) run(); }
    else Alert.alert("Save leave policy", warn, [{ text: "Cancel", style: "cancel" }, { text: "Save", onPress: run }]);
  };

  const runCredit = async () => {
    if (!mayEdit) { blocked(); return; }
    setRunning(true);
    try {
      const j = await call(`${API}/run-credit`, { method: "POST" });
      setRunResult(j.counts || {});
      await load();
    } catch (err: any) {
      notify("Credit not run", err.message);
    } finally {
      setRunning(false);
    }
  };

  const toggleLeave = async (e: Emp, on: boolean) => {
    if (!mayEdit) { blocked(); return; }
    setBusyEmp(e.empId);
    try {
      const j = await call(`${API}/employees/${encodeURIComponent(e.empId)}`, { method: "PUT", body: JSON.stringify({ leaveEnabled: on }) });
      setEmps((list) => list.map((x) => (x.empId === e.empId ? { ...x, leaveEnabled: on } : x)));
      if (on && j.message && j.message !== "Saved.") notify("Leave enabled", j.message);
    } catch (err: any) {
      notify("Not saved", err.message);
    } finally {
      setBusyEmp(null);
    }
  };

  const openEdit = async (e: Emp) => {
    setBusyEmp(e.empId);
    try {
      const d: EmpDetail = await call(`${API}/employees/${encodeURIComponent(e.empId)}`);
      setEditing({ ...e, ...d });
      setECl(d.balanceCl != null ? String(Number(d.balanceCl)) : "");
      setESl(d.balanceSl != null ? String(Number(d.balanceSl)) : "");
      setEPerm(d.balancePermissionHours != null ? String(Number(d.balancePermissionHours)) : "");
      setOCl(d.creditOverride?.CL != null ? String(d.creditOverride.CL) : "");
      setOSl(d.creditOverride?.SL != null ? String(d.creditOverride.SL) : "");
    } catch (err: any) {
      notify("Could not open", err.message);
    } finally {
      setBusyEmp(null);
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    if (!mayEdit) { blocked(); return; }
    const v = { cl: numOrNull(eCl), sl: numOrNull(eSl), perm: numOrNull(ePerm), ocl: numOrNull(oCl), osl: numOrNull(oSl) };
    if (Object.values(v).some((x) => typeof x === "number" && isNaN(x))) {
      notify("Check the numbers", "Balances and credits must be numbers.");
      return;
    }
    const creditOverride: Record<string, number> = {};
    if (v.ocl != null) creditOverride.CL = v.ocl;
    if (v.osl != null) creditOverride.SL = v.osl;
    const body: any = { creditOverride };
    if (v.cl != null) body.balanceCl = v.cl;
    if (v.sl != null) body.balanceSl = v.sl;
    if (v.perm != null) body.balancePermissionHours = v.perm;
    setBusyEmp(editing.empId);
    try {
      await call(`${API}/employees/${encodeURIComponent(editing.empId)}`, { method: "PUT", body: JSON.stringify(body) });
      setEditing(null);
      await load();
    } catch (err: any) {
      notify("Not saved", err.message);
    } finally {
      setBusyEmp(null);
    }
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? emps.filter((e) => `${e.empId} ${e.name || ""} ${e.department || ""}`.toLowerCase().includes(q)) : emps;
  }, [emps, query]);

  const wide = isWebDesktop;
  const creditLabel = mode === "FIXED" ? "per year" : cycleMonths === 1 ? "per month" : `every ${cycleMonths} months`;
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const switchProps = (on: string = bt.primary) => ({ trackColor: { true: on, false: alpha(bt.muted, 0.35) }, thumbColor: "#FFFFFF", ...(Platform.OS === "web" ? ({ activeThumbColor: "#FFFFFF" } as any) : {}) });
  const label = { fontSize: 11, fontWeight: "800" as const, color: bt.muted, textTransform: "uppercase" as const, letterSpacing: 0.7, marginBottom: 8 };
  const hint = { fontSize: 11.5, fontWeight: "600" as const, color: bt.low, marginTop: 6, lineHeight: 16 };
  const leaveOn = emps.filter((e) => e.leaveEnabled).length;
  const fieldBasis = wide ? "30%" : "45%";

  // ---------------------------------------------------------------- hero
  const backBtn = navigation ? (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"
      style={(s: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass,
        s.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  ) : null;
  const refreshBtn = (
    <Pressable onPress={load} accessibilityRole="button" accessibilityLabel="Refresh"
      style={(s: any) => [{ height: wide ? 44 : 40, paddingHorizontal: wide ? 14 : 0, width: wide ? undefined : 40, borderRadius: 13, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 }, glass,
        s.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]}>
      {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : <RefreshCw size={16} color="#FFFFFF" />}
      {wide ? <Text style={{ fontSize: 13, fontWeight: "800", color: "#FFFFFF" }}>Refresh</Text> : null}
    </Pressable>
  );
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>Leave policy</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={2}>
        {wide ? "Yearly or cycle leave credit, and each employee's leave" : "Leave credit and each employee's leave"}
      </Text>
    </View>
  );
  const hero = (
    <LinearGradient colors={fin.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
      style={wide
        ? { borderRadius: 28, paddingTop: 26, paddingBottom: 92, paddingHorizontal: 26, overflow: "hidden" }
        : { paddingTop: 14, paddingBottom: 84, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }}>
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      {wide ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          {backBtn}
          {heroTitle}
          {refreshBtn}
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}>
            {backBtn}
            <View style={{ flex: 1 }} />
            {refreshBtn}
          </View>
          <View style={{ marginTop: 16 }}>{heroTitle}</View>
        </>
      )}
    </LinearGradient>
  );

  const Stat = ({ icon: Icon, color, value, sub }: { icon: any; color: string; value: string; sub: string }) => (
    <View style={{ flexGrow: 1, flexBasis: wide ? 0 : "40%", minWidth: 0, flexDirection: "row", alignItems: "center", gap: 11 }}>
      <View style={{ width: wide ? 44 : 38, height: wide ? 44 : 38, borderRadius: 13, backgroundColor: alpha(color, 0.12), alignItems: "center", justifyContent: "center" }}>
        <Icon size={wide ? 19 : 17} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: wide ? 17 : 15, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{value}</Text>
        <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.muted }} numberOfLines={1}>{sub}</Text>
      </View>
    </View>
  );
  const summary = (
    <View style={[card, fin.float, { marginTop: wide ? -64 : -60, padding: wide ? 18 : 16, flexDirection: "row", flexWrap: "wrap", rowGap: 14, columnGap: wide ? 18 : 12 }]}>
      <Stat icon={CalendarCheck} color={enabled ? "#15803D" : bt.muted} value={enabled ? "Policy on" : "Policy off"} sub={enabled ? `Cycle ${monthNice(currentCycle)}` : "Not credited automatically"} />
      <Stat icon={Layers} color={bt.primary} value={mode === "FIXED" ? "Fixed" : "Variable"} sub={mode === "FIXED" ? "Yearly quota" : `Every ${cycleMonths} month${cycleMonths === 1 ? "" : "s"}`} />
      <Stat icon={Gift} color="#D97706" value={`CL ${cl || 0} · SL ${sl || 0}`} sub={creditLabel} />
      <Stat icon={Users} color="#0E9F6E" value={`${leaveOn}/${emps.length}`} sub={wide ? "Employees with leave on" : "With leave on"} />
    </View>
  );

  // ---------------------------------------------------------------- policy card
  const typeCard = (v: "FIXED" | "VARIABLE", title: string, desc: string) => {
    const on = mode === v;
    return (
      <Pressable key={v} onPress={() => setMode(v)} accessibilityRole="radio" accessibilityState={{ checked: on }}
        style={(s: any) => ({ flexGrow: 1, flexBasis: wide ? 0 : "100%", flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 14, borderRadius: 16, borderWidth: on ? 1.5 : 1,
          borderColor: on ? bt.primary : bt.border, backgroundColor: on ? alpha(bt.primary, 0.05) : s.hovered ? bt.canvas : bt.card })}>
        <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, marginTop: 1, alignItems: "center", justifyContent: "center", borderColor: on ? bt.primary : bt.low }}>
          {on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: bt.primary }} />}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }}>{title}</Text>
          <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 2, lineHeight: 17 }}>{desc}</Text>
        </View>
      </Pressable>
    );
  };

  const policyCard = (
    <View style={[card, { padding: wide ? 22 : 16, gap: 20 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
          <CalendarCheck size={19} color={bt.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16.5, fontWeight: "900", color: bt.dark }}>Company leave policy</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: enabled ? bt.muted : "#B45309", marginTop: 2 }}>
            {enabled ? `On · current cycle: ${monthNice(currentCycle)}` : "Off · leave balances are not credited automatically"}
          </Text>
        </View>
        {loading ? <ActivityIndicator size="small" color={bt.primary} /> : (
          <Switch value={enabled} onValueChange={setEnabled} disabled={!mayEdit} accessibilityLabel="Company leave policy on or off" {...switchProps()} />
        )}
      </View>
      <View style={{ height: 1, backgroundColor: alpha(bt.hero, 0.07), marginTop: -4 }} />

      <View>
        <Text style={label}>Type</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {typeCard("FIXED", "Fixed (yearly quota)", "The whole year's leave is given at the start of the leave year.")}
          {typeCard("VARIABLE", "Variable (credit every cycle)", "Leave is added at the start of every cycle; unused leave carries on.")}
        </View>
      </View>

      <View style={{ flexDirection: wide ? "row" : "column", gap: wide ? 18 : 20 }}>
        <View style={{ width: wide ? 220 : "100%" }}>
          <Field label="Starts from (month)" value={effectiveFrom} onChange={setEffectiveFrom} placeholder="2027-01"
            hint="The first credit is in this month. Balances from before are not carried over." />
        </View>
        <View style={{ flex: wide ? 1 : undefined }}>
          <Text style={label}>Leave year starts in</Text>
          <Chips options={MONTHS.map((l, i) => ({ v: i + 1, l }))} value={yearStart} onChange={setYearStart} label={(o) => o.l} />
          <Text style={hint}>Balances start again in this month every year.</Text>
        </View>
      </View>

      {mode === "VARIABLE" && (
        <View>
          <Text style={label}>Credit every</Text>
          <Chips options={CYCLES.map((c) => ({ v: c, l: c === 1 ? "1 month" : `${c} months` }))} value={cycleMonths} onChange={setCycleMonths} label={(o) => o.l} />
          <Text style={hint}>Credited at the start of each cycle. Unused leave carries to the next cycle of the same leave year.</Text>
        </View>
      )}

      <View style={{ padding: wide ? 16 : 14, borderRadius: 18, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border }}>
        <Text style={[label, { marginBottom: 12 }]}>Credit and limits</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 14 }}>
          <View style={{ flexGrow: 1, flexBasis: fieldBasis }}><Field label={`CL ${creditLabel}`} value={cl} onChange={setCl} placeholder="0" white /></View>
          <View style={{ flexGrow: 1, flexBasis: fieldBasis }}><Field label={`SL ${creditLabel}`} value={sl} onChange={setSl} placeholder="0" white /></View>
          <View style={{ flexGrow: 1, flexBasis: fieldBasis }}><Field label={`EL ${creditLabel}`} value={el} onChange={setEl} placeholder="0" hint="Added to SL (only CL and SL are kept)." white /></View>
          <View style={{ flexGrow: 1, flexBasis: fieldBasis }}><Field label="Max CL balance" value={maxCl} onChange={setMaxCl} placeholder="No limit" white /></View>
          <View style={{ flexGrow: 1, flexBasis: fieldBasis }}><Field label="Max SL balance" value={maxSl} onChange={setMaxSl} placeholder="No limit" white /></View>
          <View style={{ flexGrow: 1, flexBasis: fieldBasis }}><Field label="Permission hours / month" value={permHours} onChange={setPermHours} placeholder="Each employee's own"
            hint="Reset on the 1st of each month." white /></View>
        </View>
      </View>

      <View style={{ gap: 10 }}>
        {!mayEdit ? <ViewOnlyNote /> : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <TouchableOpacity onPress={save} disabled={saving} accessibilityRole="button"
              style={[{ flexGrow: wide ? 0 : 1, height: 46, paddingHorizontal: 20, borderRadius: 14, backgroundColor: bt.primary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: saving ? 0.6 : 1 }, fin.primaryGlow]}>
              {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Save size={15} color="#FFFFFF" />}
              <Text style={{ fontSize: 13.5, fontWeight: "900", color: "#FFFFFF" }}>Save policy</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={runCredit} disabled={running || !enabled} accessibilityRole="button"
              style={{ flexGrow: wide ? 0 : 1, height: 46, paddingHorizontal: 18, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.card, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: running || !enabled ? 0.5 : 1 }}>
              {running ? <ActivityIndicator size="small" color={bt.primary} /> : <Play size={15} color={bt.primary} />}
              <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.primary }}>Run credit now</Text>
            </TouchableOpacity>
          </View>
        )}
        <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
          <Clock size={13} color={bt.low} style={{ marginTop: 2 }} />
          <Text style={{ flex: 1, fontSize: 12, fontWeight: "600", color: bt.muted, lineHeight: 17 }}>
            Credit runs by itself every day at 00:05. A cycle is never credited twice, so running it again is safe.
          </Text>
        </View>
        {runResult && (
          <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-start", paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: alpha("#15803D", 0.08) }}>
            <CheckCircle2 size={15} color="#15803D" style={{ marginTop: 1 }} />
            <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "800", color: "#15803D", lineHeight: 18 }}>
              Result: {Object.entries(runResult).map(([k, v]) => `${k.replace(/_/g, " ").toLowerCase()}: ${v}`).join(" · ") || "nothing to do"}
            </Text>
          </View>
        )}
      </View>
    </View>
  );

  // ---------------------------------------------------------------- employees
  const Bal = ({ k, v, unit = "" }: { k: string; v?: number; unit?: string }) => (
    <View style={{ height: 26, paddingHorizontal: 9, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border }}>
      <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted }}>{k}</Text>
      <Text style={{ fontSize: 12, fontWeight: "900", color: bt.dark }}>{n2(v)}{unit}</Text>
    </View>
  );
  const avatar = (e: Emp) => (
    <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontSize: 14, fontWeight: "900", color: bt.primary }}>{(e.name || e.empId || "?").charAt(0).toUpperCase()}</Text>
    </View>
  );
  const leaveSwitch = (e: Emp) => (
    <View style={{ alignItems: "center", minWidth: 64 }}>
      {busyEmp === e.empId ? <View style={{ height: 31, justifyContent: "center" }}><ActivityIndicator size="small" color={bt.primary} /></View> : (
        <Switch value={e.leaveEnabled} onValueChange={(v) => toggleLeave(e, v)} disabled={!mayEdit} accessibilityLabel={`Leave for ${e.name || e.empId}`} {...switchProps("#059669")} />
      )}
      <Text style={{ fontSize: 10.5, fontWeight: "800", color: e.leaveEnabled ? "#059669" : bt.muted, marginTop: 2 }}>{e.leaveEnabled ? "Leave on" : "Leave off"}</Text>
    </View>
  );
  const editBtn = (e: Emp) => (
    <Pressable onPress={() => openEdit(e)} accessibilityRole="button" accessibilityLabel={`Edit ${e.name || e.empId}`}
      style={(s: any) => ({ width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: bt.border,
        backgroundColor: s.hovered ? alpha(bt.primary, 0.08) : bt.canvas })}>
      <Pencil size={15} color={bt.primary} />
    </Pressable>
  );
  const subLine = (e: Emp) => `${e.empId}${e.department ? ` · ${e.department}` : ""}${e.status && e.status.toUpperCase() !== "ACTIVE" ? ` · ${e.status}` : ""}`;

  const th = { fontSize: 11, fontWeight: "900" as const, color: "#FFFFFF", textTransform: "uppercase" as const, letterSpacing: 0.6 };
  const empTable = (
    <View style={{ borderRadius: 18, overflow: "hidden", borderWidth: 1, borderColor: alpha(bt.hero, 0.08) }}>
      <View style={{ flexDirection: "row", alignItems: "center", height: 44, paddingHorizontal: 16, backgroundColor: bt.hero, gap: 12 }}>
        <Text style={[th, { flex: 2.4 }]}>Employee</Text>
        <Text style={[th, { width: 70, textAlign: "center" }]}>CL</Text>
        <Text style={[th, { width: 70, textAlign: "center" }]}>SL</Text>
        <Text style={[th, { width: 90, textAlign: "center" }]}>Permission</Text>
        <Text style={[th, { flex: 1.2 }]}>Last credited</Text>
        <Text style={[th, { width: 80, textAlign: "center" }]}>Leave</Text>
        <View style={{ width: 38 }} />
      </View>
      {shown.map((e, i) => (
        <View key={e.empId} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10,
          backgroundColor: i % 2 ? alpha(bt.primary, 0.025) : bt.card, borderTopWidth: i ? 1 : 0, borderTopColor: alpha(bt.hero, 0.06) }}>
          <View style={{ flex: 2.4, flexDirection: "row", alignItems: "center", gap: 11, minWidth: 0 }}>
            {avatar(e)}
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text style={{ fontSize: 13.5, fontWeight: "900", color: bt.dark, flexShrink: 1 }} numberOfLines={1}>{e.name || e.empId}</Text>
                {Object.keys(e.creditOverride || {}).length ? (
                  <View style={{ height: 18, paddingHorizontal: 6, borderRadius: 5, justifyContent: "center", backgroundColor: alpha("#D97706", 0.12) }}>
                    <Text style={{ fontSize: 10, fontWeight: "900", color: "#B45309" }}>Own credit</Text>
                  </View>
                ) : null}
              </View>
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted }} numberOfLines={1}>{subLine(e)}</Text>
            </View>
          </View>
          <Text style={{ width: 70, textAlign: "center", fontSize: 13.5, fontWeight: "900", color: bt.dark }}>{n2(e.balanceCl)}</Text>
          <Text style={{ width: 70, textAlign: "center", fontSize: 13.5, fontWeight: "900", color: bt.dark }}>{n2(e.balanceSl)}</Text>
          <Text style={{ width: 90, textAlign: "center", fontSize: 13.5, fontWeight: "900", color: bt.dark }}>{n2(e.balancePermissionHours)}h</Text>
          <Text style={{ flex: 1.2, fontSize: 12.5, fontWeight: "700", color: bt.muted }}>{e.lastCredited ? monthNice(e.lastCredited) : "-"}</Text>
          <View style={{ width: 80, alignItems: "center" }}>{leaveSwitch(e)}</View>
          {editBtn(e)}
        </View>
      ))}
    </View>
  );
  const empCards = (
    <View style={{ gap: 10 }}>
      {shown.map((e) => (
        <View key={e.empId} style={{ padding: 14, borderRadius: 18, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.card, gap: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 11 }}>
            {avatar(e)}
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark, flexShrink: 1 }} numberOfLines={1}>{e.name || e.empId}</Text>
                {Object.keys(e.creditOverride || {}).length ? (
                  <View style={{ height: 18, paddingHorizontal: 6, borderRadius: 5, justifyContent: "center", backgroundColor: alpha("#D97706", 0.12) }}>
                    <Text style={{ fontSize: 10, fontWeight: "900", color: "#B45309" }}>Own credit</Text>
                  </View>
                ) : null}
              </View>
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted }} numberOfLines={1}>{subLine(e)}</Text>
            </View>
            {leaveSwitch(e)}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <Bal k="CL" v={e.balanceCl} />
            <Bal k="SL" v={e.balanceSl} />
            <Bal k="Perm" v={e.balancePermissionHours} unit="h" />
            <View style={{ flex: 1 }} />
            {editBtn(e)}
          </View>
          {e.lastCredited ? <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.low, marginTop: -4 }}>Credited {monthNice(e.lastCredited)}</Text> : null}
        </View>
      ))}
    </View>
  );

  const employeesCard = (
    <View style={[card, { padding: wide ? 22 : 16, gap: 14 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: alpha("#0E9F6E", 0.12), alignItems: "center", justifyContent: "center" }}>
          <Users size={19} color="#0E9F6E" />
        </View>
        <View style={{ flex: 1, minWidth: 140 }}>
          <Text style={{ fontSize: 16.5, fontWeight: "900", color: bt.dark }}>Employees</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 2 }}>{shown.length} shown · {leaveOn} with leave on</Text>
        </View>
        <View style={{ width: wide ? 340 : "100%", flexDirection: "row", alignItems: "center", height: 46, paddingHorizontal: 14, borderRadius: 14, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, gap: 9 }}>
          <Search size={16} color={bt.muted} />
          <TextInput value={query} onChangeText={setQuery} placeholder="Search by name, ID or department" placeholderTextColor={bt.low}
            style={[{ flex: 1, minWidth: 0, height: 44, fontSize: 14, color: bt.dark, fontFamily: fontFamilyFor(bt.font, "700"), fontWeight: "normal" }, Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null]} />
          {query ? (
            <Pressable onPress={() => setQuery("")} accessibilityLabel="Clear search" hitSlop={8}><X size={15} color={bt.muted} /></Pressable>
          ) : null}
        </View>
      </View>
      {shown.length === 0 && !loading ? (
        <View style={{ paddingVertical: 28, alignItems: "center", borderRadius: 16, backgroundColor: bt.canvas }}>
          <Text style={{ fontSize: 13, fontWeight: "700", color: bt.muted }}>No employees.</Text>
        </View>
      ) : wide ? empTable : empCards}
    </View>
  );

  const content = (
    <View style={{ gap: 18, paddingBottom: 24 }}>
      {summary}
      {policyCard}
      {employeesCard}
    </View>
  );

  return (
    <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
      {wide ? (
        <ScreenContainer webMaxWidth={1100}>
          {hero}
          {content}
        </ScreenContainer>
      ) : (
        <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: bt.primaryDark }}>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ flexGrow: 1, backgroundColor: bt.canvas, paddingBottom: tabSpace.contentPadding }}>
            {hero}
            <View style={{ paddingHorizontal: 16 }}>{content}</View>
          </ScrollView>
        </SafeAreaView>
      )}

      {/* ================= edit one employee ================= */}
      <Modal visible={!!editing} transparent animationType="fade" onRequestClose={() => setEditing(null)}>
        <View nativeID="paycore-themed" style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 16 }}>
          <Pressable style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: alpha(bt.heroDeep, 0.5) }} onPress={() => setEditing(null)} accessibilityLabel="Close" />
          <View style={[{ width: "100%", maxWidth: 520, maxHeight: "90%", backgroundColor: bt.card, borderRadius: 24, borderWidth: 1, borderColor: alpha(bt.hero, 0.08), padding: 22 }, fin.float]}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 16 }}>
              {editing ? avatar(editing) : null}
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: "900", color: bt.dark }}>{editing?.name || editing?.empId}</Text>
                <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 2, lineHeight: 17 }}>
                  {editing?.empId} · credited this year: CL {n2(editing?.creditedThisYearCl)}, SL {n2(editing?.creditedThisYearSl)} · LOP {n2(editing?.lopDays)}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setEditing(null)} accessibilityLabel="Close" hitSlop={8}
                style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, alignItems: "center", justifyContent: "center" }}>
                <X size={16} color={bt.muted} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 18 }}>
              <View>
                <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark, marginBottom: 10 }}>Balances now</Text>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ flex: 1 }}><Field label="CL" value={eCl} onChange={setECl} /></View>
                  <View style={{ flex: 1 }}><Field label="SL" value={eSl} onChange={setESl} /></View>
                  <View style={{ flex: 1 }}><Field label="Permission h" value={ePerm} onChange={setEPerm} /></View>
                </View>
              </View>
              <View>
                <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }}>Own credit (instead of the company credit)</Text>
                <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 2, marginBottom: 10 }}>Leave empty to use the company credit.</Text>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ flex: 1 }}><Field label={`CL ${creditLabel}`} value={oCl} onChange={setOCl} placeholder="Company" /></View>
                  <View style={{ flex: 1 }}><Field label={`SL ${creditLabel}`} value={oSl} onChange={setOSl} placeholder="Company" /></View>
                </View>
              </View>
              {Array.isArray(editing?.history) && editing!.history!.length > 0 && (
                <View>
                  <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark, marginBottom: 8 }}>Latest credits</Text>
                  <View style={{ borderRadius: 14, borderWidth: 1, borderColor: bt.border, overflow: "hidden" }}>
                    {editing!.history!.map((h: any, i: number) => (
                      <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 9, borderTopWidth: i ? 1 : 0, borderTopColor: alpha(bt.hero, 0.06) }}>
                        <Text style={{ width: 70, fontSize: 12, fontWeight: "800", color: bt.dark }}>{monthNice(h.cycle_key)}</Text>
                        <Text style={{ width: 30, fontSize: 12, fontWeight: "900", color: bt.primary }}>{h.leave_type}</Text>
                        <Text style={{ flex: 1, fontSize: 12, fontWeight: "600", color: bt.muted }}>{n2(h.before_bal)} → {n2(h.after_bal)}</Text>
                        <Text style={{ fontSize: 12, fontWeight: "900", color: Number(h.is_reset) ? bt.muted : "#15803D" }}>{Number(h.is_reset) ? "New start" : `+${n2(h.credited)}`}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}
            </ScrollView>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 18 }}>
              <TouchableOpacity onPress={() => setEditing(null)} accessibilityRole="button"
                style={{ height: 46, paddingHorizontal: 18, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.card, justifyContent: "center", flexGrow: wide ? 0 : 1, alignItems: "center" }}>
                <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.muted }}>Cancel</Text>
              </TouchableOpacity>
              {mayEdit && (
                <TouchableOpacity onPress={saveEdit} disabled={busyEmp === editing?.empId} accessibilityRole="button"
                  style={[{ height: 46, paddingHorizontal: 20, borderRadius: 14, backgroundColor: bt.primary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, flexGrow: wide ? 0 : 1 }, fin.primaryGlow]}>
                  {busyEmp === editing?.empId ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Save size={15} color="#FFFFFF" />}
                  <Text style={{ fontSize: 13.5, fontWeight: "900", color: "#FFFFFF" }}>Save</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
