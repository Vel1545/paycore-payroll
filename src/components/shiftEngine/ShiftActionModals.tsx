// Shift schedule dialogs: change one day, assign shift (guided, with presets), repeat a week, set the regular shift.
import React, { useMemo, useState } from "react";
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, TextInput, TouchableOpacity, View } from "react-native";
import { Check, CheckSquare, ChevronLeft, ChevronRight, Minus, Plus, Search, Square, X } from "lucide-react-native";
import { Text } from "../ui/AppText";
import { alpha, themeColor, useBrand } from "../../theme/brandTheme";
import { finish } from "../../theme/finish";
import { fontFamilyFor } from "../../theme/fonts";
import DateField from "../DateField";
import {
  DOW, DOW_SHORT, Employee, Template, addDays, daysBetween, dowOf, monthEnd, monthStart, nice, notify, overnight, parseYmd,
  range12, shiftCall, weekStart,
} from "./shiftApi";

// ------------------------------------------------------------------ shared pieces
export function Sheet({ visible, title, subtitle, onClose, busy, children }: {
  visible: boolean; title: string; subtitle?: string; onClose: () => void; busy?: boolean; children: React.ReactNode;
}) {
  const bt = useBrand();
  const fin = finish(bt);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => !busy && onClose()}>
      <View nativeID="paycore-themed" style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 16 }}>
        <Pressable style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: alpha(bt.heroDeep, 0.5) }}
          onPress={() => !busy && onClose()} accessibilityLabel="Close" />
        <ScrollView style={{ width: "100%", maxWidth: 520, maxHeight: "92%" }} contentContainerStyle={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">
          <View style={[{ backgroundColor: bt.card, borderRadius: 24, borderWidth: 1, borderColor: alpha(bt.hero, 0.08), padding: 22, gap: 18 }, fin.float]}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" }}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={{ fontSize: 17, fontWeight: "900", color: bt.dark }}>{title}</Text>
                {!!subtitle && <Text style={{ fontSize: 13, fontWeight: "600", color: bt.muted, marginTop: 3, lineHeight: 18 }}>{subtitle}</Text>}
              </View>
              <TouchableOpacity onPress={() => !busy && onClose()} accessibilityLabel="Close" hitSlop={8}
                style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, alignItems: "center", justifyContent: "center" }}>
                <X size={16} color={bt.muted} />
              </TouchableOpacity>
            </View>
            <View style={{ height: 1, backgroundColor: alpha(bt.hero, 0.07), marginTop: -4 }} />
            {children}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  const bt = useBrand();
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 10, gap: 9 }}>
        <View style={{ width: 24, height: 24, borderRadius: 8, backgroundColor: bt.primary, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: 12, fontWeight: "900", color: "#FFFFFF" }}>{n}</Text>
        </View>
        <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

function Chip({ on, label, onPress, color }: { on: boolean; label: string; onPress: () => void; color?: string }) {
  const bt = useBrand();
  const c = color || bt.primary;
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={{
        minHeight: 36, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 12, borderWidth: 1, justifyContent: "center", alignItems: "center",
        borderColor: on ? c : bt.border, backgroundColor: on ? c : bt.canvas,
      }}>
      <Text style={{ fontSize: 12.5, fontWeight: "800", color: on ? "#FFFFFF" : bt.dark }}>{label}</Text>
    </TouchableOpacity>
  );
}

function PrimaryBtn({ label, onPress, busy, disabled }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean }) {
  const bt = useBrand();
  const fin = finish(bt);
  return (
    <TouchableOpacity onPress={onPress} disabled={busy || disabled} accessibilityRole="button"
      style={[{ height: 50, borderRadius: 15, backgroundColor: bt.primary, alignItems: "center", justifyContent: "center", paddingHorizontal: 18, opacity: disabled ? 0.5 : 1 },
        disabled ? null : fin.primaryGlow]}>
      {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={{ color: "#FFFFFF", fontSize: 14.5, fontWeight: "900" }}>{label}</Text>}
    </TouchableOpacity>
  );
}

function IconSquare({ onPress, label, children }: { onPress: () => void; label: string; children: React.ReactNode }) {
  const bt = useBrand();
  return (
    <TouchableOpacity onPress={onPress} accessibilityLabel={label}
      style={{ width: 40, height: 40, borderRadius: 12, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas, alignItems: "center", justifyContent: "center" }}>
      {children}
    </TouchableOpacity>
  );
}

