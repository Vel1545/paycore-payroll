// Company salary structure (Reports & Rules > Salary Calc): how every employee's monthly salary is split into
// Basic / HRA / D.A. Saved for the admin's company; payroll, payslips and the Salary page use it from the next
// calculation. The preview below mirrors PayrollPolicy.heads() in the backend; keep the two the same.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, TextInput, TouchableOpacity, View } from "react-native";
import { CheckCircle2, IndianRupee, Layers, RotateCcw, Save, Scale } from "lucide-react-native";
import { Text } from "../ui/AppText";
import { alpha, themeColor, useBrand } from "../../theme/brandTheme";
import { finish, RADIUS } from "../../theme/finish";
import { fontFamilyFor } from "../../theme/fonts";
import { BASE_HOST } from "../../constants/config";
import { UserSession } from "../../services/UserSession";
import { formatINR } from "../../utils/currency";
import { useCanEdit } from "../../services/Access";
import ViewOnlyNote, { VIEW_ONLY_MSG } from "../ui/ViewOnlyNote";

type HraBasis = "MPS" | "BASIC" | "FIXED";
type DaBasis = "REST" | "MPS" | "BASIC" | "FIXED";
type Rule = { basicPercent: number; hraBasis: HraBasis; hraValue: number; daBasis: DaBasis; daValue: number };
type Server = Rule & {
  pfEnabled: boolean; pfEmployeePercent: number;
  esiEnabled: boolean; esiEmployeePercent: number; esiGrossCeilingInr: number;
  savedForCompany: boolean;
};

const API = `${BASE_HOST}/api/admin/payroll-rules/salary-structure`;

const PRESETS: { label: string; hint: string; rule: Rule }[] = [
  { label: "Common (India)", hint: "Basic 50% · HRA 40% of Basic · D.A. balance",
    rule: { basicPercent: 50, hraBasis: "BASIC", hraValue: 40, daBasis: "REST", daValue: 0 } },
  { label: "Metro city", hint: "Basic 50% · HRA 50% of Basic · D.A. balance",
    rule: { basicPercent: 50, hraBasis: "BASIC", hraValue: 50, daBasis: "REST", daValue: 0 } },
  { label: "App default", hint: "Basic 60% · HRA 20% of salary · D.A. balance",
    rule: { basicPercent: 60, hraBasis: "MPS", hraValue: 20, daBasis: "REST", daValue: 0 } },
];

const notify = (title: string, msg: string) =>
  Platform.OS === "web" ? window.alert(`${title}\n\n${msg}`) : Alert.alert(title, msg);

/** Same maths as PayrollPolicy.heads(): full-month amounts, each capped at what is left; the balance head adds up. */
export function splitSalary(r: Rule, salary: number) {
  const f = Math.max(0, salary);
  if (f <= 0) return { basic: 0, hra: 0, da: 0 };
  const basicF = (f * r.basicPercent) / 100;
  let hraF = r.hraBasis === "BASIC" ? (basicF * r.hraValue) / 100 : r.hraBasis === "FIXED" ? r.hraValue : (f * r.hraValue) / 100;
  hraF = Math.max(0, Math.min(hraF, f - basicF));
  let daF = r.daBasis === "BASIC" ? (basicF * r.daValue) / 100
    : r.daBasis === "MPS" ? (f * r.daValue) / 100
    : r.daBasis === "FIXED" ? r.daValue
    : f - basicF - hraF;
  daF = Math.max(0, Math.min(daF, f - basicF - hraF));
  const round = (v: number) => Math.round(v * 100) / 100;
  if (r.daBasis === "REST") {
    const basic = round(basicF), hra = round(hraF);
    return { basic, hra, da: Math.max(0, round(f - basic - hra)) };
  }
  const hra = round(hraF), da = round(daF);
  return { basic: Math.max(0, round(f - hra - da)), hra, da };
}

/** Colours of the three salary heads (bar, dots, titles). */
const HEAD = { get basic() { return themeColor.primary; }, hra: "#0E9F6E", da: "#D97706" };

function inputText(weight: "700" | "800" = "700") {
  const bt = themeColor;
  return [{ flex: 1, minWidth: 0, fontSize: 14, color: bt.dark, fontFamily: fontFamilyFor(bt.font, weight), fontWeight: "normal" as const, height: 40 },
    Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null];
}

