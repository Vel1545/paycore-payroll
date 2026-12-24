// Reports & Rules > Deductions: the company's payroll deduction rules, saved and used by payroll.
//   Statutory: Provident Fund (EPF), ESI, Professional Tax (state slabs)
//   Income tax (TDS): per employee, explained only
//   Attendance: how a LOP day is valued, attendance penalties on/off
// A live preview shows one salary's employee deductions, take-home and employer cost with the rules on screen.
// Backend: GET/PUT /api/admin/payroll-rules/deductions (payroll_policy_json). Saved rules apply from the next
// payroll calculation / Recalculate; months already calculated keep their amounts.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Platform, Switch, TextInput, TouchableOpacity, View } from "react-native";
import {
  AlertTriangle, Building2, CalendarX, CheckCircle2, Info, Landmark, Plus, Receipt, RotateCcw, Save, ShieldCheck, Trash2, Users, Wallet,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Text } from "../ui/AppText";
import { alpha, useBrand } from "../../theme/brandTheme";
import { finish, RADIUS } from "../../theme/finish";
import { fontFamilyFor } from "../../theme/fonts";
import { BASE_HOST } from "../../constants/config";
import { UserSession } from "../../services/UserSession";
import { formatINR } from "../../utils/currency";
import { useCanEdit } from "../../services/Access";
import ViewOnlyNote, { VIEW_ONLY_MSG } from "../ui/ViewOnlyNote";

const API = `${BASE_HOST}/api/admin/payroll-rules/deductions`;
const STRUCTURE_API = `${BASE_HOST}/api/admin/payroll-rules/salary-structure`;

type Slab = { upTo: string; amount: string; febAmount: string };
type Form = {
  pfEnabled: boolean; pfEmployeePercent: string; pfEmployerPercent: string; pfCapAtCeiling: boolean; pfWageCeilingInr: string;
  esiEnabled: boolean; esiEmployeePercent: string; esiEmployerPercent: string; esiGrossCeilingInr: string;
  ptEnabled: boolean; ptState: string; ptSlabs: Slab[];
  lopDivisor: "CALENDAR_DAYS" | "WORKING_DAYS"; penaltyDeductionEnabled: boolean;
};
type Coverage = { total?: number; pf?: number; esi?: number; under21k?: number; over15k?: number };
type Structure = { basicPercent: number; hraBasis: string; hraValue: number; daBasis: string; daValue: number };

// Starting values per state (monthly, on the month's gross). Rates change: check your state's current notification.
const PT_PRESETS: { state: string; note?: string; slabs: [number | null, number, number?][] }[] = [
  { state: "Karnataka", slabs: [[24999, 0], [null, 200, 300]] },
  { state: "Maharashtra", note: "Men's slabs. Women earning up to ₹25,000 are exempt — mark them exempt per employee.", slabs: [[7500, 0], [10000, 175], [null, 200, 300]] },
  { state: "Tamil Nadu", note: "Tamil Nadu levies PT half-yearly; these are monthly equivalents of the half-yearly slabs.", slabs: [[3500, 0], [5000, 30], [7500, 71], [10000, 155], [12500, 171], [null, 208]] },
  { state: "West Bengal", slabs: [[10000, 0], [15000, 110], [25000, 130], [40000, 150], [null, 200]] },
  { state: "Telangana", slabs: [[15000, 0], [20000, 150], [null, 200]] },
  { state: "Andhra Pradesh", slabs: [[15000, 0], [20000, 150], [null, 200]] },
  { state: "Gujarat", slabs: [[11999, 0], [null, 200]] },
  { state: "Madhya Pradesh", slabs: [[18750, 0], [25000, 125], [33333, 167], [null, 208, 212]] },
];

const n = (s: string | number | null | undefined, d = 0) => {
  const v = typeof s === "number" ? s : parseFloat(String(s ?? "").replace(/,/g, ""));
  return Number.isFinite(v) ? v : d;
};
const str = (v: number | null | undefined) => (v == null ? "" : String(v));
const notify = (title: string, msg: string) => (Platform.OS === "web" ? window.alert(`${title}\n\n${msg}`) : Alert.alert(title, msg));
const confirmAsk = (title: string, msg: string, onOk: () => void) => {
  if (Platform.OS === "web") { if (window.confirm(`${title}\n\n${msg}`)) onOk(); return; }
  Alert.alert(title, msg, [{ text: "Cancel", style: "cancel" }, { text: "Save", onPress: onOk }]);
};

function fromServer(d: any): Form {
  return {
    pfEnabled: !!d.pfEnabled, pfEmployeePercent: str(d.pfEmployeePercent ?? 12), pfEmployerPercent: str(d.pfEmployerPercent ?? 12),
    pfCapAtCeiling: !!d.pfCapAtCeiling, pfWageCeilingInr: str(d.pfWageCeilingInr ?? 15000),
    esiEnabled: !!d.esiEnabled, esiEmployeePercent: str(d.esiEmployeePercent ?? 0.75), esiEmployerPercent: str(d.esiEmployerPercent ?? 3.25),
    esiGrossCeilingInr: str(d.esiGrossCeilingInr ?? 21000),
    ptEnabled: !!d.ptEnabled, ptState: d.ptState ?? "",
    ptSlabs: (d.ptSlabs ?? []).map((s: any) => ({ upTo: str(s.upTo), amount: str(s.amount), febAmount: str(s.febAmount) })),
    lopDivisor: d.lopDivisor === "WORKING_DAYS" ? "WORKING_DAYS" : "CALENDAR_DAYS",
    penaltyDeductionEnabled: d.penaltyDeductionEnabled !== false,
  };
}

