import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, TextInput, ActivityIndicator, Alert, Platform, Modal, Linking, Pressable, ScrollView } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { ChevronLeft, Database, Trash2, Download, RefreshCw, Lock, CheckCircle2, AlertTriangle, X, MapPin, Fingerprint, CalendarDays, CalendarClock, Archive, Info, ShieldCheck, FileSpreadsheet, FileCode2 } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import ScreenContainer from "../components/ScreenContainer";
import { BASE_HOST } from "../constants/config";
import { withAuthToken } from "../services/apiAuth";
import { UserSession } from "../services/UserSession";
import { useResponsive } from "../hooks/useResponsive";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { useCanEdit } from "../services/Access";
import ViewOnlyNote, { VIEW_ONLY_MSG } from "../components/ui/ViewOnlyNote";

const API = `${BASE_HOST}/api/admin/retention`;

type Dataset = "LOCATION" | "PUNCH";
type MonthRow = {
  month: string; label: string; confirmText: string; rows: number; people: number; points: number;
  deletable: boolean; lockedReason?: string | null;
};
type Job = {
  id: number; dataset: Dataset; month: string; mode: "MANUAL" | "AUTO"; status: "RUNNING" | "DONE" | "FAILED";
  step?: string; rowsFound?: number; rowsDeleted?: number; points?: number;
  hasExcel?: boolean; excelBytes?: number; hasSql?: boolean; sqlBytes?: number;
  message?: string; startedBy?: string; startedAt?: string; finishedAt?: string;
};