function Segment<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  const bt = useBrand();
  return (
    <View style={{ flexDirection: "row", backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, borderRadius: 14, padding: 4, gap: 4 }}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <TouchableOpacity key={o.id} onPress={() => onChange(o.id)} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={{ flex: 1, height: 36, paddingHorizontal: options.length > 3 ? 2 : 6, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: on ? bt.primary : "transparent" }}>
            <Text style={{ fontSize: options.length > 3 ? 11.5 : 12.5, fontWeight: on ? "900" : "700", color: on ? "#FFFFFF" : bt.muted }} numberOfLines={1}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function NumField({ value, onChange, suffix, prefix, label }: { value: string; onChange: (v: string) => void; suffix?: string; prefix?: string; label: string }) {
  const bt = useBrand();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", height: 46, paddingHorizontal: 14, borderRadius: 14, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, gap: 6 }}>
      {prefix ? <Text style={{ fontSize: 14, fontWeight: "800", color: bt.muted }}>{prefix}</Text> : null}
      <TextInput value={value} onChangeText={(v) => onChange(v.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad"
        accessibilityLabel={label} style={inputText("800")} />
      {suffix ? <Text style={{ fontSize: 12.5, fontWeight: "700", color: bt.muted }}>{suffix}</Text> : null}
    </View>
  );
}

function HeadTitle({ color, title }: { color: string; title: string }) {
  const bt = useBrand();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color }} />
      <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }}>{title}</Text>
    </View>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  const bt = useBrand();
  return <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, lineHeight: 17 }}>{children}</Text>;
}

