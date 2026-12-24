// Admin adjustment of one employee's day on the Daily Attendance page:
//   Check-out (missed) · Penalty (edit / waive) · Overtime (emergency, no request) · On duty (emergency, no request)
import React from "react";
import { Pressable, TextInput, View, Platform } from "react-native";
import { Text } from "../ui/AppText";
import { AttendanceRow, useThemedC, adminPost, hasTime, inr, liveState, minutesLabel, penaltyLines, statusMeta, to12h } from "./shared";
import { Button, Dialog, FieldLabel, Notice, Pill, ReasonPicker, Segmented, TimeField, reasonText } from "./ui";

type Tab = "CHECKOUT" | "PENALTY" | "OT" | "OD";

const REASONS: Record<Tab, string[]> = {
  CHECKOUT: ["Forgot to punch out", "Biometric device issue", "Network / app issue", "Other"],
  PENALTY: ["System / device issue", "Approved by manager", "Genuine reason", "Wrong calculation", "Other"],
  OT: ["Emergency work", "Client deadline", "Production issue", "Manager instructed", "Other"],
  OD: ["Client visit", "Bank / office work", "Field work", "Emergency duty", "Other"],
};

const webNoOutline: any = Platform.OS === "web" ? { outlineStyle: "none" } : null;

export default function DayAdjustModal({
  row,
  dateLabel,
  onClose,
  onSaved,
}: {
  row: AttendanceRow | null;
  dateLabel: string;
  onClose: () => void;
  onSaved: (message: string) => void;   // reload + tell the admin
}) {
  const C = useThemedC();
  const missing = row ? liveState(row) === "MISSING_OUT" : false;
  const [tab, setTab] = React.useState<Tab>("PENALTY");
  const [chip, setChip] = React.useState("");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  // per tab inputs
  const [outMode, setOutMode] = React.useState<"SHIFT_END" | "CUSTOM">("SHIFT_END");
  const [outTime, setOutTime] = React.useState("");
  const [penalty, setPenalty] = React.useState("");
  const [otHours, setOtHours] = React.useState("");
  const [odFrom, setOdFrom] = React.useState("");
  const [odTo, setOdTo] = React.useState("");

  React.useEffect(() => {
    if (!row) return;
    setTab(missing ? "CHECKOUT" : "PENALTY");
    setPenalty(String(Math.round(Number(row.penaltyInr) || 0)));
    setOutMode(row.shiftEnd ? "SHIFT_END" : "CUSTOM");
    setOutTime("");
    setOtHours("");
    setOdFrom(row.shiftStart || "");
    setOdTo(row.shiftEnd || "");
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row?.empId, row?.date]);

  React.useEffect(() => {
    setChip(REASONS[tab][0]);
    setNote("");
    setError("");
  }, [tab]);

  if (!row) return null;
  const st = statusMeta(row.status);
  const date = row.date.slice(0, 10);
  const currentPenalty = Math.round(Number(row.penaltyInr) || 0);
  const lines = penaltyLines(row.penaltyHistory);
  const hasRecord = hasTime(row.checkIn) || currentPenalty > 0 || row.status !== "ABSENT";

  const tabs: { key: Tab; label: string }[] = [
    ...(missing ? [{ key: "CHECKOUT" as Tab, label: "Check-out" }] : []),
    { key: "PENALTY", label: "Penalty" },
    { key: "OT", label: "Overtime" },
    { key: "OD", label: "On duty" },
  ];

  const save = async () => {
    setError("");
    const reason = reasonText(chip, note);
    if (!reason) return setError("Choose or write a reason.");
    setBusy(true);
    try {
      if (tab === "CHECKOUT") {
        if (outMode === "CUSTOM" && !outTime) throw new Error("Enter the check-out time.");
        const res: any = await adminPost("bulk-checkout", {
          date, empIds: [row.empId], mode: outMode, time: outMode === "CUSTOM" ? outTime : undefined, reason,
        });
        const r = res?.results?.[0];
        if (!r?.ok) throw new Error(r?.message || "Could not save the check-out.");
        onSaved(`Check-out saved for ${row.empName} at ${to12h(r.checkOut)} (${String(r.attendanceStatus || "").replace(/_/g, " ")}).`);
      } else if (tab === "PENALTY") {
        const amt = Number(penalty);
        if (penalty.trim() === "" || isNaN(amt) || amt < 0) throw new Error("Enter the penalty amount (0 to waive).");
        await adminPost("penalty", { empId: row.empId, date, penaltyInr: Math.round(amt), reason });
        onSaved(`Penalty for ${row.empName} set to ${inr(amt)} (was ${inr(currentPenalty)}).`);
      } else if (tab === "OT") {
        const h = Number(otHours);
        if (!otHours || isNaN(h) || h < 0.25 || h > 16) throw new Error("Enter overtime between 0.25 and 16 hours.");
        await adminPost("overtime", { empId: row.empId, date, hours: h, reason });
        onSaved(`${h} hour(s) of overtime approved for ${row.empName}.`);
      } else {
        if (!odFrom || !odTo) throw new Error("Enter the OD start and end time.");
        if (odTo <= odFrom) throw new Error("The OD end time must be after the start time.");
        await adminPost("od", { empId: row.empId, date, from: odFrom, to: odTo, reason });
        onSaved(`On duty ${to12h(odFrom)} – ${to12h(odTo)} approved for ${row.empName}.`);
      }
    } catch (e: any) {
      setError(e?.message || "Could not save. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const saveLabel = tab === "CHECKOUT" ? "Approve check-out" : tab === "PENALTY" ? "Save penalty" : tab === "OT" ? "Approve overtime" : "Approve on duty";

  return (
    <Dialog
      visible={!!row}
      title="Adjust attendance"
      subtitle={`${row.empName} · ${row.empId} · ${dateLabel}`}
      onClose={onClose}
      width={600}
      footer={
        <>
          <Button label="Cancel" variant="secondary" onPress={onClose} />
          <Button label={saveLabel} onPress={save} busy={busy} />
        </>
      }
    >
      {/* Day summary */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", borderWidth: 1, borderColor: C.border, borderRadius: 10, marginBottom: 16 }}>
        <Stat label="Status" value={<Pill label={st.label} fg={st.fg} bg={st.bg} />} />
        <Stat label="Shift" value={row.shiftStart ? `${to12h(row.shiftStart)} – ${to12h(row.shiftEnd)}` : "—"} />
        <Stat label="In / Out" value={`${to12h(row.checkIn)} → ${hasTime(row.checkOut) ? to12h(row.checkOut) : "--:--"}`} />
        <Stat label="Worked" value={row.totalWorkedHours || "—"} />
        <Stat label="OT" value={minutesLabel(row.overtimeMinutes)} />
        <Stat label="OD" value={minutesLabel(row.odMinutes)} />
        <Stat label="Penalty" value={inr(currentPenalty)} danger={currentPenalty > 0} />
      </View>

      <View style={{ marginBottom: 16, alignSelf: "flex-start" }}>
        <Segmented options={tabs} value={tab} onChange={(k) => setTab(k as Tab)} />
      </View>

      {tab === "CHECKOUT" ? (
        <View style={{ marginBottom: 16 }}>
          <Notice tone="warn">Checked in at {to12h(row.checkIn)} and no check-out was recorded.</Notice>
          <FieldLabel>Check-out time</FieldLabel>
          <View style={{ marginBottom: 10, alignSelf: "flex-start" }}>
            <Segmented
              options={[
                ...(row.shiftEnd ? [{ key: "SHIFT_END", label: `Shift end (${to12h(row.shiftEnd)})` }] : []),
                { key: "CUSTOM", label: "Custom time" },
              ]}
              value={outMode}
              onChange={(k) => setOutMode(k as "SHIFT_END" | "CUSTOM")}
            />
          </View>
          {outMode === "CUSTOM" ? <TimeField value={outTime} onChange={setOutTime} /> : null}
        </View>
      ) : null}

      {tab === "PENALTY" ? (
        <View style={{ marginBottom: 16 }}>
          {!hasRecord ? <Notice tone="warn">There is no attendance record for this day, so there is no penalty to change.</Notice> : null}
          {lines.length ? (
            <View style={{ borderWidth: 1, borderColor: C.border, borderRadius: 10, marginBottom: 14 }}>
              {lines.map((l, i) => (
                <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: C.border }}>
                  <Text style={{ fontSize: 12, color: C.text, flexShrink: 1, paddingRight: 8 }}>{l.label}</Text>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: l.amount > 0 ? C.danger : C.muted }}>{l.amount > 0 ? inr(l.amount) : "No charge"}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={{ fontSize: 12, color: C.muted, marginBottom: 14 }}>No penalty entries for this day.</Text>
          )}
          <FieldLabel>Final penalty for the day (₹)</FieldLabel>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: C.borderStrong, borderRadius: 8, paddingHorizontal: 10, height: 40, width: 160, backgroundColor: C.surface }}>
              <Text style={{ fontSize: 14, fontWeight: "700", color: C.muted, marginRight: 4 }}>₹</Text>
              <TextInput value={penalty} onChangeText={(t) => setPenalty(t.replace(/[^0-9]/g, "").slice(0, 6))} keyboardType="number-pad"
                style={{ flex: 1, fontSize: 15, fontWeight: "700", color: C.ink, ...webNoOutline }} />
            </View>
            <Button label="Waive (₹0)" variant="secondary" onPress={() => setPenalty("0")} />
          </View>
          <Text style={{ fontSize: 11, color: C.faint, marginTop: 6 }}>
            Replaces the calculated total of the day. Later recalculations keep this amount.
          </Text>
        </View>
      ) : null}

      {tab === "OT" ? (
        <View style={{ marginBottom: 16 }}>
          <Notice>Emergency overtime: approved straight away, no request from the employee is needed. It is added to any overtime already approved for the day.</Notice>
          <FieldLabel>Overtime hours</FieldLabel>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: C.borderStrong, borderRadius: 8, paddingHorizontal: 10, height: 40, width: 120, backgroundColor: C.surface }}>
              <TextInput value={otHours} onChangeText={(t) => setOtHours(t.replace(/[^0-9.]/g, "").slice(0, 5))} keyboardType="decimal-pad"
                placeholder="0.0" placeholderTextColor={C.faint} style={{ flex: 1, fontSize: 15, fontWeight: "700", color: C.ink, ...webNoOutline }} />
              <Text style={{ fontSize: 12, fontWeight: "700", color: C.muted }}>hrs</Text>
            </View>
            {["0.5", "1", "2", "3", "4"].map((h) => (
              <Pressable key={h} onPress={() => setOtHours(h)}
                style={{ paddingHorizontal: 12, height: 32, borderRadius: 999, borderWidth: 1, alignItems: "center", justifyContent: "center",
                  borderColor: otHours === h ? C.primary : C.border, backgroundColor: otHours === h ? C.primarySoft : C.surface }}>
                <Text style={{ fontSize: 12, fontWeight: "700", color: otHours === h ? C.primary : C.muted }}>{h}h</Text>
              </Pressable>
            ))}
          </View>
          {!hasTime(row.checkIn) ? <Text style={{ fontSize: 11, color: C.danger, marginTop: 8 }}>Overtime needs a check-in on this day.</Text> : null}
        </View>
      ) : null}

      {tab === "OD" ? (
        <View style={{ marginBottom: 16 }}>
          <Notice>Emergency on duty: approved straight away, no request from the employee is needed. The day is counted as on duty for this time.</Notice>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
            <View>
              <FieldLabel>From</FieldLabel>
              <TimeField key={`f-${row.empId}`} value={odFrom} onChange={setOdFrom} />
            </View>
            <View>
              <FieldLabel>To</FieldLabel>
              <TimeField key={`t-${row.empId}`} value={odTo} onChange={setOdTo} />
            </View>
          </View>
        </View>
      ) : null}

      <ReasonPicker reasons={REASONS[tab]} value={chip} onChange={setChip} note={note} onNote={setNote} />
      {error ? <Text style={{ fontSize: 12, fontWeight: "700", color: C.danger, marginTop: 12 }}>{error}</Text> : null}
      <Text style={{ fontSize: 11, color: C.faint, marginTop: 12 }}>
        Saved with your name and the reason. The month's salary is recalculated. A PAID salary month cannot be changed.
      </Text>
    </Dialog>
  );
}

function Stat({ label, value, danger }: { label: string; value: React.ReactNode; danger?: boolean }) {
  const C = useThemedC();
  return (
    <View style={{ minWidth: 120, flexGrow: 1, paddingHorizontal: 12, paddingVertical: 10 }}>
      <Text style={{ fontSize: 10, fontWeight: "700", color: C.faint, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 3 }}>{label}</Text>
      {typeof value === "string" ? (
        <Text style={{ fontSize: 13, fontWeight: "700", color: danger ? C.danger : C.ink }}>{value}</Text>
      ) : (
        value
      )}
    </View>
  );
}
