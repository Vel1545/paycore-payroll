// PayCore Console > Biometric machines (backend PlatformBiometricController, /api/platform/biometric/**).
// One machine belongs to one company; a company can have many (Office, Godown, Pantry ...). Every machine works the
// same way (check-in, check-out, breaks). Who is enrolled on a machine fills itself from the machine's user list;
// rows marked "Needs check" are fixed here.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Download, Fingerprint, Plus, RefreshCw } from "lucide-react-native";
import { Badge, Btn, Card, Input, Tabs, Txt, ui } from "../components/web/webUi";
import { CompanyRow, confirmAsk, fmtDateTime, notify, pcall, yes } from "./platformApi";

const c = ui.color;
const ONLINE_MS = 5 * 60_000;   // the machine polls every ~30 s: no contact for 5 min = offline

type DeviceRow = {
  device_sn: string; company_id: string; company_name: string | null; device_name: string; location: string | null;
  active: any; max_future_seconds: number; max_clock_drift_minutes: number; last_seen_at: any; last_ip: string | null;
  last_user_sync_at: any; pending_cmd: string | null; confirmed_users: number; check_users: number; rejected: number;
};

type UserRow = {
  device_pin: string; emp_id: string | null; name_on_device: string | null; status: string; check_reason: string | null;
  source: string; mapped_by: string | null; mapped_at: any; seen_on_device_at: any; full_name: string | null;
  is_active: any; bio_enabled: any;
};

type RejectedRow = {
  id: number; device_sn: string; device_pin: string; company_id: string | null; emp_id: string | null; reason: string;
  detail: string | null; last_scan: string | null; scan_count: number; last_at: any; device_name: string | null; location: string | null;
};

const REASON: Record<string, string> = {
  UNKNOWN_DEVICE: "Machine not registered",
  DEVICE_INACTIVE: "Machine switched off",
  NOT_MAPPED: "User ID not mapped",
  NEEDS_CHECK: "Mapping needs check",
  OTHER_COMPANY: "Employee of another company",
  EMP_INACTIVE: "Employee not active",
  BIOMETRIC_OFF: "Biometric off for employee",
};

const SOURCE: Record<string, string> = { DEVICE: "From machine", RULE: "From first scan", MANUAL: "By PayCore", MIGRATION: "Moved from old setup" };

const online = (d: DeviceRow) => {
  if (!d.last_seen_at) return false;
  const t = new Date(d.last_seen_at).getTime();
  return !isNaN(t) && Date.now() - t < ONLINE_MS;
};

const emptyForm = { deviceSn: "", companyId: "", deviceName: "", location: "", maxFutureSeconds: "120", maxClockDriftMinutes: "30" };

// ------------------------------------------------------------------ page

