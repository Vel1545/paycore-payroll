// Offer letter for one onboarding candidate (shown inside the candidate popup on the Onboarding page).
//  - The letter is a fixed 3-page PDF on the company letterhead, built by the server. Page 1 changes per candidate / post;
//    pages 2 and 3 are fixed except the name and the position.
//  - Picking a Post fills position, department, location, days, hours, reporting to, job description (and salary when empty).
//    Every field can still be edited before sending.
//  - Preview PDF shows the exact letter; Send mails it as an attachment. Every send is listed under "Sent before" with its PDF.
//  - "Manage posts" adds / edits the post list (admin only, like the rest of this page).
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import {
  AlertTriangle, ArrowLeft, Briefcase, Check, CheckCircle2, Clock, Download, Eye, FileText, History, Mail, Pencil, Plus, Send, Trash2, User, XCircle,
} from "lucide-react-native";
import { BASE_HOST } from "../constants/config";
import DateField from "./DateField";
import { authHeaders } from "../services/apiAuth";
import { UserSession } from "../services/UserSession";
import { Text } from "./ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { useResponsive } from "../hooks/useResponsive";

export interface OfferCandidate {
  id: string;
  fullName: string | null;
  designation: string | null;
  department: string | null;
  emailAddress: string | null;
}

interface OfferPost {
  id: number;
  title: string;
  department: string | null;
  deptCode: string | null;
  workLocation: string | null;
  workingDays: string | null;
  workingHours: string | null;
  reportingTo: string | null;
  jobDescription: string | null;
  defaultSalary: number | string | null;
  active?: boolean;
}

interface HistoryRow {
  id: number;
  refNo: string | null;
  email: string;
  role: string;
  salary: number | string;
  joiningDate: string;
  status: "SENT" | "FAILED";
  error: string | null;
  sentBy: string | null;
  sentAt: string;
  hasPdf: boolean;
}

type Form = {
  refNo: string;
  letterDate: string;
  title: string;
  name: string;
  relation: string; // S/O or D/O, printed under the name
  guardianName: string;
  address: string;
  mobile: string;
  email: string;
  position: string;
  department: string;
  workLocation: string;
  joiningDate: string;
  workingDays: string;
  workingHours: string;
  monthlySalary: string;
  annualCtc: string;
  reportingTo: string;
  noticeDays: string;
  jobDescription: string;
  note: string;
};

const EMPTY_FORM: Form = {
  refNo: "", letterDate: "", title: "Mr.", name: "", relation: "S/O", guardianName: "", address: "", mobile: "", email: "", position: "", department: "",
  workLocation: "", joiningDate: "", workingDays: "", workingHours: "", monthlySalary: "", annualCtc: "", reportingTo: "",
  noticeDays: "", jobDescription: "", note: "",
};

type PostForm = {
  id: string; title: string; department: string; deptCode: string; workLocation: string; workingDays: string;
  workingHours: string; reportingTo: string; defaultSalary: string; jobDescription: string;
};

const EMPTY_POST: PostForm = {
  id: "", title: "", department: "", deptCode: "", workLocation: "Head Office (HO)", workingDays: "6 Days per Week",
  workingHours: "09:30 AM to 06:30 PM", reportingTo: "", defaultSalary: "", jobDescription: "",
};

const SUBMISSIONS_URL = `${BASE_HOST}/api/admin/onboarding/submissions`;
const POSTS_URL = `${BASE_HOST}/api/admin/offer-posts`;
const TITLES = ["Mr.", "Ms.", "Mrs.", "Dr."];
const RELATIONS = ["S/O", "D/O"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const showMsg = (title: string, msg: string) => {
  Platform.OS === "web" ? window.alert(`${title}\n${msg}`) : Alert.alert(title, msg);
};

const askConfirm = (title: string, msg: string, ok: string, onOk: () => void) => {
  if (Platform.OS === "web") {
    if (window.confirm(`${title}\n${msg}`)) onOk();
  } else {
    Alert.alert(title, msg, [
      { text: "Cancel", style: "cancel" },
      { text: ok, onPress: onOk },
    ]);
  }
};

const toText = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const num = (s: string) => Number(String(s).replace(/,/g, "").trim());

// Saves / opens a PDF given as base64 (web: new tab; phone: share sheet to open or save it)
async function openPdfBase64(base64: string, fileName: string) {
  if (Platform.OS === "web") {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const href = window.URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const win = window.open(href, "_blank");
    if (!win) {
      const a = document.createElement("a");
      a.href = href;
      a.setAttribute("download", fileName);
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => window.URL.revokeObjectURL(href), 60000);
    return;
  }
  const uri = `${FileSystem.cacheDirectory}${fileName}`;
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: "Offer letter", UTI: "com.adobe.pdf" });
  }
}