function toBody(f: Form) {
  return {
    pfEnabled: f.pfEnabled, pfEmployeePercent: n(f.pfEmployeePercent), pfEmployerPercent: n(f.pfEmployerPercent),
    pfCapAtCeiling: f.pfCapAtCeiling, pfWageCeilingInr: n(f.pfWageCeilingInr, 15000),
    esiEnabled: f.esiEnabled, esiEmployeePercent: n(f.esiEmployeePercent), esiEmployerPercent: n(f.esiEmployerPercent),
    esiGrossCeilingInr: n(f.esiGrossCeilingInr, 21000),
    ptEnabled: f.ptEnabled, ptState: f.ptState,
    ptSlabs: f.ptSlabs.map((s, i) => ({
      upTo: i === f.ptSlabs.length - 1 && s.upTo.trim() === "" ? null : n(s.upTo),
      amount: n(s.amount), febAmount: s.febAmount.trim() === "" ? null : n(s.febAmount),
    })),
    lopDivisor: f.lopDivisor, penaltyDeductionEnabled: f.penaltyDeductionEnabled,
  };
}

/** Full-month Basic and D.A. of a salary under the company structure (same rule as payroll). */
function pfWageOf(salary: number, st: Structure | null) {
  if (!st) return salary * 0.8; // old default: Basic 60% + D.A. 20%
  const basic = (salary * st.basicPercent) / 100;
  let hra = st.hraBasis === "BASIC" ? (basic * st.hraValue) / 100 : st.hraBasis === "FIXED" ? st.hraValue : (salary * st.hraValue) / 100;
  hra = Math.max(0, Math.min(hra, salary - basic));
  // D.A. is either the balance or has its own rule with Basic taking the balance: Basic + D.A. = salary - HRA either way
  return salary - hra;
}

function ptOf(slabs: Slab[], gross: number, feb: boolean) {
  for (let i = 0; i < slabs.length; i++) {
    const s = slabs[i];
    const open = s.upTo.trim() === "";
    if (open || gross <= n(s.upTo)) return feb && s.febAmount.trim() !== "" ? n(s.febAmount) : n(s.amount);
  }
  return 0;
}

