// Reports & Rules > Shift Schedule: see and change shifts by day, week or month for every employee, grouped by department.
// Kept simple for office staff:
//   - Tap any day                -> small sheet to change that day (or until week / month end)
//   - "Assign shift" (main)      -> guided form: who, which shift, when, with a plain-English summary
//   - "More tools"               -> quick fill (paint by tapping), repeat a week, set regular shift, shift list
// Every save is live (used by attendance and shift reminders). Quick-fill changes can be undone from the message bar,
// and fills of more than CONFIRM_OVER days ask first. A changed day overrides the person's regular (default) shift.
// Past days are read-only; week-offs come from the week-off settings and show as OFF.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { Text } from "../ui/AppText";
import { alpha, useBrand } from "../../theme/brandTheme";
import { finish, RADIUS } from "../../theme/finish";
import { fontFamilyFor } from "../../theme/fonts";
import {
  CalendarDays, CalendarRange, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Download, Layers, MoreHorizontal,
  Paintbrush, Plus, Repeat, Search, SlidersHorizontal, Undo2, UserCog, X,
} from "lucide-react-native";
import TemplatesPanel from "./TemplatesPanel";
import { CellEditModal, CellScope, CopyWeekModal, DefaultShiftModal, PlanShiftsModal, Sheet, summary } from "./ShiftActionModals";
import {
  DOW_SHORT, Employee, Entry, MONTHS, Roster, Template, addDays, confirmAsk, daysBetween, dowOf, monthEnd, monthStart,
  nice, notify, overnight, parseYmd, range12, shiftCall, t12, weekStart, ymd,
} from "./shiftApi";
import { useCanEdit } from "../../services/Access";
import ViewOnlyNote from "../ui/ViewOnlyNote";

type View3 = "day" | "week" | "month";
type Cell = { kind: "roster" | "default" | "off"; code: string; start?: string | null; end?: string | null; color: string };
type Group = { templateId: number | null; keys: string[] };
type Flash = { text: string; undo?: Group[]; error?: boolean; saved?: boolean };
type ModalState =
  | null
  | { kind: "plan"; dept?: string; people?: string[] }
  | { kind: "copy" }
  | { kind: "default" }
  | { kind: "more" }
  | { kind: "dept" }
  | { kind: "cell"; emp: Employee; date: string };

const NAME_W = 200;
const CELL_W: Record<View3, number> = { day: 160, week: 100, month: 48 };
const MUTED = "#7A76A6";
/** Quick-fill taps that would change more days than this ask for confirmation first. */
const CONFIRM_OVER = 10;