// Downloads a stored PDF from our API and opens it
async function openPdfUrl(url: string, fileName: string) {
  if (Platform.OS === "web") {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j?.message || `HTTP ${res.status}`);
    }
    const href = window.URL.createObjectURL(await res.blob());
    const win = window.open(href, "_blank");
    if (!win) {
      const a = document.createElement("a");
      a.href = href;
      a.setAttribute("download", fileName);
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => window.URL.revokeObjectURL(href), 60000);
    return;
  }
  const out = await FileSystem.downloadAsync(url, `${FileSystem.cacheDirectory}${fileName}`, { headers: authHeaders() });
  if (out.status !== 200) {
    await FileSystem.deleteAsync(out.uri, { idempotent: true });
    throw new Error(`HTTP ${out.status}`);
  }
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(out.uri, { mimeType: "application/pdf", dialogTitle: "Offer letter", UTI: "com.adobe.pdf" });
  }
}

const GREEN = "#059669";
const RED = "#E11D48";
const AMBER = "#B45309";

// Field helpers live at top level (not inside the panel) so inputs keep their focus while typing
function Field({
  label, value, onChange, placeholder, multiline, keyboard, minHeight, autoCapitalize,
}: {
  label: string; value: string; onChange: (t: string) => void; placeholder?: string; multiline?: boolean;
  keyboard?: "default" | "numeric" | "email-address" | "phone-pad"; minHeight?: number;
  autoCapitalize?: "none" | "sentences" | "words";
}) {
  const bt = useBrand();
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <FieldLabel text={label} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={alpha(bt.muted, 0.55)}
        keyboardType={keyboard || "default"}
        autoCapitalize={autoCapitalize || "sentences"}
        multiline={!!multiline}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        style={[
          {
            borderWidth: 1,
            borderColor: focus ? bt.primary : bt.border,
            backgroundColor: focus ? bt.card : alpha(bt.primary, 0.025),
            borderRadius: 12,
            paddingHorizontal: 12,
            fontSize: 13.5,
            color: bt.dark,
            fontFamily: fontFamilyFor(bt.font, "600"),
            fontWeight: "normal",
          },
          multiline
            ? { minHeight: minHeight || 76, paddingTop: 11, paddingBottom: 11, textAlignVertical: "top" }
            : { height: 44 },
          Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null,
        ]}
      />
    </View>
  );
}

function FieldLabel({ text }: { text: string }) {
  const bt = useBrand();
  return (
    <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.4 }}>{text}</Text>
  );
}

function DateBox({ label, value, onChange, placeholder, title }: {
  label: string; value: string; onChange: (t: string) => void; placeholder: string; title: string;
}) {
  const bt = useBrand();
  return (
    <View style={{ gap: 6 }}>
      <FieldLabel text={label} />
      <DateField
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        title={title}
        boxClassName=""
        textClassName="text-[13px] font-semibold text-brand-dark"
        style={{ height: 44, borderRadius: 12, borderWidth: 1, borderColor: bt.border, backgroundColor: alpha(bt.primary, 0.025), paddingHorizontal: 12 }}
      />
    </View>
  );
}

// Two fields side by side on a wide screen, stacked on a phone
function Row({ wide, children }: { wide: boolean; children: React.ReactNode }) {
  if (!wide) return <View style={{ gap: 12 }}>{children}</View>;
  return (
    <View style={{ flexDirection: "row", gap: 12 }}>
      {React.Children.map(children, (c) => (c ? <View style={{ flex: 1, minWidth: 0 }}>{c}</View> : null))}
    </View>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const bt = useBrand();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={(st: any) => ({
        height: 36,
        paddingHorizontal: 14,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 1,
        borderColor: active ? bt.primary : st.hovered ? alpha(bt.primary, 0.4) : bt.border,
        backgroundColor: active ? bt.primary : st.hovered ? alpha(bt.primary, 0.06) : bt.card,
      })}
    >
      <Text style={{ fontSize: 12.5, fontWeight: "800", color: active ? "#FFFFFF" : bt.dark }}>{label}</Text>
    </Pressable>
  );
}