export default function DeductionRules({ wide = false }: { wide?: boolean }) {
  const bt = useBrand();
  const fin = finish(bt);
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const adminEmpId = UserSession.empId;
  // Company Settings > Modules & Access: VIEW = see the rules, EDIT = change and save them
  const mayEdit = useCanEdit("PAYROLL_RULES");
  const [saved, setSaved] = useState<Form | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [meta, setMeta] = useState<{ coverage: Coverage; ptReady: boolean }>({ coverage: {}, ptReady: true });
  const [structure, setStructure] = useState<Structure | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sample, setSample] = useState("30000");

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const res = await fetch(`${API}?adminEmpId=${encodeURIComponent(adminEmpId)}`);
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.message || `Could not load (${res.status})`);
      const f = fromServer(d);
      setSaved(f); setForm(f);
      setMeta({ coverage: d.coverage ?? {}, ptReady: d.ptReady !== false });
      try {
        const r2 = await fetch(`${STRUCTURE_API}?adminEmpId=${encodeURIComponent(adminEmpId)}`);
        if (r2.ok) setStructure(await r2.json());
      } catch { /* preview falls back to the default split */ }
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, [adminEmpId]);
  useEffect(() => { load(); }, [load]);

  const dirty = useMemo(() => !!form && !!saved && JSON.stringify(toBody(form)) !== JSON.stringify(toBody(saved)), [form, saved]);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  // ---------------------------------------------------------------- live preview
  const preview = useMemo(() => {
    if (!form) return null;
    const salary = Math.max(0, n(sample));
    const pfWage = pfWageOf(salary, structure);
    const pfBase = form.pfCapAtCeiling ? Math.min(pfWage, n(form.pfWageCeilingInr, 15000)) : pfWage;
    const pf = form.pfEnabled ? Math.round((pfBase * n(form.pfEmployeePercent)) / 100) : 0;
    const erPf = form.pfEnabled ? Math.round((pfBase * n(form.pfEmployerPercent)) / 100) : 0;
    const statWage = Math.min(pfWage, 15000);
    const eps = form.pfEnabled ? Math.min(erPf, Math.min(1250, Math.round(statWage * 0.0833))) : 0;
    const edli = form.pfEnabled ? Math.min(75, Math.round(statWage * 0.005)) : 0;
    const pfAdmin = form.pfEnabled ? Math.round(pfBase * 0.005) : 0;
    const esiOn = form.esiEnabled && salary <= n(form.esiGrossCeilingInr, 21000);
    const esi = esiOn ? Math.ceil((salary * n(form.esiEmployeePercent)) / 100) : 0;
    const erEsi = esiOn ? Math.ceil((salary * n(form.esiEmployerPercent)) / 100) : 0;
    const pt = form.ptEnabled ? ptOf(form.ptSlabs, salary, false) : 0;
    const ptFeb = form.ptEnabled ? ptOf(form.ptSlabs, salary, true) : 0;
    const employee = pf + esi + pt;
    const employer = erPf + edli + pfAdmin + erEsi;
    return { salary, pfWage, pfBase, pf, erPf, eps, epf: erPf - eps, edli, pfAdmin, esiOn, esi, erEsi, pt, ptFeb, employee, takeHome: salary - employee, employer, ctc: salary + employer };
  }, [form, sample, structure]);

  // ---------------------------------------------------------------- save
  const problems = useMemo(() => {
    if (!form) return [];
    const p: string[] = [];
    if (form.pfEnabled && n(form.pfEmployeePercent) < 10) p.push("Employee PF below 10% is below the statutory rate (12%, or 10% for some small establishments).");
    if (form.ptEnabled && form.ptSlabs.length === 0) p.push("Add at least one professional tax slab, or switch professional tax off.");
    form.ptSlabs.forEach((s, i) => {
      const last = i === form.ptSlabs.length - 1;
      if (!last && s.upTo.trim() === "") p.push(`Slab ${i + 1}: enter the upper limit (only the last slab can be "and above").`);
      if (i > 0 && s.upTo.trim() !== "" && n(s.upTo) <= n(form.ptSlabs[i - 1].upTo)) p.push(`Slab ${i + 1}: the limit must be above slab ${i}.`);
      const year = n(s.amount) * 11 + (s.febAmount.trim() === "" ? n(s.amount) : n(s.febAmount));
      if (year > 2500) p.push(`Slab ${i + 1}: adds up to ${formatINR(year)} a year; professional tax is at most ₹2,500 a year.`);
    });
    return p;
  }, [form]);

  const save = () => {
    if (!mayEdit) { notify("View only", VIEW_ONLY_MSG); return; }
    if (!form || problems.length) { notify("Please fix", problems.join("\n")); return; }
    confirmAsk("Save deduction rules?",
      "Payroll uses these rules from the next salary calculation or Recalculate. Months already calculated keep their amounts until you recalculate them.",
      async () => {
        setBusy(true);
        try {
          const res = await fetch(API, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ adminEmpId, ...toBody(form) }) });
          const d = await res.json().catch(() => null);
          if (!res.ok) throw new Error(d?.message || `Could not save (${res.status})`);
          const f = fromServer(d);
          setSaved(f); setForm(f);
          setMeta({ coverage: d.coverage ?? {}, ptReady: d.ptReady !== false });
          notify("Saved", "Deduction rules saved. They apply from the next payroll calculation.");
        } catch (e: any) { notify("Could not save", e.message); }
        finally { setBusy(false); }
      });
  };

  // ---------------------------------------------------------------- render
  if (loading) return <View style={{ paddingVertical: 64, alignItems: "center" }}><ActivityIndicator color={bt.primary} /></View>;
  if (error || !form || !preview) {
    return (
      <View style={[card, { padding: 24, alignItems: "center" }]}>
        <Text style={{ fontSize: 13, fontWeight: "700", color: "#C2352C", textAlign: "center", marginBottom: 12 }}>{error ?? "Could not load the deduction rules."}</Text>
        <TouchableOpacity onPress={load} style={{ height: 42, paddingHorizontal: 20, borderRadius: 12, backgroundColor: bt.primary, justifyContent: "center" }}>
          <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "900" }}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }
  const cov = meta.coverage;
  const stateChip = (on: boolean) => ({
    height: 36, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, justifyContent: "center" as const,
    borderColor: on ? bt.primary : bt.border, backgroundColor: on ? bt.primary : bt.canvas,
  });

  const rules = (
    <View style={{ gap: 16 }}>
      <SectionTitle n={1} title="Statutory deductions" hint="Required by law" />

      {/* PF */}
      <RuleCard icon={Landmark} color={bt.primary} title="Provident Fund (EPF)" on={form.pfEnabled} onToggle={(v) => set("pfEnabled", v)}
        subtitle="Retirement savings. Employee and employer each contribute a % of PF salary (Basic + D.A.)."
        footnote={cov.total ? `PF is switched on for ${cov.pf ?? 0} of ${cov.total} employees (set in each employee's profile).` : undefined}>
        <View style={{ flexDirection: "row", gap: 12 }}>
          <NumField label="Employee share" suffix="%" value={form.pfEmployeePercent} onChange={(v) => set("pfEmployeePercent", v)} hint="Statutory: 12%" />
          <NumField label="Employer share" suffix="%" value={form.pfEmployerPercent} onChange={(v) => set("pfEmployerPercent", v)} hint="Statutory: 12% · cost, not deducted" />
        </View>
        <FieldLabel>PF is worked out on</FieldLabel>
        <View style={{ gap: 8, marginTop: -4 }}>
          <Choice on={form.pfCapAtCeiling} onPress={() => set("pfCapAtCeiling", true)} title={`Basic + D.A. up to ${formatINR(n(form.pfWageCeilingInr, 15000))} (statutory wage ceiling)`}
            desc={`Most companies. Max employee PF ${formatINR(Math.round(n(form.pfWageCeilingInr, 15000) * n(form.pfEmployeePercent) / 100))} a month.${cov.over15k ? ` Affects ${cov.over15k} employee(s) earning above ₹15,000.` : ""}`} />
          <Choice on={!form.pfCapAtCeiling} onPress={() => set("pfCapAtCeiling", false)} title="Full Basic + D.A. (no ceiling)"
            desc="Higher PF for higher salaries. Allowed when the employee and company both agree." />
        </View>
        {form.pfCapAtCeiling && (
          <View style={{ flexDirection: "row" }}>
            <NumField label="Wage ceiling" prefix="₹" value={form.pfWageCeilingInr} onChange={(v) => set("pfWageCeilingInr", v)} hint="EPFO ceiling: ₹15,000" />
            {wide ? <View style={{ flex: 1, marginLeft: 12 }} /> : null}
          </View>
        )}
        <InfoNote text="The employer's 12% splits into Pension (EPS) 8.33% — on at most ₹15,000, max ₹1,250 — and the rest into PF. The employer also pays EDLI insurance 0.5% and admin charges 0.5%. See the preview." />
      </RuleCard>

      {/* ESI */}
      <RuleCard icon={ShieldCheck} color="#0E9F6E" title="Employees' State Insurance (ESI)" on={form.esiEnabled} onToggle={(v) => set("esiEnabled", v)}
        subtitle="Medical and sickness cover for employees earning up to the salary limit."
        footnote={cov.total ? `ESI is switched on for ${cov.esi ?? 0} employees; ${cov.under21k ?? 0} of ${cov.total} earn within ₹21,000.` : undefined}>
        <View style={{ flexDirection: "row", gap: 12 }}>
          <NumField label="Employee share" suffix="%" value={form.esiEmployeePercent} onChange={(v) => set("esiEmployeePercent", v)} hint="Statutory: 0.75%" />
          <NumField label="Employer share" suffix="%" value={form.esiEmployerPercent} onChange={(v) => set("esiEmployerPercent", v)} hint="Statutory: 3.25%" />
        </View>
        <NumField label="Applies when monthly salary is up to" prefix="₹" value={form.esiGrossCeilingInr} onChange={(v) => set("esiGrossCeilingInr", v)} hint="Statutory: ₹21,000 (₹25,000 for disabled employees)" />
        <InfoNote text="Worked out on the salary earned in the month (after LOP), rounded up to the next rupee." />
      </RuleCard>

      {/* PT */}
      <RuleCard icon={Building2} color="#D97706" title="Professional Tax (PT)" on={form.ptEnabled} onToggle={(v) => set("ptEnabled", v)}
        subtitle="State tax on employment, by monthly salary slabs. At most ₹2,500 a year.">
        {!meta.ptReady && (
          <View style={{ flexDirection: "row", gap: 9, padding: 12, borderRadius: 12, backgroundColor: "rgba(217,119,6,0.08)", borderWidth: 1, borderColor: "rgba(217,119,6,0.25)" }}>
            <AlertTriangle size={15} color="#B45309" />
            <Text style={{ flex: 1, fontSize: 12, fontWeight: "700", color: "#B45309", lineHeight: 17 }}>
              The database update for professional tax has not been run yet (db/2026-12-10_professional_tax.sql). You can save the slabs now; payroll deducts PT once it is run.
            </Text>
          </View>
        )}
        <FieldLabel>Your state</FieldLabel>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: -4 }}>
          {PT_PRESETS.map((p) => {
            const on = form.ptState === p.state;
            return (
              <TouchableOpacity key={p.state} accessibilityRole="button" accessibilityState={{ selected: on }} style={stateChip(on)}
                onPress={() => setForm((f) => f && ({ ...f, ptState: p.state, ptSlabs: p.slabs.map(([u, a, fb]) => ({ upTo: str(u), amount: String(a), febAmount: str(fb ?? null) })) }))}>
                <Text style={{ fontSize: 12.5, fontWeight: "800", color: on ? "#FFFFFF" : bt.dark }}>{p.state}</Text>
              </TouchableOpacity>
            );
          })}
          <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: form.ptState === "Custom" }} onPress={() => set("ptState", "Custom")} style={stateChip(form.ptState === "Custom")}>
            <Text style={{ fontSize: 12.5, fontWeight: "800", color: form.ptState === "Custom" ? "#FFFFFF" : bt.dark }}>Other / custom</Text>
          </TouchableOpacity>
        </View>
        {!!PT_PRESETS.find((p) => p.state === form.ptState)?.note && <InfoNote text={PT_PRESETS.find((p) => p.state === form.ptState)!.note!} />}

        <SlabTable slabs={form.ptSlabs} onChange={(s) => set("ptSlabs", s)} compact={!wide} />
        <InfoNote text="Starting values only — PT rates change. Check your state's current notification before saving. To exempt someone (e.g. disabled or senior employees), set PT to 0 in that employee's profile deductions." />
      </RuleCard>

      <SectionTitle n={2} title="Income tax (TDS)" hint="Per employee" />
      <View style={[card, { padding: 20, flexDirection: "row", gap: 14, alignItems: "flex-start" }]}>
        <IconTile icon={Receipt} color="#2563EB" />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14.5, fontWeight: "900", color: bt.dark }}>Worked out per employee, not a flat %</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, lineHeight: 18, marginTop: 4 }}>
            Income tax is based on each person's projected yearly income, chosen tax regime (new regime by default) and declared investments, spread over the remaining months. A company-wide % would over- or under-deduct for most people. Payroll does not deduct TDS yet; the payslip shows it as 0 until per-employee tax is set up.
          </Text>
        </View>
      </View>

      <SectionTitle n={3} title="Attendance-based deductions" hint="Company policy" />
      <View style={[card, { padding: 20, gap: 14 }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <IconTile icon={CalendarX} color="#C2352C" />
          <Text style={{ flex: 1, fontSize: 14.5, fontWeight: "900", color: bt.dark }}>Loss of pay (LOP) — value of one unpaid day</Text>
        </View>
        <View style={{ gap: 8 }}>
          <Choice on={form.lopDivisor === "CALENDAR_DAYS"} onPress={() => set("lopDivisor", "CALENDAR_DAYS")}
            title="Salary ÷ days in the month (28–31)" desc={`Most common. ${formatINR(preview.salary)} salary in a 30-day month = ${formatINR(Math.round(preview.salary / 30))} per LOP day.`} />
          <Choice on={form.lopDivisor === "WORKING_DAYS"} onPress={() => set("lopDivisor", "WORKING_DAYS")}
            title="Salary ÷ working days of the month" desc={`Costlier per day. With 26 working days = ${formatINR(Math.round(preview.salary / 26))} per LOP day.`} />
        </View>
        <View style={{ height: 1, backgroundColor: alpha(bt.hero, 0.07) }} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13.5, fontWeight: "900", color: bt.dark }}>Cut attendance penalties from salary</Text>
            <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 2, lineHeight: 17 }}>Late-coming and early-exit penalties from the attendance rules. Off = recorded but not deducted.</Text>
          </View>
          <Switch value={form.penaltyDeductionEnabled} onValueChange={(v) => set("penaltyDeductionEnabled", v)} accessibilityLabel="Cut attendance penalties from salary"
            trackColor={{ true: bt.primary, false: alpha(bt.muted, 0.35) }} thumbColor="#FFFFFF" {...(Platform.OS === "web" ? ({ activeThumbColor: "#FFFFFF" } as any) : {})} />
        </View>
        <InfoNote text="Salary advances and other one-off deductions are entered per employee on the salary screen." />
      </View>
    </View>
  );

  const previewPanel = (
    <View style={{ gap: 16 }}>
      <SectionTitle n={4} title="Preview" hint="Not saved" />
      <View style={[card, { padding: 18, gap: 14 }]}>
        <View>
          <FieldLabel>Monthly salary (full month)</FieldLabel>
          <View style={{ flexDirection: "row", alignItems: "center", height: 48, paddingHorizontal: 14, borderRadius: 14, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, gap: 6, marginTop: 7 }}>
            <Text style={{ fontSize: 15, fontWeight: "900", color: bt.primary }}>₹</Text>
            <TextInput value={sample} onChangeText={(v) => setSample(v.replace(/[^\d.]/g, ""))} keyboardType="numeric" accessibilityLabel="Sample monthly salary"
              style={[{ flex: 1, minWidth: 0, height: 46, fontSize: 16, color: bt.dark, fontFamily: fontFamilyFor(bt.font, "900"), fontWeight: "normal" }, Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null]} />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
            {[15000, 21000, 30000, 50000].map((v) => {
              const on = n(sample) === v;
              return (
                <TouchableOpacity key={v} onPress={() => setSample(String(v))} accessibilityRole="button"
                  style={{ height: 30, paddingHorizontal: 11, borderRadius: 9, justifyContent: "center", borderWidth: 1,
                    borderColor: on ? alpha(bt.primary, 0.4) : bt.border, backgroundColor: on ? alpha(bt.primary, 0.08) : bt.card }}>
                  <Text style={{ fontSize: 12, fontWeight: "800", color: on ? bt.primary : bt.dark }}>{formatINR(v)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 8 }}>
            PF salary (Basic + D.A.) <Text style={{ fontWeight: "900", color: bt.dark }}>{formatINR(Math.round(preview.pfWage))}</Text>{structure ? " from your salary structure" : ""}.
          </Text>
        </View>

        <PreviewGroup icon={Wallet} color="#C2352C" title="Employee deductions">
          <Row label={`PF ${form.pfEmployeePercent}% of ${formatINR(Math.round(preview.pfBase))}`} value={preview.pf} off={!form.pfEnabled} minus />
          <Row label={preview.esiOn ? `ESI ${form.esiEmployeePercent}%` : form.esiEnabled ? "ESI (salary above limit)" : "ESI"} value={preview.esi} off={!form.esiEnabled} minus />
          <Row label={`Professional tax${preview.ptFeb !== preview.pt ? ` (${formatINR(preview.ptFeb)} in Feb)` : ""}`} value={preview.pt} off={!form.ptEnabled} minus />
          <Row label="Total" value={preview.employee} bold minus />
        </PreviewGroup>

        <LinearGradient colors={fin.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }}
          style={[{ borderRadius: 20, padding: 18, overflow: "hidden" }, fin.float]}>
          <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.26), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.4, y: 0.9 }}
            style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
          <Text style={{ fontSize: 11, fontWeight: "800", letterSpacing: 0.7, textTransform: "uppercase", color: "rgba(255,255,255,0.75)" }}>Take-home</Text>
          <Text style={{ fontSize: 30, fontWeight: "900", letterSpacing: -0.6, color: "#FFFFFF", marginTop: 4 }}>{formatINR(preview.takeHome, "always")}</Text>
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: "rgba(255,255,255,0.72)", marginTop: 2 }}>before LOP, TDS and advances</Text>
        </LinearGradient>

        <PreviewGroup icon={Building2} color={bt.primary} title="Employer cost (not deducted)">
          <Row label={`PF ${form.pfEmployerPercent}% · Pension (EPS) ${formatINR(preview.eps)} + PF ${formatINR(preview.epf)}`} value={preview.erPf} off={!form.pfEnabled} />
          <Row label="EDLI insurance 0.5%" value={preview.edli} off={!form.pfEnabled} />
          <Row label="PF admin charges 0.5%" value={preview.pfAdmin} off={!form.pfEnabled} />
          <Row label={`ESI ${form.esiEmployerPercent}%`} value={preview.erEsi} off={!form.esiEnabled} />
          <Row label="Cost to company (monthly)" value={preview.ctc} bold />
        </PreviewGroup>
        <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted, lineHeight: 16 }}>
          Payslips show employee PF, ESI and PT; payroll stores the employer PF and ESI. EDLI and admin charges are shown here for costing only.
        </Text>
      </View>
    </View>
  );

  return (
    <View style={{ gap: 18 }}>
      {/* summary */}
      <View style={[card, { padding: wide ? 22 : 18, gap: 14 }]}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
            <ShieldCheck size={19} color={bt.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16.5, fontWeight: "900", color: bt.dark }}>Deduction rules</Text>
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 2, lineHeight: 18 }}>
              What payroll cuts from salaries, company-wide. Used from the next salary calculation or Recalculate.
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <StatusPill on={form.pfEnabled} label={`PF ${form.pfEmployeePercent}%${form.pfCapAtCeiling ? " · capped" : ""}`} />
          <StatusPill on={form.esiEnabled} label={`ESI ${form.esiEmployeePercent}%`} />
          <StatusPill on={form.ptEnabled} label={form.ptEnabled ? `PT · ${form.ptState || "custom slabs"}` : "Professional tax"} />
          <StatusPill on label={form.lopDivisor === "CALENDAR_DAYS" ? "LOP ÷ calendar days" : "LOP ÷ working days"} />
          <StatusPill on={form.penaltyDeductionEnabled} label="Attendance penalties" />
        </View>
      </View>

      {wide ? (
        <View style={{ flexDirection: "row", gap: 18, alignItems: "flex-start" }}>
          <View style={{ flex: 1, minWidth: 0 }}>{rules}</View>
          <View style={{ width: 380 }}>{previewPanel}</View>
        </View>
      ) : (
        <View style={{ gap: 18 }}>
          {rules}
          {previewPanel}
        </View>
      )}

      {/* save bar (EDIT access only) */}
      {!mayEdit ? <ViewOnlyNote /> : (
        <View style={[{ borderRadius: 20, padding: wide ? 12 : 14, paddingLeft: wide ? 18 : 14, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, borderWidth: 1 },
          dirty ? [{ backgroundColor: bt.hero, borderColor: bt.hero }, fin.float] : [{ backgroundColor: bt.card, borderColor: alpha(bt.hero, 0.06) }, fin.card]]}>
          <View style={{ flex: wide ? 1 : undefined, width: wide ? undefined : "100%", minWidth: 160, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: wide ? 0 : 4 }}>
            {dirty ? <AlertTriangle size={16} color="#FFD58A" /> : <CheckCircle2 size={16} color="#15803D" />}
            <Text style={{ fontSize: 13, fontWeight: "800", color: dirty ? "#FFFFFF" : bt.muted }}>{dirty ? "You have unsaved changes." : "All changes saved."}</Text>
          </View>
          {dirty && (
            <TouchableOpacity onPress={() => setForm(saved)} accessibilityRole="button"
              style={{ flexGrow: wide ? 0 : 1, justifyContent: "center", height: 42, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: "rgba(255,255,255,0.35)", backgroundColor: "rgba(255,255,255,0.08)", flexDirection: "row", alignItems: "center", gap: 7 }}>
              <RotateCcw size={14} color="#FFFFFF" />
              <Text style={{ fontSize: 13, fontWeight: "800", color: "#FFFFFF" }}>Undo changes</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={save} disabled={busy || !dirty} accessibilityRole="button"
            style={{ flexGrow: wide ? 0 : 1, justifyContent: "center", height: 42, paddingHorizontal: 18, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 7,
              backgroundColor: dirty ? "#FFFFFF" : bt.primary, opacity: dirty ? 1 : 0.5 }}>
            {busy ? <ActivityIndicator size="small" color={bt.primary} /> : <Save size={14} color={dirty ? bt.primary : "#FFFFFF"} />}
            <Text style={{ fontSize: 13, fontWeight: "900", color: dirty ? bt.primary : "#FFFFFF" }}>Save rules</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

// ------------------------------------------------------------------ pieces
function IconTile({ icon: Icon, color }: { icon: any; color: string }) {
  return (
    <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: alpha(color, 0.12), alignItems: "center", justifyContent: "center" }}>
      <Icon size={18} color={color} />
    </View>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  const bt = useBrand();
  return <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.7 }}>{children}</Text>;
}

function SectionTitle({ n: num, title, hint }: { n: number; title: string; hint?: string }) {
  const bt = useBrand();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 2, flexWrap: "wrap" }}>
      <View style={{ width: 24, height: 24, borderRadius: 8, backgroundColor: bt.primary, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontSize: 12, fontWeight: "900", color: "#FFFFFF" }}>{num}</Text>
      </View>
      <Text style={{ fontSize: 15, fontWeight: "900", color: bt.dark }}>{title}</Text>
      {!!hint && (
        <View style={{ height: 24, paddingHorizontal: 9, borderRadius: 999, justifyContent: "center", backgroundColor: alpha(bt.muted, 0.1) }}>
          <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted }}>{hint}</Text>
        </View>
      )}
    </View>
  );
}