const notify = (t: string, m: string) => (Platform.OS === "web" ? window.alert(`${t}\n\n${m}`) : Alert.alert(t, m));
const mb = (b?: number) => (b == null ? "-" : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / (1024 * 1024)).toFixed(1)} MB`);
const num = (n?: number) => Number(n || 0).toLocaleString("en-IN");
const when = (s?: string) => {
  if (!s) return "-";
  const d = new Date(s.replace(" ", "T"));
  return isNaN(d.getTime()) ? s : d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
};
const monthNice = (ym: string) => {
  const d = new Date(`${ym}-01T00:00:00`);
  return isNaN(d.getTime()) ? ym : d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
};

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || (j && j.success === false)) throw new Error(j?.message || `Request failed (${res.status})`);
  return j;
}

// Admin only: old location traces / raw punch events -> backup to S3 (Excel + SQL) and delete, by whole month.
export default function DataRetentionScreen({ navigation }: { navigation?: any }) {
  const { isWebDesktop } = useResponsive();
  const bt = useBrand();
  const fin = finish(bt);
  const tabSpace = useTabBarSpace();
  const adminEmpId = String(UserSession.empId || "");
  const q = `adminEmpId=${encodeURIComponent(adminEmpId)}`;
  const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("AdminHub"));
  // Company Settings > Modules & Access: VIEW = see months and download backups, EDIT = backup & delete
  const mayEdit = useCanEdit("DATA_BACKUPS");

  const [dataset, setDataset] = useState<Dataset>("LOCATION");
  const [info, setInfo] = useState<any>(null);
  const [months, setMonths] = useState<MonthRow[]>([]);
  const [backups, setBackups] = useState<Job[]>([]);
  const [loading, setLoading] = useState(false);
  const [confirmFor, setConfirmFor] = useState<MonthRow | null>(null);
  const [typed, setTyped] = useState("");
  const [job, setJob] = useState<Job | null>(null);
  const pollRef = useRef<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [m, b] = await Promise.all([
        call(`${API}/months?dataset=${dataset}&${q}`),
        call(`${API}/backups?dataset=${dataset}&${q}`),
      ]);
      setInfo(m);
      setMonths(Array.isArray(m?.months) ? m.months : []);
      setBackups(Array.isArray(b) ? b : []);
    } catch (e: any) {
      notify("Could not load", e.message);
    } finally {
      setLoading(false);
    }
  }, [dataset, q]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => () => clearInterval(pollRef.current), []);

  const poll = (id: number) => {
    clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      try {
        const j: Job = await call(`${API}/jobs/${id}?${q}`);
        setJob(j);
        if (j.status !== "RUNNING") {
          clearInterval(pollRef.current);
          load();
        }
      } catch {
        /* keep polling; a slow server answers later */
      }
    }, 2000);
  };

  const startDelete = async () => {
    if (!confirmFor) return;
    if (!mayEdit) { notify("View only", VIEW_ONLY_MSG); return; }
    if (typed.trim().toUpperCase() !== confirmFor.confirmText) {
      notify("Type to confirm", `Type ${confirmFor.confirmText} exactly to confirm.`);
      return;
    }
    try {
      const j: Job = await call(`${API}/delete?${q}`, {
        method: "POST",
        body: JSON.stringify({ dataset, month: confirmFor.month, confirm: typed.trim(), adminEmpId }),
      });
      setConfirmFor(null);
      setTyped("");
      setJob(j);
      poll(j.id);
    } catch (e: any) {
      notify("Could not start", e.message);
    }
  };

  const download = async (b: Job, type: "excel" | "sql") => {
    const url = withAuthToken(`${API}/backups/${b.id}/file?type=${type}&${q}`);
    if (Platform.OS === "web") {
      window.open(url, "_blank");
      return;
    }
    try {
      // token in the link, not a header: the server redirects to S3, which must not get our login header
      const name = `${dataset === "LOCATION" ? "LocationTracking" : "PunchEvents"}_${b.month}.${type === "sql" ? "sql" : "xlsx"}`;
      const out = await FileSystem.downloadAsync(url, `${FileSystem.cacheDirectory}${Date.now()}_${name}`);
      if (out.status !== 200) throw new Error(`HTTP ${out.status}`);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(out.uri, { dialogTitle: name });
      else await Linking.openURL(url);
    } catch (e: any) {
      notify("Download failed", e?.message || "Try again");
    }
  };

  const running = job?.status === "RUNNING" || !!info?.running;

  // ---------------------------------------------------------------- derived
  const isLoc = dataset === "LOCATION";
  const totalRows = months.reduce((a, m) => a + Number(isLoc ? m.points || 0 : m.rows || 0), 0);
  const deletableCount = months.filter((m) => m.deletable).length;
  const backupsDone = backups.filter((b) => b.status === "DONE").length;

  // ---------------------------------------------------------------- styles
  const wide = isWebDesktop;
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const hover = (st: any) => (st.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null);
  const RED = "#E11D48";
  const GREEN = "#059669";

  // ---------------------------------------------------------------- hero
  const backBtn = navigation ? (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"
      style={(st: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass, hover(st)]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  ) : null;
  const refreshBtn = (
    <Pressable onPress={load} accessibilityRole="button" accessibilityLabel="Refresh"
      style={(st: any) => [{ height: wide ? 48 : 44, paddingHorizontal: wide ? 16 : 0, width: wide ? undefined : 44, borderRadius: 15, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 }, glass, hover(st)]}>
      {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : <RefreshCw size={16} color="#FFFFFF" />}
      {wide ? <Text style={{ fontSize: 13, fontWeight: "800", color: "#FFFFFF" }}>Refresh</Text> : null}
    </Pressable>
  );
  const tabs = (
    <View style={[{ flexDirection: "row", padding: 4, borderRadius: 16, gap: 4, alignSelf: wide ? "flex-start" : "stretch" }, glass]}>
      {([["LOCATION", "Location tracking", MapPin], ["PUNCH", "Punch events", Fingerprint]] as [Dataset, string, any][]).map(([k, l, Icon]) => {
        const on = dataset === k;
        return (
          <Pressable key={k} onPress={() => { setDataset(k); setJob(null); }} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={(st: any) => ({ flexGrow: wide ? 0 : 1, flexBasis: wide ? "auto" : 0, height: 40, paddingHorizontal: 16, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
              backgroundColor: on ? "#FFFFFF" : st.hovered ? "rgba(255,255,255,0.12)" : "transparent" })}>
            <Icon size={15} color={on ? bt.primary : "rgba(255,255,255,0.85)"} />
            <Text style={{ fontSize: 13, fontWeight: "900", color: on ? bt.primary : "rgba(255,255,255,0.9)" }} numberOfLines={1}>{l}</Text>
          </Pressable>
        );
      })}
    </View>
  );
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>Old data & backups</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={2}>
        Backup to S3 (Excel + SQL), then delete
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
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
            {backBtn}
            {heroTitle}
            {refreshBtn}
          </View>
          <View style={{ marginTop: 20 }}>{tabs}</View>
        </>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}>
            {backBtn}
            <View style={{ flex: 1 }} />
            {refreshBtn}
          </View>
          <View style={{ marginTop: 16 }}>{heroTitle}</View>
          <View style={{ marginTop: 16 }}>{tabs}</View>
        </>
      )}
    </LinearGradient>
  );

  // ---------------------------------------------------------------- summary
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
      <Stat icon={CalendarDays} color={bt.primary} value={`${months.length} month${months.length === 1 ? "" : "s"}`} sub="With data stored" />
      <Stat icon={Database} color="#7C3AED" value={num(totalRows)} sub={isLoc ? "Location points" : "Punch events"} />
      <Stat icon={Trash2} color={RED} value={`${deletableCount} can go`} sub={wide ? "Old enough to delete" : "Old enough"} />
      <Stat icon={info?.autoEnabled ? CalendarClock : Archive} color={info?.autoEnabled ? GREEN : bt.muted}
        value={info?.autoEnabled ? "Auto on" : `${backupsDone} backup${backupsDone === 1 ? "" : "s"}`}
        sub={info?.autoEnabled ? "1st of each month" : "Saved to S3"} />
    </View>
  );

  // ---------------------------------------------------------------- job banner
  const jobTone = job?.status === "FAILED" ? RED : job?.status === "DONE" ? GREEN : bt.primary;
  const jobBanner = job ? (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: alpha(jobTone, 0.25), backgroundColor: alpha(jobTone, 0.07) }}>
      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: alpha(jobTone, 0.14), alignItems: "center", justifyContent: "center" }}>
        {job.status === "RUNNING" ? <ActivityIndicator size="small" color={jobTone} />
          : job.status === "DONE" ? <CheckCircle2 size={18} color={jobTone} /> : <AlertTriangle size={18} color={jobTone} />}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }}>
          {monthNice(job.month)} · {job.status === "RUNNING" ? job.step || "Working..." : job.status === "DONE" ? "Finished" : "Stopped"}
        </Text>
        <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 2 }}>
          {job.message || `Rows: ${num(job.rowsFound)} · deleted: ${num(job.rowsDeleted)}`}
        </Text>
      </View>
    </View>
  ) : null;

  // ---------------------------------------------------------------- how it works
  const rule = (Icon: any, color: string, text: string, last = false) => (
    <View style={{ flexDirection: "row", gap: 11, paddingVertical: 10, borderBottomWidth: last ? 0 : 1, borderBottomColor: bt.line }}>
      <View style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: alpha(color, 0.1), alignItems: "center", justifyContent: "center" }}>
        <Icon size={15} color={color} />
      </View>
      <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "600", lineHeight: 18, color: bt.dark }}>{text}</Text>
    </View>
  );
  const rulesCard = (
    <View style={[card, { padding: wide ? 20 : 18 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 4 }}>
        <ShieldCheck size={18} color={bt.primary} />
        <Text style={{ fontSize: 15, fontWeight: "900", color: bt.dark }}>How it works</Text>
      </View>
      {rule(CalendarDays, bt.primary, `Delete works on a whole month, ${info?.lastDeletableMonth ? `${monthNice(info.lastDeletableMonth)} and older` : "two months back and older"} (the current and previous month are kept).`)}
      {rule(Archive, "#7C3AED", "Before anything is deleted, an Excel and a SQL backup are saved to S3 and checked. If the backup fails, nothing is deleted.")}
      {rule(CalendarClock, info?.autoEnabled ? GREEN : bt.muted, `Automatic: ${info?.autoEnabled ? `on the 1st of each month, ${info?.autoNextDeletes || ""}` : "turned off on the server"} - with the same backup.`)}
      {rule(Info, "#D97706", isLoc
        ? "Deleting location data removes old routes from Live Tracking history. Attendance, salary and allowances are not affected."
        : "Raw punch log only. Daily attendance records (check-in / check-out, payroll) are never deleted.", true)}
    </View>
  );

  // ---------------------------------------------------------------- months
  const sectionHead = (Icon: any, color: string, title: string, sub: string) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 8 }}>
      <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: alpha(color, 0.1), alignItems: "center", justifyContent: "center" }}>
        <Icon size={20} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 16, fontWeight: "900", color: bt.dark }}>{title}</Text>
        <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }}>{sub}</Text>
      </View>
    </View>
  );
  const chip = (text: string) => (
    <View key={text} style={{ height: 24, paddingHorizontal: 9, borderRadius: 8, justifyContent: "center", backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border }}>
      <Text style={{ fontSize: 11.5, fontWeight: "800", color: bt.muted }}>{text}</Text>
    </View>
  );
  const empty = (text: string) => (
    <View style={{ alignItems: "center", paddingVertical: 28 }}>
      <View style={{ width: 52, height: 52, borderRadius: 17, backgroundColor: alpha(bt.primary, 0.08), alignItems: "center", justifyContent: "center" }}>
        <Database size={22} color={bt.low} />
      </View>
      <Text style={{ fontSize: 13, fontWeight: "700", color: bt.muted, marginTop: 10 }}>{text}</Text>
    </View>
  );
  const monthRow = (m: MonthRow, last: boolean) => {
    const [yy, mm] = m.month.split("-");
    const short = new Date(Number(yy), Number(mm) - 1, 1).toLocaleDateString("en-IN", { month: "short" }).slice(0, 3).toUpperCase();
    const canGo = m.deletable && mayEdit;
    const tone = m.deletable ? RED : bt.primary;
    const action = canGo ? (
      <Pressable onPress={() => { setConfirmFor(m); setTyped(""); }} disabled={running} accessibilityRole="button" accessibilityLabel={`Backup and delete ${m.label}`}
        style={(st: any) => ({ height: 38, paddingHorizontal: 14, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
          backgroundColor: st.hovered ? "#BE123C" : RED, opacity: running ? 0.5 : 1, alignSelf: wide ? "center" : "stretch" })}>
        <Trash2 size={14} color="#FFFFFF" />
        <Text style={{ fontSize: 12.5, fontWeight: "900", color: "#FFFFFF" }}>Backup & delete</Text>
      </Pressable>
    ) : (
      <View style={{ height: 30, paddingHorizontal: 11, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: alpha(bt.muted, 0.1), alignSelf: wide ? "center" : "flex-start" }}>
        <Lock size={12} color={bt.muted} />
        <Text style={{ fontSize: 11.5, fontWeight: "900", color: bt.muted }}>{m.deletable ? "View only" : "Kept"}</Text>
      </View>
    );
    return (
      <View key={m.month} style={{ paddingVertical: 12, borderBottomWidth: last ? 0 : 1, borderBottomColor: bt.line, gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ width: 52, height: 54, borderRadius: 15, backgroundColor: alpha(tone, 0.08), alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 10.5, fontWeight: "900", color: tone, letterSpacing: 0.6 }}>{short}</Text>
            <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }}>{yy}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 14.5, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{m.label}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 5 }}>
              {chip(`${num(m.people)} staff`)}
              {isLoc ? chip(`${num(m.rows)} days`) : chip(`${num(m.rows)} punches`)}
              {isLoc ? chip(`${num(m.points)} points`) : null}
            </View>
            {!m.deletable && !!m.lockedReason && (
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.low, marginTop: 5 }} numberOfLines={2}>{m.lockedReason}</Text>
            )}
          </View>
          {wide || !canGo ? action : null}
        </View>
        {!wide && canGo ? action : null}
      </View>
    );
  };
  const monthsCard = (
    <View style={[card, { padding: wide ? 22 : 18 }]}>
      {sectionHead(CalendarDays, bt.primary, "Months with data", `${isLoc ? "Location tracking" : "Punch events"} · oldest first`)}
      {months.length === 0
        ? (loading ? <ActivityIndicator size="small" color={bt.primary} style={{ marginVertical: 24 }} /> : empty(`No ${isLoc ? "location" : "punch event"} data stored.`))
        : months.map((m, i) => monthRow(m, i === months.length - 1))}
    </View>
  );

  // ---------------------------------------------------------------- backups
  const statusPill = (b: Job) => {
    const c = b.status === "DONE" ? GREEN : b.status === "FAILED" ? RED : bt.primary;
    return (
      <View style={{ height: 24, paddingHorizontal: 9, borderRadius: 8, justifyContent: "center", backgroundColor: alpha(c, 0.1) }}>
        <Text style={{ fontSize: 11, fontWeight: "900", color: c }}>{b.mode === "AUTO" ? "AUTO · " : ""}{b.status}</Text>
      </View>
    );
  };
  const dlBtn = (b: Job, type: "excel" | "sql") => {
    const primary = type === "excel";
    return (
      <Pressable key={type} onPress={() => download(b, type)} accessibilityRole="button" accessibilityLabel={`Download ${type === "excel" ? "Excel" : "SQL"} backup of ${monthNice(b.month)}`}
        style={(st: any) => ({ height: 36, paddingHorizontal: 13, borderRadius: 11, flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1,
          borderColor: primary ? bt.primary : alpha(bt.primary, 0.35),
          backgroundColor: primary ? (st.hovered ? bt.primaryDark : bt.primary) : st.hovered ? alpha(bt.primary, 0.06) : bt.card })}>
        {primary ? <FileSpreadsheet size={14} color="#FFFFFF" /> : <FileCode2 size={14} color={bt.primary} />}
        <Text style={{ fontSize: 12, fontWeight: "900", color: primary ? "#FFFFFF" : bt.primary }}>{primary ? "Excel" : "SQL"} · {mb(primary ? b.excelBytes : b.sqlBytes)}</Text>
        <Download size={13} color={primary ? "#FFFFFF" : bt.primary} />
      </Pressable>
    );
  };
  const backupsCard = (
    <View style={[card, { padding: wide ? 22 : 18 }]}>
      {sectionHead(Archive, "#7C3AED", "Backups & history", `${backups.length} run${backups.length === 1 ? "" : "s"} · download the saved files`)}
      {backups.length === 0 ? empty("No backup yet.") : backups.map((b, i) => (
        <View key={b.id} style={{ paddingVertical: 12, borderBottomWidth: i === backups.length - 1 ? 0 : 1, borderBottomColor: bt.line }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Text style={{ flex: 1, fontSize: 14, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{monthNice(b.month)}</Text>
            {statusPill(b)}
          </View>
          <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 4 }}>
            {when(b.startedAt)} · by {b.startedBy || "-"} · {num(b.rowsDeleted)} of {num(b.rowsFound)} rows deleted
          </Text>
          {!!b.message && <Text style={{ fontSize: 12, fontWeight: "600", color: b.status === "FAILED" ? RED : bt.low, marginTop: 2 }} numberOfLines={2}>{b.message}</Text>}
          {(b.hasExcel || b.hasSql) && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
              {b.hasExcel ? dlBtn(b, "excel") : null}
              {b.hasSql ? dlBtn(b, "sql") : null}
            </View>
          )}
        </View>
      ))}
    </View>
  );

  const content = (
    <View style={{ gap: 18, paddingBottom: 24 }}>
      {summary}
      {jobBanner}
      {!mayEdit && <ViewOnlyNote text="View only. You can see the stored months and download backups, but your role cannot delete data." />}
      {wide ? (
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 18 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 18 }}>
            {monthsCard}
            {backupsCard}
          </View>
          <View style={{ width: 360 }}>{rulesCard}</View>
        </View>
      ) : (
        <>
          {rulesCard}
          {monthsCard}
          {backupsCard}
        </>
      )}
    </View>
  );

  const okTyped = !!confirmFor && typed.trim().toUpperCase() === confirmFor.confirmText;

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

      {/* confirm */}
      <Modal visible={!!confirmFor} transparent animationType="fade" onRequestClose={() => setConfirmFor(null)}>
        <View nativeID="paycore-themed" style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 16 }}>
          <Pressable style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: alpha(bt.heroDeep, 0.5) }} onPress={() => setConfirmFor(null)} accessibilityLabel="Close" />
          <View style={[{ width: "100%", maxWidth: 460, backgroundColor: bt.card, borderRadius: 24, borderWidth: 1, borderColor: alpha(bt.hero, 0.08), padding: 22 }, fin.float]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 }}>
              <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: alpha(RED, 0.1), alignItems: "center", justifyContent: "center" }}>
                <Trash2 size={20} color={RED} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 17, fontWeight: "900", color: bt.dark }}>Backup & delete</Text>
                <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }} numberOfLines={1}>{confirmFor?.label} · {isLoc ? "Location tracking" : "Punch events"}</Text>
              </View>
              <Pressable onPress={() => setConfirmFor(null)} accessibilityRole="button" accessibilityLabel="Close"
                style={(st: any) => ({ width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: st.hovered ? bt.border : bt.canvas })}>
                <X size={17} color={bt.muted} />
              </Pressable>
            </View>
            {confirmFor && (
              <>
                <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
                  {[[num(confirmFor.rows), isLoc ? "days" : "punches"], [num(confirmFor.people), "staff"], ...(isLoc ? [[num(confirmFor.points), "points"]] : [])].map(([v, l]) => (
                    <View key={l} style={{ flex: 1, paddingVertical: 10, borderRadius: 14, backgroundColor: bt.canvas, alignItems: "center" }}>
                      <Text style={{ fontSize: 16, fontWeight: "900", color: bt.dark }}>{v}</Text>
                      <Text style={{ fontSize: 11, fontWeight: "700", color: bt.muted }}>{l}</Text>
                    </View>
                  ))}
                </View>
                <View style={{ flexDirection: "row", gap: 9, padding: 12, borderRadius: 14, backgroundColor: alpha(RED, 0.06), borderWidth: 1, borderColor: alpha(RED, 0.15) }}>
                  <AlertTriangle size={15} color={RED} style={{ marginTop: 1 }} />
                  <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "600", lineHeight: 18, color: bt.dark }}>
                    All {isLoc ? "location tracking" : "punch event"} data of <Text style={{ fontWeight: "900" }}>{confirmFor.label}</Text> will be deleted. An Excel and a SQL backup are saved to S3 first; if the backup fails, nothing is deleted. This cannot be undone in the app.
                  </Text>
                </View>
                <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.7, marginTop: 16, marginBottom: 8 }}>
                  Type {confirmFor.confirmText} to confirm
                </Text>
                <TextInput value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false}
                  placeholder={confirmFor.confirmText} placeholderTextColor={bt.low}
                  style={[{ height: 48, borderRadius: 14, borderWidth: 1, borderColor: okTyped ? RED : bt.border, backgroundColor: bt.canvas, paddingHorizontal: 14, fontSize: 15, letterSpacing: 1, color: bt.dark,
                    fontFamily: fontFamilyFor(bt.font, "800"), fontWeight: "normal" }, Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null]} />
                <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
                  <Pressable onPress={() => setConfirmFor(null)} accessibilityRole="button"
                    style={(st: any) => ({ flex: 1, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: bt.border, backgroundColor: st.hovered ? bt.canvas : bt.card })}>
                    <Text style={{ fontSize: 13.5, fontWeight: "900", color: bt.dark }}>Keep</Text>
                  </Pressable>
                  <Pressable onPress={startDelete} disabled={!okTyped} accessibilityRole="button" accessibilityLabel={`Back up and delete ${confirmFor.label}`}
                    style={(st: any) => ({ flex: 2, height: 48, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 10,
                      backgroundColor: okTyped ? (st.hovered ? "#BE123C" : RED) : alpha(RED, 0.3) })}>
                    <Trash2 size={15} color="#FFFFFF" />
                    <Text style={{ fontSize: 13.5, fontWeight: "900", color: "#FFFFFF" }} numberOfLines={1}>Back up and delete</Text>
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}