function Label({ children, top = 0 }: { children: React.ReactNode; top?: number }) {
  const bt = useBrand();
  return <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.8, marginTop: top, marginBottom: 8 }}>{children}</Text>;
}

/** A big tappable shift row: colour bar, code, name and times. */
function ShiftOption({ t, on, onPress }: { t: Template; on: boolean; onPress: () => void }) {
  const bt = useBrand();
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: on }}
      style={{ flexDirection: "row", alignItems: "center", borderRadius: 14, borderWidth: on ? 1.5 : 1, paddingHorizontal: 14, paddingVertical: 11,
        borderColor: on ? t.color : bt.border, backgroundColor: on ? alpha(t.color, 0.08) : bt.card }}>
      <View style={{ width: 6, height: 34, borderRadius: 3, marginRight: 12, backgroundColor: t.color }} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }}>{t.code}<Text style={{ fontWeight: "600", color: bt.muted }}>  {t.name}</Text></Text>
        <Text style={{ fontSize: 12, fontWeight: "700", color: t.color, marginTop: 2 }}>{overnight(t.start, t.end) ? "🌙 " : ""}{range12(t.start, t.end)}</Text>
      </View>
      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: on ? 0 : 1.5, borderColor: bt.border, backgroundColor: on ? t.color : "transparent", alignItems: "center", justifyContent: "center" }}>
        {on && <Check size={13} color="#FFFFFF" />}
      </View>
    </TouchableOpacity>
  );
}

function UsualOption({ on, onPress, label = "Back to regular shift", hint = "Undo the change; the person works their regular shift" }: {
  on: boolean; onPress: () => void; label?: string; hint?: string;
}) {
  const bt = useBrand();
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: on }}
      style={{ flexDirection: "row", alignItems: "center", borderRadius: 14, borderWidth: 1, borderStyle: "dashed", paddingHorizontal: 14, paddingVertical: 11,
        borderColor: on ? bt.primary : bt.border, backgroundColor: on ? alpha(bt.primary, 0.06) : "transparent" }}>
      <View style={{ width: 6, height: 34, borderRadius: 3, marginRight: 12, borderWidth: 1, borderStyle: "dashed", borderColor: bt.muted }} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }}>{label}</Text>
        <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 2 }}>{hint}</Text>
      </View>
      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: on ? 0 : 1.5, borderColor: bt.border, backgroundColor: on ? bt.primary : "transparent", alignItems: "center", justifyContent: "center" }}>
        {on && <Check size={13} color="#FFFFFF" />}
      </View>
    </TouchableOpacity>
  );
}

function ShiftList({ templates, value, onChange, allowUsual }: {
  templates: Template[]; value: number | null | undefined; onChange: (v: number | null) => void; allowUsual?: boolean;
}) {
  return (
    <View style={{ gap: 8 }}>
      {templates.map((tp) => <ShiftOption key={tp.id} t={tp} on={value === tp.id} onPress={() => onChange(tp.id)} />)}
      {allowUsual && <UsualOption on={value === null} onPress={() => onChange(null)} />}
      {templates.length === 0 && <Text style={{ fontSize: 12, fontWeight: "600", color: "#C2352C" }}>No shifts yet. Add one in the Shift list tab first.</Text>}
    </View>
  );
}

/** Who: whole departments, picked people, or everyone. */
type TargetMode = "DEPT" | "PEOPLE" | "ALL";
function useTarget(employees: Employee[], initialDept?: string, initialPeople?: string[]) {
  const [mode, setMode] = useState<TargetMode>(initialPeople?.length ? "PEOPLE" : initialDept && initialDept !== "All" ? "DEPT" : "ALL");
  const [depts, setDepts] = useState<string[]>(initialDept && initialDept !== "All" ? [initialDept] : []);
  const [people, setPeople] = useState<string[]>(initialPeople ?? []);
  const ids = useMemo(() => {
    if (mode === "ALL") return employees.map((e) => e.empId);
    if (mode === "DEPT") return employees.filter((e) => depts.includes(e.department)).map((e) => e.empId);
    return people;
  }, [mode, depts, people, employees]);
  const describe = () => {
    if (mode === "ALL") return `everyone (${ids.length})`;
    if (mode === "DEPT") return depts.length ? `${depts.join(", ")} (${ids.length})` : "nobody yet";
    if (people.length === 1) return employees.find((e) => e.empId === people[0])?.name ?? people[0];
    return `${people.length} people`;
  };
  return { mode, setMode, depts, setDepts, people, setPeople, ids, describe };
}