export default function ShiftEngine({ isDesktop }: { isDesktop?: boolean }) {
  // Company Settings > Modules & Access: VIEW = see the schedule, EDIT = change shifts
  const mayEdit = useCanEdit("SHIFT_MANAGEMENT");
  const bt = useBrand();
  const fin = finish(bt);
  const [tab, setTab] = useState<"roster" | "templates">("roster");
  const [view, setView] = useState<View3>(isDesktop ? "week" : "day");
  const [anchor, setAnchor] = useState(ymd(new Date()));
  const [data, setData] = useState<Roster | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dept, setDept] = useState("All");
  const [q, setQ] = useState("");
  const [shiftF, setShiftF] = useState("ALL");
  const [showFilters, setShowFilters] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [painting, setPainting] = useState(false);
  const [brush, setBrush] = useState<{ id: number | null } | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [importing, setImporting] = useState(false);
  const pending = useRef(0);

  const [from, to] = useMemo<[string, string]>(() => {
    if (view === "day") return [anchor, anchor];
    if (view === "week") { const s = weekStart(anchor); return [s, addDays(s, 6)]; }
    return [monthStart(anchor), monthEnd(anchor)];
  }, [view, anchor]);
  const dates = useMemo(() => daysBetween(from, to), [from, to]);
  const rangeRef = useRef(`${from}|${to}`);
  rangeRef.current = `${from}|${to}`;

  /** silent = refresh in the background (no spinner); ignored while saves are in flight or the period changed. */
  const load = useCallback(async (silent = false) => {
    const range = `${from}|${to}`;
    if (!silent) { setLoading(true); setError(null); }
    try {
      const r = await shiftCall<Roster>(`/roster?from=${from}&to=${to}`);
      if (rangeRef.current === range && (!silent || pending.current === 0)) setData(r);
    } catch (e: any) { if (!silent) setError(e.message); }
    finally { if (!silent) setLoading(false); }
  }, [from, to]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), flash.undo ? 10000 : 5000);
    return () => clearTimeout(t);
  }, [flash]);

  const today = data?.today ?? ymd(new Date());
  const templates: Template[] = data?.templates ?? [];
  const activeTemplates = useMemo(() => templates.filter((t) => t.active), [templates]);
  const tplById = useMemo(() => new Map(templates.map((t) => [t.id, t])), [templates]);
  const tplByCode = useMemo(() => new Map(templates.map((t) => [t.code.toUpperCase(), t])), [templates]);
  const entries = useMemo(() => {
    const m = new Map<string, Entry>();
    (data?.entries ?? []).forEach((e) => m.set(`${e.empId}|${e.date}`, e));
    return m;
  }, [data]);

  const employees = data?.employees ?? [];
  const departments = useMemo(() => ["All", ...Array.from(new Set(employees.map((e) => e.department))).sort()], [employees]);
  const isOff = (e: Employee, d: string) => e.offDays.includes(dowOf(d)) || e.flexOffs.includes(d);
  const cellOf = (e: Employee, d: string): Cell => {
    const r = entries.get(`${e.empId}|${d}`);
    if (r) {
      const t = (r.templateId != null && tplById.get(r.templateId)) || tplByCode.get(r.code.toUpperCase());
      return { kind: "roster", code: r.code, start: r.start, end: r.end, color: t?.color ?? bt.primary };
    }
    if (isOff(e, d)) return { kind: "off", code: "OFF", color: MUTED };
    const ds = e.defaultShift;
    const t = tplByCode.get((ds.code || "").toUpperCase());
    return { kind: "default", code: ds.flexi ? "FLEXI" : ds.code || "—", start: ds.flexi ? null : ds.start, end: ds.flexi ? null : ds.end, color: t?.color ?? MUTED };
  };

  const baseShown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return employees.filter((e) => (dept === "All" || e.department === dept)
      && (!s || e.name?.toLowerCase().includes(s) || e.empId.toLowerCase().includes(s)));
  }, [employees, dept, q]);

  // shift filter: which shift each person works on each day of the period ("OFF" for week-offs)
  const keyGrid = useMemo(() => {
    const m = new Map<string, string[]>();
    baseShown.forEach((e) => m.set(e.empId, dates.map((d) => shiftKey(cellOf(e, d)))));
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseShown, dates, entries, templates]);
  const shiftOptions = useMemo(() => {
    const people = new Map<string, number>();
    keyGrid.forEach((ks) => new Set(ks).forEach((k) => people.set(k, (people.get(k) ?? 0) + 1)));
    activeTemplates.forEach((t) => { if (!people.has(t.code.toUpperCase())) people.set(t.code.toUpperCase(), 0); });
    if (shiftF !== "ALL" && !people.has(shiftF)) people.set(shiftF, 0); // keep the chosen filter while browsing other periods
    const order = (k: string) => (k === "OFF" ? 3 : k === "FLEXI" ? 2 : tplByCode.has(k) ? 0 : 1);
    return Array.from(people.entries()).sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0]));
  }, [keyGrid, activeTemplates, tplByCode, shiftF]);
  const matches = (k: string) => shiftF === "ALL" || k === shiftF;
  const shown = useMemo(
    () => (shiftF === "ALL" ? baseShown : baseShown.filter((e) => keyGrid.get(e.empId)?.includes(shiftF))),
    [baseShown, keyGrid, shiftF],
  );
  const groups = useMemo(() => {
    const g = new Map<string, Employee[]>();
    shown.forEach((e) => { if (!g.has(e.department)) g.set(e.department, []); g.get(e.department)!.push(e); });
    return Array.from(g.entries());
  }, [shown]);

  const editable = (e: Employee, d: string) => mayEdit && d >= today && !isOff(e, d);
  const key = (e: Employee, d: string) => `${e.empId}|${d}`;
  const editableKeys = (people: Employee[], ds: string[]) => people.flatMap((e) => ds.filter((d) => editable(e, d)).map((d) => key(e, d)));
  const shiftLabel = (k: string) => {
    if (k === "OFF") return "Week-off";
    if (k === "FLEXI") return "Flexi";
    const t = tplByCode.get(k);
    return t ? `${t.code} · ${t.name}` : k;
  };

  // ---------------------------------------------------------------- saving (optimistic, with undo)
  const optimistic = (gs: Group[]) => setData((d) => {
    if (!d) return d;
    const m = new Map(d.entries.map((e) => [`${e.empId}|${e.date}`, e]));
    gs.forEach(({ templateId, keys }) => {
      const t = templateId == null ? null : tplById.get(templateId);
      keys.forEach((k) => {
        const [empId, date] = k.split("|");
        if (!t) m.delete(k);
        else m.set(k, { empId, date, templateId: t.id, code: t.code, start: t.start, end: t.end, grace: t.grace });
      });
    });
    return { ...d, entries: Array.from(m.values()) };
  });

  const write = async (gs: Group[]) => {
    optimistic(gs);
    pending.current++;
    let changed = 0;
    try {
      for (const g of gs) {
        const r = await shiftCall("/roster", "PUT", { templateId: g.templateId, cells: g.keys.map((k) => { const [empId, date] = k.split("|"); return { empId, date }; }) });
        changed += r?.changed ?? 0;
      }
      return changed;
    } finally {
      pending.current--;
      load(true);
    }
  };

  /** Set keys to templateId (null = regular shift), skipping days already like that; asks first for big fills; offers undo. */
  const paint = (keys: string[], templateId: number | null) => {
    const todo = keys.filter((k) => {
      const prev = entries.get(k);
      return templateId == null ? !!prev : prev?.templateId !== templateId;
    });
    if (!todo.length) { setFlash({ text: keys.length ? "Those days already have this shift — nothing to change." : "Nothing to change there: past days and week-offs are locked." }); return; }
    const before = new Map<number | null, string[]>();
    todo.forEach((k) => { const p = entries.get(k)?.templateId ?? null; if (!before.has(p)) before.set(p, []); before.get(p)!.push(k); });
    const undo = Array.from(before.entries()).map(([templateId, ks]) => ({ templateId, keys: ks }));
    const label = templateId == null ? "their regular shift" : tplById.get(templateId)?.code ?? "this shift";
    const go = async () => {
      try {
        await write([{ templateId, keys: todo }]);
        setFlash({ text: `${todo.length} day(s) set to ${label}.`, undo, saved: true });
      } catch (e: any) {
        setFlash({ text: `Not saved: ${e.message}`, error: true });
        load(true);
      }
    };
    if (todo.length > CONFIRM_OVER) {
      confirmAsk(`Change ${todo.length} days?`, `This sets ${todo.length} day(s) to ${label}. You can press Undo straight after if it was a mistake.`, "Yes, change", go);
    } else go();
  };

  const doUndo = async () => {
    const u = flash?.undo;
    if (!u) return;
    setFlash(null);
    try { await write(u); setFlash({ text: "Change undone." }); }
    catch (e: any) { setFlash({ text: `Could not undo: ${e.message}`, error: true }); }
  };

  const applyFromCell = async (emp: Employee, date: string, templateId: number | null, scope: CellScope) => {
    if (scope === "day") { paint([key(emp, date)], templateId); return; }
    const end = scope === "week" ? addDays(weekStart(date), 6) : monthEnd(date);
    try {
      const r = await shiftCall("/roster", "PUT", { templateId, empIds: [emp.empId], from: date, to: end, weekdays: [], skipOffDays: true });
      setFlash({ text: `${emp.name}: ${summary(r)}`, saved: true });
      load(true);
    } catch (e: any) { notify("Could not save", e.message); throw e; }
  };

  const importCurrent = async () => {
    if (!mayEdit) return;
    setImporting(true);
    try {
      const r = await shiftCall<{ created: number }>("/templates/import", "POST", {});
      setFlash(r.created
        ? { text: `${r.created} shift(s) created from your employees' current shifts.`, saved: true }
        : { text: "Every current shift already exists." });
      await load(true);
    } catch (e: any) { notify("Could not import", e.message); }
    finally { setImporting(false); }
  };

  const done = (msg: string) => { setFlash({ text: msg, saved: true }); load(true); };
  const stopPainting = () => { setPainting(false); setBrush(null); };
  const pickFirst = () => setFlash({ text: "First pick a shift in the dark bar above, then tap days." });

  // ---------------------------------------------------------------- taps
  const onCell = (e: Employee, d: string) => {
    if (!editable(e, d)) return;
    if (painting) { if (brush) paint([key(e, d)], brush.id); else pickFirst(); }
    else setModal({ kind: "cell", emp: e, date: d });
  };
  const onName = (e: Employee) => {
    if (!mayEdit) return;
    if (painting) { if (brush) paint(editableKeys([e], dates), brush.id); else pickFirst(); }
    else setModal({ kind: "plan", people: [e.empId] });
  };
  const onDate = (d: string) => {
    if (painting) { if (brush) paint(editableKeys(shown.filter((e) => !collapsed.has(e.department)), [d]), brush.id); else pickFirst(); }
    else { setView("day"); setAnchor(d); }
  };
  const onDept = (dname: string, people: Employee[]) => {
    if (!mayEdit) return;
    if (painting) { if (brush) paint(editableKeys(people, dates), brush.id); else pickFirst(); }
    else setModal({ kind: "plan", dept: dname });
  };

  // ---------------------------------------------------------------- navigation
  const step = (dir: 1 | -1) => {
    if (view === "day") setAnchor(addDays(anchor, dir));
    else if (view === "week") setAnchor(addDays(anchor, 7 * dir));
    else { const d = parseYmd(anchor); setAnchor(ymd(new Date(d.getFullYear(), d.getMonth() + dir, 1))); }
  };
  const title = view === "day" ? `${DOW_SHORT[parseYmd(from).getDay()]}, ${nice(from)}`
    : view === "week" ? `${nice(from).slice(0, -5)} – ${nice(to)}`
    : `${MONTHS[parseYmd(from).getMonth()]} ${parseYmd(from).getFullYear()}`;

  // at-a-glance counts for one day of the period
  const glanceDay = today >= from && today <= to ? today : from;
  const glance = useMemo(() => {
    const m = new Map<string, { n: number; color: string; dashed?: boolean }>();
    baseShown.forEach((e) => {
      const c = cellOf(e, glanceDay);
      const k = c.kind === "off" ? "Off" : c.code;
      const cur = m.get(k) ?? { n: 0, color: c.kind === "off" ? "#CFCCE3" : c.color, dashed: c.kind === "default" };
      cur.n++; m.set(k, cur);
    });
    return Array.from(m.entries()).sort((a, b) => (a[0] === "Off" ? 1 : b[0] === "Off" ? -1 : b[1].n - a[1].n));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseShown, glanceDay, entries, templates]);

  const fluid = view === "day";
  const cw = CELL_W[view];
  const brushTpl = brush?.id != null ? tplById.get(brush.id) : null;
  const noShifts = !!data && activeTemplates.length === 0;
  const inPeriod = today >= from && today <= to;

  // ---------------------------------------------------------------- render
  const card = [{ backgroundColor: bt.card, borderRadius: RADIUS.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06) }, fin.card];
  const line = alpha(bt.hero, 0.08);
  const pill = (on: boolean, onColor = bt.primary) => ({
    height: 36, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, flexDirection: "row" as const, alignItems: "center" as const, gap: 7,
    backgroundColor: on ? onColor : bt.card, borderColor: on ? onColor : bt.border,
  });
  const squareBtn = { width: 40, height: 40, borderRadius: 12, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.card, alignItems: "center" as const, justifyContent: "center" as const };

  return (
    <View style={{ gap: 14 }}>
      {/* sub tabs + main actions */}
      <View style={{ flexDirection: isDesktop ? "row" : "column", alignItems: isDesktop ? "center" : "stretch", gap: 12 }}>
        <View style={[{ flexDirection: "row", padding: 4, gap: 4, borderRadius: 16, alignSelf: "flex-start" }, card as any, { borderRadius: 16 }]}>
          {([["roster", "Schedule", CalendarDays], ["templates", "Shift list", Layers]] as const).map(([id, label, Icon]) => {
            const on = tab === id;
            return (
              <Pressable key={id} onPress={() => { setTab(id); stopPainting(); }} accessibilityRole="tab" accessibilityState={{ selected: on }}
                style={(s: any) => ({ height: 40, paddingHorizontal: 18, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 7,
                  backgroundColor: on ? bt.primary : s.hovered ? bt.canvas : "transparent" })}>
                <Icon size={15} color={on ? "#FFFFFF" : bt.muted} />
                <Text style={{ fontSize: 13.5, fontWeight: on ? "800" : "700", color: on ? "#FFFFFF" : bt.muted }}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        {tab === "roster" && !noShifts && mayEdit && !painting ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginLeft: isDesktop ? "auto" : 0, width: isDesktop ? undefined : "100%" }}>
            <ActionBtn icon={<CalendarRange size={17} color="#FFFFFF" />} label="Assign shift" hint="to many people or days at once" primary full={!isDesktop}
              onPress={() => setModal({ kind: "plan", dept })} disabled={!data} />
            <ActionBtn icon={<MoreHorizontal size={17} color={bt.primary} />} label="More tools" hint="quick fill, repeat a week, regular shift" full={!isDesktop}
              onPress={() => setModal({ kind: "more" })} disabled={!data} />
          </View>
        ) : null}
      </View>

      {tab === "templates" ? (
        <TemplatesPanel onChanged={() => load(true)} readOnly={!mayEdit} />
      ) : noShifts ? (
        /* first-time setup */
        <View style={[card as any, { padding: 28, alignItems: "center", gap: 8 }]}>
          <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center", marginBottom: 4 }}>
            <Layers size={26} color={bt.primary} />
          </View>
          <Text style={{ fontSize: 18, fontWeight: "800", color: bt.dark }}>Set up your shifts first</Text>
          <Text style={{ fontSize: 13.5, fontWeight: "500", color: bt.muted, textAlign: "center", maxWidth: 460, lineHeight: 20 }}>
            A shift is a named time slot like "General 9:00 AM – 6:00 PM". Start from the timings your employees already work — one tap — or create your own.
          </Text>
          {!mayEdit ? <ViewOnlyNote text="No shifts are set up yet, and your role can only view this page." /> : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 8, justifyContent: "center" }}>
            <Pressable onPress={importCurrent} disabled={importing} accessibilityRole="button"
              style={(s: any) => [{ height: 46, paddingHorizontal: 18, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: s.hovered ? bt.primaryDark : bt.primary }, fin.primaryGlow]}>
              {importing ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Download size={15} color="#FFFFFF" />}
              <Text style={{ fontSize: 14, fontWeight: "800", color: "#FFFFFF" }}>Use current shifts</Text>
            </Pressable>
            <Pressable onPress={() => setTab("templates")} accessibilityRole="button"
              style={(s: any) => ({ height: 46, paddingHorizontal: 18, borderRadius: 14, borderWidth: 1, borderColor: bt.border, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: s.hovered ? bt.canvas : bt.card })}>
              <Plus size={15} color={bt.primary} />
              <Text style={{ fontSize: 14, fontWeight: "800", color: bt.dark }}>Create a shift</Text>
            </Pressable>
          </View>
          )}
        </View>
      ) : (
        <>
          {!mayEdit && <ViewOnlyNote />}
          {mayEdit && !painting && (
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: -4, paddingHorizontal: 4 }}>
              Tip: tap any day in the schedule below to change just that day.
            </Text>
          )}

          {/* quick fill (only while switched on from More tools) */}
          {painting && (
            <View style={{ borderRadius: 20, padding: 16, gap: 12, backgroundColor: bt.hero }}>
              <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Paintbrush size={15} color="#FFFFFF" />
                    <Text style={{ fontSize: 14, fontWeight: "800", color: "#FFFFFF" }}>Quick fill is on</Text>
                  </View>
                  <Text style={{ fontSize: 12.5, fontWeight: "600", color: "rgba(255,255,255,0.85)", marginTop: 4, lineHeight: 18 }}>
                    {brush
                      ? `Every day you tap now becomes ${brushTpl ? `${brushTpl.code} (${range12(brushTpl.start, brushTpl.end, true)})` : "their regular shift"}. Tap a name to fill that person's whole row, or a date to fill the whole column.`
                      : "Step 1: pick a shift below. Step 2: tap days in the schedule."}
                  </Text>
                </View>
                <Pressable onPress={stopPainting} accessibilityRole="button"
                  style={{ height: 38, paddingHorizontal: 14, borderRadius: 12, backgroundColor: "#FFFFFF", flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <Check size={14} color={bt.dark} />
                  <Text style={{ fontSize: 13, fontWeight: "800", color: bt.dark }}>Finish</Text>
                </Pressable>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
                {activeTemplates.map((t) => {
                  const on = brush?.id === t.id;
                  return (
                    <Pressable key={t.id} onPress={() => setBrush(on ? null : { id: t.id })} accessibilityRole="button" accessibilityState={{ selected: on }}
                      accessibilityLabel={`Fill with ${t.code} ${range12(t.start, t.end)}`}
                      style={{ height: 38, paddingHorizontal: 14, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 7,
                        backgroundColor: on ? t.color : "#FFFFFF", borderWidth: 2, borderColor: on ? "#FFFFFF" : t.color + "55" }}>
                      <Text style={{ fontSize: 13, fontWeight: "800", color: on ? "#FFFFFF" : t.color }}>{t.code}</Text>
                      <Text style={{ fontSize: 12, fontWeight: "700", color: on ? "#FFFFFFCC" : t.color }}>{overnight(t.start, t.end) ? "🌙 " : ""}{range12(t.start, t.end, true)}</Text>
                    </Pressable>
                  );
                })}
                <Pressable onPress={() => setBrush(brush && brush.id === null ? null : { id: null })} accessibilityRole="button"
                  accessibilityState={{ selected: brush?.id === null }}
                  style={{ height: 38, paddingHorizontal: 14, borderRadius: 12, justifyContent: "center", borderWidth: 2, borderStyle: "dashed",
                    borderColor: brush?.id === null ? "#FFFFFF" : "rgba(255,255,255,0.5)", backgroundColor: brush?.id === null ? "rgba(255,255,255,0.25)" : "transparent" }}>
                  <Text style={{ fontSize: 13, fontWeight: "800", color: "#FFFFFF" }}>Back to regular shift</Text>
                </Pressable>
              </ScrollView>
            </View>
          )}

          {/* message bar */}
          {!!flash && (() => {
            const fg = flash.error ? "#C2352C" : flash.saved ? "#15803D" : bt.dark;
            const bg = flash.error ? "#FDECEA" : flash.saved ? "#E8F7EE" : bt.cardTint;
            return (
              <View style={{ borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: bg, borderWidth: 1, borderColor: flash.error || flash.saved ? fg + "40" : bt.border }}>
                <Text style={{ flex: 1, fontSize: 13, fontWeight: "700", color: fg }}>{flash.saved ? "Saved · " : ""}{flash.text}</Text>
                {!!flash.undo && (
                  <Pressable onPress={doUndo} accessibilityRole="button"
                    style={{ height: 32, paddingHorizontal: 12, borderRadius: 10, backgroundColor: "#FFFFFF", flexDirection: "row", alignItems: "center", gap: 5 }}>
                    <Undo2 size={13} color="#15803D" />
                    <Text style={{ fontSize: 12.5, fontWeight: "800", color: "#15803D" }}>Undo</Text>
                  </Pressable>
                )}
                <Pressable onPress={() => setFlash(null)} accessibilityLabel="Dismiss" hitSlop={8}><X size={15} color={bt.muted} /></Pressable>
              </View>
            );
          })()}

          {/* period + search + filters */}
          <View style={[card as any, { padding: isDesktop ? 18 : 14, gap: 14 }]}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, justifyContent: "space-between" }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Pressable onPress={() => step(-1)} accessibilityLabel={`Previous ${view}`} style={squareBtn}>
                  <ChevronLeft size={18} color={bt.dark} />
                </Pressable>
                <Text style={{ fontSize: 16, fontWeight: "800", color: bt.dark, marginHorizontal: 4 }}>{title}</Text>
                <Pressable onPress={() => step(1)} accessibilityLabel={`Next ${view}`} style={squareBtn}>
                  <ChevronRight size={18} color={bt.dark} />
                </Pressable>
                {!inPeriod && (
                  <Pressable onPress={() => setAnchor(today)} accessibilityRole="button"
                    style={{ height: 40, paddingHorizontal: 14, borderRadius: 12, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center", marginLeft: 2 }}>
                    <Text style={{ fontSize: 13, fontWeight: "800", color: bt.primary }}>Today</Text>
                  </Pressable>
                )}
              </View>
              <View style={{ flexDirection: "row", padding: 4, gap: 4, borderRadius: 14, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border }}>
                {(["day", "week", "month"] as View3[]).map((v) => {
                  const on = view === v;
                  return (
                    <Pressable key={v} onPress={() => setView(v)} accessibilityRole="button" accessibilityState={{ selected: on }}
                      style={{ height: 34, paddingHorizontal: 16, borderRadius: 10, justifyContent: "center", backgroundColor: on ? bt.primary : "transparent" }}>
                      <Text style={{ fontSize: 13, fontWeight: on ? "800" : "700", color: on ? "#FFFFFF" : bt.muted, textTransform: "capitalize" }}>{v}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {from < today && (
              <View style={{ backgroundColor: "#FFF7E6", borderWidth: 1, borderColor: "#D977064D", borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10 }}>
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#B45309", lineHeight: 18 }}>
                  {to < today ? "These are past days, so they can't be changed." : "Days before today can't be changed."} Days without a change show the employee's current regular shift, which may have been different back then.
                </Text>
              </View>
            )}

            {/* search + department + filters button */}
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
              <View style={{ flex: 1, minWidth: 200, height: 46, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas }}>
                <Search size={16} color={bt.low} />
                <TextInput value={q} onChangeText={setQ} placeholder="Find an employee by name or ID" placeholderTextColor={bt.low}
                  accessibilityLabel="Search employees"
                  style={{ flex: 1, minWidth: 0, fontSize: 14, color: bt.dark, fontFamily: fontFamilyFor(bt.font, "600"), fontWeight: "normal", ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null) }} />
                {!!q && <Pressable onPress={() => setQ("")} accessibilityLabel="Clear search" hitSlop={8}><X size={15} color={bt.muted} /></Pressable>}
              </View>
              <Pressable onPress={() => setModal({ kind: "dept" })} accessibilityRole="button" accessibilityLabel="Choose department"
                style={{ height: 46, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 8, maxWidth: 240,
                  backgroundColor: dept === "All" ? bt.card : bt.primary, borderColor: dept === "All" ? bt.border : bt.primary }}>
                <Text style={{ fontSize: 13.5, fontWeight: "700", color: dept === "All" ? bt.dark : "#FFFFFF", flexShrink: 1 }} numberOfLines={1}>
                  {dept === "All" ? "All departments" : dept}
                </Text>
                <ChevronDown size={15} color={dept === "All" ? bt.muted : "#FFFFFF"} />
              </Pressable>
              <Pressable onPress={() => setShowFilters(!showFilters)} accessibilityRole="button" accessibilityState={{ expanded: showFilters }}
                style={{ height: 46, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 8,
                  backgroundColor: showFilters ? bt.cardTint : bt.card, borderColor: showFilters ? bt.primary : bt.border }}>
                <SlidersHorizontal size={15} color={bt.primary} />
                <Text style={{ fontSize: 13.5, fontWeight: "700", color: bt.dark }}>{showFilters ? "Hide filters" : "Filters"}</Text>
                {shiftF !== "ALL" && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: bt.primary }} />}
              </Pressable>
            </View>

            {/* active filter reminder (when the panel is closed) */}
            {!showFilters && shiftF !== "ALL" && (
              <View style={{ flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 8, height: 32, paddingHorizontal: 12, borderRadius: 999, backgroundColor: bt.cardTint }}>
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: bt.dark }}>Showing only: {shiftLabel(shiftF)}</Text>
                <Pressable onPress={() => setShiftF("ALL")} accessibilityLabel="Show everyone" hitSlop={8}><X size={14} color={bt.primary} /></Pressable>
              </View>
            )}

            {showFilters && (
              <View style={{ gap: 14, borderTopWidth: 1, borderTopColor: line, paddingTop: 14 }}>
                <View>
                  <Text style={{ fontSize: 11, fontWeight: "800", letterSpacing: 0.6, color: bt.low, marginBottom: 8 }}>JUMP TO</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
                    {([
                      ["Yesterday", "day", addDays(today, -1)],
                      ["Last week", "week", addDays(today, -7)],
                      ["Last month", "month", addDays(monthStart(today), -1)],
                      ["Today", "day", today],
                      ["This week", "week", today],
                      ["Next week", "week", addDays(today, 7)],
                      ["Next month", "month", addDays(monthEnd(today), 1)],
                    ] as [string, View3, string][]).map(([label, v, a]) => {
                      const on = view === v && (v === "day" ? anchor === a : v === "week" ? weekStart(anchor) === weekStart(a) : monthStart(anchor) === monthStart(a));
                      return (
                        <Pressable key={label} onPress={() => { setView(v); setAnchor(a); }} accessibilityRole="button" accessibilityState={{ selected: on }}
                          style={pill(on, bt.dark)}>
                          <Text style={{ fontSize: 13, fontWeight: "700", color: on ? "#FFFFFF" : bt.dark }}>{label}</Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
                <View>
                  <Text style={{ fontSize: 11, fontWeight: "800", letterSpacing: 0.6, color: bt.low, marginBottom: 8 }}>
                    SHOW ONLY PEOPLE WORKING {view === "day" ? "" : `(ON ANY DAY THIS ${view.toUpperCase()})`}
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
                    <Pressable onPress={() => setShiftF("ALL")} accessibilityRole="button" accessibilityState={{ selected: shiftF === "ALL" }} style={pill(shiftF === "ALL")}>
                      <Text style={{ fontSize: 13, fontWeight: "700", color: shiftF === "ALL" ? "#FFFFFF" : bt.dark }}>Everyone ({baseShown.length})</Text>
                    </Pressable>
                    {shiftOptions.map(([k, n]) => {
                      const on = shiftF === k;
                      const t = tplByCode.get(k);
                      const color = k === "OFF" ? MUTED : k === "FLEXI" ? "#0891B2" : t?.color ?? MUTED;
                      return (
                        <Pressable key={k} onPress={() => setShiftF(on ? "ALL" : k)} accessibilityRole="button" accessibilityState={{ selected: on }} style={pill(on, color)}>
                          <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: on ? "#FFFFFF" : color }} />
                          <Text style={{ fontSize: 13, fontWeight: "700", color: on ? "#FFFFFF" : bt.dark }}>{shiftLabel(k)} ({n})</Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              </View>
            )}

            {/* at a glance */}
            {glance.length > 0 && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, borderTopWidth: 1, borderTopColor: line, paddingTop: 12 }}>
                <Text style={{ fontSize: 12.5, fontWeight: "800", color: bt.muted, marginRight: 2 }}>
                  {glanceDay === today ? "Today" : `${DOW_SHORT[parseYmd(glanceDay).getDay()]} ${nice(glanceDay).slice(0, -5)}`}:
                </Text>
                {glance.map(([code, g]) => (
                  <View key={code} style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 28, paddingHorizontal: 10, borderRadius: 999, backgroundColor: bt.canvas }}>
                    <View style={[{ width: 10, height: 10, borderRadius: 3 }, g.dashed ? { borderWidth: 1, borderStyle: "dashed", borderColor: g.color } : { backgroundColor: g.color }]} />
                    <Text style={{ fontSize: 12.5, fontWeight: "800", color: bt.dark }}>{code} {g.n}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* grid */}
          <View style={[card as any, { overflow: "hidden" }, painting ? { borderWidth: 2, borderColor: bt.hero } : null]}>
            {loading && !data ? (
              <View style={{ paddingVertical: 60, alignItems: "center" }}><ActivityIndicator color={bt.primary} /></View>
            ) : error ? (
              <View style={{ paddingVertical: 40, paddingHorizontal: 24, alignItems: "center", gap: 12 }}>
                <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#C2352C", textAlign: "center" }}>{error}</Text>
                <Pressable onPress={() => load()} style={{ height: 42, paddingHorizontal: 20, borderRadius: 12, justifyContent: "center", backgroundColor: bt.primary }}>
                  <Text style={{ fontSize: 13.5, fontWeight: "800", color: "#FFFFFF" }}>Try again</Text>
                </Pressable>
              </View>
            ) : (
              <GridScroll fluid={fluid}>
                <View style={[fluid ? null : { minWidth: NAME_W + cw * dates.length }, loading ? { opacity: 0.6 } : null]}>
                  {/* header */}
                  <View style={{ flexDirection: "row", backgroundColor: bt.hero }}>
                    <View style={[fluid ? { flex: 1 } : { width: NAME_W }, { paddingHorizontal: 16, paddingVertical: 10, justifyContent: "center" }]}>
                      <Text style={{ fontSize: 11.5, fontWeight: "800", letterSpacing: 0.7, color: "#FFFFFF" }}>EMPLOYEE</Text>
                    </View>
                    {dates.map((d) => {
                      const dt = parseYmd(d);
                      const isToday = d === today;
                      return (
                        <Pressable key={d} onPress={() => onDate(d)} disabled={fluid && !painting}
                          accessibilityRole="button" accessibilityLabel={painting ? `Fill everyone on ${nice(d)}` : `Open ${nice(d)}`}
                          style={{ width: cw, paddingVertical: 8, alignItems: "center", justifyContent: "center", backgroundColor: isToday ? "rgba(255,255,255,0.18)" : "transparent", opacity: d < today ? 0.6 : 1 }}>
                          <Text style={{ fontSize: 11.5, fontWeight: "600", color: "rgba(255,255,255,0.78)" }}>{view === "month" ? DOW_SHORT[dt.getDay()].slice(0, 1) : DOW_SHORT[dt.getDay()]}</Text>
                          <Text style={{ fontSize: 13.5, fontWeight: "800", color: "#FFFFFF" }}>{view === "month" ? dt.getDate() : `${dt.getDate()} ${MONTHS[dt.getMonth()]}`}</Text>
                          {isToday && view !== "month" && <Text style={{ fontSize: 10, fontWeight: "800", letterSpacing: 0.5, color: "#FFFFFF" }}>TODAY</Text>}
                        </Pressable>
                      );
                    })}
                  </View>

                  {groups.length === 0 && (
                    <View style={{ paddingVertical: 40, alignItems: "center", gap: 8 }}>
                      <Text style={{ fontSize: 13.5, fontWeight: "700", color: bt.muted }}>
                        {shiftF !== "ALL" && baseShown.length ? `Nobody works ${shiftF === "OFF" ? "a week-off" : shiftF === "FLEXI" ? "Flexi" : shiftF} in this ${view}.` : "No employees match."}
                      </Text>
                      {shiftF !== "ALL" && (
                        <Pressable onPress={() => setShiftF("ALL")} accessibilityRole="button">
                          <Text style={{ fontSize: 13, fontWeight: "800", color: bt.primary }}>Show everyone</Text>
                        </Pressable>
                      )}
                    </View>
                  )}

                  {groups.map(([dname, people]) => {
                    const isCollapsed = collapsed.has(dname);
                    return (
                      <View key={dname}>
                        <View style={{ flexDirection: "row", backgroundColor: alpha(bt.primary, 0.05), borderBottomWidth: 1, borderBottomColor: line }}>
                          <View style={[fluid ? { flex: 1 } : { width: NAME_W }, { paddingHorizontal: 12, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 8 }]}>
                            <Pressable onPress={() => setCollapsed((p) => { const n = new Set(p); n.has(dname) ? n.delete(dname) : n.add(dname); return n; })}
                              accessibilityRole="button" accessibilityLabel={`${isCollapsed ? "Expand" : "Collapse"} ${dname}`}
                              style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
                              {isCollapsed ? <ChevronDown size={15} color={bt.primary} /> : <ChevronUp size={15} color={bt.primary} />}
                              <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.dark, flexShrink: 1 }} numberOfLines={1}>{dname} ({people.length})</Text>
                            </Pressable>
                            {mayEdit && <Pressable onPress={() => onDept(dname, people)} accessibilityRole="button" hitSlop={6}
                              accessibilityLabel={painting ? `Fill all of ${dname}` : `Assign shift to ${dname}`}
                              style={{ height: 28, paddingHorizontal: 12, borderRadius: 999, justifyContent: "center", borderWidth: 1,
                                backgroundColor: painting ? bt.hero : bt.card, borderColor: painting ? bt.hero : bt.border }}>
                              <Text style={{ fontSize: 12, fontWeight: "800", color: painting ? "#FFFFFF" : bt.primary }}>{painting ? "Fill all" : "Assign"}</Text>
                            </Pressable>}
                          </View>
                          {dates.map((d) => {
                            const n = shiftF === "ALL"
                              ? people.filter((e) => !isOff(e, d)).length
                              : people.filter((e) => shiftKey(cellOf(e, d)) === shiftF).length;
                            const word = shiftF === "ALL" ? "working" : shiftF === "OFF" ? "off" : shiftF.toLowerCase();
                            return (
                              <View key={d} style={{ width: cw, alignItems: "center", justifyContent: "center", paddingVertical: 8 }}>
                                <Text style={{ fontSize: 12, fontWeight: "700", color: bt.muted }} numberOfLines={1}>{view === "month" ? n : `${n} ${word}`}</Text>
                              </View>
                            );
                          })}
                        </View>

                        {!isCollapsed && people.map((e) => (
                          <View key={e.empId} style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: line }}>
                            <Pressable onPress={() => onName(e)} accessibilityRole="button"
                              accessibilityLabel={painting ? `Fill all days of ${e.name}` : `Assign shifts to ${e.name}`}
                              style={(s: any) => [fluid ? { flex: 1 } : { width: NAME_W }, { paddingHorizontal: 16, paddingVertical: 8, justifyContent: "center", backgroundColor: s.hovered ? alpha(bt.primary, 0.04) : "transparent" }]}>
                              <Text style={{ fontSize: 13.5, fontWeight: "700", color: bt.dark }} numberOfLines={1}>{e.name}</Text>
                              <Text style={{ fontSize: 11.5, fontWeight: "500", color: bt.muted, marginTop: 1 }} numberOfLines={1}>
                                {e.empId} · regular {e.defaultShift.flexi ? "Flexi" : `${e.defaultShift.code || "—"} ${t12(e.defaultShift.start)}`}
                              </Text>
                            </Pressable>
                            {dates.map((d) => {
                              const c = cellOf(e, d);
                              const can = editable(e, d);
                              return (
                                <Pressable key={d} onPress={() => onCell(e, d)} disabled={!can}
                                  accessibilityRole="button" accessibilityState={{ disabled: !can }}
                                  accessibilityLabel={`${e.name}, ${nice(d)}: ${c.kind === "off" ? "week-off" : `${c.code}${c.start ? ` ${range12(c.start, c.end)}` : ""}`}${c.kind === "default" ? ", regular shift" : c.kind === "roster" ? ", changed for this day" : ""}`}
                                  style={(s: any) => ({ width: cw, padding: 4, opacity: !matches(shiftKey(c)) ? 0.2 : d < today ? 0.6 : s.pressed ? 0.6 : 1 })}>
                                  <ShiftChip cell={c} view={view} />
                                </Pressable>
                              );
                            })}
                          </View>
                        ))}
                      </View>
                    );
                  })}
                </View>
              </GridScroll>
            )}
          </View>

          {/* legend */}
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 16, rowGap: 8, paddingHorizontal: 4 }}>
            <LegendItem swatch={<View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: alpha(bt.primary, 0.2), borderWidth: 1, borderColor: bt.primary }} />} text="Changed for this day" />
            <LegendItem swatch={<View style={{ width: 14, height: 14, borderRadius: 4, borderWidth: 1, borderStyle: "dashed", borderColor: bt.muted }} />} text="Regular shift" />
            <LegendItem swatch={<View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: bt.border }} />} text="Week-off" />
            <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted }}>
              Past days are locked. Week-offs are set in each employee's week-off settings. {fluid ? "" : isDesktop ? "Scroll sideways for more days." : "Swipe sideways for more days."}
            </Text>
          </View>
        </>
      )}

      {/* dialogs (mounted when open, so they start fresh) */}
      {modal?.kind === "more" && (
        <Sheet visible title="More tools" subtitle="Extra ways to plan shifts. Most people only need “Assign shift”." onClose={() => setModal(null)}>
          <View style={{ gap: 10 }}>
            <MenuRow icon={<Paintbrush size={18} color={bt.primary} />} title="Quick fill by tapping"
              text="Pick a shift, then tap days in the schedule to fill them one by one. Good for small, fast changes."
              onPress={() => { setModal(null); setPainting(true); setBrush(null); }} />
            <MenuRow icon={<Repeat size={18} color={bt.primary} />} title="Repeat a week"
              text="Copy one week's shifts into the next few weeks."
              onPress={() => setModal({ kind: "copy" })} />
            <MenuRow icon={<UserCog size={18} color={bt.primary} />} title="Set regular shift"
              text="The shift a person works on any normal day, when nothing is changed for that day."
              onPress={() => setModal({ kind: "default" })} />
            <MenuRow icon={<Layers size={18} color={bt.primary} />} title="Add or edit shifts"
              text="Your company's shift list: names, timings, late-arrival grace and colours."
              onPress={() => { setModal(null); setTab("templates"); }} />
          </View>
        </Sheet>
      )}
      {modal?.kind === "dept" && (
        <Sheet visible title="Choose department" onClose={() => setModal(null)}>
          <View style={{ gap: 8 }}>
            {departments.map((d) => {
              const on = dept === d;
              return (
                <Pressable key={d} onPress={() => { setDept(d); setModal(null); }} accessibilityRole="radio" accessibilityState={{ checked: on }}
                  style={(s: any) => ({ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, borderWidth: 1,
                    borderColor: on ? bt.primary : bt.border, backgroundColor: on ? bt.cardTint : s.hovered ? bt.canvas : bt.card })}>
                  <Text style={{ fontSize: 14, fontWeight: "700", color: bt.dark }}>
                    {d === "All" ? "All departments" : d} <Text style={{ fontWeight: "500", color: bt.muted }}>({d === "All" ? employees.length : employees.filter((e) => e.department === d).length})</Text>
                  </Text>
                  {on && <Check size={16} color={bt.primary} />}
                </Pressable>
              );
            })}
          </View>
        </Sheet>
      )}
      {modal?.kind === "plan" && data && (
        <PlanShiftsModal onClose={() => setModal(null)} onDone={done} employees={employees} templates={activeTemplates}
          today={today} initialFrom={from} initialDept={modal.dept} initialPeople={modal.people} />
      )}
      {modal?.kind === "copy" && data && (
        <CopyWeekModal onClose={() => setModal(null)} onDone={done} employees={employees} weekFrom={weekStart(from)} initialDept={dept} />
      )}
      {modal?.kind === "default" && data && (
        <DefaultShiftModal onClose={() => setModal(null)} onDone={done} employees={employees} templates={activeTemplates} initialDept={dept} />
      )}
      {modal?.kind === "cell" && data && (() => {
        const { emp, date } = modal;
        const c = cellOf(emp, date);
        const cur = entries.get(key(emp, date));
        return (
          <CellEditModal employee={emp} date={date} templates={activeTemplates}
            current={{ templateId: cur ? cur.templateId : null, label: `${c.code}${c.start ? ` ${range12(c.start, c.end, true)}` : ""}${c.kind === "default" ? " (regular)" : ""}` }}
            onApply={(tid, scope) => applyFromCell(emp, date, tid, scope)}
            onClose={() => setModal(null)}
            onPlanMore={() => setModal({ kind: "plan", people: [emp.empId] })} />
        );
      })()}
    </View>
  );
}