function StatusPill({ on, label }: { on: boolean; label: string }) {
  const bt = useBrand();
  const c = on ? "#15803D" : bt.muted;
  return (
    <View style={{ height: 30, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 7,
      borderColor: alpha(c, 0.25), backgroundColor: on ? alpha(c, 0.08) : bt.canvas }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c }} />
      <Text style={{ fontSize: 12, fontWeight: "800", color: c }}>{label}{on ? "" : " · off"}</Text>
    </View>
  );
}

function RuleCard({ icon, color, title, subtitle, on, onToggle, footnote, children }: {
  icon: any; color: string; title: string; subtitle: string; on: boolean; onToggle: (v: boolean) => void; footnote?: string; children: React.ReactNode;
}) {
  const bt = useBrand();
  const fin = finish(bt);
  return (
    <View style={[{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card, padding: 20, gap: 14, overflow: "hidden" }, fin.card]}>
      <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 4, backgroundColor: on ? color : alpha(bt.muted, 0.25) }} />
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 14 }}>
        <IconTile icon={icon} color={on ? color : bt.muted} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14.5, fontWeight: "900", color: bt.dark }}>{title}</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 2, lineHeight: 18 }}>{subtitle}</Text>
        </View>
        <Switch value={on} onValueChange={onToggle} accessibilityLabel={`${title} on or off`}
          trackColor={{ true: bt.primary, false: alpha(bt.muted, 0.35) }} thumbColor="#FFFFFF" {...(Platform.OS === "web" ? ({ activeThumbColor: "#FFFFFF" } as any) : {})} />
      </View>
      {on ? children : (
        <View style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: bt.canvas }}>
          <Text style={{ fontSize: 12, fontWeight: "700", color: bt.muted }}>Off — not deducted for anyone in the company.</Text>
        </View>
      )}
      {!!footnote && on && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, backgroundColor: alpha(bt.primary, 0.06) }}>
          <Users size={14} color={bt.primary} />
          <Text style={{ flex: 1, fontSize: 12, fontWeight: "800", color: bt.primary }}>{footnote}</Text>
        </View>
      )}
    </View>
  );
}