export default function ConsoleBiometric() {
  const [devices, setDevices] = useState<DeviceRow[] | null>(null);
  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"machines" | "rejected">("machines");
  const [form, setForm] = useState<typeof emptyForm | null>(null);
  const [editing, setEditing] = useState<string | null>(null);   // SN being edited, null = adding
  const [open, setOpen] = useState<string | null>(null);         // SN whose users are shown
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("");              // company id, "" = all

  const load = useCallback(async () => {
    setError(null);
    try {
      const [d, cs] = await Promise.all([pcall<DeviceRow[]>("/biometric/devices"), pcall<CompanyRow[]>("/companies")]);
      setDevices(d);
      setCompanies(cs);
    } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => (devices || []).filter((d) => !filter || d.company_id === filter), [devices, filter]);

  const startAdd = () => { setEditing(null); setForm({ ...emptyForm, companyId: filter }); };
  const startEdit = (d: DeviceRow) => {
    setEditing(d.device_sn);
    setForm({
      deviceSn: d.device_sn, companyId: d.company_id, deviceName: d.device_name, location: d.location || "",
      maxFutureSeconds: String(d.max_future_seconds), maxClockDriftMinutes: String(d.max_clock_drift_minutes),
    });
  };

  const save = async () => {
    if (!form) return;
    const body = {
      deviceSn: form.deviceSn.trim(), companyId: form.companyId, deviceName: form.deviceName.trim(), location: form.location.trim(),
      maxFutureSeconds: Number(form.maxFutureSeconds) || 0, maxClockDriftMinutes: Number(form.maxClockDriftMinutes) || 0,
    };
    if (editing) {
      const before = devices?.find((d) => d.device_sn === editing);
      if (before && before.company_id !== body.companyId && !confirmAsk("Move machine",
        `Move ${editing} from ${before.company_id} to ${body.companyId}? Every person mapped on it must be mapped again before their scans count.`)) return;
    }
    setBusy("save");
    try {
      if (editing) await pcall(`/biometric/devices/${encodeURIComponent(editing)}`, "PUT", { ...body, active: yes(devices?.find((d) => d.device_sn === editing)?.active) });
      else await pcall("/biometric/devices", "POST", body);
      setForm(null);
      setEditing(null);
      load();
    } catch (e: any) { notify("Not saved", e.message); } finally { setBusy(null); }
  };

  const toggle = async (d: DeviceRow) => {
    const active = !yes(d.active);
    if (!active && !confirmAsk("Switch off machine", `Scans from ${d.device_name} (${d.device_sn}) will not be counted until it is switched on again.`)) return;
    setBusy(d.device_sn);
    try {
      await pcall(`/biometric/devices/${encodeURIComponent(d.device_sn)}`, "PUT", {
        companyId: d.company_id, deviceName: d.device_name, location: d.location || "",
        maxFutureSeconds: d.max_future_seconds, maxClockDriftMinutes: d.max_clock_drift_minutes, active,
      });
      load();
    } catch (e: any) { notify("Not changed", e.message); } finally { setBusy(null); }
  };

  return (
    <View style={{ gap: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Txt variant="title">Biometric machines</Txt>
          <Txt variant="caption">
            One machine belongs to one company; a company can have many. A scan counts only from a registered machine, for a person mapped on it.
          </Txt>
        </View>
        <Btn label="Refresh" variant="secondary" onPress={load} icon={<RefreshCw size={14} color={c.ink} />} />
        {tab === "machines" && !form ? <Btn label="Add machine" onPress={startAdd} icon={<Plus size={15} color="#FFFFFF" />} /> : null}
      </View>

      <Tabs items={[{ key: "machines", label: "Machines" }, { key: "rejected", label: "Scans not counted" }]}
        active={tab} onChange={(k) => setTab(k as any)} />

      <CompanyChips companies={companies} value={filter} onChange={setFilter} allowAll />

      {error ? <Card style={{ padding: 16 }}><Txt style={{ color: c.danger }}>{error}</Txt></Card> : null}

      {tab === "machines" && form ? (
        <Card style={{ padding: 20, gap: 14 }}>
          <Txt variant="section">{editing ? `Change machine ${editing}` : "Add machine"}</Txt>
          <View>
            <Txt variant="label" style={{ marginBottom: 6 }}>Company *</Txt>
            <CompanyChips companies={companies} value={form.companyId} onChange={(v) => setForm((f) => f && ({ ...f, companyId: v }))} />
          </View>
          <View style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}>
            <Input style={{ flexGrow: 1, flexBasis: 220 }} label="Serial number (SN) *" value={form.deviceSn} editable={!editing}
              autoCapitalize="characters" placeholder="As shown in the log: Biometric device handshake: SN=..."
              onChangeText={(v) => setForm((f) => f && ({ ...f, deviceSn: v }))} />
            <Input style={{ flexGrow: 1, flexBasis: 220 }} label="Machine name *" value={form.deviceName} placeholder="Office Main Door"
              onChangeText={(v) => setForm((f) => f && ({ ...f, deviceName: v }))} />
            <Input style={{ flexGrow: 1, flexBasis: 180 }} label="Location" value={form.location} placeholder="Office / Godown / Pantry"
              onChangeText={(v) => setForm((f) => f && ({ ...f, location: v }))} />
          </View>
          <View style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}>
            <Input style={{ flexBasis: 220 }} label="Clock ahead allowed (seconds)" value={form.maxFutureSeconds} keyboardType="number-pad"
              onChangeText={(v) => setForm((f) => f && ({ ...f, maxFutureSeconds: v.replace(/\D/g, "") }))} />
            <Input style={{ flexBasis: 220 }} label="Clock warning after (minutes)" value={form.maxClockDriftMinutes} keyboardType="number-pad"
              onChangeText={(v) => setForm((f) => f && ({ ...f, maxClockDriftMinutes: v.replace(/\D/g, "") }))} />
          </View>
          <Txt variant="caption">
            After saving, point the machine's server address (Cloud / ADMS setting) to this server. It appears as Online within a minute.
          </Txt>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Btn label="Save" onPress={save} busy={busy === "save"} />
            <Btn label="Cancel" variant="secondary" onPress={() => { setForm(null); setEditing(null); }} />
          </View>
        </Card>
      ) : null}

      {tab === "machines" ? (
        !devices && !error ? <ActivityIndicator color={c.primary} /> : devices ? (
          <Card>
            <View style={{ flexDirection: "row", paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border }}>
              {[["Machine", 2.6], ["Company", 1.8], ["Status", 1.8], ["People", 1.8], ["", 2.6]].map(([l, w], i) => (
                <Txt key={i} variant="label" style={{ flex: w as number }}>{l as string}</Txt>
              ))}
            </View>
            {shown.length === 0 ? <Txt style={{ padding: 16 }}>No machines yet. Add the company's first machine.</Txt> : null}
            {shown.map((d) => {
              const on = yes(d.active);
              const live = online(d);
              return (
                <View key={d.device_sn}>
                  <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.border, gap: 8 }}>
                    <View style={{ flex: 2.6 }}>
                      <Txt variant="strong">{d.device_name}{d.location ? ` · ${d.location}` : ""}</Txt>
                      <Txt variant="caption">{d.device_sn}</Txt>
                    </View>
                    <View style={{ flex: 1.8 }}>
                      <Txt numberOfLines={1}>{d.company_name || d.company_id}</Txt>
                      <Txt variant="caption">{d.company_id}</Txt>
                    </View>
                    <View style={{ flex: 1.8, gap: 4 }}>
                      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                        {!on ? <Badge label="Switched off" tone="danger" /> : <Badge label={live ? "Online" : "Offline"} tone={live ? "success" : "neutral"} />}
                      </View>
                      <Txt variant="caption">{d.last_seen_at ? `Last seen ${fmtDateTime(d.last_seen_at)}` : "Never connected"}</Txt>
                    </View>
                    <View style={{ flex: 1.8, gap: 4 }}>
                      <Txt>{d.confirmed_users} mapped</Txt>
                      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                        {d.check_users > 0 ? <Badge label={`${d.check_users} to check`} tone="danger" /> : null}
                        {d.rejected > 0 ? <Badge label={`${d.rejected} not counted`} tone="primary" /> : null}
                      </View>
                    </View>
                    <View style={{ flex: 2.6, flexDirection: "row", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                      <Btn label={open === d.device_sn ? "Hide people" : "People"} variant="secondary"
                        onPress={() => setOpen(open === d.device_sn ? null : d.device_sn)} />
                      <Btn label="Change" variant="secondary" onPress={() => startEdit(d)} />
                      <Btn label={on ? "Switch off" : "Switch on"} variant="secondary" onPress={() => toggle(d)} busy={busy === d.device_sn} />
                    </View>
                  </View>
                  {open === d.device_sn ? <DeviceUsers device={d} onChanged={load} /> : null}
                </View>
              );
            })}
          </Card>
        ) : null
      ) : (
        <RejectedScans companyId={filter} devices={devices || []} onChanged={load} />
      )}
    </View>
  );
}

// ------------------------------------------------------------------ company picker

function CompanyChips({ companies, value, onChange, allowAll }: {
  companies: CompanyRow[]; value: string; onChange: (v: string) => void; allowAll?: boolean;
}) {
  const items = [...(allowAll ? [{ id: "", label: "All companies" }] : []),
    ...companies.map((x) => ({ id: x.company_id, label: x.company_name || x.company_id }))];
  return (
    <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
      {items.map((it) => {
        const on = it.id === value;
        return (
          <Pressable key={it.id || "all"} onPress={() => onChange(it.id)} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={(s: any) => ({
              paddingHorizontal: 12, height: 32, borderRadius: 999, justifyContent: "center", borderWidth: 1,
              borderColor: on ? c.primary : c.borderStrong, backgroundColor: on ? c.primarySoft : s.hovered ? c.hover : c.surface,
            })}>
            <Txt variant="strong" style={{ color: on ? c.primary : c.ink }}>{it.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

// ------------------------------------------------------------------ people on one machine

function DeviceUsers({ device, onChanged }: { device: DeviceRow; onChanged: () => void }) {
  const [rows, setRows] = useState<UserRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [map, setMap] = useState({ devicePin: "", empId: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const sn = encodeURIComponent(device.device_sn);

  const load = useCallback(async () => {
    setError(null);
    try { setRows(await pcall<UserRow[]>(`/biometric/devices/${sn}/users`)); } catch (e: any) { setError(e.message); }
  }, [sn]);
  useEffect(() => { load(); }, [load]);

  const doMap = async (devicePin: string, empId: string) => {
    if (!devicePin.trim() || !empId.trim()) { notify("Map person", "Enter the user ID on the machine and the employee ID."); return; }
    setBusy("map:" + devicePin);
    try {
      const r = await pcall(`/biometric/devices/${sn}/users`, "POST", { devicePin: devicePin.trim(), empId: empId.trim() });
      if (!r.bioEnabled) notify("Mapped", `${r.empId} is mapped, but biometric is off for this employee: turn it on in the employee's settings or their scans are not counted.`);
      setMap({ devicePin: "", empId: "" });
      load();
      onChanged();
    } catch (e: any) { notify("Not mapped", e.message); } finally { setBusy(null); }
  };

  const remove = async (u: UserRow) => {
    if (!confirmAsk("Remove", `Scans of user ID ${u.device_pin}${u.emp_id ? ` (${u.emp_id})` : ""} on this machine will no longer count. Also delete the person on the machine itself.`)) return;
    setBusy("rm:" + u.device_pin);
    try {
      await pcall(`/biometric/devices/${sn}/users/${encodeURIComponent(u.device_pin)}/remove`, "POST", {});
      load();
      onChanged();
    } catch (e: any) { notify("Not removed", e.message); } finally { setBusy(null); }
  };

  const readList = async () => {
    setBusy("read");
    try {
      const r = await pcall(`/biometric/devices/${sn}/request-users`, "POST", {});
      notify("Asked the machine", r.message);
      onChanged();
    } catch (e: any) { notify("Not sent", e.message); } finally { setBusy(null); }
  };

  return (
    <View style={{ backgroundColor: c.canvas, padding: 16, gap: 12, borderBottomWidth: 1, borderBottomColor: c.border }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <Fingerprint size={16} color={c.ink} />
        <Txt variant="strong" style={{ flex: 1 }}>
          People on {device.device_name}{device.last_user_sync_at ? ` · list read ${fmtDateTime(device.last_user_sync_at)}` : " · list not read from the machine yet"}
        </Txt>
        <Btn label={device.pending_cmd ? "Waiting for the machine..." : "Read list from machine"} variant="secondary" onPress={readList}
          busy={busy === "read"} disabled={!!device.pending_cmd} icon={<Download size={14} color={c.ink} />} />
      </View>

      <Card style={{ padding: 12, gap: 10 }}>
        <Txt variant="label">Map a person (user ID on the machine → employee of {device.company_id})</Txt>
        <View style={{ flexDirection: "row", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
          <Input style={{ flexBasis: 180 }} label="User ID on machine" value={map.devicePin} placeholder="1001"
            onChangeText={(v) => setMap((m) => ({ ...m, devicePin: v }))} />
          <Input style={{ flexBasis: 200 }} label="Employee ID" value={map.empId} placeholder="F1001" autoCapitalize="characters"
            onChangeText={(v) => setMap((m) => ({ ...m, empId: v }))} />
          <Btn label="Map" onPress={() => doMap(map.devicePin, map.empId)} busy={busy === "map:" + map.devicePin} />
        </View>
      </Card>

      {error ? <Txt style={{ color: c.danger }}>{error}</Txt> : null}
      {!rows && !error ? <ActivityIndicator color={c.primary} /> : null}
      {rows ? (
        <Card>
          <View style={{ flexDirection: "row", paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.border }}>
            {[["User ID", 1], ["Name on machine", 1.8], ["Employee", 2.2], ["Status", 2.8], ["", 2]].map(([l, w], i) => (
              <Txt key={i} variant="label" style={{ flex: w as number }}>{l as string}</Txt>
            ))}
          </View>
          {rows.length === 0 ? (
            <Txt style={{ padding: 14 }}>Nobody yet. Press "Read list from machine", or people appear here at their first scan.</Txt>
          ) : null}
          {rows.map((u) => <UserLine key={u.device_pin} u={u} busy={busy} onMap={doMap} onRemove={remove} />)}
        </Card>
      ) : null}
    </View>
  );
}

function UserLine({ u, busy, onMap, onRemove }: {
  u: UserRow; busy: string | null; onMap: (pin: string, emp: string) => void; onRemove: (u: UserRow) => void;
}) {
  const [emp, setEmp] = useState(u.emp_id || "");
  const check = u.status === "NEEDS_CHECK";
  const removed = u.status === "REMOVED";
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border, gap: 8, opacity: removed ? 0.6 : 1 }}>
      <Txt variant="strong" style={{ flex: 1 }}>{u.device_pin}</Txt>
      <Txt style={{ flex: 1.8 }} numberOfLines={1}>{u.name_on_device || "—"}</Txt>
      <View style={{ flex: 2.2 }}>
        {check ? (
          <Input value={emp} onChangeText={setEmp} placeholder="Employee ID" autoCapitalize="characters" />
        ) : (
          <>
            <Txt numberOfLines={1}>{u.emp_id ? `${u.emp_id}${u.full_name ? ` · ${u.full_name}` : ""}` : "—"}</Txt>
            {u.emp_id && !yes(u.bio_enabled) && !removed ? <Txt variant="caption" style={{ color: c.danger }}>Biometric off for this employee</Txt> : null}
            {u.emp_id && u.is_active !== null && !yes(u.is_active) && !removed ? <Txt variant="caption" style={{ color: c.danger }}>Employee not active</Txt> : null}
          </>
        )}
      </View>
      <View style={{ flex: 2.8, gap: 2 }}>
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          <Badge label={check ? "Needs check" : removed ? "Removed" : "Mapped"} tone={check ? "danger" : removed ? "neutral" : "success"} />
          <Badge label={SOURCE[u.source] || u.source} />
        </View>
        {u.check_reason && check ? <Txt variant="caption">{u.check_reason}</Txt> : null}
      </View>
      <View style={{ flex: 2, flexDirection: "row", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
        {check ? <Btn label="Confirm" onPress={() => onMap(u.device_pin, emp)} busy={busy === "map:" + u.device_pin} /> : null}
        {removed ? <Btn label="Map again" variant="secondary" onPress={() => onMap(u.device_pin, u.emp_id || "")} busy={busy === "map:" + u.device_pin} /> : null}
        {!removed ? <Btn label="Remove" variant="secondary" onPress={() => onRemove(u)} busy={busy === "rm:" + u.device_pin} /> : null}
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ scans not counted

function RejectedScans({ companyId, devices, onChanged }: { companyId: string; devices: DeviceRow[]; onChanged: () => void }) {
  const [rows, setRows] = useState<RejectedRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [emp, setEmp] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const q = companyId ? `?companyId=${encodeURIComponent(companyId)}` : "";
      setRows(await pcall<RejectedRow[]>(`/biometric/rejected${q}`));
    } catch (e: any) { setError(e.message); }
  }, [companyId]);
  useEffect(() => { load(); }, [load]);

  const registered = new Set(devices.map((d) => d.device_sn));
  const canMap = (r: RejectedRow) => registered.has(r.device_sn) && (r.reason === "NOT_MAPPED" || r.reason === "NEEDS_CHECK");

  const map = async (r: RejectedRow) => {
    const e = (emp[r.id] ?? r.emp_id ?? "").trim();
    if (!e) { notify("Map person", "Enter the employee ID for this user ID."); return; }
    setBusy(r.id);
    try {
      await pcall(`/biometric/devices/${encodeURIComponent(r.device_sn)}/users`, "POST", { devicePin: r.device_pin, empId: e });
      load();
      onChanged();
    } catch (x: any) { notify("Not mapped", x.message); } finally { setBusy(null); }
  };

  const done = async (r: RejectedRow) => {
    setBusy(r.id);
    try {
      await pcall(`/biometric/rejected/${r.id}/resolve`, "POST", {});
      load();
      onChanged();
    } catch (x: any) { notify("Not changed", x.message); } finally { setBusy(null); }
  };

  if (error) return <Card style={{ padding: 16 }}><Txt style={{ color: c.danger }}>{error}</Txt></Card>;
  if (!rows) return <ActivityIndicator color={c.primary} />;

  return (
    <Card>
      <View style={{ padding: 16, borderBottomWidth: 1, borderBottomColor: c.border }}>
        <Txt variant="caption">
          Scans the new rule does not count, one line per machine + user ID + reason (newest first). While the server runs in LOG mode
          the old rule still decides: clear this list, then switch the server to ENFORCE.
        </Txt>
      </View>
      {rows.length === 0 ? <Txt style={{ padding: 16 }}>Nothing here. Every scan was counted.</Txt> : null}
      {rows.map((r) => (
        <View key={r.id} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.border, gap: 8 }}>
          <View style={{ flex: 2 }}>
            <Txt variant="strong">{r.device_name ? `${r.device_name}${r.location ? ` · ${r.location}` : ""}` : r.device_sn}</Txt>
            <Txt variant="caption">{r.device_sn} · user ID {r.device_pin}</Txt>
          </View>
          <View style={{ flex: 3 }}>
            <Txt variant="strong" style={{ color: c.danger }}>{REASON[r.reason] || r.reason}</Txt>
            {r.detail ? <Txt variant="caption">{r.detail}</Txt> : null}
          </View>
          <View style={{ flex: 1.6 }}>
            <Txt>{r.scan_count} scan{r.scan_count === 1 ? "" : "s"}</Txt>
            <Txt variant="caption">Last {fmtDateTime(r.last_at)}</Txt>
          </View>
          <View style={{ flex: 3, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap" }}>
            {canMap(r) ? (
              <>
                <Input style={{ width: 130 }} value={emp[r.id] ?? r.emp_id ?? ""} placeholder="Employee ID" autoCapitalize="characters"
                  onChangeText={(v) => setEmp((m) => ({ ...m, [r.id]: v }))} />
                <Btn label="Map" onPress={() => map(r)} busy={busy === r.id} />
              </>
            ) : null}
            <Btn label="Done" variant="secondary" onPress={() => done(r)} busy={busy === r.id && !canMap(r)} />
          </View>
        </View>
      ))}
    </Card>
  );
}
