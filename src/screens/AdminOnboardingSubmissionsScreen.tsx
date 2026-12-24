import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Pressable,
  TextInput,
  ScrollView,
  Alert,
  Linking,
  Platform,
  Modal,
  ActivityIndicator,
  useWindowDimensions
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import {
  ChevronLeft, Search, UserPlus, UserCheck, UserX, FileText, FileCheck, Download, X, RefreshCw, Mail,
  Link2, FileSpreadsheet, Clock, Hourglass, Phone, Copy, CheckCircle2, Sparkles, Send
} from "lucide-react-native";
import * as Clipboard from 'expo-clipboard'; // <-- Added Expo Clipboard import
import ScreenContainer from "../components/ScreenContainer";
import { BASE_HOST } from "../constants/config";
import { withAuthToken } from "../services/apiAuth";
import { UserSession } from "../services/UserSession";
import { useResponsive } from "../hooks/useResponsive";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import BulkImportPanel from "../components/BulkImportPanel";
import OfferLetterPanel from "../components/OfferLetterPanel";
import DateField from "../components/DateField";

type SubmissionStatus = "SUBMITTED" | "WAITING" | "APPROVED" | "REJECTED";

interface SubmittedCandidate {
  id: string;
  fullName: string | null;
  designation: string | null;
  department: string | null;
  mobileNumber: string | null;
  emailAddress: string | null;
  submissionDate: string | null;
  status: SubmissionStatus;
  empId: string | null;
  offerSentAt?: string | null; // date of the latest offer letter that was sent
}

interface SubmissionDetail {
  data: Record<string, any>;
  files: string[];
  decidedBy: string | null;
  adminNote: string | null;
}

const API_BASE_URL = `${BASE_HOST}/api/admin`;
const SUBMISSIONS_URL = `${API_BASE_URL}/onboarding/submissions`;

const RED = "#E4453C";
const GREEN = "#059669";
const SKY = "#0369A1";

const STATUS_STYLES: Record<SubmissionStatus, { label: string; color: string }> = {
  SUBMITTED: { label: "PENDING REVIEW", color: "#B45309" },
  WAITING: { label: "WAITING", color: SKY },
  APPROVED: { label: "APPROVED", color: GREEN },
  REJECTED: { label: "REJECTED", color: RED },
};

const DOCUMENTS = [
  { key: "aadhaarFile", label: "Aadhaar Card Copy" },
  { key: "panFile", label: "PAN Card Copy" },
  { key: "photoFile", label: "Passport Size Photo" },
  { key: "sslcFile", label: "10th Marksheet" },
  { key: "hscFile", label: "12th Marksheet" },
  { key: "degreeFile", label: "Degree / Diploma Certificate" },
  { key: "passportFile", label: "Passport" },
  { key: "drivingLicenseFile", label: "Driving Licence" },
  { key: "bankPassbookFile", label: "Bank Passbook / Cancelled Cheque" },
  { key: "resumeFile", label: "Resume" },
  { key: "payslipFile", label: "Last Payslip / Salary Bank Statement" },
];
// fixed documents, then the extra course certificates the candidate attached (courseFile1, courseFile2 ...)
const documentsFor = (files: string[]) => [
  ...DOCUMENTS,
  ...files
    .filter((k) => /^courseFile\d+$/.test(k))
    .sort((a, b) => Number(a.slice(10)) - Number(b.slice(10)))
    .map((k) => ({ key: k, label: `Course Certificate ${k.slice(10)}` })),
];

const DETAIL_SECTIONS: { title: string; fields: [string, string][] }[] = [
  {
    title: "Personal Information",
    fields: [
      ["fathersName", "Father's Name"], ["dateOfBirth", "Date of Birth"], ["gender", "Gender"],
      ["maritalStatus", "Marital Status"], ["nationality", "Nationality"], ["bloodGroup", "Blood Group"],
      ["religion", "Religion"], ["identificationMark", "Identification Mark"], ["familyIncome", "Family Income"],
    ],
  },
  {
    title: "Contact & Identity",
    fields: [
      ["mobileNumber", "Mobile"], ["emailAddress", "Email"], ["aadhaarNumber", "Aadhaar"], ["panNumber", "PAN"],
      ["permanentAddress", "Permanent Address"], ["currentAddress", "Current Address"],
    ],
  },
  {
    title: "Employment",
    fields: [["employmentType", "Employment Type"], ["dateOfJoining", "Date of Joining"]],
  },
  {
    title: "Bank Details",
    fields: [
      ["bankName", "Bank"], ["accountHolderName", "Account Holder"], ["accountNumber", "Account Number"],
      ["ifscCode", "IFSC"], ["branch", "Branch"],
    ],
  },
  {
    title: "Emergency Contact",
    fields: [
      ["emergencyName", "Name"], ["emergencyRelationship", "Relationship"],
      ["emergencyPhone1", "Phone"], ["emergencyPhone2", "Alternate Phone"],
    ],
  },
  {
    title: "Reference",
    fields: [["referenceName", "Name"], ["referenceContact", "Contact"], ["referenceDepartment", "Department"]],
  },
];

const showMsg = (title: string, msg: string) => {
  Platform.OS === "web" ? window.alert(`${title}\n${msg}`) : Alert.alert(title, msg);
};

