// Offer letter for one onboarding candidate (shown inside the candidate popup on the Onboarding page).
//  - The letter is a fixed 3-page PDF on the company letterhead, built by the server. Page 1 changes per candidate / post;
//    pages 2 and 3 are fixed except the name and the position.
//  - Picking a Post fills position, department, location, days, hours, reporting to, job description (and salary when empty).
//    Every field can still be edited before sending.
//  - Preview PDF shows the exact letter; Send mails it as an attachment. Every send is listed under "Sent before" with its PDF.
//  - "Manage posts" adds / edits the post list (admin only, like the rest of this page).
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Download, Eye, Mail, Pencil, Plus, Send, Trash2 } from "lucide-react-native";
import { BASE_HOST } from "../constants/config";
import DateField from "./DateField";
import { authHeaders } from "../services/apiAuth";
import { UserSession } from "../services/UserSession";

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
  jobDescription: string;
  note: string;
};

const EMPTY_FORM: Form = {
  refNo: "", letterDate: "", title: "Mr.", name: "", address: "", mobile: "", email: "", position: "", department: "",
  workLocation: "", joiningDate: "", workingDays: "", workingHours: "", monthlySalary: "", annualCtc: "", reportingTo: "",
  jobDescription: "", note: "",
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

function Field({
  label, value, onChange, placeholder, multiline, keyboard, minHeight, autoCapitalize,
}: {
  label: string; value: string; onChange: (t: string) => void; placeholder?: string; multiline?: boolean;
  keyboard?: "default" | "numeric" | "email-address" | "phone-pad"; minHeight?: number;
  autoCapitalize?: "none" | "sentences" | "words";
}) {
  return (
    <View className="gap-1">
      <Text className="text-[10px] font-bold text-brand-muted uppercase">{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor="#A6A2CE"
        keyboardType={keyboard || "default"}
        autoCapitalize={autoCapitalize || "sentences"}
        multiline={!!multiline}
        className="bg-brand-canvas border border-brand-border rounded-xl p-3 text-xs font-bold text-brand-dark"
        style={multiline ? { minHeight: minHeight || 70, textAlignVertical: "top" } : undefined}
      />
    </View>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      className={`px-3 py-2 rounded-xl border ${active ? "bg-brand-primary border-brand-primary" : "bg-white border-brand-border"}`}
    >
      <Text className={`text-[11px] font-black ${active ? "text-white" : "text-brand-primary"}`}>{label}</Text>
    </TouchableOpacity>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Text className="text-[11px] font-black text-brand-dark uppercase mt-1">{children}</Text>;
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
  if (mode === "posts" || mode === "postEdit") {
    const editing = mode === "postEdit";
    return (
      <>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Pencil size={16} color="#5B4FD1" />
            <Text className="text-[13px] font-black text-brand-dark uppercase">
              {editing ? (postForm.id ? "Edit Post" : "New Post") : "Offer Letter Posts"}
            </Text>
          </View>
          {editing ? (
            <>
              <Text className="text-[10px] font-bold text-brand-muted">
                These values fill page 1 of the offer letter when this post is chosen. Separate paragraphs of the job description with an empty line.
              </Text>
              <Field label="Post title*" value={postForm.title} onChange={(t) => setPostForm((f) => ({ ...f, title: t }))} placeholder="Senior Web Developer" />
              <Field label="Department" value={postForm.department} onChange={(t) => setPostForm((f) => ({ ...f, department: t }))} placeholder="Digital Marketing" />
              <Field
                label="Department code (for Ref No)"
                value={postForm.deptCode}
                onChange={(t) => setPostForm((f) => ({ ...f, deptCode: t.toUpperCase() }))}
                placeholder="DGM"
                autoCapitalize="none"
              />
              <Field label="Work location" value={postForm.workLocation} onChange={(t) => setPostForm((f) => ({ ...f, workLocation: t }))} />
              <Field label="Working days" value={postForm.workingDays} onChange={(t) => setPostForm((f) => ({ ...f, workingDays: t }))} />
              <Field label="Working hours" value={postForm.workingHours} onChange={(t) => setPostForm((f) => ({ ...f, workingHours: t }))} />
              <Field label="Reporting to" value={postForm.reportingTo} onChange={(t) => setPostForm((f) => ({ ...f, reportingTo: t }))} placeholder="HR Department / Management" />
              <Field label="Default monthly salary (₹)" value={postForm.defaultSalary} onChange={(t) => setPostForm((f) => ({ ...f, defaultSalary: t }))} keyboard="numeric" />
              <Field
                label="Job description"
                value={postForm.jobDescription}
                onChange={(t) => setPostForm((f) => ({ ...f, jobDescription: t }))}
                placeholder="You will be responsible for ..."
                multiline
                minHeight={160}
              />
            </>
          ) : (
            <>
              <Text className="text-[10px] font-bold text-brand-muted">Pick a post in the offer form to fill page 1 automatically.</Text>
              {posts.length === 0 ? (
                <Text className="text-xs font-bold text-brand-low">No posts yet. Add the first one.</Text>
              ) : (
                posts.map((p) => (
                  <View key={p.id} className="bg-brand-canvas border border-brand-border rounded-2xl p-3" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text className="text-xs font-black text-brand-dark">{p.title}</Text>
                      <Text className="text-[10px] font-bold text-brand-muted">
                        {[p.department, p.deptCode, p.defaultSalary ? `₹${p.defaultSalary}` : ""].filter(Boolean).join(" · ")}
                      </Text>
                    </View>
                    <TouchableOpacity onPress={() => editPost(p)} className="p-2 rounded-lg bg-white border border-brand-border">
                      <Pencil size={14} color="#5B4FD1" />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => removePost(p)} className="p-2 rounded-lg bg-white border border-rose-200">
                      <Trash2 size={14} color="#E11D48" />
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </>
          )}
        </ScrollView>

        <View className="gap-2 pt-2 border-t border-slate-100">
          {editing ? (
            <TouchableOpacity
              onPress={savePost}
              disabled={busy === "post"}
              className="bg-brand-primary py-3.5 rounded-xl items-center justify-center"
              style={{ opacity: busy === "post" ? 0.6 : 1 }}
            >
              {busy === "post" ? <ActivityIndicator color="#FFFFFF" /> : <Text className="text-white text-xs font-black uppercase">Save Post</Text>}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={() => editPost()}
              className="bg-brand-primary py-3.5 rounded-xl items-center justify-center"
              style={{ flexDirection: "row", gap: 6 }}
            >
              <Plus size={14} color="#FFFFFF" />
              <Text className="text-white text-xs font-black uppercase">Add Post</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            onPress={() => setMode(editing ? "posts" : "form")}
            className="bg-slate-50 border border-slate-200 py-3 rounded-xl items-center justify-center"
          >
            <Text className="text-slate-600 text-xs font-black uppercase">{editing ? "Back to Posts" : "Back to Offer Letter"}</Text>
          </TouchableOpacity>
        </View>
      </>
    );
  }

  const sentBefore = history.some((h) => h.status === "SENT");

  return (
    <>
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Mail size={16} color="#5B4FD1" />
          <Text className="text-[13px] font-black text-brand-dark uppercase" style={{ flex: 1 }}>Offer Letter</Text>
          <TouchableOpacity onPress={() => setMode("posts")} className="px-3 py-1.5 rounded-lg bg-brand-cardTint border border-brand-primary/30">
            <Text className="text-[10px] font-black text-brand-primary uppercase">Manage Posts</Text>
          </TouchableOpacity>
        </View>
        <Text className="text-[10px] font-bold text-brand-muted">
          3-page letter on the company letterhead. Page 1 uses the fields below; pages 2 and 3 are fixed (name and position only).
          Use Preview PDF to check it before sending.
        </Text>
        {!files.letterhead || !files.signature ? (
          <View className="bg-amber-50 border border-amber-200 rounded-xl p-3">
            <Text className="text-[10px] font-bold text-amber-800">
              {!files.letterhead ? "Letterhead file not added on the server yet: a plain header is printed. " : ""}
              {!files.signature ? "Signature image not added yet: a blank space is left above \"Partner\"." : ""}
            </Text>
          </View>
        ) : null}
        {loading ? <ActivityIndicator size="small" color="#5B4FD1" /> : null}

        <SectionTitle>Post</SectionTitle>
        {posts.length === 0 ? (
          <Text className="text-[10px] font-bold text-brand-low">No posts yet. Use Manage Posts to add them, or fill the fields by hand.</Text>
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {posts.map((p) => (
              <Chip key={p.id} label={p.title} active={postId === p.id} onPress={() => applyPost(p)} />
            ))}
          </View>
        )}

        <SectionTitle>Letter</SectionTitle>
        <Field label="Ref No*" value={form.refNo} onChange={(t) => set("refNo", t)} placeholder="FN/OL/2026/DGM/004" autoCapitalize="none" />
        <View className="gap-1">
          <Text className="text-[10px] font-bold text-brand-muted uppercase">Letter date</Text>
          <DateField value={form.letterDate} onChange={(t) => set("letterDate", t)} placeholder="Today" title="Letter date" />
        </View>

        <SectionTitle>Candidate</SectionTitle>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {TITLES.map((t) => (
            <Chip key={t} label={t} active={form.title === t} onPress={() => set("title", t)} />
          ))}
        </View>
        <Field label="Name*" value={form.name} onChange={(t) => set("name", t)} autoCapitalize="words" />
        <Field label="Address (one line per row)" value={form.address} onChange={(t) => set("address", t)} multiline />
        <Field label="Mobile" value={form.mobile} onChange={(t) => set("mobile", t)} keyboard="phone-pad" />
        <Field label="E-mail (letter is sent here)*" value={form.email} onChange={(t) => set("email", t)} keyboard="email-address" autoCapitalize="none" />

        <SectionTitle>Employment details (page 1 table)</SectionTitle>
        <Field label="Position / Designation*" value={form.position} onChange={(t) => set("position", t)} />
        <Field label="Department*" value={form.department} onChange={(t) => set("department", t)} />
        <Field label="Work location" value={form.workLocation} onChange={(t) => set("workLocation", t)} />
        <View className="gap-1">
          <Text className="text-[10px] font-bold text-brand-muted uppercase">Date of joining*</Text>
          <DateField value={form.joiningDate} onChange={(t) => set("joiningDate", t)} placeholder="Select joining date" title="Date of joining" />
        </View>
        <Field label="Working days" value={form.workingDays} onChange={(t) => set("workingDays", t)} />
        <Field label="Working hours" value={form.workingHours} onChange={(t) => set("workingHours", t)} />
        <Field label="Gross monthly salary (₹)*" value={form.monthlySalary} onChange={(t) => set("monthlySalary", t)} keyboard="numeric" placeholder="40000" />
        <Field label={`Annual CTC (₹)${ctcAuto ? " - monthly × 12" : ""}`} value={form.annualCtc} onChange={(t) => set("annualCtc", t)} keyboard="numeric" />
        <Field label="Reporting to" value={form.reportingTo} onChange={(t) => set("reportingTo", t)} />
        <Field
          label="Job description (empty line = new paragraph)"
          value={form.jobDescription}
          onChange={(t) => set("jobDescription", t)}
          multiline
          minHeight={140}
          placeholder="You will be responsible for ..."
        />

        <SectionTitle>Mail</SectionTitle>
        <Field label="Extra note in the mail (optional)" value={form.note} onChange={(t) => set("note", t)} multiline />

        {history.length > 0 ? (
          <View className="bg-brand-canvas p-4 rounded-2xl border border-brand-border gap-2">
            <Text className="text-[11px] font-black text-brand-dark uppercase">Sent Before</Text>
            {history.map((h) => (
              <View key={h.id} className="border-b border-brand-border pb-2" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text className={`text-[11px] font-black ${h.status === "SENT" ? "text-emerald-700" : "text-rose-700"}`}>
                    {h.status} · {String(h.sentAt || "").slice(0, 16)}{h.sentBy ? ` · by ${h.sentBy}` : ""}
                  </Text>
                  <Text className="text-[11px] font-bold text-brand-muted">
                    {[h.refNo, h.role, `₹${h.salary}`, `Joining ${h.joiningDate}`, h.email].filter(Boolean).join(" · ")}
                  </Text>
                  {h.error ? <Text className="text-[10px] font-bold text-rose-600">{h.error}</Text> : null}
                </View>
                {h.hasPdf ? (
                  <TouchableOpacity onPress={() => openStored(h)} className="px-2.5 py-1.5 rounded-lg bg-white border border-brand-border" style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
                    <Download size={12} color="#5B4FD1" />
                    <Text className="text-[10px] font-black text-brand-primary">PDF</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>

      <View className="gap-2 pt-2 border-t border-slate-100">
        <TouchableOpacity
          onPress={send}
          disabled={!!busy || loading}
          className="bg-brand-primary py-3.5 rounded-xl items-center justify-center"
          style={{ flexDirection: "row", gap: 6, opacity: busy || loading ? 0.6 : 1 }}
        >
          {busy === "send" ? <ActivityIndicator color="#FFFFFF" /> : <Send size={14} color="#FFFFFF" />}
          <Text className="text-white text-xs font-black uppercase">{sentBefore ? "Re-send Offer Letter" : "Send Offer Letter"}</Text>
        </TouchableOpacity>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <TouchableOpacity
            onPress={preview}
            disabled={!!busy || loading}
            className="flex-1 bg-brand-cardTint border border-brand-primary/30 py-3 rounded-xl items-center justify-center"
            style={{ flexDirection: "row", gap: 6 }}
          >
            {busy === "preview" ? <ActivityIndicator size="small" color="#5B4FD1" /> : <Eye size={14} color="#5B4FD1" />}
            <Text className="text-brand-primary text-xs font-black uppercase">Preview PDF</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={onBack}
            disabled={!!busy}
            className="flex-1 bg-slate-50 border border-slate-200 py-3 rounded-xl items-center justify-center"
          >
            <Text className="text-slate-600 text-xs font-black uppercase">Back</Text>
          </TouchableOpacity>
        </View>
      </View>
    </>
  );
}