function TargetPicker({ employees, t }: { employees: Employee[]; t: ReturnType<typeof useTarget> }) {
  const bt = useBrand();
  const [q, setQ] = useState("");
  const departments = useMemo(() => Array.from(new Set(employees.map((e) => e.department))).sort(), [employees]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return employees.filter((e) => !s || e.name?.toLowerCase().includes(s) || e.empId.toLowerCase().includes(s) || e.department.toLowerCase().includes(s));
  }, [q, employees]);
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
        <Chip on={t.mode === "ALL"} label={`Everyone (${employees.length})`} onPress={() => t.setMode("ALL")} />
        <Chip on={t.mode === "DEPT"} label="By department" onPress={() => t.setMode("DEPT")} />
        <Chip on={t.mode === "PEOPLE"} label="Pick people" onPress={() => t.setMode("PEOPLE")} />
      </View>
      {t.mode === "DEPT" && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {departments.map((d) => (
            <Chip key={d} on={t.depts.includes(d)} onPress={() => t.setDepts(toggle(t.depts, d))}
              label={`${d} (${employees.filter((e) => e.department === d).length})`} />
          ))}
        </View>
      )}
      {t.mode === "PEOPLE" && (
        <View style={{ borderWidth: 1, borderColor: bt.border, borderRadius: 14, overflow: "hidden" }}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 14, height: 46, borderBottomWidth: 1, borderBottomColor: bt.border, backgroundColor: bt.canvas, gap: 9 }}>
            <Search size={15} color={bt.muted} />
            <TextInput value={q} onChangeText={setQ} placeholder="Search name, ID or department" placeholderTextColor={bt.low}
              style={[{ flex: 1, fontSize: 14, color: bt.dark, fontFamily: fontFamilyFor(bt.font, "700"), fontWeight: "normal", height: 44 },
                Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null]} />
          </View>
          <ScrollView style={{ maxHeight: 220 }} nestedScrollEnabled>
            {shown.map((e) => {
              const on = t.people.includes(e.empId);
              return (
                <TouchableOpacity key={e.empId} onPress={() => t.setPeople(toggle(t.people, e.empId))} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                  style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingVertical: 10,
                    borderBottomWidth: 1, borderBottomColor: alpha(bt.hero, 0.06), backgroundColor: on ? alpha(bt.primary, 0.05) : "transparent" }}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{e.name}</Text>
                    <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 1 }}>{e.empId} · {e.department}</Text>
                  </View>
                  {on ? <CheckSquare size={18} color={bt.primary} /> : <Square size={18} color={bt.low} />}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

// ------------------------------------------------------------------ change one day
export type CellScope = "day" | "week" | "month";
export function CellEditModal({ employee, date, current, templates, onApply, onClose, onPlanMore }: {
  employee: Employee; date: string; current: { templateId: number | null; label: string };
  templates: Template[]; onApply: (templateId: number | null, scope: CellScope) => Promise<void>; onClose: () => void; onPlanMore: () => void;
}) {
  const [shift, setShift] = useState<number | null | undefined>(current.templateId ?? undefined);
  const [scope, setScope] = useState<CellScope>("day");
  const [busy, setBusy] = useState(false);
  const weekEnd = addDays(weekStart(date), 6);
  const mEnd = monthEnd(date);
  const save = async () => {
    if (shift === undefined) { notify("Choose a shift", "Tap one of the shifts."); return; }
    setBusy(true);
    try { await onApply(shift, scope); onClose(); } finally { setBusy(false); }
  };
  return (
    <Sheet visible title={employee.name} subtitle={`${DOW_SHORT[parseYmd(date).getDay()]}, ${nice(date)} · now: ${current.label}`} onClose={onClose} busy={busy}>
      <ShiftList templates={templates} value={shift} onChange={setShift} allowUsual />
      <View>
        <Label>For which days</Label>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Chip on={scope === "day"} label="This day only" onPress={() => setScope("day")} />
          {weekEnd > date && <Chip on={scope === "week"} label={`Until ${DOW_SHORT[parseYmd(weekEnd).getDay()]} ${nice(weekEnd).slice(0, -5)}`} onPress={() => setScope("week")} />}
          {mEnd > weekEnd && <Chip on={scope === "month"} label={`Until month end (${nice(mEnd).slice(0, -5)})`} onPress={() => setScope("month")} />}
        </View>
        {scope !== "day" && <Text style={{ fontSize: 12, fontWeight: "600", color: themeColor.muted, marginTop: 8 }}>Week-offs are skipped.</Text>}
      </View>
      <PrimaryBtn label="Save" onPress={save} busy={busy} disabled={shift === undefined} />
      <TouchableOpacity onPress={onPlanMore} accessibilityRole="button" style={{ alignItems: "center", paddingVertical: 4 }}>
        <Text style={{ fontSize: 13, fontWeight: "800", color: themeColor.primary }}>Assign for more days or more people…</Text>
      </TouchableOpacity>
    </Sheet>
  );
}