export default function SalaryStructureCard({ wide = false }: { wide?: boolean }) {
  const bt = useBrand();
  const fin = finish(bt);
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const adminEmpId = UserSession.empId;
  // Company Settings > Modules & Access: VIEW = see the rule, EDIT = change and save it
  const mayEdit = useCanEdit("PAYROLL_RULES");
  const [server, setServer] = useState<Server | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // the form keeps text so a half-typed number ("12.") is not lost
  const [basic, setBasic] = useState("60");
  const [hraBasis, setHraBasis] = useState<HraBasis>("MPS");
  const [hra, setHra] = useState("20");
  const [daBasis, setDaBasis] = useState<DaBasis>("REST");
  const [da, setDa] = useState("0");
  const [sample, setSample] = useState("30000");

  const fill = (r: Rule) => {
    setBasic(String(r.basicPercent)); setHraBasis(r.hraBasis); setHra(String(r.hraValue));
    setDaBasis(r.daBasis); setDa(String(r.daValue || 0));
  };

  const load = useCallback(async () => {
    setLoading(true); setLoadError(null);
    try {
      const res = await fetch(`${API}?adminEmpId=${encodeURIComponent(adminEmpId)}`);
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.message || `Request failed (${res.status})`);
      setServer(body); fill(body);
    } catch (e: any) {
      setLoadError(e.message || "Could not load the salary structure");
    } finally {
      setLoading(false);
    }
  }, [adminEmpId]);

  useEffect(() => { load(); }, [load]);

  const rule: Rule = {
    basicPercent: Number(basic) || 0, hraBasis, hraValue: Number(hra) || 0,
    daBasis, daValue: daBasis === "REST" ? 0 : Number(da) || 0,
  };

  // what the server will refuse, shown before saving
  const problem = useMemo(() => {
    if (rule.basicPercent <= 0 || rule.basicPercent > 100) return "Basic must be more than 0% and at most 100% of the salary.";
    if (hraBasis !== "FIXED" && rule.hraValue > 100) return "HRA % must be at most 100.";
    if (daBasis !== "REST" && daBasis !== "FIXED" && rule.daValue > 100) return "D.A. % must be at most 100.";
    const ofSalary = rule.basicPercent + (hraBasis === "MPS" ? rule.hraValue : 0) + (daBasis === "MPS" ? rule.daValue : 0);
    if (ofSalary > 100) return "Basic, HRA and D.A. as % of the salary add up to more than 100%.";
    return null;
  }, [rule.basicPercent, rule.hraValue, rule.daValue, hraBasis, daBasis]);

  const dirty = !!server && (server.basicPercent !== rule.basicPercent || server.hraBasis !== rule.hraBasis
    || server.hraValue !== rule.hraValue || server.daBasis !== rule.daBasis
    || (rule.daBasis !== "REST" && server.daValue !== rule.daValue));

  const salary = Number(sample) || 0;
  const p = splitSalary(rule, salary);
  const pfWage = p.basic + p.da;
  const pf = server?.pfEnabled ? Math.round((pfWage * (server.pfEmployeePercent ?? 12)) / 100) : 0;
  const esiOn = !!server?.esiEnabled && salary <= (server?.esiGrossCeilingInr ?? 21000);
  const esi = esiOn ? Math.ceil((salary * (server?.esiEmployeePercent ?? 0.75)) / 100) : 0;
  const share = (v: number) => (salary > 0 ? `${Math.round((v / salary) * 1000) / 10}%` : "-");
  const wageShare = salary > 0 ? (pfWage / salary) * 100 : 0;

  const save = async () => {
    if (!mayEdit) { notify("View only", VIEW_ONLY_MSG); return; }
    if (problem) { notify("Check the rule", problem); return; }
    setSaving(true);
    try {
      const res = await fetch(API, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adminEmpId, ...rule }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.message || `Request failed (${res.status})`);
      setServer(body); fill(body);
      notify("Salary structure saved",
        "It is used from the next payroll calculation. For a month that is already calculated, press Recalculate on the Salary page.");
    } catch (e: any) {
      notify("Could not save", e.message || "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <View style={[card, { padding: 32, marginBottom: 18, alignItems: "center" }]}><ActivityIndicator color={bt.primary} /></View>;
  }
  if (loadError) {
    return (
      <View style={[card, { padding: 24, marginBottom: 18, alignItems: "center" }]}>
        <Text style={{ fontSize: 13, fontWeight: "700", color: "#C2352C", textAlign: "center", marginBottom: 12 }}>{loadError}</Text>
        <TouchableOpacity onPress={load} accessibilityRole="button"
          style={{ height: 42, paddingHorizontal: 20, borderRadius: 12, backgroundColor: bt.primary, justifyContent: "center" }}>
          <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "900" }}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const Row = ({ label, rule: text, amount, tone, dot }: { label: string; rule: string; amount: number; tone?: "minus" | "muted"; dot?: string }) => (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: alpha(bt.hero, 0.07), gap: 10 }}>
      <View style={{ flex: 1, flexDirection: "row", alignItems: "flex-start", gap: 9 }}>
        {dot ? <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: dot, marginTop: 4 }} /> : <View style={{ width: 10 }} />}
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13, fontWeight: "900", color: bt.dark }}>{label}</Text>
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted, marginTop: 1, lineHeight: 16 }}>{text}</Text>
        </View>
      </View>
      <Text style={{ fontSize: 13.5, fontWeight: "900", color: tone === "minus" ? "#C2352C" : tone === "muted" ? bt.muted : bt.dark }}>
        {tone === "minus" && amount > 0 ? "-" : ""}{formatINR(amount, "always")}
      </Text>
    </View>
  );

  const hraText = hraBasis === "BASIC" ? `${rule.hraValue}% of Basic` : hraBasis === "FIXED" ? `fixed ${formatINR(rule.hraValue)} (cut for LOP)` : `${rule.hraValue}% of salary`;
  const daText = daBasis === "REST" ? "balance (salary − Basic − HRA)"
    : daBasis === "BASIC" ? `${rule.daValue}% of Basic` : daBasis === "FIXED" ? `fixed ${formatINR(rule.daValue)} (cut for LOP)` : `${rule.daValue}% of salary`;

  const savedTone = server?.savedForCompany ? "#15803D" : bt.muted;
  const sectionLabel = { fontSize: 11, fontWeight: "800" as const, color: bt.muted, textTransform: "uppercase" as const, letterSpacing: 0.8 };
  const headTitle = { fontSize: 14, fontWeight: "900" as const, color: bt.dark };
  const parts = [
    { key: "Basic", v: p.basic, c: HEAD.basic },
    { key: "HRA", v: p.hra, c: HEAD.hra },
    { key: "D.A.", v: p.da, c: HEAD.da },
  ];
  const isSaved = !dirty && !!server?.savedForCompany;
  const savedBadge = (
    <View style={{ height: 30, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 6,
      borderColor: alpha(savedTone, 0.25), backgroundColor: alpha(savedTone, 0.08) }}>
      {server?.savedForCompany ? <CheckCircle2 size={13} color={savedTone} /> : null}
      <Text style={{ fontSize: 11.5, fontWeight: "900", color: savedTone }}>{server?.savedForCompany ? "Saved for company" : "Using app default"}</Text>
    </View>
  );

  const editor = (
    <View style={{ gap: 18 }}>
      {/* presets */}
      <View style={{ gap: 8 }}>
        <Text style={sectionLabel}>Quick start</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {PRESETS.map((pr) => (
            <Pressable key={pr.label} onPress={() => fill(pr.rule)} accessibilityRole="button" accessibilityHint={pr.hint}
              style={(s: any) => ({ flexGrow: 1, flexBasis: wide ? 0 : 150, minWidth: 0, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, borderWidth: 1,
                borderColor: s.hovered ? alpha(bt.primary, 0.4) : bt.border, backgroundColor: s.hovered ? alpha(bt.primary, 0.05) : bt.canvas })}>
              <Text style={{ fontSize: 12.5, fontWeight: "900", color: bt.dark }}>{pr.label}</Text>
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted, marginTop: 2, lineHeight: 16 }}>{pr.hint}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Basic */}
      <View style={{ gap: 8 }}>
        <HeadTitle color={HEAD.basic} title="Basic" />
        <NumField label="Basic percent of salary" value={basic} onChange={setBasic} suffix="% of monthly salary" />
      </View>

      {/* HRA */}
      <View style={{ gap: 8 }}>
        <HeadTitle color={HEAD.hra} title="HRA (house rent allowance)" />
        <Segment<HraBasis> value={hraBasis} onChange={setHraBasis}
          options={[{ id: "BASIC", label: "% of Basic" }, { id: "MPS", label: "% of salary" }, { id: "FIXED", label: "Fixed ₹" }]} />
        <NumField label="HRA value" value={hra} onChange={setHra}
          prefix={hraBasis === "FIXED" ? "₹" : undefined} suffix={hraBasis === "FIXED" ? "per month" : hraBasis === "BASIC" ? "% of Basic" : "% of salary"} />
      </View>

      {/* D.A. */}
      <View style={{ gap: 8 }}>
        <HeadTitle color={HEAD.da} title="D.A. (dearness allowance)" />
        <Segment<DaBasis> value={daBasis} onChange={setDaBasis}
          options={[{ id: "REST", label: "Balance" }, { id: "BASIC", label: "% of Basic" }, { id: "MPS", label: "% of salary" }, { id: "FIXED", label: "Fixed ₹" }]} />
        {daBasis === "REST" ? (
          <Note>D.A. = salary − Basic − HRA, so the three heads always add up to the salary.</Note>
        ) : (
          <>
            <NumField label="D.A. value" value={da} onChange={setDa}
              prefix={daBasis === "FIXED" ? "₹" : undefined} suffix={daBasis === "FIXED" ? "per month" : daBasis === "BASIC" ? "% of Basic" : "% of salary"} />
            <Note>What is left after Basic, HRA and D.A. is added to Basic.</Note>
          </>
        )}
      </View>
    </View>
  );

  const preview = (
    <View style={{ gap: 14 }}>
      <View style={{ backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, borderRadius: 20, padding: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: alpha(bt.primary, 0.12), alignItems: "center", justifyContent: "center" }}>
              <Scale size={15} color={bt.primary} />
            </View>
            <Text style={headTitle}>Preview</Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", height: 38, width: 150, paddingHorizontal: 11, borderRadius: 12, backgroundColor: bt.card, borderWidth: 1, borderColor: bt.border, gap: 6 }}>
            <IndianRupee size={13} color={bt.primary} />
            <TextInput value={sample} onChangeText={(v) => setSample(v.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad"
              accessibilityLabel="Sample monthly salary" style={inputText("800")} />
          </View>
        </View>

        {/* split bar */}
        <View style={{ flexDirection: "row", height: 12, borderRadius: 6, overflow: "hidden", backgroundColor: alpha(bt.hero, 0.08) }}>
          {salary > 0 && parts.map((x) => x.v > 0 ? <View key={x.key} style={{ flex: x.v, backgroundColor: x.c }} /> : null)}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 8, marginBottom: 4 }}>
          {parts.map((x) => (
            <View key={x.key} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: x.c }} />
              <Text style={{ fontSize: 11.5, fontWeight: "800", color: bt.muted }}>{x.key} {share(x.v)}</Text>
            </View>
          ))}
        </View>

        <Row dot={HEAD.basic} label={`Basic · ${share(p.basic)}`} rule={`${rule.basicPercent}% of salary${daBasis === "REST" ? "" : " + balance"}`} amount={p.basic} />
        <Row dot={HEAD.hra} label={`HRA · ${share(p.hra)}`} rule={hraText} amount={p.hra} />
        <Row dot={HEAD.da} label={`D.A. · ${share(p.da)}`} rule={daText} amount={p.da} />
        <Row label="Employee PF" rule={server?.pfEnabled ? `${server?.pfEmployeePercent ?? 12}% of Basic + D.A. (${formatINR(pfWage)}), if PF applies to the person` : "PF is switched off for the company"} amount={pf} tone="minus" />
        <Row label="Employee ESI" rule={esiOn ? `${server?.esiEmployeePercent}% of salary (salary up to ${formatINR(server?.esiGrossCeilingInr)})` : `Not applicable (salary above ${formatINR(server?.esiGrossCeilingInr ?? 21000)} or ESI off)`} amount={esi} tone={esiOn ? "minus" : "muted"} />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 12, gap: 10 }}>
          <Text style={{ fontSize: 13, fontWeight: "900", color: bt.dark, flex: 1 }}>Net before tax / other deductions</Text>
          <Text style={{ fontSize: 17, fontWeight: "900", color: bt.primary }}>{formatINR(Math.max(0, salary - pf - esi), "always")}</Text>
        </View>
        {salary > 0 && wageShare < 50 && (
          <View style={{ marginTop: 10, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, backgroundColor: "rgba(180,83,9,0.08)" }}>
            <Text style={{ fontSize: 12, fontWeight: "700", color: "#B45309", lineHeight: 17 }}>
              Basic + D.A. is {Math.round(wageShare)}% of the salary. The new labour codes expect wages (Basic + D.A.) to be at least 50%.
            </Text>
          </View>
        )}
      </View>

      {problem && (
        <View style={{ paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, backgroundColor: "rgba(194,53,44,0.08)" }}>
          <Text style={{ fontSize: 12, fontWeight: "800", color: "#C2352C" }}>{problem}</Text>
        </View>
      )}

      {/* actions (EDIT access only) */}
      {!mayEdit ? <ViewOnlyNote /> : (
        <View style={{ flexDirection: "row", gap: 10 }}>
          <TouchableOpacity onPress={() => server && fill(server)} disabled={!dirty || saving} accessibilityRole="button"
            style={{ flex: 1, height: 48, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.card, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 12, opacity: dirty ? 1 : 0.5 }}>
            <RotateCcw size={15} color={bt.dark} />
            <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.dark }}>Undo changes</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={save} disabled={saving || !!problem || isSaved} accessibilityRole="button"
            style={[{ flex: 1, height: 48, borderRadius: 14, backgroundColor: isSaved ? "#15803D" : bt.primary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 12,
              opacity: saving || problem ? 0.5 : isSaved ? 0.85 : 1 }, isSaved || problem ? null : fin.primaryGlow]}>
            {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : (
              <>
                {isSaved ? <CheckCircle2 size={15} color="#FFFFFF" /> : <Save size={15} color="#FFFFFF" />}
                <Text style={{ fontSize: 13.5, fontWeight: "900", color: "#FFFFFF" }}>{isSaved ? "Saved" : "Save for company"}</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
      <Note>Used from the next payroll calculation. Months already calculated keep their amounts until you press Recalculate on the Salary page.</Note>
    </View>
  );

  return (
    <View style={[card, { padding: wide ? 24 : 18, marginBottom: 18, gap: 18 }]}>
      {/* title */}
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
        <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
          <Layers size={19} color={bt.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16.5, fontWeight: "900", color: bt.dark }}>Company salary structure</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 2, lineHeight: 18 }}>
            How every employee's monthly salary is split. Used by payroll, payslips and PF.
          </Text>
        </View>
        {wide ? savedBadge : null}
      </View>
      {!wide ? <View style={{ flexDirection: "row", marginTop: -8, marginLeft: 54 }}>{savedBadge}</View> : null}
      <View style={{ height: 1, backgroundColor: alpha(bt.hero, 0.07) }} />

      {wide ? (
        <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start" }}>
          <View style={{ flex: 1, minWidth: 0 }}>{editor}</View>
          <View style={{ width: 430 }}>{preview}</View>
        </View>
      ) : (
        <>
          {editor}
          {preview}
        </>
      )}
    </View>
  );
}
