// Shift Schedule > Shift list: the company's predefined shifts. Edits change today and future days only.
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, TextInput, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { Text } from "../ui/AppText";
import { alpha, useBrand } from "../../theme/brandTheme";
import { finish, RADIUS } from "../../theme/finish";
import { fontFamilyFor } from "../../theme/fonts";
import { Clock, Download, Edit3, Plus, Power, X } from "lucide-react-native";
import TimeField from "../TimeField";
import { PALETTE, Template, confirmAsk, notify, overnight, range12, shiftCall, t12 } from "./shiftApi";

type Draft = { id?: number; code: string; name: string; start: string; end: string; grace: string; color: string };
const EMPTY: Draft = { code: "", name: "", start: "09:00", end: "18:00", grace: "", color: PALETTE[0] };
const PRESETS: Omit<Draft, "grace">[] = [
  { code: "GEN", name: "General shift", start: "09:00", end: "18:00", color: PALETTE[0] },
  { code: "MOR", name: "Morning shift", start: "06:00", end: "14:00", color: PALETTE[1] },
  { code: "EVE", name: "Evening shift", start: "14:00", end: "22:00", color: PALETTE[2] },
  { code: "HALF", name: "Half day", start: "09:00", end: "13:00", color: PALETTE[3] },
  { code: "NIGHT", name: "Night shift", start: "21:00", end: "05:00", color: PALETTE[6] },
];
/** Longest night shift the server accepts (a longer one is almost surely a typo, e.g. 9 AM – 8 AM). */
const MAX_NIGHT_MIN = 16 * 60;
const mins = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };
/** Shift length in minutes; an end before the start is a night shift ending the next day. 0 = same time. */
const lengthMin = (start: string, end: string) => { const d = mins(end) - mins(start); return d < 0 ? d + 1440 : d; };
const hoursText = (start: string, end: string) => {
  const d = lengthMin(start, end);
  if (d <= 0) return null;
  return `${Math.floor(d / 60)}h${d % 60 ? ` ${d % 60}m` : ""}`;
};
/** What is wrong with these times, or null. */
const timeProblem = (start: string, end: string) => {
  const d = lengthMin(start, end);
  if (d === 0) return "Start and end time cannot be the same.";
  if (d < 60) return "A shift must be at least 1 hour.";
  if (overnight(start, end) && d > MAX_NIGHT_MIN) return `A night shift can be at most ${MAX_NIGHT_MIN / 60} hours. Check the start and end time.`;
  return null;
};

