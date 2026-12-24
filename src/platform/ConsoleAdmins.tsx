// PayCore Console > PayCore staff (platform_admins) and the change log (platform_audit_log).
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { Plus, RefreshCw } from "lucide-react-native";
import { Badge, Btn, Card, Input, Txt, ui } from "../components/web/webUi";
import { confirmAsk, fmtDateTime, notify, pcall, platformEmail, yes } from "./platformApi";

const c = ui.color;

type AdminRow = {
  id: number; email: string; full_name: string; status: string;
  last_login_at: any; created_by: string | null; created_at: any; has_password: any;
};

type AuditRow = { id: number; admin_email: string; action: string; company_id: string | null; detail_json: any; ip: string | null; created_at: any };

const ACTION_LABEL: Record<string, string> = {
  LOGIN: "Logged in",
  LOGIN_FIRST: "First login (set password)",
  LOGIN_LOCKED: "Locked after wrong passwords",
  PASSWORD_CHANGE: "Changed password",
  ADMIN_ADD: "Added PayCore staff",
  ADMIN_ENABLE: "Enabled PayCore staff",
  ADMIN_DISABLE: "Disabled PayCore staff",
  COMPANY_CREATE: "Created company",
  COMPANY_UPDATE: "Changed company details",
  CONFIG_UPDATE: "Changed app settings / plan",
  FIRST_ADMIN: "Created first admin",
  EXCEL_IMPORT: "Imported from Excel",
  BIOMETRIC_DEVICE_ADD: "Added biometric machine",
  BIOMETRIC_DEVICE_UPDATE: "Changed biometric machine",
  BIOMETRIC_READ_USERS: "Asked machine for its user list",
  BIOMETRIC_MAP_USER: "Mapped person on machine",
  BIOMETRIC_REMOVE_USER: "Removed person from machine",
};

const detailText = (v: any): string => {
  if (v === null || v === undefined || v === "") return "";
  let o = v;
  if (typeof v === "string") { try { o = JSON.parse(v); } catch { return v; } }
  if (typeof o !== "object") return String(o);
  return Object.entries(o)
    .map(([k, x]) => `${k}: ${Array.isArray(x) ? x.join(", ") : typeof x === "object" && x !== null ? JSON.stringify(x) : String(x)}`)
    .join(" · ");
};

// ------------------------------------------------------------------ change log

export function AuditList({ companyId }: { companyId?: string }) {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const q = companyId ? `companyId=${encodeURIComponent(companyId)}&` : "";
      setRows(await pcall<AuditRow[]>(`/audit?${q}limit=100`));
    } catch (e: any) { setError(e.message); }
  }, [companyId]);
  useEffect(() => { load(); }, [load]);

  if (error) return <Card style={{ padding: 16 }}><Txt style={{ color: c.danger }}>{error}</Txt></Card>;
  if (!rows) return <ActivityIndicator color={c.primary} />;

  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border }}>
        <Txt variant="label" style={{ flex: 1.4 }}>When</Txt>
        <Txt variant="label" style={{ flex: 1.6 }}>Who</Txt>
        <Txt variant="label" style={{ flex: 1.6 }}>What</Txt>
        {!companyId ? <Txt variant="label" style={{ flex: 1.4 }}>Company</Txt> : null}
        <Txt variant="label" style={{ flex: 3 }}>Detail</Txt>
      </View>
      {rows.length === 0 ? <Txt style={{ padding: 16 }}>Nothing yet.</Txt> : null}
      {rows.map((r) => (
        <View key={r.id} style={{ flexDirection: "row", paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border, gap: 8 }}>
          <Txt variant="caption" style={{ flex: 1.4 }}>{fmtDateTime(r.created_at)}</Txt>
          <View style={{ flex: 1.6 }}>
            <Txt numberOfLines={1}>{r.admin_email}</Txt>
            {r.ip ? <Txt variant="caption">{r.ip}</Txt> : null}
          </View>
          <Txt variant="strong" style={{ flex: 1.6, color: r.action === "LOGIN_LOCKED" ? c.danger : c.ink }}>{ACTION_LABEL[r.action] || r.action}</Txt>
          {!companyId ? <Txt variant="caption" style={{ flex: 1.4 }}>{r.company_id || ""}</Txt> : null}
          <Txt variant="caption" style={{ flex: 3 }}>{detailText(r.detail_json)}</Txt>
        </View>
      ))}
      <View style={{ padding: 12, flexDirection: "row" }}>
        <Btn label="Refresh" variant="secondary" onPress={load} icon={<RefreshCw size={14} color={c.ink} />} />
      </View>
    </Card>
  );
}