// ------------------------------------------------------------------ plan shifts (guided)
type DatePreset = "thisWeek" | "nextWeek" | "thisMonth" | "nextMonth" | "custom";
type DayPreset = "all" | "monFri" | "monSat" | "custom";
const DAY_SETS: Record<Exclude<DayPreset, "custom">, string[]> = {
  all: DOW.slice(),
  monFri: ["MON", "TUE", "WED", "THU", "FRI"],
  monSat: ["MON", "TUE", "WED", "THU", "FRI", "SAT"],
};

function rangeFor(p: Exclude<DatePreset, "custom">, today: string): [string, string] {
  const ws = weekStart(today);
  if (p === "thisWeek") return [today, addDays(ws, 6)];
  if (p === "nextWeek") return [addDays(ws, 7), addDays(ws, 13)];
  if (p === "thisMonth") return [today, monthEnd(today)];
  const nm = monthStart(addDays(monthEnd(today), 1));
  return [nm, monthEnd(nm)];
}

export function PlanShiftsModal({ onClose, onDone, employees, templates, today, initialFrom, initialDept, initialPeople }: {
  onClose: () => void; onDone: (msg: string) => void; employees: Employee[]; templates: Template[];
  today: string; initialFrom: string; initialDept?: string; initialPeople?: string[];
}) {
  const target = useTarget(employees, initialDept, initialPeople);
  const [shift, setShift] = useState<number | null | undefined>(templates.length === 1 ? templates[0].id : undefined);
  const viewingLater = initialFrom > addDays(weekStart(today), 6);
  const [preset, setPreset] = useState<DatePreset>(viewingLater ? "custom" : "thisWeek");
  const [cFrom, setCFrom] = useState(viewingLater ? initialFrom : today);
  const [cTo, setCTo] = useState(addDays(viewingLater ? initialFrom : today, 6));
  const [dayPreset, setDayPreset] = useState<DayPreset>("all");
  const [days, setDays] = useState<string[]>(DOW.slice());
  const [skipOff, setSkipOff] = useState(true);
  const [busy, setBusy] = useState(false);

  const [from, to] = preset === "custom" ? [cFrom < today ? today : cFrom, cTo] : rangeFor(preset, today);
  const weekdays = dayPreset === "custom" ? days : DAY_SETS[dayPreset];
  const dayCount = to >= from ? daysBetween(from, to).filter((d) => weekdays.includes(dowOf(d))).length : 0;
  const total = dayCount * target.ids.length;
  const tpl = templates.find((x) => x.id === shift);

  const sentence = shift === undefined || !target.ids.length || !dayCount ? null
    : `${shift === null ? "Put back the regular shift for" : `Give ${tpl?.code} (${range12(tpl?.start, tpl?.end)}) to`} ${target.describe()}, `
      + `${dayPreset === "all" ? "every day" : dayPreset === "monFri" ? "Mon–Fri" : dayPreset === "monSat" ? "Mon–Sat" : weekdays.map((d) => DOW_SHORT[DOW.indexOf(d)]).join(", ")}, `
      + `${nice(from)} – ${nice(to)}${skipOff ? ", skipping week-offs" : ""}.`;

  const submit = async () => {
    if (shift === undefined) { notify("Choose a shift", "Step 2: tap a shift."); return; }
    if (!target.ids.length) { notify("Choose employees", "Step 1: pick who works this shift."); return; }
    if (to < from) { notify("Check the dates", "The end date is before the start date."); return; }
    if (!dayCount) { notify("No days", "No days match the chosen weekdays in that period."); return; }
    setBusy(true);
    try {
      const r = await shiftCall("/roster", "PUT", { templateId: shift, empIds: target.ids, from, to, weekdays: weekdays.length === 7 ? [] : weekdays, skipOffDays: skipOff });
      onDone(summary(r));
      onClose();
    } catch (e: any) { notify("Could not save", e.message); }
    finally { setBusy(false); }
  };

  const presets: [DatePreset, string][] = [["thisWeek", "Rest of this week"], ["nextWeek", "Next week"], ["thisMonth", "Rest of this month"], ["nextMonth", "Next month"], ["custom", "Pick dates"]];

  return (
    <Sheet visible title="Assign shift" subtitle="Give a shift to one or many people, for one or many days." onClose={onClose} busy={busy}>
      <Step n={1} title="Who"><TargetPicker employees={employees} t={target} /></Step>
      <Step n={2} title="Which shift"><ShiftList templates={templates} value={shift} onChange={setShift} allowUsual /></Step>
      <Step n={3} title="When">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {presets.map(([id, label]) => <Chip key={id} on={preset === id} label={label} onPress={() => setPreset(id)} />)}
        </View>
        {preset === "custom" ? (
          <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
            <View className="flex-1"><DateField value={cFrom} onChange={setCFrom} title="From" minimumDate={parseYmd(today)} boxClassName="bg-brand-canvas border border-brand-border rounded-2xl px-3.5 py-3" /></View>
            <View className="flex-1"><DateField value={cTo} onChange={setCTo} title="To" minimumDate={parseYmd(cFrom)} boxClassName="bg-brand-canvas border border-brand-border rounded-2xl px-3.5 py-3" /></View>
          </View>
        ) : (
          <Text style={{ fontSize: 12.5, fontWeight: "800", color: themeColor.primary, marginTop: 8 }}>{nice(from)} – {nice(to)}</Text>
        )}
        <Label top={16}>On these days</Label>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Chip on={dayPreset === "all"} label="Every day" onPress={() => setDayPreset("all")} />
          <Chip on={dayPreset === "monFri"} label="Mon–Fri" onPress={() => setDayPreset("monFri")} />
          <Chip on={dayPreset === "monSat"} label="Mon–Sat" onPress={() => setDayPreset("monSat")} />
          <Chip on={dayPreset === "custom"} label="Choose days" onPress={() => setDayPreset("custom")} />
        </View>
        {dayPreset === "custom" && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
            {[1, 2, 3, 4, 5, 6, 0].map((i) => (
              <Chip key={i} on={days.includes(DOW[i])} label={DOW_SHORT[i]}
                onPress={() => setDays(days.includes(DOW[i]) ? days.filter((d) => d !== DOW[i]) : [...days, DOW[i]])} />
            ))}
          </View>
        )}
        <TouchableOpacity onPress={() => setSkipOff(!skipOff)} style={{ flexDirection: "row", alignItems: "center", marginTop: 16, gap: 9 }} accessibilityRole="checkbox" accessibilityState={{ checked: skipOff }}>
          {skipOff ? <CheckSquare size={18} color={themeColor.primary} /> : <Square size={18} color={themeColor.low} />}
          <Text style={{ fontSize: 14, fontWeight: "700", color: themeColor.dark, flex: 1 }}>Skip each person's week-offs</Text>
        </TouchableOpacity>
      </Step>

      <View style={{ borderRadius: 16, padding: 14, borderWidth: 1, borderColor: sentence ? alpha(themeColor.primary, 0.18) : themeColor.border, backgroundColor: sentence ? alpha(themeColor.primary, 0.06) : themeColor.canvas }}>
        <Label>Summary</Label>
        <Text style={{ fontSize: 14, fontWeight: "700", color: themeColor.dark, lineHeight: 20 }}>{sentence ?? "Complete steps 1–3 to see what will change."}</Text>
        {!!sentence && <Text style={{ fontSize: 12, fontWeight: "600", color: themeColor.muted, marginTop: 6 }}>Up to {total} day(s). Past days are never changed.</Text>}
        {total > 20000 && <Text style={{ fontSize: 12, fontWeight: "900", color: "#C2352C", marginTop: 6 }}>Too many days at once (max 20,000). Pick fewer people or a shorter period.</Text>}
      </View>
      <PrimaryBtn label="Save" onPress={submit} busy={busy} disabled={!sentence || total > 20000} />
    </Sheet>
  );
}