function NumField({ label, value, onChange, prefix, suffix, hint }: {
  label: string; value: string; onChange: (v: string) => void; prefix?: string; suffix?: string; hint?: string;
}) {
  const bt = useBrand();
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 7 }} numberOfLines={2}>{label}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", height: 46, paddingHorizontal: 14, borderRadius: 14, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, gap: 6 }}>
        {!!prefix && <Text style={{ fontSize: 14, fontWeight: "800", color: bt.muted }}>{prefix}</Text>}
        <TextInput value={value} onChangeText={(v) => onChange(v.replace(/[^\d.]/g, ""))} keyboardType="numeric" accessibilityLabel={label}
          style={[{ flex: 1, minWidth: 0, height: 44, fontSize: 14, color: bt.dark, fontFamily: fontFamilyFor(bt.font, "800"), fontWeight: "normal" }, Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null]} />
        {!!suffix && <Text style={{ fontSize: 13, fontWeight: "800", color: bt.muted }}>{suffix}</Text>}
      </View>
      {!!hint && <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.low, marginTop: 5 }}>{hint}</Text>}
    </View>
  );
}

function Choice({ on, onPress, title, desc }: { on: boolean; onPress: () => void; title: string; desc: string }) {
  const bt = useBrand();
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: on }}
      style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, borderWidth: on ? 1.5 : 1,
        borderColor: on ? bt.primary : bt.border, backgroundColor: on ? alpha(bt.primary, 0.05) : bt.card }}>
      <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, marginTop: 1, alignItems: "center", justifyContent: "center", borderColor: on ? bt.primary : bt.low }}>
        {on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: bt.primary }} />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 13.5, fontWeight: "900", color: bt.dark }}>{title}</Text>
        <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 2, lineHeight: 17 }}>{desc}</Text>
      </View>
    </TouchableOpacity>
  );
}

