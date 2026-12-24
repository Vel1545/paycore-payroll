// PayCore Console > Import from Excel: one row per company. Check first (nothing saved), then save all or nothing.
// Mail / S3 keys are never read from Excel; set them on the company's App settings tab.
import React, { useRef, useState } from "react";
import { Platform, View } from "react-native";
import { Download, FileSpreadsheet, Upload } from "lucide-react-native";
import { Badge, Btn, Card, Txt, ui } from "../components/web/webUi";
import { notify, pdownload, pupload } from "./platformApi";

const c = ui.color;

type ReportRow = { row: number; company_code: string; action: "CREATE" | "UPDATE" | "ERROR"; error?: string };
type ImportResult = { dryRun: boolean; errors: number; rows: ReportRow[]; saved: boolean; message?: string };

export default function ConsoleImport({ onOpenCompanies }: { onOpenCompanies: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<ImportResult | null>(null);
  const [done, setDone] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState<"template" | "check" | "save" | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const pick = () => {
    if (Platform.OS !== "web") return;
    if (!inputRef.current) {
      const el = document.createElement("input");
      el.type = "file";
      el.accept = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      el.onchange = () => {
        const f = el.files && el.files[0];
        if (f) { setFile(f); setCheck(null); setDone(null); }
        el.value = "";
      };
      inputRef.current = el;
    }
    inputRef.current.click();
  };

  const template = async () => {
    setBusy("template");
    try { await pdownload("/companies/import-template", "paycore-companies-template.xlsx"); }
    catch (e: any) { notify("Download failed", e.message); }
    finally { setBusy(null); }
  };

  const runCheck = async () => {
    if (!file) return;
    setBusy("check"); setDone(null);
    try { setCheck(await pupload<ImportResult>("/companies/import?dryRun=true", file)); }
    catch (e: any) { notify("Check failed", e.message); }
    finally { setBusy(null); }
  };

  const save = async () => {
    if (!file || !check) return;
    setBusy("save");
    try {
      const r = await pupload<ImportResult>("/companies/import?dryRun=false", file);
      setDone(r);
      setCheck(r);
      if (!r.saved) notify("Not saved", r.message || "Fix the rows marked ERROR and upload again.");
    } catch (e: any) { notify("Not saved", e.message); }
    finally { setBusy(null); }
  };

  const creates = check?.rows.filter((r) => r.action === "CREATE").length ?? 0;
  const updates = check?.rows.filter((r) => r.action === "UPDATE").length ?? 0;

  return (
    <View style={{ gap: 16 }}>
      <View>
        <Txt variant="title">Import from Excel</Txt>
        <Txt variant="caption">One row per company. A row whose company code already exists updates that company; a new code creates one.</Txt>
      </View>

      <Card style={{ padding: 20, gap: 12 }}>
        <Txt variant="section">1. Get the template</Txt>
        <Txt>Columns are the company details, then MOD_… (modules) and FEAT_… (features) with Y or N for the plan. Leave a plan
          cell empty to keep it as it is. Mail and S3 keys are not in the file; set them on the company's App settings tab.</Txt>
        <View style={{ flexDirection: "row" }}>
          <Btn label="Download template" variant="secondary" onPress={template} busy={busy === "template"}
            icon={<Download size={15} color={c.ink} />} />
        </View>
      </Card>

      <Card style={{ padding: 20, gap: 12 }}>
        <Txt variant="section">2. Choose the filled file and check it</Txt>
        <Txt>Checking saves nothing. It shows what each row would do.</Txt>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <Btn label={file ? "Choose another file" : "Choose file"} variant="secondary" onPress={pick}
            icon={<FileSpreadsheet size={15} color={c.ink} />} />
          {file ? <Txt variant="strong">{file.name}</Txt> : <Txt variant="caption">No file chosen (.xlsx)</Txt>}
          <Btn label="Check file" onPress={runCheck} busy={busy === "check"} disabled={!file} />
        </View>
      </Card>

      {check ? (
        <Card style={{ padding: 20, gap: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Txt variant="section" style={{ marginRight: 6 }}>{done?.saved ? "Saved" : "3. Result of the check"}</Txt>
            <Badge label={`${creates} new`} tone="primary" />
            <Badge label={`${updates} update${updates === 1 ? "" : "s"}`} />
            <Badge label={`${check.errors} error${check.errors === 1 ? "" : "s"}`} tone={check.errors ? "danger" : "success"} />
          </View>
          {check.message ? <Txt style={{ color: check.errors ? c.danger : c.text }}>{check.message}</Txt> : null}

          <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 8 }}>
            <View style={{ flexDirection: "row", paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.border }}>
              <Txt variant="label" style={{ flex: 0.6 }}>Row</Txt>
              <Txt variant="label" style={{ flex: 1.4 }}>Company code</Txt>
              <Txt variant="label" style={{ flex: 1 }}>Action</Txt>
              <Txt variant="label" style={{ flex: 4 }}>Problem</Txt>
            </View>
            {check.rows.length === 0 ? <Txt style={{ padding: 12 }}>The file has no company rows.</Txt> : null}
            {check.rows.map((r) => (
              <View key={r.row} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 8,
                borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: r.action === "ERROR" ? c.dangerSoft : "transparent" }}>
                <Txt style={{ flex: 0.6 }}>{r.row}</Txt>
                <Txt variant="strong" style={{ flex: 1.4 }}>{r.company_code || "—"}</Txt>
                <View style={{ flex: 1, flexDirection: "row" }}>
                  <Badge label={r.action === "CREATE" ? "New" : r.action === "UPDATE" ? "Update" : "Error"}
                    tone={r.action === "ERROR" ? "danger" : r.action === "CREATE" ? "primary" : "neutral"} />
                </View>
                <Txt style={{ flex: 4, color: c.danger }}>{r.error || ""}</Txt>
              </View>
            ))}
          </View>

          {done?.saved ? (
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Btn label="Open companies" onPress={onOpenCompanies} />
              <Btn label="Import another file" variant="secondary" onPress={() => { setFile(null); setCheck(null); setDone(null); }} />
            </View>
          ) : check.errors === 0 && check.rows.length > 0 ? (
            <View style={{ flexDirection: "row" }}>
              <Btn label={`Save ${check.rows.length} compan${check.rows.length === 1 ? "y" : "ies"}`} onPress={save}
                busy={busy === "save"} icon={<Upload size={15} color="#FFFFFF" />} />
            </View>
          ) : null}
        </Card>
      ) : null}
    </View>
  );
}
