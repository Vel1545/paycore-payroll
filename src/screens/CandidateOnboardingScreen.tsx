import React, { useState } from "react";
import {
  View,
  TextInput,
  Pressable,
  ScrollView,
  Alert,
  ActivityIndicator,
  Switch,
  Platform,
  TextInputProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import {
  User, FileText, Upload, Building2, MapPin, IdCard, Plus, Trash2, Check, ShieldCheck, Lock, Clock,
  CreditCard, Users, Briefcase, GraduationCap, Phone, CheckCircle2, UserPlus, Send
} from "lucide-react-native";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { BASE_HOST } from "../constants/config";
import DateField, { yearsAgo } from "../components/DateField";
import SelectField from "../components/SelectField";
import { INDIA_STATES, districtsOf, matchState } from "../constants/indiaLocations";
import { Text } from "../components/ui/AppText";
import { useResponsive } from "../hooks/useResponsive";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { nativeFilePart } from "../utils/uploadPart";

const EMPTY_ADDRESS = { street: "", village: "", city: "", state: "Tamil Nadu", district: "", pincode: "" };
type AddressKind = "permanentAddress" | "currentAddress";

// state before district: the district dropdown lists the chosen state's districts
const ADDRESS_FIELDS: { key: keyof typeof EMPTY_ADDRESS; label: string; placeholder: string }[] = [
  { key: "street", label: "Door No & Street*", placeholder: "31, SSP Nagar Mariyamman Kovil Street" },
  { key: "village", label: "Village", placeholder: "Muthampalayam" },
  { key: "city", label: "City*", placeholder: "Erode" },
  { key: "state", label: "State*", placeholder: "Select state" },
  { key: "district", label: "District*", placeholder: "Erode" },
  { key: "pincode", label: "Pincode*", placeholder: "638107" },
];

// Upload limits. The whole form goes in ONE request, and the web server in front of the app (nginx on the
// production server) refuses a request over 40 MB without a readable answer (the browser only says
// "Failed to fetch"). Keep MAX_TOTAL_MB under that limit; raise both together if the server is changed.
const MAX_FILE_MB = 10;
const MAX_TOTAL_MB = 36;
const MB = 1024 * 1024;
// Photos of documents are made smaller when picked: long side 1800 px is still clearly readable
const SHRINK_OVER_BYTES = 1.5 * MB;
const SHRINK_TO_PX = 1800;
const fmtMb = (bytes: number) => `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)} MB`;

/** Picked image -> smaller JPEG (also turns HEIC / WEBP phone photos into JPG, which the server accepts). Returns the original on any problem. */
async function shrinkImage(f: any): Promise<any> {
  const name: string = f.name || "photo";
  const type: string = String(f.mimeType || "").toLowerCase();
  const isImage = type.startsWith("image/") || /\.(jpe?g|png|heic|heif|webp)$/i.test(name);
  if (!isImage) return f;
  const plainJpgPng = /^image\/(jpeg|jpg|png)$/.test(type) || /\.(jpe?g|png)$/i.test(name);
  if (plainJpgPng && f.size && f.size <= SHRINK_OVER_BYTES) return f;
  try {
    const probe = await ImageManipulator.manipulate(f.uri).renderAsync();
    const long = Math.max(probe.width, probe.height);
    const img =
      long > SHRINK_TO_PX
        ? await ImageManipulator.manipulate(f.uri)
            .resize(probe.width >= probe.height ? { width: SHRINK_TO_PX } : { height: SHRINK_TO_PX })
            .renderAsync()
        : probe;
    const out = await img.saveAsync({ compress: 0.75, format: SaveFormat.JPEG });
    let size = 0;
    let blob: Blob | undefined;
    if (Platform.OS === "web") {
      blob = await (await fetch(out.uri)).blob();
      size = blob.size;
    } else {
      const info: any = await FileSystem.getInfoAsync(out.uri);
      size = info?.size || 0;
    }
    // keep the original when the "smaller" one is not smaller (and the original is already JPG / PNG)
    if (plainJpgPng && f.size && size && size >= f.size) return f;
    return { uri: out.uri, name: name.replace(/\.[^.]+$/, "") + ".jpg", mimeType: "image/jpeg", size, ...(blob ? { file: blob } : {}) };
  } catch {
    return f;
  }
}

/** Website only: the file's bytes in memory (exact size, readable at submit time). Throws when it cannot be read. */
async function keepInMemory(f: any): Promise<any> {
  if (Platform.OS !== "web") return f;
  const src: Blob = f.file ?? (await (await fetch(f.uri)).blob());
  const buf = await src.arrayBuffer();
  if (!buf.byteLength) throw new Error("empty");
  const blob = new Blob([buf], { type: f.mimeType || src.type || "application/octet-stream" });
  return { ...f, file: blob, size: buf.byteLength };
}

const DOC_NAMES: Record<string, string> = {
  aadhaarFile: "Aadhaar card", panFile: "PAN card", photoFile: "Passport size photo", sslcFile: "10th marksheet",
  hscFile: "12th marksheet", degreeFile: "Degree / diploma certificate", passportFile: "Passport", drivingLicenseFile: "Driving licence",
  bankPassbookFile: "Bank passbook / cheque", resumeFile: "Resume", payslipFile: "Last payslip / bank statement",
};

const GENDERS = ["Male", "Female"];
const MARITAL = ["Unmarried", "Married"];
const RELIGIONS = ["Hindu", "Muslim", "Christian", "Sikh", "Buddhist", "Jain", "Other"];
// keep only what the field allows: Aadhaar digits; PAN / IFSC capital letters and digits
const digitsOnly = (v: string) => v.replace(/\D/g, "");
const upperAlnum = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

const RED = "#E4453C";
const GREEN = "#059669";
const AMBER = "#D97706";

/** One document line: label (* when required, optional tag / note), the picked file name, Browse / Change and an optional Remove. */
function DocRow({ label, required, tag, note, file, busy, onPick, onRemove }: {
  label: string; required: boolean; tag?: string; note?: string; file: any; busy?: boolean; onPick: () => void; onRemove?: () => void;
}) {
  const bt = useBrand();
  const wide = useResponsive().isWebDesktop;
  const missing = required && !file;
  const tone = file ? GREEN : bt.primary;
  // one action button: icon + text, outlined (phones: the two buttons share a line under the label)
  const action = (Icon: any, text: string, onPress: () => void, a11y: string) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y}
      style={(st: any) => ({ height: 38, paddingHorizontal: 14, borderRadius: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
        borderWidth: 1, borderColor: alpha(tone, 0.35), backgroundColor: st.hovered ? alpha(tone, 0.1) : bt.card })}>
      <Icon size={14} color={tone} />
      <Text style={{ fontSize: 12.5, fontWeight: "900", color: tone }}>{text}</Text>
    </Pressable>
  );
  const removeBtn = onRemove ? (
    <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={`Remove ${label}`}
      style={(st: any) => ({ width: 38, height: 38, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: alpha(RED, st.hovered ? 0.14 : 0.08) })}>
      <Trash2 size={15} color={RED} />
    </Pressable>
  ) : null;
  const buttons = busy ? (
    <View style={{ height: 38, paddingHorizontal: 14, borderRadius: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: alpha(bt.primary, 0.08) }}>
      <ActivityIndicator size="small" color={bt.primary} />
      <Text style={{ fontSize: 12.5, fontWeight: "800", color: bt.primary }}>Preparing...</Text>
    </View>
  ) : (
    <>
      {action(Upload, file ? "Change" : "Browse", onPick, file ? `Change ${label}` : `Browse ${label}`)}
    </>
  );
  return (
    <View style={{ padding: 12, borderRadius: 16, borderWidth: 1, gap: 12,
      borderColor: file ? alpha(GREEN, 0.35) : missing ? alpha(bt.primary, 0.3) : bt.border,
      backgroundColor: file ? alpha(GREEN, 0.05) : bt.canvas }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: file ? alpha(GREEN, 0.12) : alpha(bt.primary, 0.1) }}>
          {file ? <Check size={18} color={GREEN} /> : <FileText size={17} color={bt.primary} />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
            <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.dark }}>
              {label}
              {required ? <Text style={{ fontSize: 13.5, fontWeight: "900", color: RED }}> *</Text> : <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.low }}> (Optional)</Text>}
            </Text>
            {tag ? (
              <View style={{ height: 20, paddingHorizontal: 7, borderRadius: 6, justifyContent: "center", backgroundColor: alpha(AMBER, 0.12) }}>
                <Text style={{ fontSize: 10, fontWeight: "900", color: "#B45309" }}>{tag}</Text>
              </View>
            ) : null}
          </View>
          {file ? (
            <Text style={{ fontSize: 11.5, fontWeight: "700", color: GREEN, marginTop: 2 }} numberOfLines={1}>{file.name}{file.size ? ` · ${fmtMb(file.size)}` : ""}</Text>
          ) : note ? (
            <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted, marginTop: 2 }}>{note}</Text>
          ) : null}
        </View>
        {removeBtn}
        {buttons}
      </View>
    </View>
  );
}