/** Filter key of a cell: the shift code in capitals, "FLEXI", or "OFF". */
const shiftKey = (c: Cell) => (c.kind === "off" ? "OFF" : c.code.toUpperCase());

function GridScroll({ fluid, children }: { fluid: boolean; children: React.ReactNode }) {
  if (fluid) return <>{children}</>;
  return <ScrollView horizontal showsHorizontalScrollIndicator>{children}</ScrollView>;
}

function ShiftChip({ cell, view }: { cell: Cell; view: View3 }) {
  const bt = useBrand();
  const h = view === "month" ? 40 : 58;
  const base = { height: h, borderRadius: 12, alignItems: "center" as const, justifyContent: "center" as const, paddingHorizontal: 4 };
  if (cell.kind === "off") {
    return (
      <View style={[base, { backgroundColor: alpha(bt.border, 0.7) }]}>
        <Text style={{ fontSize: 12, fontWeight: "800", color: bt.muted }}>OFF</Text>
      </View>
    );
  }
  const isRoster = cell.kind === "roster";
  const color = isRoster ? cell.color : bt.muted;
  const night = overnight(cell.start, cell.end);
  return (
    <View style={[base, {
      backgroundColor: isRoster ? cell.color + "22" : "transparent",
      borderWidth: 1, borderColor: isRoster ? cell.color : bt.border, borderStyle: isRoster ? "solid" : "dashed",
    }]}>
      <Text style={{ fontSize: view === "month" ? 11 : 12.5, fontWeight: "800", color }} numberOfLines={1}>
        {night && view !== "month" ? "🌙 " : ""}{cell.code}
      </Text>
      {view !== "month" && cell.start && (
        <Text style={{ fontSize: 11, fontWeight: "600", color }} numberOfLines={1}>
          {view === "day" ? range12(cell.start, cell.end, true) : t12(cell.start)}
        </Text>
      )}
      {view !== "month" && (
        <Text style={{ fontSize: 9.5, fontWeight: "800", letterSpacing: 0.4, color, opacity: 0.8 }} numberOfLines={1}>{isRoster ? "CHANGED" : "REGULAR"}</Text>
      )}
    </View>
  );
}