// Forms now send an address object; older submissions hold plain text
const fieldText = (value: any) =>
  value && typeof value === "object"
    ? [value.street, value.village, value.city, value.district, value.state, value.pincode].filter(Boolean).join(", ")
    : String(value ?? "").trim();

// Joins the filled parts of a table row from the form into one line
const joinFilled = (parts: unknown[]) =>
  parts.map((p) => String(p ?? "").trim()).filter(Boolean).join(" • ");

// The form's repeating tables (education, work experience, family), as "Title: line" rows
const listRows = (data: Record<string, any>): { title: string; lines: string[] }[] => {
  const education = Object.entries(data.education || {})
    .map(([level, e]: [string, any]) => {
      const line = joinFilled([e?.institution, e?.year, e?.percentage]);
      return line ? `${level.toUpperCase()}: ${line}` : "";
    })
    .filter(Boolean);
  const work = (Array.isArray(data.workExperience) ? data.workExperience : [])
    .map((w: any) => joinFilled([w?.company, w?.location, w?.role, w?.duration, w?.salary, w?.reason]))
    .filter(Boolean);
  const family = (Array.isArray(data.familyMembers) ? data.familyMembers : [])
    .map((f: any) => joinFilled([f?.name, f?.relationship, f?.occupation, f?.contact]))
    .filter(Boolean);
  return [
    { title: "Education", lines: education },
    { title: "Work Experience", lines: work },
    { title: "Family", lines: family },
  ];
};