const webOutline = Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null;

/** Themed text box (defined outside the screen so typing never re-mounts it). */
function Input(p: TextInputProps & { soft?: boolean }) {
  const bt = useBrand();
  const base = { minHeight: 48, minWidth: 0, width: "100%" as const, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas, paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 14, color: bt.dark, fontFamily: fontFamilyFor(bt.font, "600"), fontWeight: "normal" as const };
  return (
    <TextInput placeholderTextColor={bt.low} {...p}
      style={[base, p.soft ? { backgroundColor: bt.card } : null, p.editable === false ? { color: bt.muted, backgroundColor: alpha(bt.muted, 0.1) } : null, webOutline, p.style]} />
  );
}

function Field({ label, children, style }: { label: string; children: React.ReactNode; style?: any }) {
  const bt = useBrand();
  const wide = useResponsive().isWebDesktop;
  const req = label.endsWith("*");
  return (
    <View style={[{ flex: wide ? 1 : undefined, minWidth: 0 }, style]}>
      <Text style={{ fontSize: 12, fontWeight: "800", color: bt.muted, marginBottom: 6 }}>
        {req ? label.slice(0, -1) : label}{req ? <Text style={{ fontSize: 12, fontWeight: "900", color: RED }}> *</Text> : null}
      </Text>
      {children}
    </View>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  const wide = useResponsive().isWebDesktop;
  return <View style={{ flexDirection: wide ? "row" : "column", gap: wide ? 16 : 16 }}>{children}</View>;
}

/** Empty half of a two-column row (keeps a single field at half width on the website). */
function Spacer() {
  const wide = useResponsive().isWebDesktop;
  return wide ? <View style={{ flex: 1, minWidth: 0 }} /> : null;
}

/** A titled group inside a section: small heading + hairline, fields below on the same left edge as the rest of the form. */
function Group({ title, onRemove, children }: { title: string; onRemove?: () => void; children: React.ReactNode }) {
  const bt = useBrand();
  return (
    <View style={{ gap: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 30 }}>
        <Text style={{ fontSize: 11.5, fontWeight: "900", color: bt.primary, textTransform: "uppercase", letterSpacing: 0.7 }}>{title}</Text>
        <View style={{ flex: 1, height: 1, backgroundColor: bt.line }} />
        {onRemove ? (
          <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={`Remove ${title}`}
            style={(st: any) => ({ height: 30, paddingHorizontal: 10, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: alpha(RED, st.hovered ? 0.14 : 0.08) })}>
            <Trash2 size={13} color={RED} />
            <Text style={{ fontSize: 11.5, fontWeight: "900", color: RED }}>Remove</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

type SectionInfo = { id: string; title: string; icon: any; optional?: boolean; done?: boolean };
function SectionCard({ n, s, right, children }: { n: number; s: SectionInfo; right?: React.ReactNode; children?: React.ReactNode }) {
  const bt = useBrand();
  const fin = finish(bt);
  const wide = useResponsive().isWebDesktop;
  return (
    <View nativeID={`onb-${s.id}`} style={[{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card, { padding: wide ? 24 : 18 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, ...(children ? { paddingBottom: 16, marginBottom: 20, borderBottomWidth: 1, borderBottomColor: bt.line } : null) }}>
        <View style={{ width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: s.done ? alpha(GREEN, 0.12) : alpha(bt.primary, 0.1) }}>
          {s.done ? <Check size={19} color={GREEN} /> : <s.icon size={18} color={bt.primary} />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 11, fontWeight: "900", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.7 }}>
            Step {n}{s.optional ? " · Optional" : ""}
          </Text>
          <Text style={{ fontSize: 16.5, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{s.title}</Text>
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

export default function CandidateOnboardingScreen({ route }: any) {
  const wide = useResponsive().isWebDesktop;
  const bt = useBrand();
  const fin = finish(bt);

  const token = route?.params?.token || "sample-token-123";
  const mobile = route?.params?.mobile || "";

  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  
  // 1. General & Personal Information
  const [formData, setFormData] = useState({
    fullName: "",
    fathersName: "",
    designation: "",
    department: "",
    dateOfJoining: "",
    employmentType: "FULL-TIME",
    dateOfBirth: "",
    gender: "",
    maritalStatus: "",
    nationality: "Indian",
    bloodGroup: "",
    religion: "",
    identificationMark: "",
    familyIncome: "",
    aadhaarNumber: "",
    panNumber: "",
    mobileNumber: mobile,
    emailAddress: "",
    permanentAddress: { ...EMPTY_ADDRESS },
    currentAddress: { ...EMPTY_ADDRESS },
    // Bank Details
    bankName: "",
    accountHolderName: "",
    accountNumber: "",
    ifscCode: "",
    branch: "",
    // Emergency Contact
    emergencyName: "",
    emergencyRelationship: "",
    emergencyPhone1: "",
    emergencyPhone2: "",
    // Reference Details
    referenceName: "",
    referenceContact: "",
    referenceDepartment: "",
  });

  // Conditional Toggle for Work Experience
  const [hasExperience, setHasExperience] = useState(false);
  const [workExperience, setWorkExperience] = useState([
    { company: "", location: "", duration: "", role: "", salary: "", reason: "" }
  ]);

  // Education Rows
  const [education, setEducation] = useState({
    sslc: { institution: "", year: "", percentage: "" },
    hsc: { institution: "", year: "", percentage: "" },
    ug: { institution: "", year: "", percentage: "" },
    pg: { institution: "", year: "", percentage: "" },
  });

  // Family Information Table Rows
  const [familyMembers, setFamilyMembers] = useState([
    { name: "", relationship: "", occupation: "", contact: "" }
  ]);

  // Document Attachments (the keys are the field names the server expects)
  const [files, setFiles] = useState<Record<string, any>>({
    aadhaarFile: null,
    panFile: null,
    photoFile: null,
    sslcFile: null,
    hscFile: null,
    degreeFile: null,
    passportFile: null,
    drivingLicenseFile: null,
    bankPassbookFile: null,
    resumeFile: null,
    payslipFile: null,   // last payslip / salary bank statement (required for an experienced candidate)
  });
  // Extra course certificates: one slot to start, "Add another" once the last slot has a file (sent as courseFile1, courseFile2 ...)
  const MAX_COURSE_FILES = 5;
  const [courseFiles, setCourseFiles] = useState<any[]>([null]);
  const [isDegreeHolder, setIsDegreeHolder] = useState(false);
  const [isSalesPerson, setIsSalesPerson] = useState(false);

  // Declaration Checkbox
  const [declarationAccepted, setDeclarationAccepted] = useState(false);
  // "Current address same as permanent": the current address is a copy that follows every permanent change
  const [sameAddress, setSameAddress] = useState(false);
  const toggleSameAddress = () => {
    const on = !sameAddress;
    setSameAddress(on);
    setFormData((d) => ({ ...d, currentAddress: on ? { ...d.permanentAddress } : { ...EMPTY_ADDRESS } }));
  };

  const handleInputChange = (field: string, value: string) => {
    setFormData({ ...formData, [field]: value });
  };

  const handleAddressChange = (kind: AddressKind, field: keyof typeof EMPTY_ADDRESS, value: string) => {
    const next = { ...formData[kind], [field]: value };
    // a new state: clear a district that does not belong to it
    if (field === "state") {
      const list = districtsOf(value);
      if (list.length && !list.some((d) => d.toLowerCase() === next.district.trim().toLowerCase())) next.district = "";
    }
    setFormData({ ...formData, [kind]: next, ...(sameAddress && kind === "permanentAddress" ? { currentAddress: { ...next } } : {}) });
  };

  const showMsg = (title: string, msg: string) => {
    Platform.OS === "web" ? window.alert(`${title}\n${msg}`) : Alert.alert(title, msg);
  };

  // Pick a real file (PDF / JPG / PNG, up to 10 MB; photo: JPG / PNG only). Returns null when cancelled or invalid.
  const pickFile = async (imageOnly = false, onChosen?: () => void) => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: imageOnly ? ["image/jpeg", "image/png"] : ["image/*", "application/pdf"],
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.length) return null;
      onChosen?.();
      let f = await shrinkImage(result.assets[0]);
      try {
        f = await keepInMemory(f);
      } catch {
        showMsg("Could not read the file", "This file could not be opened. Please pick it again, or choose another copy.");
        return null;
      }
      if (f.size && f.size > MAX_FILE_MB * MB) {
        showMsg("File too large", `Each file must be ${MAX_FILE_MB} MB or smaller. This one is ${fmtMb(f.size)}. Please scan it at a lower quality or save it as a smaller PDF.`);
        return null;
      }
      if (imageOnly && /\.pdf$/i.test(f.name || "")) {
        showMsg("Photo required", "Please choose a JPG or PNG photo.");
        return null;
      }
      return f;
    } catch {
      showMsg("File Error", "Unable to select the document.");
      return null;
    }
  };

  // rows whose photo / file is still being prepared (shrunk, read into memory): Submit waits for them
  const [busyKeys, setBusyKeys] = useState<string[]>([]);
  // busy only from the moment a file / photo was chosen (a cancelled dialog never marks the row)
  const withBusy = async (key: string, work: (mark: () => void) => Promise<void>) => {
    const mark = () => setBusyKeys((b) => (b.includes(key) ? b : [...b, key]));
    try {
      await work(mark);
    } finally {
      setBusyKeys((b) => b.filter((k) => k !== key));
    }
  };

  const handleFileUpload = (fileKey: string) =>
    withBusy(fileKey, async (mark) => {
      const f = await pickFile(fileKey === "photoFile", mark);
      if (f) setFiles((prev) => ({ ...prev, [fileKey]: f }));
    });

  const handleCourseFile = (index: number) =>
    withBusy(`course${index}`, async (mark) => {
      const f = await pickFile(false, mark);
      if (f) setCourseFiles((prev) => prev.map((x, i) => (i === index ? f : x)));
    });

  const removeCourseSlot = (index: number) => {
    setCourseFiles((prev) => {
      const next = prev.filter((_, i) => i !== index);
      return next.length ? next : [null];
    });
  };

  const attachedBytes =
    Object.values(files).reduce((sum: number, x: any) => sum + (x?.size || 0), 0) +
    courseFiles.reduce((sum: number, x: any) => sum + (x?.size || 0), 0);
  const overTotal = attachedBytes > MAX_TOTAL_MB * MB;

  // Degree / diploma certificate is required when ticked, or when a UG / PG institution is entered.
  const degreeRequired = isDegreeHolder || !!education.ug.institution.trim() || !!education.pg.institution.trim();
  // Driving licence is required for sales staff (ticked, or "sales" in the department / designation).
  const licenceRequired = isSalesPerson || /sales/i.test(`${formData.department} ${formData.designation}`);

  const addFamilyRow = () => {
    setFamilyMembers([...familyMembers, { name: "", relationship: "", occupation: "", contact: "" }]);
  };

  const handleSubmitForm = async () => {
    if (loading) return;
    if (busyKeys.length) {
      showMsg("Please wait", "A photo or file is still being prepared. Submit again in a moment.");
      return;
    }
    if (!declarationAccepted) {
      showMsg("Declaration Required", "Please review your details and check the declaration box before submitting.");
      return;
    }

    // required fields (the server checks them again)
    const required: [string, string][] = [
      ["fullName", "Full name"], ["fathersName", "Father's name"], ["emailAddress", "Email address"],
      ["bankName", "Bank name"], ["accountHolderName", "Account holder name"], ["accountNumber", "Account number"],
      ["ifscCode", "IFSC code"], ["branch", "Branch name"],
      ["emergencyName", "Emergency contact name"], ["emergencyRelationship", "Emergency contact relationship"],
      ["emergencyPhone1", "Emergency phone"],
    ];
    for (const [k, label] of required) {
      if (!String((formData as any)[k] || "").trim()) {
        showMsg("Missing detail", `${label} is required.`);
        return;
      }
    }
    const addressChecks: [AddressKind, string][] = [["permanentAddress", "Permanent address"], ["currentAddress", "Current address"]];
    for (const [kind, title] of addressChecks) {
      const a = formData[kind];
      if (!a.street.trim() || !a.city.trim() || !a.state.trim() || !a.district.trim()) {
        showMsg("Missing detail", `${title}: door no & street, city, state and district are required.`);
        return;
      }
      if (!/^\d{6}$/.test(a.pincode.trim())) {
        showMsg("Check pincode", `${title}: pincode must be 6 digits.`);
        return;
      }
    }
    if (!/^\d{12}$/.test(formData.aadhaarNumber.trim())) {
      showMsg("Check Aadhaar", "Aadhaar number must be 12 digits.");
      return;
    }
    if (!/^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/.test(formData.panNumber.trim())) {
      showMsg("Check PAN", "PAN number is not valid (example: ABCDE1234F).");
      return;
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(formData.ifscCode.trim())) {
      showMsg("Check IFSC", "IFSC code is not valid: 11 characters, e.g. HDFC0001234 (5th character is zero).");
      return;
    }
    const neededDocs: [string, string][] = [
      ["aadhaarFile", "Aadhaar card copy"],
      ["panFile", "PAN card copy"],
      ["photoFile", "Passport size photo"],
      ["sslcFile", "10th marksheet"],
      ["bankPassbookFile", "Bank passbook / cancelled cheque"],
      ["resumeFile", "Resume"],
    ];
    if (degreeRequired) neededDocs.push(["degreeFile", "Degree / diploma certificate"]);
    if (licenceRequired) neededDocs.push(["drivingLicenseFile", "Driving licence (required for sales)"]);
    if (hasExperience) neededDocs.push(["payslipFile", "Last payslip / salary bank statement"]);
    const missingDocs = neededDocs.filter(([k]) => !files[k]).map(([, label]) => label);
    if (missingDocs.length) {
      showMsg("Documents required", `Please attach: ${missingDocs.join(", ")}.`);
      return;
    }

    if (overTotal) {
      showMsg(
        "Files too large",
        `All files together are ${fmtMb(attachedBytes)}; the limit is ${MAX_TOTAL_MB} MB. Please replace the biggest files with smaller scans (a PDF of 1-2 MB per document is enough).`
      );
      return;
    }

    setLoading(true);
    try {
      const payload = {
        ...formData,
        hasExperience,
        workExperience: hasExperience ? workExperience : [],
        familyMembers,
        education,
        isDegreeHolder: degreeRequired,
        isSalesPerson: licenceRequired,
        declarationAccepted: true,
      };

      const form = new FormData();
      form.append("token", String(token));
      form.append("mobile", String(mobile));
      form.append("payload", JSON.stringify(payload));
      // fixed documents by their own key, extra course certificates as courseFile1, courseFile2 ...
      const attachments: [string, any][] = Object.keys(files).map((k) => [k, files[k]]);
      courseFiles.filter(Boolean).forEach((f, i) => attachments.push([`courseFile${i + 1}`, f]));
      for (const [key, f] of attachments) {
        if (!f) continue;
        if (Platform.OS === "web") {
          let blob: Blob;
          try {
            blob = (f as any).file ?? (await (await fetch(f.uri)).blob());
          } catch {
            throw new Error(`The attached file for "${DOC_NAMES[key] || key.replace(/^courseFile(\d+)$/, "Course certificate $1")}" can no longer be read. Please attach it again, then submit.`);
          }
          form.append(key, blob, f.name || `${key}.pdf`);
        } else {
          form.append(key, nativeFilePart(f.uri, f.name || `${key}.pdf`, f.mimeType));
        }
      }

      // no Content-Type header: the browser / app adds the multipart boundary itself
      const res = await fetch(`${BASE_HOST}/api/onboarding/submit-form`, { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Could not submit the form. Please try again.");
      setSubmitted(true);
    } catch (error: any) {
      const msg = String(error?.message || "");
      const noAnswer = /failed to fetch|network request failed|load failed|networkerror|network error/i.test(msg);
      showMsg(
        "Could not submit",
        noAnswer
          ? `The form did not reach the server. Please check your internet connection and try again. If it still fails, attach smaller files (now ${fmtMb(attachedBytes)}; all files together must be under ${MAX_TOTAL_MB} MB).`
          : msg || "Failed to submit form. Please check your connection and try again."
      );
    } finally {
      setLoading(false);
    }
  };


  // ----------------------------------------------------------------- theme
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const switchProps = {
    trackColor: { true: bt.primary, false: alpha(bt.muted, 0.35) },
    thumbColor: "#FFFFFF",
    ...(Platform.OS === "web" ? { activeThumbColor: "#FFFFFF" } : {}),
  } as any;

  const pickerBox = { minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas, paddingHorizontal: 14, paddingVertical: 12 };

  // ----------------------------------------------------------------- completion (only for the progress view, the submit checks stay as they were)
  const filled = (k: string) => !!String((formData as any)[k] || "").trim();
  const addrOk = (a: typeof EMPTY_ADDRESS) => !!(a.street.trim() && a.city.trim() && a.state.trim() && a.district.trim() && /^\d{6}$/.test(a.pincode.trim()));
  const neededDocKeys = ["aadhaarFile", "panFile", "photoFile", "sslcFile", "bankPassbookFile", "resumeFile",
    ...(degreeRequired ? ["degreeFile"] : []), ...(licenceRequired ? ["drivingLicenseFile"] : []), ...(hasExperience ? ["payslipFile"] : [])];
  const docsDone = neededDocKeys.filter((k) => files[k]).length;
  const SECTIONS: SectionInfo[] = [
    { id: "employee", title: "Employee details", icon: User, done: filled("fullName") && filled("fathersName") },
    { id: "personal", title: "Personal information", icon: IdCard, done: /^\d{12}$/.test(formData.aadhaarNumber.trim()) && /^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/.test(formData.panNumber.trim()) },
    { id: "contact", title: "Contact details", icon: MapPin, done: filled("emailAddress") && addrOk(formData.permanentAddress) && addrOk(formData.currentAddress) },
    { id: "family", title: "Family information", icon: Users, optional: true },
    { id: "emergency", title: "Emergency contact", icon: Phone, done: filled("emergencyName") && filled("emergencyRelationship") && filled("emergencyPhone1") },
    { id: "bank", title: "Bank details", icon: CreditCard, done: ["bankName", "accountHolderName", "accountNumber", "ifscCode", "branch"].every(filled) },
    { id: "work", title: "Work & experience", icon: Briefcase, optional: true },
    { id: "education", title: "Education", icon: GraduationCap, optional: true },
    { id: "documents", title: "Documents", icon: Upload, done: docsDone === neededDocKeys.length },
    { id: "reference", title: "Reference", icon: UserPlus, optional: true },
    { id: "declaration", title: "Declaration", icon: ShieldCheck, done: declarationAccepted },
  ];
  const requiredSections = SECTIONS.filter((s) => !s.optional);
  const doneCount = requiredSections.filter((s) => s.done).length;
  const pct = Math.round((doneCount / requiredSections.length) * 100);
  const jump = (id: string) => {
    if (Platform.OS !== "web") return;
    (globalThis as any).document?.getElementById(`onb-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const addBtn = (label: string, onPress: () => void, disabled = false) => (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button"
      style={(st: any) => ({ height: 44, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
        borderWidth: 1, borderStyle: "dashed", borderColor: disabled ? bt.border : alpha(bt.primary, 0.4),
        backgroundColor: disabled ? bt.canvas : st.hovered ? alpha(bt.primary, 0.08) : alpha(bt.primary, 0.04) })}>
      {!disabled && <Plus size={15} color={bt.primary} />}
      <Text style={{ fontSize: 13, fontWeight: "900", color: disabled ? bt.low : bt.primary }}>{label}</Text>
    </Pressable>
  );
  const toggleRow = (label: string, value: boolean, onChange: (v: boolean) => void, disabled = false, sub?: string) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.dark }}>{label}</Text>
        {!!sub && <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted, marginTop: 1 }}>{sub}</Text>}
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} {...switchProps} />
    </View>
  );
  // ----------------------------------------------------------------- submitted
  if (submitted) {
    return (
      <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <View style={[card, fin.float, { width: "100%", maxWidth: 440, padding: 32, alignItems: "center" }]}>
          <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: alpha(GREEN, 0.12), alignItems: "center", justifyContent: "center" }}>
            <CheckCircle2 size={40} color={GREEN} />
          </View>
          <Text style={{ fontSize: 21, fontWeight: "900", color: bt.dark, marginTop: 16, textAlign: "center" }}>Details submitted</Text>
          <Text style={{ fontSize: 13.5, fontWeight: "600", color: bt.muted, marginTop: 8, textAlign: "center", lineHeight: 20 }}>
            Thank you. HR will verify your details and documents. You can close this page now.
          </Text>
        </View>
      </View>
    );
  }

  // ----------------------------------------------------------------- hero
  const progressBox = (
    <View style={[{ borderRadius: 18, padding: 16 }, glass]}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" }}>
        <Text style={{ fontSize: 12, fontWeight: "800", color: "rgba(255,255,255,0.75)", textTransform: "uppercase", letterSpacing: 0.7 }}>Your progress</Text>
        <Text style={{ fontSize: 13, fontWeight: "900", color: "#FFFFFF" }}>{doneCount} of {requiredSections.length} required</Text>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.18)", marginTop: 10, overflow: "hidden" }}>
        <View style={{ width: `${pct}%`, height: "100%", borderRadius: 4, backgroundColor: "#34D399" }} />
      </View>
      <Text style={{ fontSize: 12, fontWeight: "700", color: "rgba(255,255,255,0.75)", marginTop: 8 }}>
        Documents: {docsDone} of {neededDocKeys.length} required attached
      </Text>
    </View>
  );
  const brandBlock = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
      <View style={[{ width: 54, height: 54, borderRadius: 17, alignItems: "center", justifyContent: "center" }, glass]}>
        <Building2 size={26} color="#FFFFFF" />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: wide ? 24 : 22, fontWeight: "800", letterSpacing: -0.4, color: "#FFFFFF" }} numberOfLines={1}>Femi 9</Text>
        <Text style={{ fontSize: 11.5, fontWeight: "800", color: "rgba(255,255,255,0.75)", textTransform: "uppercase", letterSpacing: 1 }}>Employee Onboarding Portal</Text>
      </View>
    </View>
  );
  const heroIntro = (
    <>
      <Text style={{ fontSize: wide ? 30 : 24, lineHeight: wide ? 36 : 30, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF", marginTop: wide ? 26 : 20 }}>
        Welcome aboard!
      </Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.8)", marginTop: 6, lineHeight: 20 }}>
        Fill in your details and attach your documents. HR will verify them before your first day. Fields marked * are required.
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
        {[[Clock, "About 15 minutes"], [Lock, "Sent securely to HR"]].map(([Icon, t]: any) => (
          <View key={t} style={[{ height: 30, paddingHorizontal: 10, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 6 }, glass]}>
            <Icon size={13} color="#FFFFFF" />
            <Text style={{ fontSize: 12, fontWeight: "800", color: "#FFFFFF" }}>{t}</Text>
          </View>
        ))}
      </View>
    </>
  );
  const heroFill = (
    <>
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      <View pointerEvents="none" style={{ position: "absolute", top: -24, right: -24, width: 120, height: 120, borderRadius: 34, borderWidth: 2, borderColor: "rgba(255,255,255,0.12)", transform: [{ rotate: "18deg" }] }} />
    </>
  );
  const stepNav = (
    <View style={{ marginTop: 18, gap: 2 }}>
      {SECTIONS.map((s, i) => (
        <Pressable key={s.id} onPress={() => jump(s.id)} accessibilityRole="link"
          style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7, paddingHorizontal: 8, borderRadius: 11,
            backgroundColor: st.hovered ? "rgba(255,255,255,0.10)" : "transparent" })}>
          <View style={{ width: 26, height: 26, borderRadius: 9, alignItems: "center", justifyContent: "center",
            backgroundColor: s.done ? "#34D399" : "rgba(255,255,255,0.14)" }}>
            {s.done ? <Check size={14} color="#064E3B" /> : <Text style={{ fontSize: 11.5, fontWeight: "900", color: "#FFFFFF" }}>{i + 1}</Text>}
          </View>
          <Text style={{ flex: 1, fontSize: 13, fontWeight: "700", color: "#FFFFFF" }} numberOfLines={1}>{s.title}</Text>
          {s.optional && <Text style={{ fontSize: 11, fontWeight: "700", color: "rgba(255,255,255,0.55)" }}>Optional</Text>}
        </Pressable>
      ))}
    </View>
  );

  // ----------------------------------------------------------------- sections
  const sections = (
    <View style={{ gap: 16 }}>
      {/* 1. EMPLOYEE DETAILS */}
      <SectionCard n={1} s={SECTIONS[0]}>
        <View style={{ gap: 16 }}>
          <Field label="Full Name (As per ID)*">
            <Input placeholder="Enter full name" value={formData.fullName} onChangeText={(val) => handleInputChange("fullName", val)} />
          </Field>
          <Field label="Father's Name*">
            <Input placeholder="Enter father's name" value={formData.fathersName} onChangeText={(val) => handleInputChange("fathersName", val)} />
          </Field>
          <Row>
            <Field label="Designation">
              <Input placeholder="e.g. Software Engineer" value={formData.designation} onChangeText={(val) => handleInputChange("designation", val)} />
            </Field>
            <Field label="Department">
              <Input placeholder="e.g. IT / Operations" value={formData.department} onChangeText={(val) => handleInputChange("department", val)} />
            </Field>
          </Row>
        </View>
      </SectionCard>

      {/* 2. PERSONAL INFORMATION */}
      <SectionCard n={2} s={SECTIONS[1]}>
        <View style={{ gap: 16 }}>
          <Row>
            <Field label="Date of Birth">
              <DateField
                value={formData.dateOfBirth}
                onChange={(val) => handleInputChange("dateOfBirth", val)}
                placeholder="Select date of birth"
                title="Date of Birth"
                maximumDate={new Date()}
                minimumDate={new Date(1950, 0, 1)}
                openAt={yearsAgo(25)}
                boxClassName=""
                style={pickerBox}
                textClassName="text-sm font-semibold text-brand-dark"
              />
            </Field>
            <Field label="Gender">
              <SelectField
                value={formData.gender}
                onChange={(val) => handleInputChange("gender", val)}
                options={GENDERS}
                title="Gender"
                placeholder="Select gender"
                boxClassName=""
                style={pickerBox}
                textClassName="text-sm font-semibold text-brand-dark"
              />
            </Field>
          </Row>
          <Row>
            <Field label="Marital Status">
              <SelectField
                value={formData.maritalStatus}
                onChange={(val) => handleInputChange("maritalStatus", val)}
                options={MARITAL}
                title="Marital Status"
                placeholder="Select status"
                boxClassName=""
                style={pickerBox}
                textClassName="text-sm font-semibold text-brand-dark"
              />
            </Field>
            <Field label="Blood Group">
              <Input placeholder="e.g. O+ve" value={formData.bloodGroup} onChangeText={(val) => handleInputChange("bloodGroup", val)} />
            </Field>
          </Row>
          <Row>
            <Field label="Nationality">
              <Input placeholder="e.g. Indian" value={formData.nationality} onChangeText={(val) => handleInputChange("nationality", val)} />
            </Field>
            <Field label="Religion">
              <SelectField
                value={formData.religion}
                onChange={(val) => handleInputChange("religion", val)}
                options={RELIGIONS}
                title="Religion"
                placeholder="Select religion"
                allowCustom
                boxClassName=""
                style={pickerBox}
                textClassName="text-sm font-semibold text-brand-dark"
              />
            </Field>
          </Row>
          <Row>
            <Field label="Family Income">
              <Input placeholder="Annual income" keyboardType="numeric" value={formData.familyIncome} onChangeText={(val) => handleInputChange("familyIncome", val)} />
            </Field>
            <Field label="Identification Mark">
              <Input placeholder="e.g. Mole on right cheek" value={formData.identificationMark} onChangeText={(val) => handleInputChange("identificationMark", val)} />
            </Field>
          </Row>
          <Row>
            <Field label="Aadhaar Number*">
              <Input placeholder="12-digit Aadhaar" maxLength={12} keyboardType="number-pad" inputMode="numeric" value={formData.aadhaarNumber} onChangeText={(val) => handleInputChange("aadhaarNumber", digitsOnly(val).slice(0, 12))} />
            </Field>
            <Field label="PAN Number*">
              <Input placeholder="e.g. ABCDE1234F" autoCapitalize="characters" autoCorrect={false} maxLength={10} value={formData.panNumber} onChangeText={(val) => handleInputChange("panNumber", upperAlnum(val).slice(0, 10))} />
            </Field>
          </Row>
        </View>
      </SectionCard>

      {/* 3. CONTACT DETAILS */}
      <SectionCard n={3} s={SECTIONS[2]}>
        <View style={{ gap: 22 }}>
          <Row>
            <Field label="Mobile Number*">
              <Input value={formData.mobileNumber} editable={false} />
            </Field>
            <Field label="Email Address*">
              <Input placeholder="name@example.com" autoCapitalize="none" value={formData.emailAddress} onChangeText={(val) => handleInputChange("emailAddress", val)} />
            </Field>
          </Row>
          {([["permanentAddress", "Permanent Address"], ["currentAddress", "Current Address"]] as [AddressKind, string][]).map(([kind, title]) => {
            const districts = districtsOf(formData[kind].state);
            const fieldFor = (key: keyof typeof EMPTY_ADDRESS) => {
              const field = ADDRESS_FIELDS.find((f) => f.key === key)!;
              return (
                <Field key={key} label={field.label}>
                  {key === "state" ? (
                    <SelectField
                      value={formData[kind].state}
                      onChange={(val) => handleAddressChange(kind, "state", val)}
                      options={INDIA_STATES}
                      title="State"
                      placeholder="Select state"
                      allowCustom
                      boxClassName=""
                      style={pickerBox}
                      textClassName="text-sm font-semibold text-brand-dark"
                    />
                  ) : key === "district" && districts.length ? (
                    <SelectField
                      value={formData[kind].district}
                      onChange={(val) => handleAddressChange(kind, "district", val)}
                      options={districts}
                      title={`District (${matchState(formData[kind].state)})`}
                      placeholder="Select district"
                      allowCustom
                      boxClassName=""
                      style={pickerBox}
                      textClassName="text-sm font-semibold text-brand-dark"
                    />
                  ) : (
                    <Input placeholder={field.placeholder}
                      keyboardType={key === "pincode" ? "number-pad" : "default"}
                      maxLength={key === "pincode" ? 6 : undefined}
                      value={formData[kind][key]}
                      onChangeText={(val) => handleAddressChange(kind, key, val)} />
                  )}
                </Field>
              );
            };
            return (
              <Group key={kind} title={title}>
                {kind === "currentAddress" ? (
                  <Pressable onPress={toggleSameAddress} accessibilityRole="checkbox" accessibilityState={{ checked: sameAddress }}
                    style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, borderWidth: 1,
                      borderColor: sameAddress ? alpha(GREEN, 0.4) : bt.border,
                      backgroundColor: sameAddress ? alpha(GREEN, 0.06) : st.hovered ? alpha(bt.primary, 0.05) : bt.canvas })}>
                    <View style={{ width: 22, height: 22, borderRadius: 7, borderWidth: 2, alignItems: "center", justifyContent: "center",
                      borderColor: sameAddress ? GREEN : bt.primary, backgroundColor: sameAddress ? GREEN : bt.card }}>
                      {sameAddress && <Check size={14} color="#FFFFFF" />}
                    </View>
                    <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "800", color: sameAddress ? GREEN : bt.dark }}>Same as permanent address</Text>
                  </Pressable>
                ) : null}
                {kind === "currentAddress" && sameAddress ? (
                  <View style={{ flexDirection: "row", gap: 10, padding: 14, borderRadius: 14, backgroundColor: alpha(bt.primary, 0.05) }}>
                    <MapPin size={16} color={bt.primary} style={{ marginTop: 2 }} />
                    <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "600", color: formData.permanentAddress.street.trim() ? bt.dark : bt.low, lineHeight: 20 }}>
                      {[formData.permanentAddress.street, formData.permanentAddress.village, formData.permanentAddress.city, formData.permanentAddress.district,
                        formData.permanentAddress.state, formData.permanentAddress.pincode].map((x) => x.trim()).filter(Boolean).join(", ") ||
                        "Fill the permanent address above; it is copied here."}
                    </Text>
                  </View>
                ) : (
                  <>
                    {fieldFor("street")}
                    <Row>{fieldFor("village")}{fieldFor("city")}</Row>
                    <Row>{fieldFor("state")}{fieldFor("district")}</Row>
                    <Row>{fieldFor("pincode")}<Spacer /></Row>
                  </>
                )}
              </Group>
            );
          })}
        </View>
      </SectionCard>

      {/* 4. FAMILY INFORMATION */}
      <SectionCard n={4} s={SECTIONS[3]}>
        <View style={{ gap: 22 }}>
          {familyMembers.map((member, index) => {
            const setM = (k: keyof typeof member, val: string) => { const updated = [...familyMembers]; updated[index] = { ...updated[index], [k]: val }; setFamilyMembers(updated); };
            return (
              <Group key={index} title={`Member ${index + 1}`} onRemove={index > 0 ? () => setFamilyMembers(familyMembers.filter((_, i) => i !== index)) : undefined}>
                <Row>
                  <Field label="Name"><Input placeholder="Full name" value={member.name} onChangeText={(v) => setM("name", v)} /></Field>
                  <Field label="Relationship"><Input placeholder="e.g. Father" value={member.relationship} onChangeText={(v) => setM("relationship", v)} /></Field>
                </Row>
                <Row>
                  <Field label="Occupation"><Input placeholder="e.g. Farmer" value={member.occupation} onChangeText={(v) => setM("occupation", v)} /></Field>
                  <Field label="Contact No"><Input placeholder="Phone number" keyboardType="phone-pad" value={member.contact} onChangeText={(v) => setM("contact", v)} /></Field>
                </Row>
              </Group>
            );
          })}
          {addBtn("Add family member", addFamilyRow)}
        </View>
      </SectionCard>

      {/* 5. EMERGENCY CONTACT */}
      <SectionCard n={5} s={SECTIONS[4]}>
        <View style={{ gap: 16 }}>
          <Row>
            <Field label="Contact Name*">
              <Input placeholder="Name" value={formData.emergencyName} onChangeText={(val) => handleInputChange("emergencyName", val)} />
            </Field>
            <Field label="Relationship*">
              <Input placeholder="Relationship" value={formData.emergencyRelationship} onChangeText={(val) => handleInputChange("emergencyRelationship", val)} />
            </Field>
          </Row>
          <Row>
            <Field label="Phone Num 1*">
              <Input placeholder="Primary Phone" keyboardType="phone-pad" value={formData.emergencyPhone1} onChangeText={(val) => handleInputChange("emergencyPhone1", val)} />
            </Field>
            <Field label="Phone Num 2 (Alt)">
              <Input placeholder="Alternate Phone" keyboardType="phone-pad" value={formData.emergencyPhone2} onChangeText={(val) => handleInputChange("emergencyPhone2", val)} />
            </Field>
          </Row>
        </View>
      </SectionCard>

      {/* 6. BANK DETAILS */}
      <SectionCard n={6} s={SECTIONS[5]}>
        <View style={{ gap: 16 }}>
          <Row>
            <Field label="Bank Name*">
              <Input placeholder="Bank Name" value={formData.bankName} onChangeText={(val) => handleInputChange("bankName", val)} />
            </Field>
            <Field label="Account Holder Name*">
              <Input placeholder="Holder Name" value={formData.accountHolderName} onChangeText={(val) => handleInputChange("accountHolderName", val)} />
            </Field>
          </Row>
          <Row>
            <Field label="Account Number*">
              <Input placeholder="Account Number" secureTextEntry value={formData.accountNumber} onChangeText={(val) => handleInputChange("accountNumber", val)} />
            </Field>
            <Field label="IFSC Code*">
              <Input placeholder="e.g. HDFC0001234" autoCapitalize="characters" autoCorrect={false} maxLength={11} value={formData.ifscCode} onChangeText={(val) => handleInputChange("ifscCode", upperAlnum(val).slice(0, 11))} />
            </Field>
          </Row>
          <Field label="Branch Name*">
            <Input placeholder="Branch location" value={formData.branch} onChangeText={(val) => handleInputChange("branch", val)} />
          </Field>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: 14, backgroundColor: alpha(bt.primary, 0.06) }}>
            <Lock size={14} color={bt.primary} />
            <Text style={{ flex: 1, fontSize: 12, fontWeight: "700", color: bt.muted }}>Used only to pay your salary.</Text>
          </View>
        </View>
      </SectionCard>

      {/* 7. WORK & EXPERIENCE */}
      <SectionCard n={7} s={SECTIONS[6]}>
        <View style={{ gap: 22 }}>
          {toggleRow("I have previous work experience", hasExperience, setHasExperience, false, "Turn on to add your past jobs")}
          {hasExperience && (
            <>
              {workExperience.map((exp, index) => {
                const setE = (k: keyof typeof exp, val: string) => { const updated = [...workExperience]; updated[index] = { ...updated[index], [k]: val }; setWorkExperience(updated); };
                return (
                  <Group key={index} title={`Experience ${index + 1}`} onRemove={index > 0 ? () => setWorkExperience(workExperience.filter((_, i) => i !== index)) : undefined}>
                    <Row>
                      <Field label="Company Name"><Input placeholder="Company" value={exp.company} onChangeText={(v) => setE("company", v)} /></Field>
                      <Field label="Location"><Input placeholder="City" value={exp.location} onChangeText={(v) => setE("location", v)} /></Field>
                    </Row>
                    <Row>
                      <Field label="Duration"><Input placeholder="e.g. 2 Years" value={exp.duration} onChangeText={(v) => setE("duration", v)} /></Field>
                      <Field label="Role / Designation"><Input placeholder="e.g. Sales Executive" value={exp.role} onChangeText={(v) => setE("role", v)} /></Field>
                    </Row>
                  </Group>
                );
              })}
              {addBtn("Add another experience", () => setWorkExperience([...workExperience, { company: "", location: "", duration: "", role: "", salary: "", reason: "" }]))}
            </>
          )}
        </View>
      </SectionCard>

      {/* 8. EDUCATIONAL QUALIFICATION */}
      <SectionCard n={8} s={SECTIONS[7]}>
        <View style={{ gap: 22 }}>
          {[
            { key: "sslc", label: "SSLC (10th)" },
            { key: "hsc", label: "HSC (12th / Diploma)" },
            { key: "ug", label: "Under Graduate (UG)" },
            { key: "pg", label: "Post Graduate (PG)" },
          ].map((item) => {
            const row = (education as any)[item.key];
            const setEd = (k: string, val: string) => setEducation({ ...education, [item.key]: { ...row, [k]: val } });
            return (
              <Group key={item.key} title={item.label}>
                <View style={{ flexDirection: wide ? "row" : "column", gap: 16 }}>
                  <Field label="Institution Name" style={wide ? { flex: 2 } : null}>
                    <Input placeholder="School / college name" value={row.institution} onChangeText={(v) => setEd("institution", v)} />
                  </Field>
                  <View style={{ flexDirection: "row", gap: 16, flex: wide ? 2 : undefined }}>
                    <Field label="Year of Passing" style={{ flex: 1 }}>
                      <Input placeholder="e.g. 2019" keyboardType="numeric" maxLength={4} value={row.year} onChangeText={(v) => setEd("year", v)} />
                    </Field>
                    <Field label="Percentage" style={{ flex: 1 }}>
                      <Input placeholder="e.g. 78%" keyboardType="numeric" value={row.percentage} onChangeText={(v) => setEd("percentage", v)} />
                    </Field>
                  </View>
                </View>
              </Group>
            );
          })}
        </View>
      </SectionCard>

      {/* 9. DOCUMENTS */}
      <SectionCard n={9} s={SECTIONS[8]} right={
        <View style={{ height: 28, paddingHorizontal: 10, borderRadius: 9, justifyContent: "center", backgroundColor: docsDone === neededDocKeys.length ? alpha(GREEN, 0.12) : alpha(bt.primary, 0.08) }}>
          <Text style={{ fontSize: 12, fontWeight: "900", color: docsDone === neededDocKeys.length ? GREEN : bt.primary }}>{docsDone}/{neededDocKeys.length}</Text>
        </View>
      }>
        <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, lineHeight: 18 }}>
          PDF, JPG or PNG, up to {MAX_FILE_MB} MB each and {MAX_TOTAL_MB} MB for all files together. Tap Browse to pick a scanned copy or PDF. Large images are made smaller automatically. Items marked * are required.
        </Text>
        <View style={{ marginTop: 12, marginBottom: 14, padding: 12, borderRadius: 14, borderWidth: 1,
          borderColor: overTotal ? alpha(RED, 0.3) : bt.border, backgroundColor: overTotal ? alpha(RED, 0.06) : bt.canvas }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Text style={{ fontSize: 12.5, fontWeight: "800", color: overTotal ? RED : bt.dark }}>
              {overTotal ? "Too large to send" : "Total attached"}
            </Text>
            <Text style={{ fontSize: 12.5, fontWeight: "900", color: overTotal ? RED : bt.primary }}>
              {fmtMb(attachedBytes)} of {MAX_TOTAL_MB} MB
            </Text>
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: alpha(bt.muted, 0.15), marginTop: 8, overflow: "hidden" }}>
            <View style={{ width: `${Math.min(100, (attachedBytes / (MAX_TOTAL_MB * MB)) * 100)}%`, height: "100%", borderRadius: 3,
              backgroundColor: overTotal ? RED : attachedBytes > MAX_TOTAL_MB * MB * 0.8 ? AMBER : GREEN }} />
          </View>
          {overTotal ? (
            <Text style={{ fontSize: 11.5, fontWeight: "700", color: RED, marginTop: 6 }}>Replace the biggest files with smaller scans before submitting.</Text>
          ) : null}
        </View>
        <View style={{ gap: 10, marginBottom: 24 }}>
          {toggleRow("I hold a Degree / Diploma", degreeRequired, setIsDegreeHolder, degreeRequired && !isDegreeHolder)}
          {toggleRow("I am joining as a Sales person", licenceRequired, setIsSalesPerson, licenceRequired && !isSalesPerson)}
        </View>

        {[
          {
            title: "Identity & Photo",
            docs: [
              { key: "aadhaarFile", label: "Aadhaar Card Copy", required: true },
              { key: "panFile", label: "PAN Card Copy", required: true },
              { key: "photoFile", label: "Passport Size Photo (JPG / PNG)", required: true },
            ],
          },
          {
            title: "Education",
            docs: [
              { key: "sslcFile", label: "10th Marksheet", required: true },
              { key: "hscFile", label: "12th Marksheet", required: false },
              { key: "degreeFile", label: "Degree / Diploma Certificate", required: degreeRequired,
                note: degreeRequired ? undefined : "Required only for a degree / diploma holder" },
            ],
          },
          {
            title: "Other Documents",
            docs: [
              { key: "passportFile", label: "Passport", required: false },
              { key: "drivingLicenseFile", label: "Driving Licence", required: licenceRequired, tag: "Required for Sales" },
              { key: "bankPassbookFile", label: "Bank Passbook / Cancelled Cheque", required: true },
              { key: "resumeFile", label: "Resume", required: true },
              { key: "payslipFile", label: "Last Payslip / Salary Bank Statement", required: hasExperience,
                note: hasExperience ? "Previous company's last payslip or salary-credit bank statement" : "Required only if you have previous work experience" },
            ],
          },
        ].map((group) => (
          <View key={group.title} style={{ marginBottom: 22 }}>
            <Group title={group.title}>
            <View style={{ gap: 10, marginTop: -4 }}>
              {group.docs.map((doc: any) => (
                <DocRow
                  key={doc.key}
                  label={doc.label}
                  required={doc.required}
                  tag={doc.tag}
                  note={doc.note}
                  file={files[doc.key]}
                  busy={busyKeys.includes(doc.key)}
                  onPick={() => handleFileUpload(doc.key)}
                />
              ))}
            </View>
            </Group>
          </View>
        ))}

        {/* extra course certificates: add one, then "Add another" */}
        <Group title="Extra Course Certificates (Optional)">
          <View style={{ gap: 10, marginTop: -4 }}>
            {courseFiles.map((f, i) => (
              <DocRow
                key={`course-${i}`}
                label={`Course Certificate ${i + 1}`}
                required={false}
                file={f}
                busy={busyKeys.includes(`course${i}`)}
                onPick={() => handleCourseFile(i)}
                onRemove={courseFiles.length > 1 || f ? () => removeCourseSlot(i) : undefined}
              />
            ))}
            {(() => {
              const canAdd = !!courseFiles[courseFiles.length - 1] && courseFiles.length < MAX_COURSE_FILES;
              return addBtn(
                courseFiles.length >= MAX_COURSE_FILES ? `Maximum ${MAX_COURSE_FILES} certificates` : "Add another certificate",
                () => canAdd && setCourseFiles([...courseFiles, null]),
                !canAdd,
              );
            })()}
          </View>
        </Group>
      </SectionCard>

      {/* 10. REFERENCE DETAILS (OPTIONAL) */}
      <SectionCard n={10} s={SECTIONS[9]}>
        <View style={{ gap: 16 }}>
          <Row>
            <Field label="Referred Person Name">
              <Input placeholder="Name" value={formData.referenceName} onChangeText={(val) => handleInputChange("referenceName", val)} />
            </Field>
            <Field label="Contact No">
              <Input placeholder="Phone No" keyboardType="phone-pad" value={formData.referenceContact} onChangeText={(val) => handleInputChange("referenceContact", val)} />
            </Field>
          </Row>
          <Field label="Department">
            <Input placeholder="Department" value={formData.referenceDepartment} onChangeText={(val) => handleInputChange("referenceDepartment", val)} />
          </Field>
        </View>
      </SectionCard>

      {/* 11. DECLARATION & SUBMIT */}
      <SectionCard n={11} s={SECTIONS[10]}>
        <Text style={{ fontSize: 13.5, fontWeight: "500", color: bt.dark, lineHeight: 21 }}>
          I hereby declare that the information provided by me is true and accurate to the best of my knowledge. Any false information may lead to termination of employment without notice.
        </Text>
        <Pressable onPress={() => setDeclarationAccepted(!declarationAccepted)} accessibilityRole="checkbox" accessibilityState={{ checked: declarationAccepted }}
          style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 14, padding: 14, borderRadius: 16, borderWidth: 1,
            borderColor: declarationAccepted ? alpha(GREEN, 0.4) : alpha(bt.primary, 0.2),
            backgroundColor: declarationAccepted ? alpha(GREEN, 0.06) : st.hovered ? alpha(bt.primary, 0.07) : alpha(bt.primary, 0.04) })}>
          <View style={{ width: 24, height: 24, borderRadius: 8, borderWidth: 2, alignItems: "center", justifyContent: "center",
            borderColor: declarationAccepted ? GREEN : bt.primary, backgroundColor: declarationAccepted ? GREEN : bt.card }}>
            {declarationAccepted && <Check size={15} color="#FFFFFF" />}
          </View>
          <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "800", color: declarationAccepted ? GREEN : bt.dark, lineHeight: 19 }}>
            I have checked all my details carefully and confirm they are correct.
          </Text>
        </Pressable>
        <Pressable onPress={handleSubmitForm} disabled={loading} accessibilityRole="button" accessibilityLabel="Submit for verification"
          style={(st: any) => [{ height: 54, borderRadius: 16, marginTop: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
            backgroundColor: declarationAccepted ? (st.hovered ? bt.primaryDark : bt.primary) : alpha(bt.muted, 0.3) }, declarationAccepted ? fin.primaryGlow : null]}>
          {loading ? <ActivityIndicator color="#FFFFFF" /> : (
            <>
              <Send size={17} color="#FFFFFF" />
              <Text style={{ fontSize: 15, fontWeight: "900", color: "#FFFFFF" }}>Submit for verification</Text>
            </>
          )}
        </Pressable>
      </SectionCard>
    </View>
  );

  // ----------------------------------------------------------------- layout
  if (wide) {
    return (
      <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
        <ScrollView contentContainerStyle={{ padding: 28, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
          <View style={{ width: "100%", maxWidth: 1200, alignSelf: "center", flexDirection: "row", alignItems: "flex-start", gap: 26 }}>
            <LinearGradient colors={fin.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
              style={[{ width: 380, borderRadius: 28, padding: 26, overflow: "hidden" }, ({ position: "sticky", top: 0 } as any)]}>
              {heroFill}
              {brandBlock}
              {heroIntro}
              <View style={{ marginTop: 18 }}>{progressBox}</View>
              {stepNav}
            </LinearGradient>
            <View style={{ flex: 1, minWidth: 0 }}>{sections}</View>
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <SafeAreaView nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.primaryDark }} edges={["top"]}>
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, backgroundColor: bt.canvas, paddingBottom: 60 }}>
        <LinearGradient colors={fin.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
          style={{ paddingTop: 18, paddingBottom: 60, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }}>
          {heroFill}
          <View style={{ width: "100%", maxWidth: 720, alignSelf: "center" }}>
            {brandBlock}
            {heroIntro}
            <View style={{ marginTop: 16 }}>{progressBox}</View>
          </View>
        </LinearGradient>
        <View style={{ paddingHorizontal: 16, marginTop: -36, width: "100%", maxWidth: 752, alignSelf: "center" }}>{sections}</View>
      </ScrollView>
    </SafeAreaView>
  );
}