function LegendItem({ swatch, text }: { swatch: React.ReactNode; text: string }) {
  const bt = useBrand();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
      {swatch}
      <Text style={{ fontSize: 12, fontWeight: "700", color: bt.muted }}>{text}</Text>
    </View>
  );
}

function MenuRow({ icon, title, text, onPress }: { icon: React.ReactNode; title: string; text: string; onPress: () => void }) {
  const bt = useBrand();
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      style={(s: any) => ({ flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderColor: s.hovered ? bt.primary : bt.border, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: s.hovered ? bt.canvas : bt.card })}>
      <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>{icon}</View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontWeight: "800", color: bt.dark }}>{title}</Text>
        <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, marginTop: 2, lineHeight: 18 }}>{text}</Text>
      </View>
      <ChevronRight size={16} color={bt.low} />
    </Pressable>
  );
}

function ActionBtn({ icon, label, hint, onPress, primary, disabled, full }: { icon: React.ReactNode; label: string; hint?: string; onPress: () => void; primary?: boolean; disabled?: boolean; full?: boolean }) {
  const bt = useBrand();
  const fin = finish(bt);
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityHint={hint}
      style={(s: any) => [{ minHeight: 52, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 16, flexDirection: "row", alignItems: "center", gap: 10, opacity: disabled ? 0.5 : 1, width: full ? "100%" : undefined },
        primary ? [{ backgroundColor: s.hovered ? bt.primaryDark : bt.primary }, fin.primaryGlow] : [{ backgroundColor: s.hovered ? bt.canvas : bt.card, borderWidth: 1, borderColor: bt.border }, fin.card]]}>
      <View style={{ width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: primary ? "rgba(255,255,255,0.18)" : bt.cardTint }}>{icon}</View>
      <View>
        <Text style={{ fontSize: 14, fontWeight: "800", color: primary ? "#FFFFFF" : bt.dark }}>{label}</Text>
        {!!hint && <Text style={{ fontSize: 11.5, fontWeight: "600", color: primary ? "rgba(255,255,255,0.8)" : bt.muted }}>{hint}</Text>}
      </View>
    </Pressable>
  );
}