export default function AdminOnboardingSubmissions({ navigation, route }: { navigation: any; route?: any }) {
  const { isWebDesktop } = useResponsive();
  const bt = useBrand();
  const fin = finish(bt);
  const tabSpace = useTabBarSpace();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 1024;

  // Tabs: "generate" or "completed"
  const [activeTab, setActiveTab] = useState<"generate" | "completed" | "bulk">("generate");
  const [searchQuery, setSearchQuery] = useState("");

  // Link Generator State
  const [onboardingMobile, setOnboardingMobile] = useState("");
  const [generatedOnboardingLink, setGeneratedOnboardingLink] = useState("");
  const [generatingLink, setGeneratingLink] = useState(false);

  // Completed Submissions State
  const [completedCandidates, setCompletedCandidates] = useState<SubmittedCandidate[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState("");

  const [selectedCandidate, setSelectedCandidate] = useState<SubmittedCandidate | null>(null);

  // Full form and document list of the open candidate
  const [detail, setDetail] = useState<SubmissionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const openRef = useRef<string | null>(null); // ignores a slow reply for a candidate who is no longer open

  // Admin decision on the open candidate
  const [empIdInput, setEmpIdInput] = useState("");
  const [dojInput, setDojInput] = useState("");
  const [salaryInput, setSalaryInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [deciding, setDeciding] = useState(false);

  // Offer letter panel (components/OfferLetterPanel) open inside the candidate popup
  const [offerOpen, setOfferOpen] = useState(false);

  // WhatsApp onboarding popup (new, separate from the link flow above)
  const [showWhatsappPopup, setShowWhatsappPopup] = useState(false);

  const loadSubmissions = useCallback(async () => {
    setListLoading(true);
    setListError("");
    try {
      const res = await fetch(SUBMISSIONS_URL, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const rows = await res.json();
      setCompletedCandidates(Array.isArray(rows) ? rows : []);
    } catch {
      setListError("Could not load submitted forms. Please check the connection and try again.");
    } finally {
      setListLoading(false);
    }
  }, []);

  // Reload whenever the admin comes back to this screen, so new submissions appear
  useFocusEffect(
    useCallback(() => {
      loadSubmissions();
    }, [loadSubmissions])
  );

  // Opened from a notification: { tab: "completed", ref } -> show the Completed User Forms tab and open that candidate
  const wantTab = route?.params?.tab;
  const wantRef = route?.params?.ref;
  useEffect(() => {
    if (wantTab === "completed" || wantRef) setActiveTab("completed");
  }, [wantTab, wantRef]);
  useEffect(() => {
    if (!wantRef || listLoading) return;
    const hit = completedCandidates.find((c) => c.id === wantRef);
    if (hit) openCandidate(hit);
    // handled once: clear the params so going back to the list later does not re-open it
    if (hit || completedCandidates.length > 0) navigation.setParams?.({ tab: undefined, ref: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantRef, completedCandidates, listLoading]);

  const closeCandidate = () => {
    openRef.current = null;
    setOfferOpen(false);
    setSelectedCandidate(null);
    setDetail(null);
    setDetailError("");
  };

  const openCandidate = async (candidate: SubmittedCandidate) => {
    openRef.current = candidate.id;
    setSelectedCandidate(candidate);
    setDetail(null);
    setDetailError("");
    setEmpIdInput("");
    setDojInput("");
    setSalaryInput("");
    setNoteInput("");
    setDetailLoading(true);
    try {
      const res = await fetch(`${SUBMISSIONS_URL}/${encodeURIComponent(candidate.id)}`, { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error);
      if (openRef.current !== candidate.id) return;
      setDetail({
        data: body.data || {},
        files: Array.isArray(body.files) ? body.files : [],
        decidedBy: body.decidedBy ?? null,
        adminNote: body.adminNote ?? null,
      });
      const joining = String(body.data?.dateOfJoining || "");
      if (/^\d{4}-\d{2}-\d{2}$/.test(joining)) setDojInput(joining);
    } catch (e: any) {
      if (openRef.current === candidate.id) setDetailError(e?.message || "Could not load this submission.");
    } finally {
      if (openRef.current === candidate.id) setDetailLoading(false);
    }

    // Suggest the next free Employee ID; the admin can still change it
    if (candidate.status !== "APPROVED") {
      try {
        const res = await fetch(`${API_BASE_URL}/onboarding/next-emp-id`, { cache: "no-store" });
        const body = await res.json();
        if (res.ok && body?.empId && openRef.current === candidate.id) {
          setEmpIdInput((current) => current || body.empId);
        }
      } catch {
        // the admin can type the ID by hand
      }
    }
  };

  const handleDecision = async (status: "APPROVED" | "WAITING" | "REJECTED") => {
    if (!selectedCandidate || deciding) return;
    if (status === "APPROVED" && (!empIdInput.trim() || !dojInput.trim() || !salaryInput.trim())) {
      showMsg("Details required", "Employee ID, date of joining and monthly salary are required to confirm.");
      return;
    }
    setDeciding(true);
    try {
      const body: Record<string, string> = {
        status,
        adminName: String(UserSession.empId || "Admin"),
        note: noteInput.trim(),
      };
      if (status === "APPROVED") {
        body.empId = empIdInput.trim();
        body.doj = dojInput.trim();
        body.salary = salaryInput.trim();
      }
      const res = await fetch(`${SUBMISSIONS_URL}/${encodeURIComponent(selectedCandidate.id)}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Could not save the decision.");
      showMsg(
        "Saved",
        status === "APPROVED"
          ? `Employee ${data.empId} was created with default work settings. In Edit User, complete the settings, set Config status to ACTIVE and enable login.`
          : `${selectedCandidate.fullName || "Candidate"} is now marked ${status}.`
      );
      closeCandidate();
      loadSubmissions();
    } catch (e: any) {
      showMsg("Could not save", e?.message || "Could not save the decision.");
    } finally {
      setDeciding(false);
    }
  };

  const handleGenerateOnboardingLink = async () => {
    if (!onboardingMobile || onboardingMobile.length < 10) {
      const msg = "Please enter a valid 10-digit mobile number.";
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Error", msg);
      return;
    }

    setGeneratingLink(true);
    try {
      const res = await fetch(`${API_BASE_URL}/generate-onboarding-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobileNumber: onboardingMobile.trim() }),
      });
      const data = await res.json();
      if (res.ok && data.onboardingUrl) {
        setGeneratedOnboardingLink(data.onboardingUrl);
      } else {
        const err = data.error || "Failed to generate link.";
        Platform.OS === "web" ? window.alert(err) : Alert.alert("Error", err);
      }
    } catch (e) {
      Alert.alert("Network Error", "Unable to connect to backend server.");
    } finally {
      setGeneratingLink(false);
    }
  };

  // Robust cross-platform copy handler
  const handleCopyLink = async () => {
    try {
      if (Platform.OS === "web") {
        await navigator.clipboard.writeText(generatedOnboardingLink);
        window.alert("Link copied to clipboard!");
      } else {
        await Clipboard.setStringAsync(generatedOnboardingLink);
        Alert.alert("Copied", "Onboarding link copied successfully!");
      }
    } catch (error) {
      Alert.alert("Error", "Failed to copy the link to clipboard.");
    }
  };

  // Opens a server download (document, Excel or ZIP): a new tab on the web, the browser on a phone.
  // The server reads the file from the local folder or S3, so this works in both storage modes.
  const openUrl = async (rawUrl: string, failMsg: string) => {
    const url = withAuthToken(rawUrl); // the browser cannot send the login header
    if (Platform.OS === "web") {
      window.open(url, "_blank");
      return;
    }
    try {
      await Linking.openURL(url);
    } catch {
      showMsg("Could not open", failMsg);
    }
  };

  const handleOpenDoc = (fileKey: string) => {
    if (!selectedCandidate) return;
    openUrl(`${SUBMISSIONS_URL}/${encodeURIComponent(selectedCandidate.id)}/file/${fileKey}`,
      "Unable to open this document on this device.");
  };

  // all candidates: the shared Excel statement
  const handleDownloadExcel = () =>
    openUrl(`${API_BASE_URL}/onboarding/statement`, "Unable to download the Excel on this device.");

  // one candidate: every document + a details Excel, as one ZIP
  const handleDownloadAll = () => {
    if (!selectedCandidate) return;
    openUrl(`${SUBMISSIONS_URL}/${encodeURIComponent(selectedCandidate.id)}/download`,
      "Unable to download the documents on this device.");
  };

  const query = searchQuery.trim().toLowerCase();
  const filteredCandidates = completedCandidates.filter(c =>
    (c.fullName || "").toLowerCase().includes(query) ||
    (c.mobileNumber || "").includes(query) ||
    (c.department || "").toLowerCase().includes(query)
  );


  // ----------------------------------------------------------------- theme
  const wide = isWebDesktop;
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const webOutline = Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null;
  const inputStyle = [{ height: 50, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas, paddingHorizontal: 14,
    fontSize: 14, color: bt.dark, fontFamily: fontFamilyFor(bt.font, "600"), fontWeight: "normal" as const }, webOutline];
  const goBack = () => (navigation.canGoBack?.() ? navigation.goBack() : navigation.navigate("Home"));
  const count = (s: SubmissionStatus) => completedCandidates.filter((c) => c.status === s).length;
  const initialsOf = (n?: string | null) => String(n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  const statusPill = (s: SubmissionStatus) => {
    const t = STATUS_STYLES[s] || STATUS_STYLES.SUBMITTED;
    return (
      <View style={{ height: 24, paddingHorizontal: 9, borderRadius: 8, justifyContent: "center", backgroundColor: alpha(t.color, 0.12) }}>
        <Text style={{ fontSize: 10.5, fontWeight: "900", color: t.color, letterSpacing: 0.4 }}>{t.label}</Text>
      </View>
    );
  };

  // ----------------------------------------------------------------- hero
  const backBtn = (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"
      style={(st: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass,
        st.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  );
  const TABS: [typeof activeTab, string, any][] = [
    ["generate", "Generate link", Link2],
    ["completed", wide ? `Submitted forms (${completedCandidates.length})` : `Forms (${completedCandidates.length})`, UserCheck],
    ["bulk", "Bulk import", FileSpreadsheet],
  ];
  const tabs = (
    <View accessibilityRole="tablist" style={[{ flexDirection: "row", padding: 4, borderRadius: 16, gap: 4 }, glass, wide ? null : { alignSelf: "stretch" }]}>
      {TABS.map(([key, lbl, Icon]) => {
        const on = activeTab === key;
        return (
          <Pressable key={key} onPress={() => setActiveTab(key)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={(st: any) => ({ flex: wide ? undefined : 1, height: 42, paddingHorizontal: wide ? 16 : 6, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
              backgroundColor: on ? "#FFFFFF" : st.hovered ? "rgba(255,255,255,0.12)" : "transparent" })}>
            {wide && <Icon size={15} color={on ? bt.primary : "#FFFFFF"} />}
            <Text style={{ fontSize: 13, fontWeight: "900", color: on ? bt.primary : "#FFFFFF" }} numberOfLines={1}>{lbl}</Text>
          </Pressable>
        );
      })}
    </View>
  );
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>Onboarding</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={2}>
        Link generation & completed candidate reviews
      </Text>
    </View>
  );
  const hero = (
    <LinearGradient colors={fin.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
      style={wide
        ? { borderRadius: 28, paddingTop: 26, paddingBottom: 92, paddingHorizontal: 26, overflow: "hidden" }
        : { paddingTop: 14, paddingBottom: 84, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }}>
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      {wide ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          {backBtn}
          {heroTitle}
          {tabs}
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", minHeight: 44 }}>{backBtn}</View>
          <View style={{ marginTop: 16 }}>{heroTitle}</View>
          <View style={{ marginTop: 16 }}>{tabs}</View>
        </>
      )}
    </LinearGradient>
  );

  // ----------------------------------------------------------------- summary
  const Stat = ({ icon: Icon, color, value, sub }: { icon: any; color: string; value: string; sub: string }) => (
    <View style={{ flexGrow: 1, flexBasis: wide ? 0 : "40%", minWidth: 0, flexDirection: "row", alignItems: "center", gap: 11 }}>
      <View style={{ width: wide ? 44 : 38, height: wide ? 44 : 38, borderRadius: 13, backgroundColor: alpha(color, 0.12), alignItems: "center", justifyContent: "center" }}>
        <Icon size={wide ? 19 : 17} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: wide ? 17 : 15, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{value}</Text>
        <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.muted }} numberOfLines={1}>{sub}</Text>
      </View>
    </View>
  );
  const summary = (
    <View style={[card, fin.float, { marginTop: wide ? -64 : -60, padding: wide ? 18 : 16, flexDirection: "row", flexWrap: "wrap", rowGap: 14, columnGap: wide ? 18 : 12 }]}>
      <Stat icon={Clock} color={STATUS_STYLES.SUBMITTED.color} value={`${count("SUBMITTED")}`} sub="Pending review" />
      <Stat icon={Hourglass} color={STATUS_STYLES.WAITING.color} value={`${count("WAITING")}`} sub="Waiting" />
      <Stat icon={UserCheck} color={STATUS_STYLES.APPROVED.color} value={`${count("APPROVED")}`} sub={wide ? "Approved & created" : "Approved"} />
      <Stat icon={UserX} color={STATUS_STYLES.REJECTED.color} value={`${count("REJECTED")}`} sub="Rejected" />
    </View>
  );

  // ----------------------------------------------------------------- generate link
  const sectionHead = (Icon: any, color: string, title: string, sub?: string) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 18 }}>
      <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: alpha(color, 0.12), alignItems: "center", justifyContent: "center" }}>
        <Icon size={20} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 17, fontWeight: "900", color: bt.dark }}>{title}</Text>
        {!!sub && <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 1 }}>{sub}</Text>}
      </View>
    </View>
  );
  const linkCard = (
    <View style={[card, { flex: wide ? 1 : undefined, minWidth: 0, padding: wide ? 24 : 18 }]}>
      {sectionHead(UserPlus, bt.primary, "Candidate onboarding link", "A secure link tied to the candidate's mobile number")}
      <Text style={{ fontSize: 12, fontWeight: "800", color: bt.muted, marginBottom: 6 }}>
        Candidate mobile number<Text style={{ fontSize: 12, fontWeight: "900", color: RED }}> *</Text>
      </Text>
      <View style={{ justifyContent: "center" }}>
        <TextInput
          value={onboardingMobile}
          onChangeText={setOnboardingMobile}
          placeholder="Enter 10-digit mobile number"
          placeholderTextColor={bt.low}
          keyboardType="phone-pad"
          maxLength={10}
          style={[inputStyle, { paddingLeft: 42, fontSize: 15, letterSpacing: 0.5 }]}
        />
        <View pointerEvents="none" style={{ position: "absolute", left: 14 }}><Phone size={17} color={bt.muted} /></View>
      </View>
      <Text style={{ fontSize: 11.5, fontWeight: "700", color: onboardingMobile.length === 10 ? GREEN : bt.low, marginTop: 6 }}>{onboardingMobile.length}/10 digits</Text>

      <Pressable onPress={handleGenerateOnboardingLink} disabled={generatingLink} accessibilityRole="button" accessibilityLabel="Generate secure onboarding link"
        style={(st: any) => [{ height: 52, borderRadius: 15, marginTop: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
          backgroundColor: st.hovered ? bt.primaryDark : bt.primary, opacity: generatingLink ? 0.7 : 1 }, fin.primaryGlow]}>
        {generatingLink ? <ActivityIndicator color="#FFFFFF" /> : (
          <>
            <Link2 size={17} color="#FFFFFF" />
            <Text style={{ fontSize: 14.5, fontWeight: "900", color: "#FFFFFF" }}>Generate secure link</Text>
          </>
        )}
      </Pressable>

      {generatedOnboardingLink ? (
        <View style={{ marginTop: 18, padding: 16, borderRadius: 18, backgroundColor: alpha(GREEN, 0.06), borderWidth: 1, borderColor: alpha(GREEN, 0.25), gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
            <CheckCircle2 size={16} color={GREEN} />
            <Text style={{ fontSize: 13, fontWeight: "900", color: GREEN }}>Link ready to share</Text>
          </View>
          <TextInput value={generatedOnboardingLink} editable={false}
            style={[inputStyle, { height: 46, fontSize: 12.5, backgroundColor: bt.card, color: bt.dark }]} />
          <Pressable onPress={handleCopyLink} accessibilityRole="button" accessibilityLabel="Copy link"
            style={(st: any) => ({ height: 46, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
              backgroundColor: st.hovered ? "#047857" : GREEN })}>
            <Copy size={15} color="#FFFFFF" />
            <Text style={{ fontSize: 13.5, fontWeight: "900", color: "#FFFFFF" }}>Copy link for WhatsApp / Email</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
  const howCard = (
    <View style={[card, { width: wide ? 360 : undefined, padding: wide ? 24 : 18 }]}>
      {sectionHead(Sparkles, bt.accent, "How it works")}
      {[
        ["Enter the candidate's mobile number", Phone],
        ["Share the link on WhatsApp or email", Send],
        ["The candidate fills the form and uploads documents", FileText],
        ["Review it under Submitted forms, then confirm", UserCheck],
      ].map(([t, Icon]: any, i, arr) => (
        <View key={i} style={{ flexDirection: "row", gap: 12 }}>
          <View style={{ alignItems: "center" }}>
            <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
              <Icon size={16} color={bt.primary} />
            </View>
            {i < arr.length - 1 && <View style={{ width: 2, flex: 1, minHeight: 14, backgroundColor: bt.line, marginVertical: 4 }} />}
          </View>
          <View style={{ flex: 1, paddingTop: 7, paddingBottom: i < arr.length - 1 ? 14 : 0 }}>
            <Text style={{ fontSize: 11, fontWeight: "900", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.6 }}>Step {i + 1}</Text>
            <Text style={{ fontSize: 13.5, fontWeight: "700", color: bt.dark, marginTop: 1 }}>{t}</Text>
          </View>
        </View>
      ))}
    </View>
  );
  const generateView = wide
    ? <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 18 }}>{linkCard}{howCard}</View>
    : <View style={{ gap: 16 }}>{linkCard}{howCard}</View>;

  // ----------------------------------------------------------------- submitted forms
  const toolbar = (
    <View style={[card, { padding: 12, flexDirection: "row", alignItems: "center", gap: 10 }]}>
      <View style={{ flex: 1, justifyContent: "center" }}>
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={wide ? "Search candidate by name, mobile or department..." : "Search name, mobile, department"}
          placeholderTextColor={bt.low}
          style={[inputStyle, { height: 46, paddingLeft: 40 }]}
        />
        <View pointerEvents="none" style={{ position: "absolute", left: 14 }}><Search size={16} color={bt.muted} /></View>
      </View>
      <Pressable onPress={loadSubmissions} disabled={listLoading} accessibilityRole="button" accessibilityLabel="Refresh submitted forms"
        style={(st: any) => ({ width: 46, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: bt.border,
          backgroundColor: st.hovered ? bt.canvas : bt.card })}>
        {listLoading ? <ActivityIndicator size="small" color={bt.primary} /> : <RefreshCw size={16} color={bt.primary} />}
      </Pressable>
      <Pressable onPress={handleDownloadExcel} accessibilityRole="button" accessibilityLabel="Download onboarding Excel (all candidates)"
        style={(st: any) => ({ height: 46, paddingHorizontal: 14, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 7,
          backgroundColor: st.hovered ? "#047857" : GREEN })}>
        <Download size={15} color="#FFFFFF" />
        <Text style={{ fontSize: 13, fontWeight: "900", color: "#FFFFFF" }}>Excel</Text>
      </Pressable>
    </View>
  );
  const candidateCard = (c: SubmittedCandidate) => {
    const role = joinFilled([c.designation, c.department]);
    const tone = (STATUS_STYLES[c.status] || STATUS_STYLES.SUBMITTED).color;
    return (
      <Pressable key={c.id} onPress={() => openCandidate(c)} accessibilityRole="button" accessibilityLabel={`Open ${c.fullName || "candidate"}`}
        style={(st: any) => [card, { flex: 1, minWidth: 0, padding: 18 }, st.hovered ? { borderColor: alpha(bt.primary, 0.3) } : null]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: alpha(tone, 0.12), alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 15, fontWeight: "900", color: tone }}>{initialsOf(c.fullName)}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 15.5, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{c.fullName || "Unnamed candidate"}</Text>
            {role ? <Text style={{ fontSize: 12.5, fontWeight: "700", color: bt.primary, marginTop: 1 }} numberOfLines={1}>{role}</Text> : null}
          </View>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
          {statusPill(c.status)}
          {c.empId ? (
            <View style={{ height: 24, paddingHorizontal: 9, borderRadius: 8, justifyContent: "center", backgroundColor: alpha(GREEN, 0.1) }}>
              <Text style={{ fontSize: 10.5, fontWeight: "900", color: GREEN }}>ID {c.empId}</Text>
            </View>
          ) : null}
          {c.offerSentAt ? (
            <View style={{ height: 24, paddingHorizontal: 9, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: alpha(SKY, 0.1) }}>
              <Mail size={11} color={SKY} />
              <Text style={{ fontSize: 10.5, fontWeight: "900", color: SKY }}>Offer sent · {c.offerSentAt}</Text>
            </View>
          ) : null}
        </View>
        <View style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: bt.line, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 }}>
            <Phone size={12} color={bt.muted} />
            <Text style={{ fontSize: 12, fontWeight: "700", color: bt.muted }} numberOfLines={1}>{c.mobileNumber}</Text>
          </View>
          <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.low }} numberOfLines={1}>{c.submissionDate}</Text>
        </View>
      </Pressable>
    );
  };
  const PER_ROW = wide ? 3 : 1;
  const completedView = (
    <View style={{ gap: 16 }}>
      {toolbar}
      {listError ? (
        <View style={{ padding: 14, borderRadius: 16, backgroundColor: alpha(RED, 0.07), borderWidth: 1, borderColor: alpha(RED, 0.25) }}>
          <Text style={{ fontSize: 13, fontWeight: "800", color: RED }}>{listError}</Text>
        </View>
      ) : null}
      {!listLoading && !listError && filteredCandidates.length === 0 ? (
        <View style={[card, { padding: 32, alignItems: "center" }]}>
          <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
            <UserCheck size={24} color={bt.primary} />
          </View>
          <Text style={{ fontSize: 15, fontWeight: "900", color: bt.dark, marginTop: 12 }}>{query ? "No matching candidates" : "No submitted forms yet"}</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 4, textAlign: "center" }}>
            {query ? "Try a different name, mobile number or department." : "Forms appear here after a candidate submits their link."}
          </Text>
        </View>
      ) : null}
      {Array.from({ length: Math.ceil(filteredCandidates.length / PER_ROW) }, (_, r) => {
        const row = filteredCandidates.slice(r * PER_ROW, r * PER_ROW + PER_ROW);
        return (
          <View key={r} style={{ flexDirection: "row", gap: 16 }}>
            {row.map(candidateCard)}
            {Array.from({ length: PER_ROW - row.length }, (_, k) => <View key={`sp${k}`} style={{ flex: 1, minWidth: 0, padding: 18, borderWidth: 1, borderColor: "transparent" }} />)}
          </View>
        );
      })}
    </View>
  );

  const content = (
    <View style={{ gap: 18, paddingBottom: 24 }}>
      {summary}
      {activeTab === "generate" && generateView}
      {activeTab === "completed" && completedView}
      {activeTab === "bulk" && <BulkImportPanel isDesktop={isDesktop} />}
    </View>
  );

  // ----------------------------------------------------------------- review pop-up
  const blockTitle = (t: string, right?: React.ReactNode) => (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
      <Text style={{ fontSize: 11.5, fontWeight: "900", color: bt.primary, textTransform: "uppercase", letterSpacing: 0.7 }}>{t}</Text>
      {right}
    </View>
  );
  const block = (children: React.ReactNode, key?: string) => (
    <View key={key} style={{ padding: 14, borderRadius: 16, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.line }}>{children}</View>
  );
  const kv = (label: string, value: string, key: string) => (
    <View key={key} style={{ width: wide ? "50%" : "100%", paddingVertical: 5, paddingRight: 10 }}>
      <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted }}>{label}</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.dark, marginTop: 1 }}>{value}</Text>
    </View>
  );
  const decisionBtn = (label: string, color: string, onPress: () => void, solid = false) => (
    <Pressable onPress={onPress} disabled={deciding} accessibilityRole="button"
      style={(st: any) => ({ flex: solid ? undefined : 1, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: solid ? 0 : 1,
        borderColor: alpha(color, 0.3), backgroundColor: solid ? (st.hovered ? alpha(color, 0.9) : color) : alpha(color, st.hovered ? 0.14 : 0.08), opacity: deciding ? 0.6 : 1 })}>
      {solid && deciding ? <ActivityIndicator color="#FFFFFF" /> : <Text style={{ fontSize: 13.5, fontWeight: "900", color: solid ? "#FFFFFF" : color }}>{label}</Text>}
    </Pressable>
  );

  const modal = (
    <Modal visible={!!selectedCandidate} transparent animationType="fade" onRequestClose={closeCandidate}>
      <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: alpha(bt.heroDeep, 0.5), justifyContent: "center", alignItems: "center", padding: 16 }}>
        {selectedCandidate && (
          <View style={[{ width: "100%", maxWidth: wide ? 680 : 520, maxHeight: "90%", backgroundColor: bt.card, borderRadius: 24, borderWidth: 1, borderColor: alpha(bt.hero, 0.08), padding: wide ? 24 : 18, gap: 14 }, fin.float]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
                <Text style={{ fontSize: 16, fontWeight: "900", color: bt.primary }}>{initialsOf(selectedCandidate.fullName)}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 18, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{selectedCandidate.fullName || "Unnamed candidate"}</Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 3, flexWrap: "wrap" }}>
                  {statusPill(selectedCandidate.status)}
                  <Text style={{ fontSize: 12.5, fontWeight: "700", color: bt.primary, flexShrink: 1 }} numberOfLines={1}>{joinFilled([selectedCandidate.designation, selectedCandidate.department])}</Text>
                </View>
              </View>
              <Pressable onPress={closeCandidate} accessibilityRole="button" accessibilityLabel="Close"
                style={(st: any) => ({ width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: st.hovered ? bt.border : bt.canvas })}>
                <X size={17} color={bt.muted} />
              </Pressable>
            </View>

            {offerOpen ? (
              <OfferLetterPanel
                candidate={selectedCandidate}
                salaryHint={salaryInput}
                joiningHint={dojInput || String(detail?.data?.dateOfJoining || "")}
                onBack={() => setOfferOpen(false)}
                onSent={loadSubmissions}
              />
            ) : (
            <>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
              {detailLoading ? <ActivityIndicator size="large" color={bt.primary} style={{ marginVertical: 20 }} /> : null}

              {detailError ? (
                <View style={{ padding: 14, borderRadius: 16, backgroundColor: alpha(RED, 0.07), borderWidth: 1, borderColor: alpha(RED, 0.25) }}>
                  <Text style={{ fontSize: 13, fontWeight: "800", color: RED }}>{detailError}</Text>
                </View>
              ) : null}

              {detail ? (
                <>
                  {DETAIL_SECTIONS.map((section) => {
                    const rows = section.fields.filter(([key]) => fieldText(detail.data[key]));
                    if (rows.length === 0) return null;
                    return block(
                      <>
                        {blockTitle(section.title)}
                        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                          {rows.map(([key, label]) => kv(label, fieldText(detail.data[key]), key))}
                        </View>
                      </>,
                      section.title,
                    );
                  })}

                  {listRows(detail.data).map((group) =>
                    group.lines.length === 0 ? null : block(
                      <>
                        {blockTitle(group.title)}
                        <View style={{ gap: 6 }}>
                          {group.lines.map((line, idx) => (
                            <Text key={idx} style={{ fontSize: 13, fontWeight: "700", color: bt.dark }}>{line}</Text>
                          ))}
                        </View>
                      </>,
                      group.title,
                    )
                  )}

                  {block(
                    <>
                      {blockTitle(`Uploaded documents (${detail.files.length})`,
                        <Pressable onPress={handleDownloadAll} disabled={detail.files.length === 0} accessibilityRole="button" accessibilityLabel="Download all documents and details as ZIP"
                          style={(st: any) => ({ height: 32, paddingHorizontal: 11, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 6,
                            backgroundColor: detail.files.length ? (st.hovered ? bt.primaryDark : bt.primary) : alpha(bt.muted, 0.3) })}>
                          <Download size={13} color="#FFFFFF" />
                          <Text style={{ fontSize: 12, fontWeight: "900", color: "#FFFFFF" }}>All (ZIP)</Text>
                        </Pressable>
                      )}
                      <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted, marginBottom: 8 }}>
                        ZIP = every document below + an Excel with this person's form details.
                      </Text>
                      <View style={{ gap: 6 }}>
                        {documentsFor(detail.files).map((doc) => {
                          const provided = detail.files.includes(doc.key);
                          return (
                            <View key={doc.key} style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 10, borderRadius: 12, backgroundColor: bt.card, borderWidth: 1, borderColor: bt.line }}>
                              <View style={{ width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: provided ? alpha(GREEN, 0.1) : alpha(bt.muted, 0.1) }}>
                                {provided ? <FileCheck size={15} color={GREEN} /> : <FileText size={15} color={bt.low} />}
                              </View>
                              <Text style={{ flex: 1, fontSize: 13, fontWeight: "800", color: provided ? bt.dark : bt.low }} numberOfLines={1}>{doc.label}</Text>
                              {provided ? (
                                <Pressable onPress={() => handleOpenDoc(doc.key)} accessibilityRole="button" accessibilityLabel={`View ${doc.label}`}
                                  style={(st: any) => ({ height: 30, paddingHorizontal: 10, borderRadius: 9, flexDirection: "row", alignItems: "center", gap: 5,
                                    borderWidth: 1, borderColor: alpha(bt.primary, 0.3), backgroundColor: st.hovered ? alpha(bt.primary, 0.08) : "transparent" })}>
                                  <Download size={12} color={bt.primary} />
                                  <Text style={{ fontSize: 11.5, fontWeight: "900", color: bt.primary }}>View</Text>
                                </Pressable>
                              ) : (
                                <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.low }}>Not provided</Text>
                              )}
                            </View>
                          );
                        })}
                      </View>
                    </>,
                    "docs",
                  )}

                  {detail.decidedBy || detail.adminNote ? block(
                    <>
                      {blockTitle("Last decision")}
                      {detail.decidedBy ? kv("By", detail.decidedBy, "by") : null}
                      {detail.adminNote ? kv("Note", detail.adminNote, "note") : null}
                    </>,
                    "last",
                  ) : null}

                  {selectedCandidate.status !== "APPROVED" ? block(
                    <>
                      {blockTitle("Review decision")}
                      <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted, marginBottom: 10 }}>Employee ID, date of joining and salary are needed only to confirm.</Text>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", marginHorizontal: -5 }}>
                        {[
                          { label: "Employee ID*", value: empIdInput, onChange: setEmpIdInput, placeholder: "F9102" },
                          { label: "Date of Joining*", value: dojInput, onChange: setDojInput, placeholder: "Select joining date", date: true },
                          { label: "Monthly Salary*", value: salaryInput, onChange: setSalaryInput, placeholder: "25000" },
                          { label: "Note (optional)", value: noteInput, onChange: setNoteInput, placeholder: "Reason or remarks" },
                        ].map((input) => {
                          const req = input.label.endsWith("*");
                          return (
                            <View key={input.label} style={{ width: wide ? "50%" : "100%", paddingHorizontal: 5, marginBottom: 10 }}>
                              <Text style={{ fontSize: 12, fontWeight: "800", color: bt.muted, marginBottom: 5 }}>
                                {req ? input.label.slice(0, -1) : input.label}{req ? <Text style={{ fontSize: 12, fontWeight: "900", color: RED }}> *</Text> : null}
                              </Text>
                              {input.date ? (
                                <DateField value={input.value} onChange={input.onChange} placeholder={input.placeholder} title="Date of Joining"
                                  boxClassName="" textClassName="text-sm font-semibold text-brand-dark"
                                  style={{ height: 46, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.card, paddingHorizontal: 14 }} />
                              ) : (
                                <TextInput value={input.value} onChangeText={input.onChange} placeholder={input.placeholder} placeholderTextColor={bt.low}
                                  style={[inputStyle, { height: 46, backgroundColor: bt.card }]} />
                              )}
                            </View>
                          );
                        })}
                      </View>
                    </>,
                    "decide",
                  ) : null}
                </>
              ) : null}
            </ScrollView>

            {detail && selectedCandidate.status !== "REJECTED" ? (
              <Pressable onPress={() => setOfferOpen(true)} disabled={deciding} accessibilityRole="button"
                style={(st: any) => ({ height: 46, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
                  borderWidth: 1, borderColor: alpha(bt.primary, 0.3), backgroundColor: st.hovered ? alpha(bt.primary, 0.1) : alpha(bt.primary, 0.05) })}>
                <Mail size={15} color={bt.primary} />
                <Text style={{ fontSize: 13.5, fontWeight: "900", color: bt.primary }}>
                  {selectedCandidate.offerSentAt ? `Offer letter (sent ${selectedCandidate.offerSentAt})` : "Send offer letter"}
                </Text>
              </Pressable>
            ) : null}

            {detail && selectedCandidate.status !== "APPROVED" ? (
              <View style={{ gap: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: bt.line }}>
                {decisionBtn("Confirm & create employee", GREEN, () => handleDecision("APPROVED"), true)}
                <View style={{ flexDirection: "row", gap: 8 }}>
                  {decisionBtn("Mark waiting", SKY, () => handleDecision("WAITING"))}
                  {decisionBtn("Reject", RED, () => handleDecision("REJECTED"))}
                </View>
              </View>
            ) : null}
            </>
            )}
          </View>
        )}
      </View>
    </Modal>
  );

  return (
    <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
      {wide ? (
        <ScreenContainer webMaxWidth={1100}>
          {hero}
          {content}
        </ScreenContainer>
      ) : (
        <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: bt.primaryDark }}>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ flexGrow: 1, backgroundColor: bt.canvas, paddingBottom: tabSpace.contentPadding }}>
            {hero}
            <View style={{ paddingHorizontal: 16 }}>{content}</View>
          </ScrollView>
        </SafeAreaView>
      )}
      {modal}
    </View>
  );
}
