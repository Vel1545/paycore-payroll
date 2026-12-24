// PayCore Console > Companies: list, new company, and one company's details / plan / app settings / first admin.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, Switch, Text, View } from "react-native";
import { ChevronLeft, Plus, RefreshCw, Search } from "lucide-react-native";
import { Badge, Btn, Card, Input, Tabs, Txt, ui } from "../components/web/webUi";
import { CompanyFull, CompanyRow, FeatureDef, ModuleDef, confirmAsk, fmtDate, notify, pcall, yes } from "./platformApi";
import { AuditList } from "./ConsoleAdmins";

const c = ui.color;

/** "2027-03-31" from a timestamp (ISO text or epoch ms), for the date box. */
const toDay = (v: any): string => {
  if (v === null || v === undefined || v === "") return "";
  const d = new Date(v);
  if (isNaN(d.getTime())) return String(v).slice(0, 10);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const ACCOUNT_TYPES = ["LIVE", "DEMO", "TRIAL"];

const Chips = ({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) => (
  <View style={{ flexDirection: "row", gap: 6 }}>
    {options.map((o) => {
      const on = o === value;
      return (
        <Pressable key={o} onPress={() => onChange(o)} accessibilityRole="button" accessibilityState={{ selected: on }}
          style={{ paddingHorizontal: 14, height: 34, borderRadius: 8, justifyContent: "center", borderWidth: 1,
            borderColor: on ? c.primary : c.borderStrong, backgroundColor: on ? c.primarySoft : c.surface }}>
          <Text style={{ fontFamily: ui.font, fontSize: 13, fontWeight: "600", color: on ? c.primary : c.text }}>{o}</Text>
        </Pressable>
      );
    })}
  </View>
);

const Row = ({ children }: { children: React.ReactNode }) => (
  <View style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}>{children}</View>
);
const Cell = ({ children, w = 260 }: { children: React.ReactNode; w?: number }) => <View style={{ flexGrow: 1, flexBasis: w }}>{children}</View>;

// ------------------------------------------------------------------ details form (new + edit)

type DetailsForm = {
  company_code: string; company_name: string; legal_name: string; gstin: string; pan: string;
  contact_email: string; contact_phone: string; account_type: string; demo_expires_at: string;
  max_employees: string; is_active: boolean;
};

const emptyForm = (): DetailsForm => ({
  company_code: "", company_name: "", legal_name: "", gstin: "", pan: "", contact_email: "", contact_phone: "",
  account_type: "LIVE", demo_expires_at: "", max_employees: "100", is_active: true,
});

const formOf = (d: Record<string, any>): DetailsForm => ({
  company_code: d.company_code ?? "", company_name: d.company_name ?? "", legal_name: d.legal_name ?? "",
  gstin: d.gstin ?? "", pan: d.pan ?? "", contact_email: d.contact_email ?? "", contact_phone: d.contact_phone ?? "",
  account_type: d.account_type ?? "LIVE", demo_expires_at: toDay(d.demo_expires_at),
  max_employees: d.max_employees != null ? String(d.max_employees) : "", is_active: yes(d.is_active),
});

/** Only what changed (edit) / everything filled (new), in the backend's column names. */
function bodyOf(f: DetailsForm, before?: DetailsForm): Record<string, any> {
  const out: Record<string, any> = {};
  (Object.keys(f) as (keyof DetailsForm)[]).forEach((k) => {
    if (before && f[k] === before[k]) return;
    const v = f[k];
    if (k === "is_active") out[k] = v ? "Y" : "N";
    else if (k === "demo_expires_at") out[k] = String(v).trim() || null;
    else if (!before && String(v).trim() === "") return;
    else out[k] = String(v).trim();
  });
  return out;
}

function DetailsFields({ f, set, editingCode = true }: { f: DetailsForm; set: (p: Partial<DetailsForm>) => void; editingCode?: boolean }) {
  const needsDate = f.account_type === "DEMO" || f.account_type === "TRIAL";
  return (
    <View style={{ gap: 16 }}>
      <Row>
        <Cell><Input label="Company code *" value={f.company_code} onChangeText={(v) => set({ company_code: v.toUpperCase() })}
          placeholder="e.g. KAVERI" autoCapitalize="characters" editable={editingCode} /></Cell>
        <Cell w={360}><Input label="Company name *" value={f.company_name} onChangeText={(v) => set({ company_name: v })} /></Cell>
      </Row>
      <Row>
        <Cell w={360}><Input label="Legal name" value={f.legal_name} onChangeText={(v) => set({ legal_name: v })} /></Cell>
        <Cell><Input label="GSTIN" value={f.gstin} onChangeText={(v) => set({ gstin: v.toUpperCase() })} /></Cell>
        <Cell><Input label="PAN" value={f.pan} onChangeText={(v) => set({ pan: v.toUpperCase() })} /></Cell>
      </Row>
      <Row>
        <Cell w={320}><Input label="Contact e-mail" value={f.contact_email} onChangeText={(v) => set({ contact_email: v })} autoCapitalize="none" /></Cell>
        <Cell><Input label="Contact phone" value={f.contact_phone} onChangeText={(v) => set({ contact_phone: v })} /></Cell>
      </Row>
      <Row>
        <Cell>
          <Txt variant="label" style={{ marginBottom: 6 }}>Account type</Txt>
          <Chips value={f.account_type} options={ACCOUNT_TYPES} onChange={(v) => set({ account_type: v })} />
        </Cell>
        <Cell><Input label={needsDate ? "Trial ends on * (YYYY-MM-DD)" : "Trial ends on (YYYY-MM-DD)"} value={f.demo_expires_at}
          onChangeText={(v) => set({ demo_expires_at: v })} placeholder="2027-03-31" /></Cell>
        <Cell><Input label="Max employees" value={f.max_employees} onChangeText={(v) => set({ max_employees: v.replace(/[^0-9]/g, "") })} /></Cell>
      </Row>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Switch value={f.is_active} onValueChange={(v) => set({ is_active: v })} accessibilityLabel="Company is active" />
        <Txt>{f.is_active ? "Active: people of this company can log in" : "Inactive: nobody of this company can log in"}</Txt>
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ plan (entitlements)

type Ent = { modules: Record<string, boolean>; features: Record<string, boolean> };

function PlanEditor({ modules, features, value, onChange }: {
  modules: ModuleDef[]; features: FeatureDef[]; value: Ent; onChange: (e: Ent) => void;
}) {
  const modOn = (k: string) => value.modules[k] !== false;
  const featOn = (k: string) => value.features[k] !== false;
  const setMod = (k: string, on: boolean) => onChange({ ...value, modules: { ...value.modules, [k]: on } });
  const setFeat = (k: string, on: boolean) => onChange({ ...value, features: { ...value.features, [k]: on } });
  const groups = [
    { title: "Employee modules", list: modules.filter((m) => m.employee) },
    { title: "Admin modules", list: modules.filter((m) => !m.employee) },
  ];
  return (
    <View style={{ gap: 20 }}>
      {groups.map((g) => (
        <View key={g.title} style={{ gap: 4 }}>
          <Txt variant="label" style={{ textTransform: "uppercase", letterSpacing: 0.6 }}>{g.title}</Txt>
          {g.list.map((m) => {
            const feats = features.filter((f) => f.module === m.key && !f.employee && f.key !== "COMPANY_SETTINGS");
            const on = m.locked || modOn(m.key);
            return (
              <View key={m.key} style={{ borderWidth: 1, borderColor: c.border, borderRadius: 10, padding: 12, backgroundColor: c.surface }}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <View style={{ flex: 1 }}>
                    <Txt variant="strong">{m.label}</Txt>
                    <Txt variant="caption">{m.locked ? "Always included" : on ? "Included in the plan" : "Not included: hidden for the whole company"}</Txt>
                  </View>
                  <Switch value={on} disabled={m.locked} onValueChange={(v) => setMod(m.key, v)} accessibilityLabel={m.label} />
                </View>
                {feats.length > 0 && on ? (
                  <View style={{ marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: c.border, flexDirection: "row", flexWrap: "wrap", gap: 18 }}>
                    {feats.map((f) => (
                      <View key={f.key} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <Switch value={featOn(f.key)} onValueChange={(v) => setFeat(f.key, v)} accessibilityLabel={f.label} />
                        <Txt>{f.label}</Txt>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const entOf = (raw: any): Ent => ({
  modules: { ...(raw?.modules || {}) },
  features: { ...(raw?.features || {}) },
});

// ------------------------------------------------------------------ JSON settings block

function JsonBlock({ title, hint, value, onSave, secret }: {
  title: string; hint: string; value: any; onSave: (v: any) => Promise<void>; secret?: boolean;
}) {
  const initial = useMemo(() => JSON.stringify(value ?? {}, null, 2), [value]);
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setText(initial); setError(null); }, [initial]);
  const changed = text !== initial;
  const save = async () => {
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch {
      setError("This is not valid JSON.");
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) { setError("It must be a JSON object { ... }."); return; }
    setError(null);
    setBusy(true);
    try { await onSave(parsed); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <Card style={{ padding: 16, gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Txt variant="section" style={{ flex: 1 }}>{title}</Txt>
        {secret ? <Badge label="Keys hidden" tone="primary" /> : null}
      </View>
      <Txt variant="caption">{hint}</Txt>
      <Input value={text} onChangeText={setText} multiline numberOfLines={8} autoCapitalize="none" autoCorrect={false}
        style={{ minHeight: 160 } as any} />
      {error ? <Txt style={{ color: c.danger }}>{error}</Txt> : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Btn label="Save" onPress={save} busy={busy} disabled={!changed} />
        {changed ? <Btn label="Undo" variant="secondary" onPress={() => { setText(initial); setError(null); }} /> : null}
      </View>
    </Card>
  );
}

// ------------------------------------------------------------------ one company

function CompanyPage({ id, onBack, onChanged }: { id: string; onBack: () => void; onChanged: () => void }) {
  const [data, setData] = useState<CompanyFull | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState("details");
  const [form, setForm] = useState<DetailsForm>(emptyForm());
  const [saved, setSaved] = useState<DetailsForm>(emptyForm());
  const [plan, setPlan] = useState<Ent>({ modules: {}, features: {} });
  const [busy, setBusy] = useState(false);
  const [admins, setAdmins] = useState<number | null>(null);
  const [admin, setAdmin] = useState({ empId: "", fullName: "", email: "", mobileNumber: "" });

  const apply = (d: CompanyFull) => {
    setData(d);
    const f = formOf(d.details);
    setForm(f);
    setSaved(f);
    setPlan(entOf(d.configs?.entitlements_json));
  };

  const load = useCallback(async () => {
    setError(null);
    try {
      apply(await pcall<CompanyFull>(`/companies/${encodeURIComponent(id)}`));
      const list = await pcall<CompanyRow[]>("/companies");
      setAdmins(Number(list.find((r) => r.company_id === id)?.admins ?? 0));
    } catch (e: any) {
      setError(e.message);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  if (error && !data) {
    return (
      <View style={{ gap: 12 }}>
        <Btn label="Back to companies" variant="secondary" onPress={onBack} icon={<ChevronLeft size={15} color={c.ink} />} />
        <Card style={{ padding: 20 }}><Txt style={{ color: c.danger }}>{error}</Txt></Card>
      </View>
    );
  }
  if (!data) return <ActivityIndicator color={c.primary} style={{ marginTop: 40 }} />;

  const d = data.details;
  const detailsChanged = JSON.stringify(form) !== JSON.stringify(saved);
  const planChanged = JSON.stringify(plan) !== JSON.stringify(entOf(data.configs?.entitlements_json));

  const saveDetails = async () => {
    setBusy(true);
    try {
      apply(await pcall(`/companies/${encodeURIComponent(id)}`, "PUT", bodyOf(form, saved)));
      onChanged();
      notify("Saved", "Company details are saved.");
    } catch (e: any) {
      notify("Not saved", e.message);
    } finally {
      setBusy(false);
    }
  };

  const savePlan = async () => {
    const off = data.modules.filter((m) => plan.modules[m.key] === false).map((m) => m.label);
    if (!confirmAsk("Save the plan?", off.length ? `Not included (hidden for the whole company): ${off.join(", ")}.` : "Every module is included.")) return;
    setBusy(true);
    try {
      apply(await pcall(`/companies/${encodeURIComponent(id)}/configs`, "PUT", { entitlements_json: plan }));
      notify("Saved", "The plan is saved. The company sees it within a minute.");
    } catch (e: any) {
      notify("Not saved", e.message);
    } finally {
      setBusy(false);
    }
  };

  const saveConfig = async (col: string, v: any) => {
    apply(await pcall(`/companies/${encodeURIComponent(id)}/configs`, "PUT", { [col]: v }));
    notify("Saved", "Saved.");
  };

  const createAdmin = async () => {
    if (!admin.empId.trim() || !admin.fullName.trim() || !admin.email.trim()) { notify("First admin", "Employee ID, name and e-mail are needed."); return; }
    if (!confirmAsk("Create the first admin?", `${admin.fullName} (${admin.empId.toUpperCase()}) becomes the admin of ${d.company_name}. They log in with the PayCore app.`)) return;
    setBusy(true);
    try {
      const r = await pcall(`/companies/${encodeURIComponent(id)}/first-admin`, "POST", admin);
      notify("Done", r.message);
      setAdmin({ empId: "", fullName: "", email: "", mobileNumber: "" });
      await load();
      onChanged();
    } catch (e: any) {
      notify("Not created", e.message);
    } finally {
      setBusy(false);
    }
  };

  const cfg = data.configs;

  return (
    <View style={{ gap: 18 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Btn label="Companies" variant="secondary" onPress={onBack} icon={<ChevronLeft size={15} color={c.ink} />} />
        <View style={{ flex: 1 }}>
          <Txt variant="title">{d.company_name}</Txt>
          <Txt variant="caption">{d.company_code} · {d.company_id}</Txt>
        </View>
        <Badge label={yes(d.is_active) ? "Active" : "Inactive"} tone={yes(d.is_active) ? "success" : "danger"} />
        <Badge label={d.account_type} tone={d.account_type === "LIVE" ? "primary" : "neutral"} />
      </View>

      <Tabs active={tab} onChange={setTab} items={[
        { key: "details", label: "Details" },
        { key: "plan", label: "Plan (modules)" },
        { key: "settings", label: "App settings" },
        { key: "admin", label: "First admin" },
        { key: "log", label: "Change log" },
      ]} />

      {tab === "details" && (
        <Card style={{ padding: 20, gap: 20 }}>
          <DetailsFields f={form} set={(p) => setForm((x) => ({ ...x, ...p }))} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Btn label="Save details" onPress={saveDetails} busy={busy} disabled={!detailsChanged} />
            {detailsChanged ? <Btn label="Undo" variant="secondary" onPress={() => setForm(saved)} /> : null}
          </View>
        </Card>
      )}

      {tab === "plan" && (
        <View style={{ gap: 14 }}>
          <Txt>What this company may use. Anything switched off here is hidden for everyone in the company; their admin can only
            choose from what is included (Company Settings in their app).</Txt>
          <PlanEditor modules={data.modules} features={data.features} value={plan} onChange={setPlan} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Btn label="Save plan" onPress={savePlan} busy={busy} disabled={!planChanged} />
            {planChanged ? <Btn label="Undo" variant="secondary" onPress={() => setPlan(entOf(data.configs?.entitlements_json))} /> : null}
          </View>
        </View>
      )}

      {tab === "settings" && (
        <View style={{ gap: 14 }}>
          {!cfg ? <Card style={{ padding: 16 }}><Txt>This company has no app config row yet. Saving any block below creates it.</Txt></Card> : null}
          <Txt variant="caption">Advanced: these are the company's stored settings (JSON). Roles and access are managed by the company's
            own admin. Mail and S3 keys are never shown: leave "••••" as it is to keep a key, or type a new value to replace it.</Txt>
          <JsonBlock title="Feature switches (features_json)" hint="e.g. {&quot;wfhEnabled&quot;: true, &quot;biometricEnabled&quot;: false}"
            value={cfg?.features_json} onSave={(v) => saveConfig("features_json", v)} />
          <JsonBlock title="Attendance policy" hint="attendance_policy_json" value={cfg?.attendance_policy_json} onSave={(v) => saveConfig("attendance_policy_json", v)} />
          <JsonBlock title="Payroll policy" hint="payroll_policy_json" value={cfg?.payroll_policy_json} onSave={(v) => saveConfig("payroll_policy_json", v)} />
          <JsonBlock title="Leave policy" hint="leave_policy_json" value={cfg?.leave_policy_json} onSave={(v) => saveConfig("leave_policy_json", v)} />
          <JsonBlock title="Other settings" hint="extra_configs_json" value={cfg?.extra_configs_json} onSave={(v) => saveConfig("extra_configs_json", v)} />
          <JsonBlock title="Mail settings" hint="mail_config_json (passwords hidden)" value={cfg?.mail_config_json} secret
            onSave={(v) => saveConfig("mail_config_json", v)} />
          <JsonBlock title="S3 storage settings" hint="s3_config_json (keys hidden)" value={cfg?.s3_config_json} secret
            onSave={(v) => saveConfig("s3_config_json", v)} />
        </View>
      )}

      {tab === "admin" && (
        <Card style={{ padding: 20, gap: 16 }}>
          {admins !== null && admins > 0 ? (
            <Txt>This company already has {admins === 1 ? "an admin" : `${admins} admins`}. More users, their settings and roles are
              added by the company's admin in the PayCore app.</Txt>
          ) : (
            <>
              <Txt>Create the company's first admin. They log in with the PayCore app (Employee ID + code on e-mail) and then add
                everyone else themselves. This works only while the company has no admin.</Txt>
              <Row>
                <Cell><Input label="Employee ID *" value={admin.empId} onChangeText={(v) => setAdmin((a) => ({ ...a, empId: v.toUpperCase() }))}
                  placeholder="e.g. KV001" autoCapitalize="characters" /></Cell>
                <Cell w={320}><Input label="Full name *" value={admin.fullName} onChangeText={(v) => setAdmin((a) => ({ ...a, fullName: v }))} /></Cell>
              </Row>
              <Row>
                <Cell w={320}><Input label="E-mail *" value={admin.email} onChangeText={(v) => setAdmin((a) => ({ ...a, email: v }))} autoCapitalize="none" /></Cell>
                <Cell><Input label="Mobile number" value={admin.mobileNumber} onChangeText={(v) => setAdmin((a) => ({ ...a, mobileNumber: v }))} /></Cell>
              </Row>
              <View style={{ flexDirection: "row" }}><Btn label="Create first admin" onPress={createAdmin} busy={busy} /></View>
            </>
          )}
        </Card>
      )}

      {tab === "log" && <AuditList companyId={id} />}
    </View>
  );
}

// ------------------------------------------------------------------ new company

function NewCompany({ onBack, onCreated }: { onBack: () => void; onCreated: (id: string) => void }) {
  const [form, setForm] = useState<DetailsForm>(emptyForm());
  const [plan, setPlan] = useState<Ent>({ modules: {}, features: {} });
  const [catalog, setCatalog] = useState<{ modules: ModuleDef[]; features: FeatureDef[] } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    pcall<{ modules: ModuleDef[]; features: FeatureDef[] }>("/catalog")
      .then(setCatalog)
      .catch(() => { /* plan can be set after creating */ });
  }, []);

  const create = async () => {
    if (!form.company_code.trim() || !form.company_name.trim()) { notify("New company", "Company code and name are needed."); return; }
    setBusy(true);
    try {
      const r = await pcall<CompanyFull>("/companies", "POST", { ...bodyOf(form), entitlements: plan });
      notify("Created", `${r.details.company_name} is created. Next: create its first admin.`);
      onCreated(r.details.company_id);
    } catch (e: any) {
      notify("Not created", e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 18 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Btn label="Companies" variant="secondary" onPress={onBack} icon={<ChevronLeft size={15} color={c.ink} />} />
        <Txt variant="title">New company</Txt>
      </View>
      <Card style={{ padding: 20 }}><DetailsFields f={form} set={(p) => setForm((x) => ({ ...x, ...p }))} /></Card>
      {catalog ? (
        <View style={{ gap: 10 }}>
          <Txt variant="section">Plan: what the company may use</Txt>
          <PlanEditor modules={catalog.modules} features={catalog.features} value={plan} onChange={setPlan} />
        </View>
      ) : (
        <Txt variant="caption">Everything is included. You can change the plan after creating the company.</Txt>
      )}
      <View style={{ flexDirection: "row" }}><Btn label="Create company" onPress={create} busy={busy} /></View>
    </View>
  );
}

// ------------------------------------------------------------------ list

export default function ConsoleCompanies() {
  const [rows, setRows] = useState<CompanyRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try { setRows(await pcall<CompanyRow[]>("/companies")); } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (creating) return <NewCompany onBack={() => setCreating(false)} onCreated={(id) => { setCreating(false); load(); setOpen(id); }} />;
  if (open) return <CompanyPage id={open} onBack={() => { setOpen(null); load(); }} onChanged={load} />;

  const s = q.trim().toLowerCase();
  const shown = (rows || []).filter((r) => !s || [r.company_name, r.company_code, r.company_id].some((v) => String(v || "").toLowerCase().includes(s)));

  return (
    <View style={{ gap: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Txt variant="title">Companies</Txt>
          <Txt variant="caption">{rows ? `${rows.length} companies` : "Loading…"}</Txt>
        </View>
        <Btn label="Refresh" variant="secondary" onPress={load} icon={<RefreshCw size={14} color={c.ink} />} />
        <Btn label="New company" onPress={() => setCreating(true)} icon={<Plus size={15} color="#FFFFFF" />} />
      </View>
      <Input value={q} onChangeText={setQ} placeholder="Search by name, code or id" leading={<Search size={15} color={c.placeholder} />}
        style={{ maxWidth: 420 }} />
      {error ? <Card style={{ padding: 16 }}><Txt style={{ color: c.danger }}>{error}</Txt></Card> : null}
      {!rows && !error ? <ActivityIndicator color={c.primary} /> : null}
      {rows ? (
        <Card>
          <View style={{ flexDirection: "row", paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border }}>
            {[["Company", 3], ["Code", 1.2], ["Type", 1.4], ["Employees", 1.2], ["Admin", 1], ["Status", 1]].map(([l, w]) => (
              <Txt key={l as string} variant="label" style={{ flex: w as number }}>{l as string}</Txt>
            ))}
          </View>
          {shown.length === 0 ? <Txt style={{ padding: 16 }}>No company matches.</Txt> : null}
          {shown.map((r) => (
            <Pressable key={r.company_id} onPress={() => setOpen(r.company_id)} accessibilityRole="button"
              style={(st: any) => ({ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12,
                borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: st.hovered ? c.hover : "transparent" })}>
              <View style={{ flex: 3 }}>
                <Txt variant="strong">{r.company_name}</Txt>
                <Txt variant="caption">{r.company_id}</Txt>
              </View>
              <Txt style={{ flex: 1.2 }}>{r.company_code}</Txt>
              <View style={{ flex: 1.4 }}>
                <Txt>{r.account_type}</Txt>
                {r.account_type !== "LIVE" && r.demo_expires_at ? <Txt variant="caption">until {fmtDate(r.demo_expires_at as any)}</Txt> : null}
              </View>
              <Txt style={{ flex: 1.2 }}>{r.active_employees} / {r.max_employees}</Txt>
              <View style={{ flex: 1, flexDirection: "row" }}>
                <Badge label={Number(r.admins) > 0 ? "Yes" : "None"} tone={Number(r.admins) > 0 ? "success" : "danger"} />
              </View>
              <View style={{ flex: 1, flexDirection: "row" }}>
                <Badge label={!Number(r.has_config) ? "No config" : yes(r.is_active) ? "Active" : "Inactive"}
                  tone={!Number(r.has_config) ? "danger" : yes(r.is_active) ? "success" : "neutral"} />
              </View>
            </Pressable>
          ))}
        </Card>
      ) : null}
    </View>
  );
}