function Section({ icon: Icon, title, hint, children }: {
  icon: any; title: string; hint?: string; children: React.ReactNode;
}) {
  const bt = useBrand();
  return (
    <View style={{ borderRadius: 18, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.card, padding: 16, gap: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
          <Icon size={16} color={bt.primary} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }}>{title}</Text>
          {hint ? <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted, marginTop: 1 }}>{hint}</Text> : null}
        </View>
      </View>
      {children}
    </View>
  );
}

function Btn({ label, onPress, disabled, busy, icon: Icon, kind, grow }: {
  label: string; onPress: () => void; disabled?: boolean; busy?: boolean; icon?: any;
  kind: "primary" | "soft" | "plain"; grow?: boolean;
}) {
  const bt = useBrand();
  const fin = finish(bt);
  const fg = kind === "primary" ? "#FFFFFF" : kind === "soft" ? bt.primary : bt.muted;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={(st: any) => [
        {
          flex: grow ? 1 : undefined,
          height: 46,
          paddingHorizontal: 18,
          borderRadius: 14,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          opacity: disabled ? 0.6 : 1,
          borderWidth: kind === "primary" ? 0 : 1,
          borderColor: kind === "soft" ? alpha(bt.primary, 0.3) : bt.border,
          backgroundColor:
            kind === "primary"
              ? st.hovered ? bt.primaryDark : bt.primary
              : kind === "soft"
              ? alpha(bt.primary, st.hovered ? 0.14 : 0.08)
              : st.hovered ? bt.canvas : bt.card,
        },
        kind === "primary" ? fin.primaryGlow : null,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={fg} /> : Icon ? <Icon size={15} color={fg} /> : null}
      <Text style={{ fontSize: 13.5, fontWeight: "900", color: fg }}>{label}</Text>
    </Pressable>
  );
}

function IconBtn({ onPress, color, label, children }: { onPress: () => void; color: string; label: string; children: React.ReactNode }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={(st: any) => ({
        width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center",
        borderWidth: 1, borderColor: alpha(color, 0.25), backgroundColor: alpha(color, st.hovered ? 0.14 : 0.07),
      })}
    >
      {children}
    </Pressable>
  );
}

function Note({ color, icon: Icon, children }: { color: string; icon: any; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: "row", gap: 10, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: alpha(color, 0.25), backgroundColor: alpha(color, 0.07) }}>
      <Icon size={16} color={color} style={{ marginTop: 1 }} />
      <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "700", color, lineHeight: 18 }}>{children}</Text>
    </View>
  );
}

