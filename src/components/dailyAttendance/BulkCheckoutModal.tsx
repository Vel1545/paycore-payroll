// One-shot approval of missed check-outs: every chosen employee gets a check-out at their own shift end
// (or one custom time), with the normal check-out rules (status, early exit, overtime). Each person is saved on their own.
import React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "../ui/AppText";
import { CheckSquare, Clock, Square } from "lucide-react-native";
import { AttendanceRow, useThemedC, adminPost, to12h } from "./shared";
import { Button, Dialog, FieldLabel, Notice, ReasonPicker, Segmented, TimeField, reasonText } from "./ui";

const REASONS = ["Forgot to punch out", "Biometric device issue", "Network / app issue", "Field work", "Other"];

type Result = { empId: string; ok: boolean; message?: string; checkOut?: string; attendanceStatus?: string };

export default function BulkCheckoutModal({
  visible,
  rows,
  initialSelected,
  dateLabel,
  onClose,
  onDone,
}: {
  visible: boolean;
  rows: AttendanceRow[];          // the missing check-out rows of the day
  initialSelected: string[];
  dateLabel: string;
  onClose: () => void;
  onDone: () => void;             // reload the page after saving
}) {
  const C = useThemedC();
  const [picked, setPicked] = React.useState<Record<string, boolean>>({});
  const [mode, setMode] = React.useState<"SHIFT_END" | "CUSTOM">("SHIFT_END");
  const [time, setTime] = React.useState("");
  const [chip, setChip] = React.useState(REASONS[0]);
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [results, setResults] = React.useState<Result[] | null>(null);

  React.useEffect(() => {
    if (!visible) return;
    const init: Record<string, boolean> = {};
    (initialSelected.length ? initialSelected : rows.map((r) => r.empId)).forEach((id) => (init[id] = true));
    setPicked(init);
    setMode("SHIFT_END");
    setTime("");
    setChip(REASONS[0]);
    setNote("");
    setError("");
    setResults(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const chosen = rows.filter((r) => picked[r.empId]);
  const all = rows.length > 0 && chosen.length === rows.length;
  const noShift = chosen.filter((r) => !r.shiftEnd);

  const submit = async () => {
    setError("");
    if (chosen.length === 0) return setError("Choose at least one employee.");
    if (mode === "CUSTOM" && !time) return setError("Enter the check-out time, for example 06 : 30 PM.");
    if (mode === "SHIFT_END" && noShift.length) return setError(`${noShift.length} employee(s) have no shift end time. Use a custom time for them.`);
    const reason = reasonText(chip, note);
    if (!reason) return setError("Choose or write a reason.");
    setBusy(true);
    try {
      const res = await adminPost<{ done: number; failed: number; results: Result[] }>("bulk-checkout", {
        date: chosen[0].date.slice(0, 10),
        empIds: chosen.map((r) => r.empId),
        mode,
        time: mode === "CUSTOM" ? time : undefined,
        reason,
      });
      setResults(res.results || []);
      onDone();
    } catch (e: any) {
      setError(e?.message || "Could not save. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const nameOf = (id: string) => rows.find((r) => r.empId === id)?.empName || id;

  if (results) {
    const ok = results.filter((r) => r.ok), bad = results.filter((r) => !r.ok);
    return (
      <Dialog visible={visible} title="Check-out approval finished" subtitle={dateLabel} onClose={onClose}
        footer={<Button label="Done" onPress={onClose} />}>
        <Notice tone={bad.length ? "warn" : "success"}>
          {ok.length} check-out{ok.length === 1 ? "" : "s"} saved{bad.length ? ` · ${bad.length} could not be saved` : ""}. Status, early exit and overtime were recalculated.
        </Notice>
        {results.map((r) => (
          <View key={r.empId} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.border }}>
            <View style={{ flexShrink: 1, paddingRight: 10 }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }} numberOfLines={1}>{nameOf(r.empId)}</Text>
              <Text style={{ fontSize: 11, color: C.muted }}>{r.empId}</Text>
            </View>
            {r.ok ? (
              <Text style={{ fontSize: 12, fontWeight: "700", color: C.success }}>
                Out {to12h(r.checkOut)} · {String(r.attendanceStatus || "").replace(/_/g, " ")}
              </Text>
            ) : (
              <Text style={{ fontSize: 12, fontWeight: "600", color: C.danger, flexShrink: 1, textAlign: "right" }}>{r.message}</Text>
            )}
          </View>
        ))}
      </Dialog>
    );
  }

  return (
    <Dialog
      visible={visible}
      title="Approve missed check-outs"
      subtitle={`${dateLabel} · ${rows.length} employee${rows.length === 1 ? "" : "s"} without check-out`}
      onClose={onClose}
      width={620}
      footer={
        <>
          <Button label="Cancel" variant="secondary" onPress={onClose} />
          <Button label={`Approve check-out (${chosen.length})`} onPress={submit} busy={busy} disabled={chosen.length === 0}
            icon={<Clock size={14} color="#FFFFFF" />} />
        </>
      }
    >
      {/* Employees */}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
        <FieldLabel>Employees</FieldLabel>
        <Pressable
          onPress={() => {
            const next: Record<string, boolean> = {};
            if (!all) rows.forEach((r) => (next[r.empId] = true));
            setPicked(next);
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: "700", color: C.primary }}>{all ? "Clear all" : "Select all"}</Text>
        </Pressable>
      </View>
      <View style={{ borderWidth: 1, borderColor: C.border, borderRadius: 10, marginBottom: 16, overflow: "hidden" }}>
        <View style={{ flexDirection: "row", backgroundColor: C.canvas, paddingHorizontal: 12, paddingVertical: 8 }}>
          <Text style={{ width: 28 }} />
          <Text style={{ flex: 1, fontSize: 11, fontWeight: "700", color: C.muted }}>EMPLOYEE</Text>
          <Text style={{ width: 86, fontSize: 11, fontWeight: "700", color: C.muted }}>CHECK-IN</Text>
          <Text style={{ width: 96, fontSize: 11, fontWeight: "700", color: C.muted, textAlign: "right" }}>CHECK-OUT</Text>
        </View>
        <ScrollView style={{ maxHeight: 240 }} nestedScrollEnabled>
        {rows.map((r) => {
          const on = !!picked[r.empId];
          const out = mode === "CUSTOM" ? (time ? to12h(time) : "--:--") : r.shiftEnd ? to12h(r.shiftEnd) : "No shift";
          return (
            <Pressable
              key={r.empId}
              onPress={() => setPicked((p) => ({ ...p, [r.empId]: !p[r.empId] }))}
              style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 9, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: on ? "#FAF9FF" : C.surface }}
            >
              <View style={{ width: 28 }}>{on ? <CheckSquare size={16} color={C.primary} /> : <Square size={16} color={C.faint} />}</View>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }} numberOfLines={1}>{r.empName}</Text>
                <Text style={{ fontSize: 11, color: C.muted }} numberOfLines={1}>{r.empId}{r.department ? ` · ${r.department}` : ""}</Text>
              </View>
              <Text style={{ width: 86, fontSize: 12, fontWeight: "600", color: C.text }}>{to12h(r.checkIn)}</Text>
              <Text style={{ width: 96, fontSize: 12, fontWeight: "700", textAlign: "right", color: out === "No shift" ? C.danger : C.primary }}>{out}</Text>
            </Pressable>
          );
        })}
        </ScrollView>
      </View>

      {/* Time */}
      <FieldLabel>Check-out time</FieldLabel>
      <View style={{ marginBottom: 10 }}>
        <Segmented
          options={[{ key: "SHIFT_END", label: "Each employee's shift end" }, { key: "CUSTOM", label: "Custom time" }]}
          value={mode}
          onChange={(k) => setMode(k as "SHIFT_END" | "CUSTOM")}
        />
      </View>
      {mode === "CUSTOM" ? (
        <View style={{ marginBottom: 16 }}>
          <TimeField value={time} onChange={setTime} />
        </View>
      ) : (
        <Text style={{ fontSize: 12, color: C.muted, marginBottom: 16 }}>
          The shift end saved in each employee's profile is used, so nobody gets early-exit penalty or overtime from this.
        </Text>
      )}

      <ReasonPicker reasons={REASONS} value={chip} onChange={setChip} note={note} onNote={setNote} />

      {error ? <Text style={{ fontSize: 12, fontWeight: "700", color: C.danger, marginTop: 12 }}>{error}</Text> : null}
      <Text style={{ fontSize: 11, color: C.faint, marginTop: 12 }}>
        Pending missed check-out requests of these employees are approved with it. Employees are notified. A PAID salary month cannot be changed.
      </Text>
    </Dialog>
  );
}