export function ConsoleAudit() {
  return (
    <View style={{ gap: 16 }}>
      <View>
        <Txt variant="title">Change log</Txt>
        <Txt variant="caption">Every login and change made in the PayCore console, newest first (last 100).</Txt>
      </View>
      <AuditList />
    </View>
  );
}

// ------------------------------------------------------------------ PayCore staff

export function ConsoleAdmins() {
  const [rows, setRows] = useState<AdminRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ email: "", fullName: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const me = (platformEmail() || "").toLowerCase();

  const load = useCallback(async () => {
    setError(null);
    try { setRows(await pcall<AdminRow[]>("/admins")); } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    if (!form.email.trim() || !form.fullName.trim()) { notify("Add PayCore staff", "E-mail and name are needed."); return; }
    setBusy("add");
    try {
      await pcall("/admins", "POST", { email: form.email.trim(), fullName: form.fullName.trim() });
      notify("Added", `${form.email.trim()} can now open the console. At the first login they get a code by e-mail and set their own password.`);
      setForm({ email: "", fullName: "" });
      setAdding(false);
      load();
    } catch (e: any) {
      notify("Not added", e.message);
    } finally { setBusy(null); }
  };

  const toggle = async (r: AdminRow) => {
    const active = r.status !== "ACTIVE";
    if (!active && !confirmAsk("Disable", `${r.email} will be logged out and cannot open the console until enabled again.`)) return;
    setBusy(String(r.id));
    try {
      await pcall(`/admins/${r.id}/status`, "POST", { active });
      load();
    } catch (e: any) {
      notify("Not changed", e.message);
    } finally { setBusy(null); }
  };

  return (
    <View style={{ gap: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Txt variant="title">PayCore staff</Txt>
          <Txt variant="caption">People who can open this console. They manage companies only; company users are added by each company's admin.</Txt>
        </View>
        <Btn label="Refresh" variant="secondary" onPress={load} icon={<RefreshCw size={14} color={c.ink} />} />
        {!adding ? <Btn label="Add person" onPress={() => setAdding(true)} icon={<Plus size={15} color="#FFFFFF" />} /> : null}
      </View>

      {adding ? (
        <Card style={{ padding: 20, gap: 14 }}>
          <Txt variant="section">Add PayCore staff</Txt>
          <View style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}>
            <View style={{ flexGrow: 1, flexBasis: 320 }}>
              <Input label="E-mail *" value={form.email} onChangeText={(v) => setForm((f) => ({ ...f, email: v }))} autoCapitalize="none" />
            </View>
            <View style={{ flexGrow: 1, flexBasis: 260 }}>
              <Input label="Full name *" value={form.fullName} onChangeText={(v) => setForm((f) => ({ ...f, fullName: v }))} />
            </View>
          </View>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Btn label="Add" onPress={add} busy={busy === "add"} />
            <Btn label="Cancel" variant="secondary" onPress={() => { setAdding(false); setForm({ email: "", fullName: "" }); }} />
          </View>
        </Card>
      ) : null}

      {error ? <Card style={{ padding: 16 }}><Txt style={{ color: c.danger }}>{error}</Txt></Card> : null}
      {!rows && !error ? <ActivityIndicator color={c.primary} /> : null}
      {rows ? (
        <Card>
          <View style={{ flexDirection: "row", paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border }}>
            {[["Person", 3], ["Last login", 1.6], ["Status", 1.4], ["", 1.2]].map(([l, w], i) => (
              <Txt key={i} variant="label" style={{ flex: w as number }}>{l as string}</Txt>
            ))}
          </View>
          {rows.map((r) => {
            const active = r.status === "ACTIVE";
            const self = r.email.toLowerCase() === me;
            return (
              <View key={r.id} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.border }}>
                <View style={{ flex: 3 }}>
                  <Txt variant="strong">{r.full_name}{self ? " (you)" : ""}</Txt>
                  <Txt variant="caption">{r.email}</Txt>
                </View>
                <Txt variant="caption" style={{ flex: 1.6 }}>{r.last_login_at ? fmtDateTime(r.last_login_at) : "Never"}</Txt>
                <View style={{ flex: 1.4, flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                  <Badge label={active ? "Active" : "Disabled"} tone={active ? "success" : "danger"} />
                  {!yes(r.has_password) ? <Badge label="No password yet" /> : null}
                </View>
                <View style={{ flex: 1.2, flexDirection: "row" }}>
                  {!self ? <Btn label={active ? "Disable" : "Enable"} variant="secondary" onPress={() => toggle(r)} busy={busy === String(r.id)} /> : null}
                </View>
              </View>
            );
          })}
        </Card>
      ) : null}
    </View>
  );
}
