// Download an Excel / PDF file from our API: browser download on web, save + share sheet on the phone.
// Throws Error(<server message>) when the server refuses, so the caller can show it.
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { authHeaders } from "../../services/apiAuth";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function downloadReport(url: string, fileName: string, dialogTitle = "Save report"): Promise<void> {
  const mimeType = fileName.endsWith(".pdf") ? "application/pdf" : fileName.endsWith(".zip") ? "application/zip" : XLSX;

  if (Platform.OS === "web") {
    // fetch is wrapped by installAuthFetch: the login token is added automatically
    const res = await fetch(url);
    if (!res.ok) {
      const j: any = await res.json().catch(() => ({}));
      throw new Error(j?.message || j?.error || `Server error (${res.status}).`);
    }
    const blob = await res.blob();
    const href = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.setAttribute("download", fileName);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => window.URL.revokeObjectURL(href), 10_000);
    return;
  }

  const out = await FileSystem.downloadAsync(url, `${FileSystem.documentDirectory}${fileName}`, { headers: authHeaders() });
  if (out.status !== 200) {
    let msg = `Server error (${out.status}).`;
    try {
      const j = JSON.parse(await FileSystem.readAsStringAsync(out.uri));
      msg = j?.message || j?.error || msg;
    } catch {
      /* not a JSON error body */
    }
    throw new Error(msg);
  }
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(out.uri, { mimeType, dialogTitle });
  }
}