function InfoNote({ text }: { text: string }) {
  const bt = useBrand();
  return (
    <View style={{ flexDirection: "row", gap: 9, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: bt.canvas }}>
      <Info size={14} color={bt.muted} style={{ marginTop: 1 }} />
      <Text style={{ flex: 1, fontSize: 12, fontWeight: "600", color: bt.muted, lineHeight: 17 }}>{text}</Text>
    </View>
  );
}

function SlabTable({ slabs, onChange, compact }: { slabs: Slab[]; onChange: (s: Slab[]) => void; compact?: boolean }) {
  const bt = useBrand();
  const upd = (i: number, k: keyof Slab, v: string) => onChange(slabs.map((s, j) => (j === i ? { ...s, [k]: v.replace(/[^\d.]/g, "") } : s)));
  const from = (i: number) => (i === 0 ? 0 : n(slabs[i - 1].upTo) + 1);
  const head = { fontSize: 10.5, fontWeight: "900" as const, color: bt.muted, textTransform: "uppercase" as const, letterSpacing: 0.6 };
  const cell = [{ height: 38, minWidth: 0, paddingHorizontal: 10, borderRadius: 10, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border,
    fontSize: 13, color: bt.dark, fontFamily: fontFamilyFor(bt.font, "800"), fontWeight: "normal" as const }, Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null];
  return (
    <View style={{ borderWidth: 1, borderColor: bt.border, borderRadius: 16, overflow: "hidden" }}>
      {!compact && <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, height: 38, backgroundColor: alpha(bt.primary, 0.05) }}>
        <Text style={[head, { flex: 1.35 }]}>Monthly salary</Text>
        <Text style={[head, { flex: 1 }]}>PT / month</Text>
        <Text style={[head, { flex: 1 }]}>In Feb</Text>
        <View style={{ width: 30 }} />
      </View>}
      {slabs.length === 0 && <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, paddingHorizontal: 12, paddingVertical: 14 }}>No slabs yet — pick your state above or add a slab.</Text>}
      {slabs.map((s, i) => {
        const last = i === slabs.length - 1;
        if (compact) {
          const mini = { fontSize: 10.5, fontWeight: "800" as const, color: bt.muted, textTransform: "uppercase" as const, letterSpacing: 0.5, marginBottom: 4 };
          return (
            <View key={i} style={{ paddingHorizontal: 12, paddingVertical: 12, gap: 10, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: alpha(bt.hero, 0.07) }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ height: 24, paddingHorizontal: 8, borderRadius: 7, justifyContent: "center", backgroundColor: alpha(bt.primary, 0.08) }}>
                  <Text style={{ fontSize: 11, fontWeight: "900", color: bt.primary }}>Slab {i + 1}</Text>
                </View>
                <Text style={{ fontSize: 12.5, fontWeight: "800", color: bt.dark }}>{formatINR(from(i))} –</Text>
                <TextInput value={s.upTo} onChangeText={(v) => upd(i, "upTo", v)} keyboardType="numeric" placeholder={last ? "and above" : "up to"}
                  placeholderTextColor={bt.low} accessibilityLabel={`Slab ${i + 1} upper limit`} style={[...cell, { flex: 1 }]} />
                <TouchableOpacity onPress={() => onChange(slabs.filter((_, j) => j !== i))} accessibilityLabel={`Remove slab ${i + 1}`} hitSlop={6}
                  style={{ width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(194,53,44,0.08)" }}>
                  <Trash2 size={15} color="#C2352C" />
                </TouchableOpacity>
              </View>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={mini}>PT / month</Text>
                  <TextInput value={s.amount} onChangeText={(v) => upd(i, "amount", v)} keyboardType="numeric" placeholder="0" placeholderTextColor={bt.low}
                    accessibilityLabel={`Slab ${i + 1} monthly amount`} style={cell} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={mini}>In Feb</Text>
                  <TextInput value={s.febAmount} onChangeText={(v) => upd(i, "febAmount", v)} keyboardType="numeric" placeholder="same" placeholderTextColor={bt.low}
                    accessibilityLabel={`Slab ${i + 1} February amount`} style={cell} />
                </View>
              </View>
            </View>
          );
        }
        return (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: alpha(bt.hero, 0.07) }}>
            <View style={{ flex: 1.35, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
              <Text style={{ fontSize: 12, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{formatINR(from(i))} –</Text>
              <TextInput value={s.upTo} onChangeText={(v) => upd(i, "upTo", v)} keyboardType="numeric" placeholder={last ? "and above" : "up to"}
                placeholderTextColor={bt.low} accessibilityLabel={`Slab ${i + 1} upper limit`} style={[...cell, { flex: 1 }]} />
            </View>
            <TextInput value={s.amount} onChangeText={(v) => upd(i, "amount", v)} keyboardType="numeric" placeholder="0" placeholderTextColor={bt.low}
              accessibilityLabel={`Slab ${i + 1} monthly amount`} style={[...cell, { flex: 1 }]} />
            <TextInput value={s.febAmount} onChangeText={(v) => upd(i, "febAmount", v)} keyboardType="numeric" placeholder="same" placeholderTextColor={bt.low}
              accessibilityLabel={`Slab ${i + 1} February amount`} style={[...cell, { flex: 1 }]} />
            <TouchableOpacity onPress={() => onChange(slabs.filter((_, j) => j !== i))} accessibilityLabel={`Remove slab ${i + 1}`} hitSlop={6}
              style={{ width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(194,53,44,0.08)" }}>
              <Trash2 size={14} color="#C2352C" />
            </TouchableOpacity>
          </View>
        );
      })}
      <TouchableOpacity onPress={() => onChange([...slabs, { upTo: "", amount: "", febAmount: "" }])} accessibilityRole="button"
        style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 12, height: 42, borderTopWidth: 1, borderTopColor: alpha(bt.hero, 0.07) }}>
        <Plus size={15} color={bt.primary} />
        <Text style={{ fontSize: 13, fontWeight: "900", color: bt.primary }}>Add slab</Text>
      </TouchableOpacity>
    </View>
  );
}

function PreviewGroup({ icon: Icon, color, title, children }: { icon: any; color: string; title: string; children: React.ReactNode }) {
  const bt = useBrand();
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <View style={{ width: 26, height: 26, borderRadius: 8, backgroundColor: alpha(color, 0.12), alignItems: "center", justifyContent: "center" }}>
          <Icon size={14} color={color} />
        </View>
        <Text style={{ fontSize: 13, fontWeight: "900", color: bt.dark }}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

function Row({ label, value, off, bold, minus }: { label: string; value: number; off?: boolean; bold?: boolean; minus?: boolean }) {
  const bt = useBrand();
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10, paddingVertical: bold ? 10 : 8,
      borderTopWidth: bold ? 1 : 0, borderTopColor: alpha(bt.hero, 0.08), marginTop: bold ? 2 : 0 }}>
      <Text style={{ flex: 1, fontSize: 12.5, lineHeight: 17, fontWeight: bold ? "900" : "600", color: bold ? bt.dark : bt.muted }}>{label}{off ? " · off" : ""}</Text>
      <Text style={{ fontSize: bold ? 14 : 13, fontWeight: "900", color: minus && value > 0 && !off ? "#C2352C" : bt.dark, opacity: off ? 0.4 : 1 }}>
        {formatINR(value, "always")}
      </Text>
    </View>
  );
}