export default function OfferLetterPanel({
  candidate, salaryHint, joiningHint, onBack, onSent,
}: {
  candidate: OfferCandidate;
  salaryHint?: string;
  joiningHint?: string;
  onBack: () => void;
  onSent?: () => void;
}) {
  const [mode, setMode] = useState<"form" | "posts" | "postEdit">("form");
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [ctcAuto, setCtcAuto] = useState(true); // annual CTC follows monthly x 12 until typed by hand
  const [posts, setPosts] = useState<OfferPost[]>([]);
  const [postId, setPostId] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [files, setFiles] = useState<{ letterhead: boolean; signature: boolean }>({ letterhead: true, signature: true });
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<"" | "preview" | "send" | "post">("");
  const [postForm, setPostForm] = useState<PostForm>(EMPTY_POST);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const set = (key: keyof Form, value: string) => {
    setForm((f) => {
      const next = { ...f, [key]: value };
      // Mr. -> S/O, Ms. / Mrs. -> D/O (Dr. keeps the current choice; the admin can still change it)
      if (key === "title" && value === "Mr.") next.relation = "S/O";
      if (key === "title" && (value === "Ms." || value === "Mrs.")) next.relation = "D/O";
      if (key === "monthlySalary" && ctcAuto) {
        const m = num(value);
        next.annualCtc = m > 0 ? String(Math.round(m * 12 * 100) / 100) : "";
      }
      return next;
    });
    if (key === "annualCtc") setCtcAuto(false);
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${SUBMISSIONS_URL}/${encodeURIComponent(candidate.id)}/offer-letter`, { cache: "no-store" });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(b?.error || "Could not load the offer letter details.");
      if (!alive.current) return;
      const monthly = (salaryHint || "").trim();
      setForm({
        ...EMPTY_FORM,
        refNo: toText(b.refNo),
        letterDate: toText(b.letterDate),
        title: TITLES.includes(b.title) ? b.title : "Mr.",
        name: toText(b.name || candidate.fullName),
        relation: RELATIONS.includes(b.relation) ? b.relation : TITLES.includes(b.title) && b.title !== "Mr." && b.title !== "Dr." ? "D/O" : "S/O",
        guardianName: toText(b.guardianName),
        noticeDays: "", // typed by the admin for every letter (differs per department)
        address: toText(b.address),
        mobile: toText(b.mobile),
        email: toText(b.email || candidate.emailAddress),
        position: toText(b.position || candidate.designation),
        department: toText(b.department || candidate.department),
        workLocation: toText(b.workLocation),
        workingDays: toText(b.workingDays),
        workingHours: toText(b.workingHours),
        joiningDate: (joiningHint || "").trim(),
        monthlySalary: monthly,
        annualCtc: num(monthly) > 0 ? String(num(monthly) * 12) : "",
      });
      setCtcAuto(true);
      setPosts(Array.isArray(b.posts) ? b.posts : []);
      setHistory(Array.isArray(b.history) ? b.history : []);
      setFiles({ letterhead: b.letterheadReady !== false, signature: b.signatureReady !== false });
      setPostId(null);
    } catch (e: any) {
      if (alive.current) showMsg("Offer letter", e?.message || "Could not load the offer letter details.");
    } finally {
      if (alive.current) setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidate.id]);

  const reloadPosts = async () => {
    try {
      const res = await fetch(`${POSTS_URL}`, { cache: "no-store" });
      const b = await res.json().catch(() => []);
      if (res.ok && alive.current) setPosts(Array.isArray(b) ? b : []);
    } catch {
      // keep the current list
    }
  };

  const applyPost = async (p: OfferPost) => {
    setPostId(p.id);
    setForm((f) => {
      const salary = f.monthlySalary.trim() || toText(p.defaultSalary);
      return {
        ...f,
        position: p.title || f.position,
        department: toText(p.department) || f.department,
        workLocation: toText(p.workLocation) || f.workLocation,
        workingDays: toText(p.workingDays) || f.workingDays,
        workingHours: toText(p.workingHours) || f.workingHours,
        reportingTo: toText(p.reportingTo) || f.reportingTo,
        jobDescription: toText(p.jobDescription) || f.jobDescription,
        monthlySalary: salary,
        annualCtc: ctcAuto && num(salary) > 0 ? String(num(salary) * 12) : f.annualCtc,
      };
    });
    // reference number with this post's department code
    try {
      const res = await fetch(`${BASE_HOST}/api/admin/offer-letter/next-ref?code=${encodeURIComponent(p.deptCode || "")}`, {
        cache: "no-store",
      });
      const b = await res.json().catch(() => ({}));
      if (res.ok && b?.refNo && alive.current) setForm((f) => ({ ...f, refNo: b.refNo }));
    } catch {
      // the admin can type it
    }
  };

  const missing = () => {
    const f = form;
    const miss: string[] = [];
    if (!f.refNo.trim()) miss.push("the reference number");
    if (f.letterDate.trim() && !DATE_RE.test(f.letterDate.trim())) miss.push("the letter date (YYYY-MM-DD)");
    if (!f.name.trim()) miss.push("the candidate name");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) miss.push("a valid e-mail");
    if (!f.position.trim()) miss.push("the position");
    if (!f.department.trim()) miss.push("the department");
    if (!DATE_RE.test(f.joiningDate.trim())) miss.push("the joining date (YYYY-MM-DD)");
    if (!(num(f.monthlySalary) > 0)) miss.push("the gross monthly salary");
    if (f.annualCtc.trim() && !(num(f.annualCtc) > 0)) miss.push("a valid annual CTC");
    const nd = Number(f.noticeDays.trim());
    if (!/^\d+$/.test(f.noticeDays.trim()) || nd < 1 || nd > 365) miss.push("the notice period in days (1 to 365)");
    return miss;
  };

  const payload = (preview: boolean) => ({
    ...Object.fromEntries(Object.entries(form).map(([k, v]) => [k, String(v).trim()])),
    monthlySalary: form.monthlySalary.replace(/,/g, "").trim(),
    annualCtc: form.annualCtc.replace(/,/g, "").trim(),
    postId: postId ?? "",
    adminName: String(UserSession.empId || "Admin"),
    preview: preview ? "true" : "false",
  });

  const preview = async () => {
    const miss = missing();
    if (miss.length) return showMsg("Details required", `Please enter ${miss.join(", ")}.`);
    setBusy("preview");
    try {
      const res = await fetch(`${SUBMISSIONS_URL}/${encodeURIComponent(candidate.id)}/offer-letter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload(true)),
      });
      const b = await res.json().catch(() => ({}));
      if (!res.ok || !b?.pdfBase64) throw new Error(b?.error || "Could not create the preview.");
      await openPdfBase64(b.pdfBase64, "Offer_Letter_Preview.pdf");
    } catch (e: any) {
      showMsg("Preview failed", e?.message || "Could not create the preview.");
    } finally {
      if (alive.current) setBusy("");
    }
  };

  const send = () => {
    const miss = missing();
    if (miss.length) return showMsg("Details required", `Please enter ${miss.join(", ")}.`);
    askConfirm("Send offer letter", `Send the offer letter (PDF) to ${form.email.trim()}?`, "Send", async () => {
      setBusy("send");
      try {
        const res = await fetch(`${SUBMISSIONS_URL}/${encodeURIComponent(candidate.id)}/offer-letter`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload(false)),
        });
        const b = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(b?.error || "Could not send the offer letter.");
        showMsg("Offer letter sent", b.message || `Offer letter sent to ${form.email.trim()}.`);
        onSent?.();
      } catch (e: any) {
        showMsg("Not sent", e?.message || "Could not send the offer letter.");
      } finally {
        if (alive.current) setBusy("");
        // refresh the history (a failed send is listed too) and the next reference number
        loadHistoryOnly();
      }
    });
  };

  const loadHistoryOnly = async () => {
    try {
      const res = await fetch(`${SUBMISSIONS_URL}/${encodeURIComponent(candidate.id)}/offer-letter`, { cache: "no-store" });
      const b = await res.json();
      if (res.ok && alive.current) setHistory(Array.isArray(b.history) ? b.history : []);
    } catch {
      // optional
    }
  };

  const openStored = async (h: HistoryRow) => {
    try {
      await openPdfUrl(
        `${SUBMISSIONS_URL}/${encodeURIComponent(candidate.id)}/offer-letter/${h.id}/pdf`,
        `Offer_Letter_${(h.refNo || String(h.id)).replace(/[^A-Za-z0-9]+/g, "_")}.pdf`
      );
    } catch (e: any) {
      showMsg("PDF not available", e?.message || "Could not open the PDF.");
    }
  };

  // ---------------------------------------------------------------- posts
  const editPost = (p?: OfferPost) => {
    setPostForm(
      p
        ? {
            id: String(p.id), title: toText(p.title), department: toText(p.department), deptCode: toText(p.deptCode),
            workLocation: toText(p.workLocation), workingDays: toText(p.workingDays), workingHours: toText(p.workingHours),
            reportingTo: toText(p.reportingTo), defaultSalary: toText(p.defaultSalary), jobDescription: toText(p.jobDescription),
          }
        : EMPTY_POST
    );
    setMode("postEdit");
  };

  const savePost = async () => {
    if (!postForm.title.trim()) return showMsg("Details required", "Please enter the post title.");
    if (postForm.deptCode.trim() && !/^[A-Za-z0-9]{1,10}$/.test(postForm.deptCode.trim()))
      return showMsg("Details required", "Department code: up to 10 letters / digits, e.g. DGM.");
    setBusy("post");
    try {
      const res = await fetch(POSTS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...Object.fromEntries(Object.entries(postForm).map(([k, v]) => [k, String(v).trim()])),
          deptCode: postForm.deptCode.trim().toUpperCase(),
          defaultSalary: postForm.defaultSalary.replace(/,/g, "").trim(),
          active: true,
          adminName: String(UserSession.empId || "Admin"),
        }),
      });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(b?.error || "Could not save the post.");
      await reloadPosts();
      setMode("posts");
    } catch (e: any) {
      showMsg("Not saved", e?.message || "Could not save the post.");
    } finally {
      if (alive.current) setBusy("");
    }
  };

  const removePost = (p: OfferPost) => {
    askConfirm("Remove post", `Remove "${p.title}" from the post list? Letters already sent are not changed.`, "Remove", async () => {
      try {
        const res = await fetch(
          `${POSTS_URL}/${p.id}?adminName=${encodeURIComponent(String(UserSession.empId || "Admin"))}`,
          { method: "DELETE" }
        );
        const b = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(b?.error || "Could not remove the post.");
        if (postId === p.id) setPostId(null);
        await reloadPosts();
      } catch (e: any) {
        showMsg("Not removed", e?.message || "Could not remove the post.");
      }
    });
  };

  // ================================================================ render
  const bt = useBrand();
  const { isWebDesktop: wide } = useResponsive();
  const setP = (key: keyof PostForm) => (t: string) => setPostForm((f) => ({ ...f, [key]: t }));

  const header = (icon: any, title: string, sub: string, right?: React.ReactNode) => {
    const Icon = icon;
    return (
      <View style={{ flexDirection: "row", alignItems: wide ? "center" : "flex-start", gap: 12, padding: 14, borderRadius: 18, backgroundColor: alpha(bt.primary, 0.06), borderWidth: 1, borderColor: alpha(bt.primary, 0.14) }}>
        <View style={{ width: wide ? 40 : 34, height: wide ? 40 : 34, borderRadius: wide ? 13 : 11, backgroundColor: bt.primary, alignItems: "center", justifyContent: "center" }}>
          <Icon size={18} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 15.5, fontWeight: "900", color: bt.dark }}>{title}</Text>
          <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 2, lineHeight: 17 }}>{sub}</Text>
        </View>
        {right}
      </View>
    );
  };

  const bar = (children: React.ReactNode) => (
    <View style={{ flexDirection: wide ? "row-reverse" : "column", gap: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: bt.line }}>{children}</View>
  );

  if (mode === "posts" || mode === "postEdit") {
    const editing = mode === "postEdit";
    return (
      <>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
          {header(
            editing ? Pencil : Briefcase,
            editing ? (postForm.id ? "Edit post" : "New post") : "Offer letter posts",
            editing
              ? "These values fill page 1 of the offer letter when this post is chosen. Separate paragraphs of the job description with an empty line."
              : "Pick a post in the offer form to fill page 1 automatically."
          )}
          {editing ? (
            <>
              <Section icon={Briefcase} title="Post">
                <Field label="Post title*" value={postForm.title} onChange={setP("title")} placeholder="Senior Web Developer" />
                <Row wide={wide}>
                  <Field label="Department" value={postForm.department} onChange={setP("department")} placeholder="Digital Marketing" />
                  <Field
                    label="Department code (for Ref No)"
                    value={postForm.deptCode}
                    onChange={(t) => setPostForm((f) => ({ ...f, deptCode: t.toUpperCase() }))}
                    placeholder="DGM"
                    autoCapitalize="none"
                  />
                </Row>
              </Section>
              <Section icon={Clock} title="Work details">
                <Row wide={wide}>
                  <Field label="Work location" value={postForm.workLocation} onChange={setP("workLocation")} />
                  <Field label="Reporting to" value={postForm.reportingTo} onChange={setP("reportingTo")} placeholder="HR Department / Management" />
                </Row>
                <Row wide={wide}>
                  <Field label="Working days" value={postForm.workingDays} onChange={setP("workingDays")} />
                  <Field label="Working hours" value={postForm.workingHours} onChange={setP("workingHours")} />
                </Row>
                <Field label="Default monthly salary (₹)" value={postForm.defaultSalary} onChange={setP("defaultSalary")} keyboard="numeric" />
                <Field
                  label="Job description"
                  value={postForm.jobDescription}
                  onChange={setP("jobDescription")}
                  placeholder="You will be responsible for ..."
                  multiline
                  minHeight={160}
                />
              </Section>
            </>
          ) : posts.length === 0 ? (
            <View style={{ alignItems: "center", paddingVertical: 28, gap: 8, borderRadius: 18, borderWidth: 1, borderStyle: "dashed", borderColor: bt.border }}>
              <Briefcase size={22} color={bt.low} />
              <Text style={{ fontSize: 13, fontWeight: "800", color: bt.muted }}>No posts yet. Add the first one.</Text>
            </View>
          ) : (
            posts.map((p) => (
              <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.card }}>
                <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
                  <Text style={{ fontSize: 12, fontWeight: "900", color: bt.primary }}>{(p.deptCode || p.title || "?").slice(0, 3).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{p.title}</Text>
                  <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 2 }} numberOfLines={1}>
                    {[p.department, p.deptCode, p.defaultSalary ? `₹${p.defaultSalary}` : ""].filter(Boolean).join(" · ") || "No details"}
                  </Text>
                </View>
                <IconBtn onPress={() => editPost(p)} color={bt.primary} label={`Edit ${p.title}`}>
                  <Pencil size={14} color={bt.primary} />
                </IconBtn>
                <IconBtn onPress={() => removePost(p)} color={RED} label={`Remove ${p.title}`}>
                  <Trash2 size={14} color={RED} />
                </IconBtn>
              </View>
            ))
          )}
        </ScrollView>

        {bar(
          <>
            {editing ? (
              <Btn label="Save post" kind="primary" onPress={savePost} disabled={busy === "post"} busy={busy === "post"} icon={Check} grow={wide} />
            ) : (
              <Btn label="Add post" kind="primary" onPress={() => editPost()} icon={Plus} grow={wide} />
            )}
            <Btn
              label={editing ? "Back to posts" : "Back to offer letter"}
              kind="plain"
              icon={ArrowLeft}
              onPress={() => setMode(editing ? "posts" : "form")}
            />
          </>
        )}
      </>
    );
  }

  const sentBefore = history.some((h) => h.status === "SENT");

  return (
    <>
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
        {header(
          Mail,
          "Offer letter",
          "3-page letter on the company letterhead. Page 1 uses the fields below; pages 2 and 3 are fixed (name and position only). Use Preview PDF to check it before sending.",
          wide ? <Btn label="Manage posts" kind="soft" icon={Briefcase} onPress={() => setMode("posts")} /> : undefined
        )}
        {!wide ? <Btn label="Manage posts" kind="soft" icon={Briefcase} onPress={() => setMode("posts")} /> : null}

        {!files.letterhead || !files.signature ? (
          <Note color={AMBER} icon={AlertTriangle}>
            {!files.letterhead ? "Letterhead file not added on the server yet: a plain header is printed. " : ""}
            {!files.signature ? "Signature image not added yet: a blank space is left above \"Partner\"." : ""}
          </Note>
        ) : null}
        {loading ? <ActivityIndicator size="small" color={bt.primary} /> : null}

        <Section icon={Briefcase} title="Post" hint="Choosing a post fills the employment details below">
          {posts.length === 0 ? (
            <Text style={{ fontSize: 12.5, fontWeight: "700", color: bt.low }}>No posts yet. Use Manage posts to add them, or fill the fields by hand.</Text>
          ) : (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {posts.map((p) => (
                <Chip key={p.id} label={p.title} active={postId === p.id} onPress={() => applyPost(p)} />
              ))}
            </View>
          )}
        </Section>

        <Section icon={FileText} title="Letter">
          <Row wide={wide}>
            <Field label="Ref No*" value={form.refNo} onChange={(t) => set("refNo", t)} placeholder="FN/OL/2026/DGM/004" autoCapitalize="none" />
            <DateBox label="Letter date" value={form.letterDate} onChange={(t) => set("letterDate", t)} placeholder="Today" title="Letter date" />
          </Row>
        </Section>

        <Section icon={User} title="Candidate">
          <View style={{ gap: 6 }}>
            <FieldLabel text="Title" />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {TITLES.map((t) => (
                <Chip key={t} label={t} active={form.title === t} onPress={() => set("title", t)} />
              ))}
            </View>
          </View>
          <Field label="Name*" value={form.name} onChange={(t) => set("name", t)} autoCapitalize="words" />
          <Row wide={wide}>
            <View style={{ gap: 6 }}>
              <FieldLabel text="Son / Daughter of" />
              <View style={{ flexDirection: "row", gap: 8 }}>
                {RELATIONS.map((r) => (
                  <Chip key={r} label={r === "S/O" ? "S/O (Male)" : "D/O (Female)"} active={form.relation === r} onPress={() => set("relation", r)} />
                ))}
              </View>
            </View>
            <Field label="Father's name" value={form.guardianName} onChange={(t) => set("guardianName", t)} autoCapitalize="words" placeholder="Printed as S/O or D/O under the name" />
          </Row>
          <Field label="Address (one line per row)" value={form.address} onChange={(t) => set("address", t)} multiline />
          <Row wide={wide}>
            <Field label="Mobile" value={form.mobile} onChange={(t) => set("mobile", t)} keyboard="phone-pad" />
            <Field label="E-mail (letter is sent here)*" value={form.email} onChange={(t) => set("email", t)} keyboard="email-address" autoCapitalize="none" />
          </Row>
        </Section>

        <Section icon={Clock} title="Employment details" hint="Printed in the table on page 1">
          <Row wide={wide}>
            <Field label="Position / Designation*" value={form.position} onChange={(t) => set("position", t)} />
            <Field label="Department*" value={form.department} onChange={(t) => set("department", t)} />
          </Row>
          <Row wide={wide}>
            <Field label="Work location" value={form.workLocation} onChange={(t) => set("workLocation", t)} />
            <DateBox label="Date of joining*" value={form.joiningDate} onChange={(t) => set("joiningDate", t)} placeholder="Select joining date" title="Date of joining" />
          </Row>
          <Row wide={wide}>
            <Field label="Working days" value={form.workingDays} onChange={(t) => set("workingDays", t)} />
            <Field label="Working hours" value={form.workingHours} onChange={(t) => set("workingHours", t)} />
          </Row>
          <Row wide={wide}>
            <Field label="Gross monthly salary (₹)*" value={form.monthlySalary} onChange={(t) => set("monthlySalary", t)} keyboard="numeric" placeholder="40000" />
            <Field label={`Annual CTC (₹)${ctcAuto ? " - monthly × 12" : ""}`} value={form.annualCtc} onChange={(t) => set("annualCtc", t)} keyboard="numeric" />
          </Row>
          <Row wide={wide}>
            <Field label="Reporting to" value={form.reportingTo} onChange={(t) => set("reportingTo", t)} />
            <Field
              label="Notice period (days)*"
              value={form.noticeDays}
              onChange={(t) => set("noticeDays", t.replace(/\D/g, "").slice(0, 3))}
              keyboard="numeric"
              placeholder="Type the days for this department"
            />
          </Row>
          <Field
            label="Job description (empty line = new paragraph)"
            value={form.jobDescription}
            onChange={(t) => set("jobDescription", t)}
            multiline
            minHeight={140}
            placeholder="You will be responsible for ..."
          />
        </Section>

        <Section icon={Mail} title="Mail">
          <Field label="Extra note in the mail (optional)" value={form.note} onChange={(t) => set("note", t)} multiline />
        </Section>

        {history.length > 0 ? (
          <Section icon={History} title="Sent before" hint={`${history.length} ${history.length === 1 ? "letter" : "letters"} for this candidate`}>
            {history.map((h, i) => {
              const ok = h.status === "SENT";
              const c = ok ? GREEN : RED;
              return (
                <View
                  key={h.id}
                  style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingTop: i ? 12 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: bt.line }}
                >
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 5, height: 24, paddingHorizontal: 10, borderRadius: 999, backgroundColor: alpha(c, 0.1) }}>
                        {ok ? <CheckCircle2 size={12} color={c} /> : <XCircle size={12} color={c} />}
                        <Text style={{ fontSize: 11, fontWeight: "900", color: c }}>{ok ? "Sent" : "Failed"}</Text>
                      </View>
                      <Text style={{ fontSize: 12, fontWeight: "700", color: bt.muted }}>
                        {String(h.sentAt || "").slice(0, 16).replace("T", " ")}{h.sentBy ? ` · by ${h.sentBy}` : ""}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: bt.dark }}>
                      {[h.refNo, h.role, `₹${h.salary}`, `Joining ${h.joiningDate}`, h.email].filter(Boolean).join(" · ")}
                    </Text>
                    {h.error ? <Text style={{ fontSize: 12, fontWeight: "700", color: RED }}>{h.error}</Text> : null}
                  </View>
                  {h.hasPdf ? (
                    <Pressable
                      onPress={() => openStored(h)}
                      accessibilityRole="button"
                      accessibilityLabel="Open PDF"
                      style={(st: any) => ({
                        flexDirection: "row", alignItems: "center", gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 11,
                        borderWidth: 1, borderColor: alpha(bt.primary, 0.3), backgroundColor: alpha(bt.primary, st.hovered ? 0.14 : 0.07),
                      })}
                    >
                      <Download size={13} color={bt.primary} />
                      <Text style={{ fontSize: 12, fontWeight: "900", color: bt.primary }}>PDF</Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </Section>
        ) : null}
      </ScrollView>

      {wide
        ? bar(
            <>
              <Btn
                label={sentBefore ? "Re-send offer letter" : "Send offer letter"}
                kind="primary"
                icon={Send}
                busy={busy === "send"}
                disabled={!!busy || loading}
                onPress={send}
                grow
              />
              <Btn label="Preview PDF" kind="soft" icon={Eye} busy={busy === "preview"} disabled={!!busy || loading} onPress={preview} />
              <Btn label="Back" kind="plain" icon={ArrowLeft} disabled={!!busy} onPress={onBack} />
            </>
          )
        : bar(
            <>
              <Btn
                label={sentBefore ? "Re-send offer letter" : "Send offer letter"}
                kind="primary"
                icon={Send}
                busy={busy === "send"}
                disabled={!!busy || loading}
                onPress={send}
              />
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Btn label="Preview PDF" kind="soft" icon={Eye} busy={busy === "preview"} disabled={!!busy || loading} onPress={preview} grow />
                <Btn label="Back" kind="plain" icon={ArrowLeft} disabled={!!busy} onPress={onBack} grow />
              </View>
            </>
          )}
    </>
  );
}