// ------------------------------------------------------------------ repeat a week
export function CopyWeekModal({ onClose, onDone, employees, weekFrom, initialDept }: {
  onClose: () => void; onDone: (msg: string) => void; employees: Employee[]; weekFrom: string; initialDept?: string;
}) {
  const target = useTarget(employees, initialDept);
  const [src, setSrc] = useState(weekFrom);
  const [weeks, setWeeks] = useState(1);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!target.ids.length) { notify("Choose employees", "Pick who to repeat the week for."); return; }
    setBusy(true);
    try {
      const r = await shiftCall("/roster/copy-week", "POST", { empIds: target.ids, sourceFrom: src, weeks });
      onDone(`${r.changed} day(s) set.${r.skippedPast ? ` ${r.skippedPast} past day(s) skipped.` : ""}`);
      onClose();
    } catch (e: any) { notify("Could not repeat", e.message); }
    finally { setBusy(false); }
  };
  return (
    <Sheet visible title="Repeat a week" subtitle="Copy one week's shifts into the weeks right after it." onClose={onClose} busy={busy}>
      <Step n={1} title="Which week to copy">
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <IconSquare onPress={() => setSrc(addDays(src, -7))} label="Previous week"><ChevronLeft size={16} color={themeColor.dark} /></IconSquare>
          <Text style={{ fontSize: 14, fontWeight: "900", color: themeColor.dark, flex: 1, textAlign: "center" }}>{nice(src)} – {nice(addDays(src, 6))}</Text>
          <IconSquare onPress={() => setSrc(addDays(src, 7))} label="Next week"><ChevronRight size={16} color={themeColor.dark} /></IconSquare>
        </View>
      </Step>
      <Step n={2} title="Who"><TargetPicker employees={employees} t={target} /></Step>
      <Step n={3} title="For how many weeks after it">
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <IconSquare onPress={() => setWeeks(Math.max(1, weeks - 1))} label="Fewer weeks"><Minus size={16} color={themeColor.dark} /></IconSquare>
          <Text style={{ fontSize: 16, fontWeight: "900", color: themeColor.dark, width: 32, textAlign: "center" }}>{weeks}</Text>
          <IconSquare onPress={() => setWeeks(Math.min(12, weeks + 1))} label="More weeks"><Plus size={16} color={themeColor.dark} /></IconSquare>
          <Text style={{ fontSize: 12, fontWeight: "600", color: themeColor.muted, flex: 1 }}>{nice(addDays(src, 7))} until {nice(addDays(src, 7 * weeks + 6))}</Text>
        </View>
      </Step>
      <Text style={{ fontSize: 12, fontWeight: "600", color: themeColor.muted, lineHeight: 18 }}>Days on the regular shift are copied as regular shift. Past days are never changed. Tip: set up one week first, then repeat it.</Text>
      <PrimaryBtn label={`Repeat for ${weeks} week(s)`} onPress={submit} busy={busy} />
    </Sheet>
  );
}