/** readOnly = the role has VIEW access only: the list is shown without add / edit / switch-off buttons. */
export default function TemplatesPanel({ onChanged, readOnly }: { onChanged: () => void; readOnly?: boolean }) {
  const [list, setList] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showOff, setShowOff] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const bt = useBrand();
  const fin = finish(bt);
  const winW = useWindowDimensions().width;
  const wide = winW >= 1100;
  const narrow = winW < 600;

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setList(await shiftCall<Template[]>(`/templates?all=${showOff}`)); }
    catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, [showOff]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!draft || readOnly) return;
    if (!draft.code.trim()) { notify("Add a short code", "For example GEN, MOR or NIGHT. It is shown in the schedule."); return; }
    const problem = timeProblem(draft.start, draft.end);
    if (problem) { notify("Check the times", problem); return; }
    setBusy(true);
    try {
      const body = { code: draft.code, name: draft.name, start: draft.start, end: draft.end, grace: draft.grace === "" ? null : draft.grace, color: draft.color };
      const r = draft.id ? await shiftCall(`/templates/${draft.id}`, "PUT", body) : await shiftCall("/templates", "POST", body);
      setDraft(null);
      await load(); onChanged();
      if (draft.id && (r?.rosterDaysUpdated || r?.defaultsUpdated)) {
        notify("Shift saved", `${r.rosterDaysUpdated} upcoming changed day(s) and ${r.defaultsUpdated} employee(s) on this regular shift now use the new times. Past days are unchanged.`);
      }
    } catch (e: any) { notify("Could not save", e.message); }
    finally { setBusy(false); }
  };

  const toggle = (t: Template) => {
    if (readOnly) return;
    const go = async () => {
      try { await shiftCall(`/templates/${t.id}/active`, "POST", { active: !t.active }); await load(); onChanged(); }
      catch (e: any) { notify("Could not change", e.message); }
    };
    if (t.active) confirmAsk("Switch off this shift?", `${t.code} can no longer be assigned. Days already given ${t.code} keep it.`, "Switch off", go);
    else go();
  };

  const importCurrent = async () => {
    if (readOnly) return;
    setBusy(true);
    try {
      const r = await shiftCall<{ created: number }>("/templates/import", "POST", {});
      await load(); onChanged();
      notify("Imported", r.created ? `${r.created} shift(s) created from your employees' current shifts.` : "Every current shift already has a template.");
    } catch (e: any) { notify("Could not import", e.message); }
    finally { setBusy(false); }
  };


  const inputStyle = (weight: "700" | "900" = "700") => [
    { height: 46, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, borderRadius: 14, paddingHorizontal: 14, fontSize: 14, color: bt.dark,
      fontFamily: fontFamilyFor(bt.font, weight), fontWeight: "normal" as const },
    Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null,
  ];
  const fieldLabel = { fontSize: 11, fontWeight: "800" as const, color: bt.muted, textTransform: "uppercase" as const, letterSpacing: 0.7, marginBottom: 6 };
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const iconBtn = { width: 40, height: 40, borderRadius: 12, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, alignItems: "center" as const, justifyContent: "center" as const };

  return (
    <View style={{ gap: 12 }}>
      <View style={[card, { padding: 14, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }]}>
        <View style={{ flexGrow: 1, flexShrink: 1, minWidth: narrow ? 0 : 180, paddingRight: 6 }}>
          <Text style={{ fontSize: 15, fontWeight: "900", color: bt.dark }}>Company shifts</Text>
          <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 2 }}>
            {loading ? "Loading…" : `${list.filter((t) => t.active).length} active${showOff ? ` · ${list.filter((t) => !t.active).length} switched off` : ""}`}
          </Text>
        </View>
        <TouchableOpacity onPress={() => setShowOff(!showOff)} accessibilityRole="button"
          style={{ height: 40, paddingHorizontal: 14, borderRadius: 12, justifyContent: "center", backgroundColor: showOff ? alpha(bt.primary, 0.1) : "transparent" }}>
          <Text style={{ fontSize: 12.5, fontWeight: "800", color: bt.primary }}>{showOff ? "Hide switched-off" : "Show switched-off"}</Text>
        </TouchableOpacity>
        {!readOnly && (
          <>
            <TouchableOpacity onPress={importCurrent} disabled={busy} accessibilityRole="button"
              style={{ flexGrow: narrow ? 1 : 0, justifyContent: "center", height: 40, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.card, flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Download size={15} color={bt.primary} />
              <Text style={{ fontSize: 13, fontWeight: "800", color: bt.dark }}>{narrow ? "Import current" : "Use employees' current shifts"}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setDraft({ ...EMPTY })} accessibilityRole="button"
              style={[{ flexGrow: narrow ? 1 : 0, justifyContent: "center", height: 40, paddingHorizontal: 16, borderRadius: 12, backgroundColor: bt.primary, flexDirection: "row", alignItems: "center", gap: 8 }, fin.primaryGlow]}>
              <Plus size={15} color="#FFFFFF" />
              <Text style={{ fontSize: 13, fontWeight: "900", color: "#FFFFFF" }}>Add shift</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {loading ? (
        <View style={{ paddingVertical: 40, alignItems: "center" }}><ActivityIndicator color={bt.primary} /></View>
      ) : error ? (
        <View style={[card, { padding: 22, alignItems: "center" }]}>
          <Text style={{ fontSize: 14, fontWeight: "700", color: "#C2352C", textAlign: "center", marginBottom: 12 }}>{error}</Text>
          <TouchableOpacity onPress={load} style={{ height: 42, paddingHorizontal: 20, borderRadius: 12, backgroundColor: bt.primary, justifyContent: "center" }}>
            <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "900" }}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : list.length === 0 ? (
        <View style={[card, { padding: 28, alignItems: "center" }]}>
          <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
            <Clock size={22} color={bt.primary} />
          </View>
          <Text style={{ fontSize: 15, fontWeight: "900", color: bt.dark, marginTop: 12 }}>No shifts yet</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, textAlign: "center", marginTop: 4, maxWidth: 420, lineHeight: 18 }}>
            Press "Use employees' current shifts" to create one shift for each timing your employees already work, or add your own.
          </Text>
        </View>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {list.map((t) => (
            <View key={t.id} style={[card, { flexGrow: 1, flexBasis: wide ? "40%" : "100%", padding: 16, opacity: t.active ? 1 : 0.6, overflow: "hidden" }]}>
              <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 5, backgroundColor: t.color }} />
              <View style={{ flexDirection: "row", alignItems: "center" }}>
              <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: alpha(t.color, 0.12), alignItems: "center", justifyContent: "center", marginLeft: 4, marginRight: 12 }}>
                <Text style={{ fontSize: t.code.length > 4 ? 10.5 : 12.5, fontWeight: "900", color: t.color }} numberOfLines={1}>{t.code}</Text>
              </View>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Text style={{ fontSize: 14.5, fontWeight: "900", color: bt.dark }}>{t.name || t.code}</Text>
                  {!t.active && (
                    <View style={{ paddingHorizontal: 8, height: 20, borderRadius: 6, backgroundColor: alpha(bt.muted, 0.14), justifyContent: "center" }}>
                      <Text style={{ fontSize: 10.5, fontWeight: "900", color: bt.muted }}>Switched off</Text>
                    </View>
                  )}
                </View>
                <Text style={{ fontSize: 13, fontWeight: "800", color: t.color, marginTop: 3 }}>
                  {overnight(t.start, t.end) ? "🌙 " : ""}{range12(t.start, t.end)}{hoursText(t.start, t.end) ? `  ·  ${hoursText(t.start, t.end)}` : ""}
                </Text>
                {!narrow && <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 3, lineHeight: 17 }}>
                  Late after {t.grace == null ? "company grace time" : `${t.grace} min`} · regular shift of {t.defaultEmployees ?? 0} employee(s) · given on {t.upcomingDays ?? 0} upcoming changed day(s)
                </Text>}
              </View>
              {!readOnly && (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TouchableOpacity onPress={() => setDraft({ id: t.id, code: t.code, name: t.name, start: t.start, end: t.end, grace: t.grace == null ? "" : String(t.grace), color: t.color })}
                    accessibilityRole="button" accessibilityLabel={`Edit ${t.code}`} style={iconBtn}>
                    <Edit3 size={16} color={bt.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => toggle(t)} accessibilityRole="button" accessibilityLabel={t.active ? `Switch off ${t.code}` : `Switch on ${t.code}`} style={iconBtn}>
                    <Power size={16} color={t.active ? "#C2352C" : "#15803D"} />
                  </TouchableOpacity>
                </View>
              )}
              </View>
              {narrow && (
                <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 12, paddingTop: 10, marginLeft: 4, borderTopWidth: 1, borderTopColor: alpha(bt.hero, 0.07), lineHeight: 17 }}>
                  Late after {t.grace == null ? "company grace time" : `${t.grace} min`} · regular shift of {t.defaultEmployees ?? 0} employee(s) · given on {t.upcomingDays ?? 0} upcoming changed day(s)
                </Text>
              )}
            </View>
          ))}
        </View>
      )}

      {/* editor */}
      <Modal visible={!!draft} transparent animationType="fade" onRequestClose={() => !busy && setDraft(null)}>
        <View nativeID="paycore-themed" style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 16 }}>
          <Pressable style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: alpha(bt.heroDeep, 0.5) }}
            onPress={() => !busy && setDraft(null)} accessibilityLabel="Close" />
          {draft && (
            <ScrollView style={{ width: "100%", maxWidth: 480, maxHeight: "90%" }} contentContainerStyle={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">
              <View style={[{ backgroundColor: bt.card, borderRadius: 24, borderWidth: 1, borderColor: alpha(bt.hero, 0.08), padding: 22, gap: 16 }, fin.float]}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: alpha(draft.color, 0.14), alignItems: "center", justifyContent: "center" }}>
                      <Clock size={17} color={draft.color} />
                    </View>
                    <Text style={{ fontSize: 17, fontWeight: "900", color: bt.dark }}>{draft.id ? "Edit shift" : "Add shift"}</Text>
                  </View>
                  <TouchableOpacity onPress={() => !busy && setDraft(null)} accessibilityLabel="Close" hitSlop={8}
                    style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, alignItems: "center", justifyContent: "center" }}>
                    <X size={16} color={bt.muted} />
                  </TouchableOpacity>
                </View>
                {!draft.id && (
                  <View>
                    <Text style={fieldLabel}>Start from a common shift</Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      {PRESETS.map((p) => (
                        <TouchableOpacity key={p.code} onPress={() => setDraft({ ...draft, ...p })} accessibilityRole="button"
                          style={{ minHeight: 34, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 11, borderWidth: 1, justifyContent: "center",
                            borderColor: alpha(p.color, 0.4), backgroundColor: alpha(p.color, 0.08) }}>
                          <Text style={{ fontSize: 12, fontWeight: "800", color: p.color }}>{p.name} · {range12(p.start, p.end, true)}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.low, marginTop: 6 }}>You can change anything after picking one.</Text>
                  </View>
                )}
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ width: 116 }}>
                    <Text style={fieldLabel}>Short code</Text>
                    <TextInput value={draft.code} onChangeText={(v) => setDraft({ ...draft, code: v.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 20) })}
                      placeholder="GEN" placeholderTextColor={bt.low} autoCapitalize="characters" style={inputStyle("900")} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={fieldLabel}>Shift name</Text>
                    <TextInput value={draft.name} onChangeText={(v) => setDraft({ ...draft, name: v.slice(0, 80) })}
                      placeholder="General day shift" placeholderTextColor={bt.low} style={inputStyle()} />
                  </View>
                </View>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={fieldLabel}>Start</Text>
                    <TimeField value={draft.start} onChange={(v) => setDraft({ ...draft, start: v })} title="Shift start" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={fieldLabel}>End</Text>
                    <TimeField value={draft.end} onChange={(v) => setDraft({ ...draft, end: v })} title="Shift end" />
                  </View>
                </View>
                {(() => {
                  const problem = timeProblem(draft.start, draft.end);
                  const night = overnight(draft.start, draft.end);
                  const c = problem ? "#C2352C" : bt.primary;
                  return (
                    <View style={{ marginTop: -4, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, backgroundColor: alpha(c, 0.08) }}>
                      <Text style={{ fontSize: 12.5, fontWeight: "800", color: c }}>
                        {problem ?? (night ? `🌙 Night shift · ${hoursText(draft.start, draft.end)} · ends next day at ${t12(draft.end)}` : `${hoursText(draft.start, draft.end)} shift`)}
                      </Text>
                    </View>
                  );
                })()}
                <View>
                  <Text style={fieldLabel}>Grace for late arrival (minutes)</Text>
                  <TextInput value={draft.grace} onChangeText={(v) => setDraft({ ...draft, grace: v.replace(/\D/g, "").slice(0, 3) })}
                    keyboardType="number-pad" placeholder="Empty = company default" placeholderTextColor={bt.low} style={inputStyle()} />
                </View>
                <View>
                  <Text style={fieldLabel}>Colour in the schedule</Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    {PALETTE.map((c) => {
                      const on = draft.color.toUpperCase() === c.toUpperCase();
                      return (
                        <TouchableOpacity key={c} onPress={() => setDraft({ ...draft, color: c })} accessibilityLabel={`Colour ${c}`} accessibilityState={{ selected: on }}
                          style={{ width: 32, height: 32, borderRadius: 16, borderWidth: on ? 2 : 0, borderColor: c, alignItems: "center", justifyContent: "center" }}>
                          <View style={{ width: on ? 22 : 30, height: on ? 22 : 30, borderRadius: 15, backgroundColor: c }} />
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
                <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, lineHeight: 18 }}>
                  {draft.id
                    ? "Saving updates today's and future days that use this shift, and everyone who has it as their regular shift. Past days keep their old times."
                    : "Night shift? Just set an end time earlier than the start (e.g. 9:00 PM to 5:00 AM). It counts as the attendance of the day it starts."}
                </Text>
                <TouchableOpacity onPress={save} disabled={busy} accessibilityRole="button"
                  style={[{ height: 50, borderRadius: 15, backgroundColor: bt.primary, alignItems: "center", justifyContent: "center" }, fin.primaryGlow]}>
                  {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={{ color: "#FFFFFF", fontSize: 14.5, fontWeight: "900" }}>Save shift</Text>}
                </TouchableOpacity>
              </View>
            </ScrollView>
          )}
        </View>
      </Modal>
    </View>
  );
}
