import React, { useState } from "react";
import { View, Pressable, ActivityIndicator, Alert, Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { FileSpreadsheet, FileCheck, Download, Upload, ShieldCheck, CheckCircle2, XCircle, AlertTriangle, ListChecks, History } from "lucide-react-native";
import { Text } from "./ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { BASE_HOST } from "../constants/config";
import { authHeaders } from "../services/apiAuth";
import { nativeFilePart } from "../utils/uploadPart";

const API = `${BASE_HOST}/api/admin/bulk-import`;
const RED = "#E4453C";
const GREEN = "#059669";
const SKY = "#0369A1";
const AMBER = "#D97706";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

type Table = "users" | "user_configs";
type Picked = { uri: string; name: string; size?: number; mimeType?: string; file?: any };
type Result = { ok: boolean; dryRun: boolean; text: string; warnings: string[] };
type LogItem = { table: Table; file: string; rows: number; at: string };

const STEPS: { table: Table; step: string; title: string; note: string; columns: string }[] = [
  {
    table: "users",
    step: "Step 1",
    title: "Employees (users)",
    note: "Personal, salary and bank details. Upload this first.",
    columns: "emp_id, full_name, email, mobile_number, department, designation, doj, salary, role, is_active ...",
  },
  {
    table: "user_configs",
    step: "Step 2",
    title: "Work settings (user_configs)",
    note: "Shift, leave allocation and work mode. Every emp_id must already be uploaded in Step 1.",
    columns: "emp_id, user_name, department, status, shift_code, shift_start, shift_end, allocated_cl, allocated_sl ...",
  },
];

const notify = (title: string, msg: string) => (Platform.OS === "web" ? window.alert(`${title}\n\n${msg}`) : Alert.alert(title, msg));
const confirmAsk = (title: string, msg: string, onYes: () => void) => {
  if (Platform.OS === "web") {
    if (window.confirm(`${title}\n\n${msg}`)) onYes();
  } else {
    Alert.alert(title, msg, [{ text: "Cancel", style: "cancel" }, { text: "Upload", onPress: onYes }]);
  }
};
const kb = (n?: number) => (n == null ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

// Onboarding page > Bulk Import: Excel upload into users and user_configs (the same API Postman used).
// Check file = every row checked and inserted, then undone (nothing saved). Upload = saved, all rows or none.
export default function BulkImportPanel({ isDesktop }: { isDesktop?: boolean }) {
  const bt = useBrand();
  const fin = finish(bt);
  const [files, setFiles] = useState<Record<Table, Picked | null>>({ users: null, user_configs: null });
  const [busy, setBusy] = useState<string | null>(null); // "users:check" | "users:upload" | "users:template" ...
  const [results, setResults] = useState<Record<Table, Result | null>>({ users: null, user_configs: null });
  const [log, setLog] = useState<LogItem[]>([]);

  const pick = async (table: Table) => {
    try {
      const r = await DocumentPicker.getDocumentAsync({
        type: Platform.OS === "web" ? [".xlsx", XLSX_MIME] : [XLSX_MIME, "application/octet-stream"],
        copyToCacheDirectory: true,
      });
      if (r.canceled || !r.assets?.length) return;
      const a: any = r.assets[0];
      if (!String(a.name || "").toLowerCase().endsWith(".xlsx")) {
        notify("Excel file needed", "Please choose an .xlsx file (in Excel: File > Save As > Excel Workbook).");
        return;
      }
      setFiles((f) => ({ ...f, [table]: { uri: a.uri, name: a.name, size: a.size, mimeType: a.mimeType, file: a.file } }));
      setResults((s) => ({ ...s, [table]: null }));
    } catch (e: any) {
      notify("Could not open the file", e?.message || "Try again");
    }
  };

  const send = async (table: Table, dryRun: boolean) => {
    const f = files[table];
    if (!f) return;
    setBusy(`${table}:${dryRun ? "check" : "upload"}`);
    setResults((s) => ({ ...s, [table]: null }));
    try {
      const form = new FormData();
      form.append("tableName", table);
      form.append("dryRun", String(dryRun));
      if (Platform.OS === "web") {
        const blob: Blob = f.file ?? (await (await fetch(f.uri)).blob());
        form.append("file", blob, f.name);
      } else {
        form.append("file", nativeFilePart(f.uri, f.name, f.mimeType || XLSX_MIME));
      }
      const res = await fetch(`${API}/upload`, { method: "POST", body: form });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j?.status !== "SUCCESS") {
        setResults((s) => ({
          ...s,
          [table]: { ok: false, dryRun, text: j?.error || j?.message || `The server answered ${res.status}.`, warnings: [] },
        }));
        return;
      }
      setResults((s) => ({
        ...s,
        [table]: { ok: true, dryRun, text: j?.message || "Done.", warnings: Array.isArray(j?.warnings) ? j.warnings : [] },
      }));
      if (!dryRun) {
        const at = new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
        setLog((l) => [{ table, file: f.name, rows: Number(j?.recordsInserted || 0), at }, ...l].slice(0, 5));
        setFiles((x) => ({ ...x, [table]: null })); // the same file cannot be imported twice by mistake
      }
    } catch (e: any) {
      setResults((s) => ({ ...s, [table]: { ok: false, dryRun, text: e?.message || "No connection. Try again.", warnings: [] } }));
    } finally {
      setBusy(null);
    }
  };

  const upload = (table: Table) => {
    const f = files[table];
    if (!f) return;
    confirmAsk(
      "Import into " + table,
      `Insert all rows from ${f.name} into ${table}? All rows are saved, or none if any row has a problem.`,
      () => send(table, false)
    );
  };

  const downloadTemplate = async (table: Table) => {
    setBusy(`${table}:template`);
    const url = `${API}/template?tableName=${table}`;
    const fileName = `Import_template_${table}.xlsx`;
    try {
      if (Platform.OS === "web") {
        const res = await fetch(url);
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j?.message || j?.error || `HTTP ${res.status}`);
        }
        const blob = await res.blob();
        const href = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = href;
        a.setAttribute("download", fileName);
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => window.URL.revokeObjectURL(href), 10000);
        return;
      }
      const out = await FileSystem.downloadAsync(url, `${FileSystem.documentDirectory}${fileName}`, { headers: authHeaders() });
      if (out.status !== 200) {
        let msg = `HTTP ${out.status}`;
        try {
          const body = JSON.parse(await FileSystem.readAsStringAsync(out.uri));
          msg = body?.message || body?.error || msg;
        } catch {
          /* keep the status */
        }
        await FileSystem.deleteAsync(out.uri, { idempotent: true });
        throw new Error(msg);
      }
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(out.uri, { mimeType: XLSX_MIME, dialogTitle: "Save the template", UTI: "org.openxmlformats.spreadsheetml.sheet" });
      } else {
        notify("Template saved", out.uri);
      }
    } catch (e: any) {
      notify("Could not download the template", e?.message || "Try again");
    } finally {
      setBusy(null);
    }
  };


  // ----------------------------------------------------------------- theme
  const wide = !!isDesktop;
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const anyBusy = busy !== null;

  const stepCard = (s: (typeof STEPS)[number]) => {
    const f = files[s.table];
    const r = results[s.table];
    const isBusy = (k: string) => busy === `${s.table}:${k}`;
    const ready = !!f && !anyBusy;
    const done = !!r && r.ok && !r.dryRun;
    const tone = !r ? bt.primary : !r.ok ? RED : r.dryRun ? SKY : GREEN;
    return (
      <View key={s.table} style={[card, { padding: wide ? 22 : 18 }]}>
        {/* head */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ width: 46, height: 46, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: done ? alpha(GREEN, 0.12) : alpha(bt.primary, 0.1) }}>
            {done ? <CheckCircle2 size={21} color={GREEN} /> : <FileSpreadsheet size={21} color={bt.primary} />}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 11, fontWeight: "900", color: bt.primary, textTransform: "uppercase", letterSpacing: 0.7 }}>{s.step}</Text>
            <Text style={{ fontSize: 16.5, fontWeight: "900", color: bt.dark }}>{s.title}</Text>
          </View>
          <Pressable onPress={() => downloadTemplate(s.table)} disabled={anyBusy} accessibilityRole="button" accessibilityLabel={`Download template for ${s.table}`}
            style={(st: any) => ({ height: 38, paddingHorizontal: 12, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 6,
              borderWidth: 1, borderColor: alpha(bt.primary, 0.3), backgroundColor: st.hovered ? alpha(bt.primary, 0.08) : bt.card, opacity: anyBusy && !isBusy("template") ? 0.6 : 1 })}>
            {isBusy("template") ? <ActivityIndicator size="small" color={bt.primary} /> : <Download size={14} color={bt.primary} />}
            <Text style={{ fontSize: 12.5, fontWeight: "900", color: bt.primary }}>{wide ? "Download template" : "Template"}</Text>
          </Pressable>
        </View>
        <Text style={{ fontSize: 13, fontWeight: "600", color: bt.muted, marginTop: 10, lineHeight: 19 }}>{s.note}</Text>
        <View style={{ marginTop: 10, padding: 10, borderRadius: 12, backgroundColor: bt.canvas }}>
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted, lineHeight: 17 }}>
            <Text style={{ fontSize: 11.5, fontWeight: "900", color: bt.dark }}>Main columns: </Text>{s.columns}
          </Text>
        </View>

        {/* drop zone */}
        <Pressable onPress={() => pick(s.table)} disabled={anyBusy} accessibilityRole="button" accessibilityLabel={f ? "Choose another file" : "Choose Excel file"}
          style={(st: any) => ({ marginTop: 14, borderRadius: 18, borderWidth: 2, borderStyle: "dashed", padding: 16,
            borderColor: f ? alpha(GREEN, 0.45) : alpha(bt.primary, 0.3),
            backgroundColor: f ? alpha(GREEN, 0.05) : st.hovered ? alpha(bt.primary, 0.07) : alpha(bt.primary, 0.03),
            flexDirection: "row", alignItems: "center", gap: 12 })}>
          <View style={{ width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: f ? alpha(GREEN, 0.12) : alpha(bt.primary, 0.1) }}>
            {f ? <FileCheck size={19} color={GREEN} /> : <Upload size={19} color={bt.primary} />}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            {f ? (
              <>
                <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{f.name}</Text>
                <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 1 }}>{kb(f.size)} · tap to choose another file</Text>
              </>
            ) : (
              <>
                <Text style={{ fontSize: 14, fontWeight: "900", color: bt.primary }}>Choose Excel file (.xlsx)</Text>
                <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 1 }}>Fill the template, then pick it here</Text>
              </>
            )}
          </View>
        </Pressable>

        {/* actions */}
        <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
          <Pressable onPress={() => send(s.table, true)} disabled={!ready} accessibilityRole="button" accessibilityLabel={`Check file for ${s.table}`}
            style={(st: any) => ({ flex: 1, height: 48, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderWidth: 1,
              borderColor: ready ? bt.primary : bt.border, backgroundColor: ready ? (st.hovered ? alpha(bt.primary, 0.08) : bt.card) : bt.canvas })}>
            {isBusy("check") ? <ActivityIndicator size="small" color={bt.primary} /> : (
              <>
                <ShieldCheck size={16} color={ready ? bt.primary : bt.low} />
                <Text style={{ fontSize: 13.5, fontWeight: "900", color: ready ? bt.primary : bt.low }}>Check file</Text>
              </>
            )}
          </Pressable>
          <Pressable onPress={() => upload(s.table)} disabled={!ready} accessibilityRole="button" accessibilityLabel={`Upload ${s.table}`}
            style={(st: any) => [{ flex: 1, height: 48, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
              backgroundColor: ready ? (st.hovered ? bt.primaryDark : bt.primary) : alpha(bt.muted, 0.3) }, ready ? fin.primaryGlow : null]}>
            {isBusy("upload") ? <ActivityIndicator size="small" color="#FFFFFF" /> : (
              <>
                <Upload size={16} color="#FFFFFF" />
                <Text style={{ fontSize: 13.5, fontWeight: "900", color: "#FFFFFF" }}>Upload</Text>
              </>
            )}
          </Pressable>
        </View>
        {!f && !r && (
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.low, marginTop: 8 }}>
            Check file runs every row and saves nothing; Upload saves all rows, or none.
          </Text>
        )}

        {/* result */}
        {r && (
          <View style={{ marginTop: 12, padding: 14, borderRadius: 16, flexDirection: "row", gap: 10, backgroundColor: alpha(tone, 0.07), borderWidth: 1, borderColor: alpha(tone, 0.25) }}>
            {r.ok ? <CheckCircle2 size={18} color={tone} /> : <XCircle size={18} color={tone} />}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 11, fontWeight: "900", color: tone, textTransform: "uppercase", letterSpacing: 0.6 }}>
                {!r.ok ? "Problem found" : r.dryRun ? "Check passed · nothing saved" : "Imported"}
              </Text>
              <Text style={{ fontSize: 13, fontWeight: "700", color: bt.dark, marginTop: 2, lineHeight: 19 }}>{r.text}</Text>
              {r.warnings.map((w) => (
                <View key={w} style={{ flexDirection: "row", alignItems: "flex-start", gap: 6, marginTop: 6 }}>
                  <AlertTriangle size={13} color={AMBER} />
                  <Text style={{ flex: 1, fontSize: 12, fontWeight: "700", color: "#92400E" }}>{w}</Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </View>
    );
  };

  const rulesCard = (
    <View style={[card, { padding: wide ? 20 : 16 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 }}>
        <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: alpha(AMBER, 0.12), alignItems: "center", justifyContent: "center" }}>
          <ListChecks size={18} color={AMBER} />
        </View>
        <Text style={{ fontSize: 16, fontWeight: "900", color: bt.dark }}>Rules</Text>
      </View>
      <View style={{ gap: 10 }}>
        {[
          "Use the template: row 1 must be the column names, exactly as in the template. Fill the first sheet only.",
          "Red columns in the template are required. An empty cell means no value.",
          "Dates: 2026-11-05 or 05/11/2026. Times: 09:00 or 9:00 AM. Yes/No columns: 1 or 0.",
          "All rows are saved, or none: if one row has a problem nothing is imported, so fix it and upload again.",
          "Existing employees are never changed: a row with an emp_id that already exists stops the import.",
          "No welcome mail is sent for imported employees. Send it from Admin Hub > Policy Acceptance.",
        ].map((t, i) => (
          <View key={t} style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ width: 22, height: 22, borderRadius: 7, backgroundColor: bt.canvas, alignItems: "center", justifyContent: "center", marginTop: 1 }}>
              <Text style={{ fontSize: 11, fontWeight: "900", color: bt.muted }}>{i + 1}</Text>
            </View>
            <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "600", color: bt.muted, lineHeight: 19 }}>{t}</Text>
          </View>
        ))}
      </View>
    </View>
  );

  const logCard = log.length > 0 ? (
    <View style={[card, { padding: wide ? 20 : 16 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 10 }}>
        <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: alpha(GREEN, 0.12), alignItems: "center", justifyContent: "center" }}>
          <History size={18} color={GREEN} />
        </View>
        <Text style={{ fontSize: 16, fontWeight: "900", color: bt.dark }}>Uploaded now</Text>
      </View>
      {log.map((l, i) => (
        <View key={`${l.at}-${i}`} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderTopWidth: i ? 1 : 0, borderTopColor: bt.line }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 13, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{l.file}</Text>
            <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted }}>{l.at} · {l.table}</Text>
          </View>
          <View style={{ height: 24, paddingHorizontal: 9, borderRadius: 8, justifyContent: "center", backgroundColor: alpha(GREEN, 0.1) }}>
            <Text style={{ fontSize: 11.5, fontWeight: "900", color: GREEN }}>{l.rows} rows</Text>
          </View>
        </View>
      ))}
    </View>
  ) : null;

  if (wide) {
    return (
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 18 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 18 }}>{STEPS.map(stepCard)}</View>
        <View style={{ width: 360, gap: 18 }}>{logCard}{rulesCard}</View>
      </View>
    );
  }
  return (
    <View style={{ gap: 16 }}>
      {STEPS.map(stepCard)}
      {logCard}
      {rulesCard}
    </View>
  );
}