// ------------------------------------------------------------------ usual shift
export function DefaultShiftModal({ onClose, onDone, employees, templates, initialDept }: {
  onClose: () => void; onDone: (msg: string) => void; employees: Employee[]; templates: Template[]; initialDept?: string;
}) {
  const target = useTarget(employees, initialDept);
  const [shift, setShift] = useState<number | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (shift == null) { notify("Choose a shift", "Pick the regular shift."); return; }
    if (!target.ids.length) { notify("Choose employees", "Pick at least one department or person."); return; }
    setBusy(true);
    try {
      const r = await shiftCall("/defaults", "PUT", { empIds: target.ids, templateId: shift });
      onDone(`${r.updated} employee(s) now have this as their regular shift.`);
      onClose();
    } catch (e: any) { notify("Could not set", e.message); }
    finally { setBusy(false); }
  };
  return (
    <Sheet visible title="Set regular shift" subtitle="The shift people work on any normal day. Days you changed for someone keep that change." onClose={onClose} busy={busy}>
      <Step n={1} title="Who"><TargetPicker employees={employees} t={target} /></Step>
      <Step n={2} title="Regular shift"><ShiftList templates={templates} value={shift} onChange={setShift} /></Step>
      <PrimaryBtn label="Set regular shift" onPress={submit} busy={busy} disabled={shift == null} />
    </Sheet>
  );
}

export function summary(r: any) {
  const parts = [`${r?.changed ?? 0} day(s) changed.`];
  if (r?.skippedOff) parts.push(`${r.skippedOff} week-off day(s) skipped.`);
  if (r?.skippedPast) parts.push(`${r.skippedPast} past day(s) skipped.`);
  return parts.join(" ");
}
