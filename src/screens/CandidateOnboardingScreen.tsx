import React, { useState } from "react";
import { 
  View, 
  Text, 
  TextInput, 
  TouchableOpacity, 
  ScrollView, 
  Alert, 
  ActivityIndicator,
  Switch,
  Platform,
  useWindowDimensions 
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { 
  User, FileText, Upload, Building2, MapPin, 
  CreditCard, Users, Briefcase, GraduationCap, Phone, CheckSquare, Square, CheckCircle2
} from "lucide-react-native";
import * as DocumentPicker from "expo-document-picker";
import { BASE_HOST } from "../constants/config";
import DateField, { yearsAgo } from "../components/DateField";
import SelectField from "../components/SelectField";
import { INDIA_STATES, districtsOf, matchState } from "../constants/indiaLocations";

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

/** One document line: label (* when required, optional tag / note), the picked file name, Browse / Change and an optional Remove. */
function DocRow({ label, required, tag, note, file, onPick, onRemove }: {
  label: string; required: boolean; tag?: string; note?: string; file: any; onPick: () => void; onRemove?: () => void;
}) {
  return (
    <View className={`flex-row items-center justify-between bg-slate-50 border rounded-2xl p-3.5 gap-3 ${required && !file ? "border-brand-primary/30" : "border-slate-200"}`}>
      <View className="flex-row items-center gap-2.5 flex-1 pr-1">
        <FileText size={18} color="#5B4FD1" />
        <View className="flex-1">
          <View className="flex-row items-center flex-wrap gap-1.5">
            <Text className="text-xs font-bold text-brand-dark">
              {label}
              {required ? <Text className="text-[#E4453C]">*</Text> : <Text className="text-[10px] font-semibold text-slate-400"> (Optional)</Text>}
            </Text>
            {tag ? (
              <View className="bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5">
                <Text className="text-[9px] font-black text-amber-700">{tag}</Text>
              </View>
            ) : null}
          </View>
          {file ? (
            <Text className="text-[10px] text-slate-500 mt-0.5" numberOfLines={1}>{file.name}</Text>
          ) : note ? (
            <Text className="text-[10px] text-slate-400 mt-0.5">{note}</Text>
          ) : null}
        </View>
      </View>
      <View className="flex-row items-center gap-1.5 shrink-0">
        {onRemove ? (
          <TouchableOpacity onPress={onRemove} className="px-2.5 py-2 rounded-xl border bg-rose-50 border-rose-200">
            <Text className="text-[10px] font-black text-rose-600">REMOVE</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          onPress={onPick}
          className={`px-3.5 py-2 rounded-xl border ${file ? "bg-emerald-50 border-emerald-200" : "bg-brand-cardTint border-brand-primary/30"}`}
        >
          <Text className={`text-[10px] font-black ${file ? "text-emerald-700" : "text-brand-primary"}`}>
            {file ? "CHANGE ✓" : "BROWSE"}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function CandidateOnboardingScreen({ route }: any) {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 1024;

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
    gender: "MALE",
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
    setFormData({ ...formData, [kind]: next });
  };

  const showMsg = (title: string, msg: string) => {
    Platform.OS === "web" ? window.alert(`${title}\n${msg}`) : Alert.alert(title, msg);
  };

  // Pick a real file (PDF / JPG / PNG, up to 10 MB; photo: JPG / PNG only). Returns null when cancelled or invalid.
  const pickFile = async (imageOnly = false) => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: imageOnly ? ["image/jpeg", "image/png"] : ["image/*", "application/pdf"],
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.length) return null;
      const f = result.assets[0];
      if (f.size && f.size > 10 * 1024 * 1024) {
        showMsg("File too large", "Each file must be 10 MB or smaller.");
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

  const handleFileUpload = async (fileKey: string) => {
    const f = await pickFile(fileKey === "photoFile");
    if (f) setFiles((prev) => ({ ...prev, [fileKey]: f }));
  };

  const handleCourseFile = async (index: number) => {
    const f = await pickFile();
    if (f) setCourseFiles((prev) => prev.map((x, i) => (i === index ? f : x)));
  };

  const removeCourseSlot = (index: number) => {
    setCourseFiles((prev) => {
      const next = prev.filter((_, i) => i !== index);
      return next.length ? next : [null];
    });
  };

  // Degree / diploma certificate is required when ticked, or when a UG / PG institution is entered.
  const degreeRequired = isDegreeHolder || !!education.ug.institution.trim() || !!education.pg.institution.trim();
  // Driving licence is required for sales staff (ticked, or "sales" in the department / designation).
  const licenceRequired = isSalesPerson || /sales/i.test(`${formData.department} ${formData.designation}`);

  const addFamilyRow = () => {
    setFamilyMembers([...familyMembers, { name: "", relationship: "", occupation: "", contact: "" }]);
  };

  const handleSubmitForm = async () => {
    if (loading) return;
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
          const blob: Blob = (f as any).file ?? (await (await fetch(f.uri)).blob());
          form.append(key, blob, f.name || `${key}.pdf`);
        } else {
          form.append(key, { uri: f.uri, name: f.name || `${key}.pdf`, type: f.mimeType || "application/octet-stream" } as any);
        }
      }

      // no Content-Type header: the browser / app adds the multipart boundary itself
      const res = await fetch(`${BASE_HOST}/api/onboarding/submit-form`, { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Could not submit the form. Please try again.");
      setSubmitted(true);
    } catch (error: any) {
      showMsg("Could not submit", error?.message || "Failed to submit form. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <SafeAreaView className="flex-1 bg-[#F4F6F9]">
        <View className="flex-1 items-center justify-center p-6">
          <View className="bg-white rounded-3xl p-8 border border-emerald-100 items-center max-w-md w-full">
            <CheckCircle2 size={44} color="#059669" />
            <Text className="text-base font-black text-brand-dark mt-3 mb-1">Details submitted</Text>
            <Text className="text-xs text-center text-slate-600 leading-relaxed">
              Thank you. HR will verify your details and documents. You can close this page now.
            </Text>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-[#4F46E5]" edges={["top"]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 60 }} className="bg-[#F4F6F9]">
        
      {/* COMPANY HEADER */}
        <LinearGradient
          colors={["#4F46E5", "#6366F1", "#818CF8"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          className="pt-10 pb-12 px-6 shadow-md w-full"
        >
          <View style={{ alignItems: "center", justifyContent: "center", width: "100%" }}>
            <View className="w-16 mt-5 h-16 rounded-2xl bg-white/20 border border-white/30 items-center justify-center mb-3 shadow-inner">
              <Building2 size={30} color="#FFFFFF" />
            </View>
            <Text className="text-2xl font-black text-white tracking-wide text-center">Femi 9</Text>
            <Text className="text-[11px] font-bold text-purple-200 uppercase tracking-widest mt-1 mb-1 text-center">
              Employee Onboarding Portal
            </Text>
          </View>
        </LinearGradient>

        {/* MAIN CONTAINER WITH RESPONSIVE CENTERING */}
        <View style={{ width: isDesktop ? "70%" : "100%", alignSelf: "center" }} className="px-4 md:px-6 pt-5 gap-5">
          
          {/* 1. EMPLOYEE DETAILS CARD */}
          <View className="bg-white rounded-[24px] p-5 md:p-6 shadow-sm border border-slate-100">
            <View className="flex-row items-center gap-2.5 mb-4 border-b border-slate-100 pb-3">
              <User size={18} color="#5B4FD1" />
              <Text className="text-xs md:text-sm font-black text-brand-dark uppercase tracking-wider">1. Employee Details</Text>
            </View>

            <View className="gap-4">
              <View>
                <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Full Name (As per ID)*</Text>
                <TextInput 
                  className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                  placeholder="Enter full name"
                  placeholderTextColor="#94A3B8"
                  value={formData.fullName}
                  onChangeText={(val) => handleInputChange("fullName", val)}
                />
              </View>
              <View>
                <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Father's Name*</Text>
                <TextInput 
                  className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                  placeholder="Enter father's name"
                  placeholderTextColor="#94A3B8"
                  value={formData.fathersName}
                  onChangeText={(val) => handleInputChange("fathersName", val)}
                />
              </View>
              <View className="flex-col md:flex-row gap-3">
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Designation</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="e.g. Software Engineer"
                    placeholderTextColor="#94A3B8"
                    value={formData.designation}
                    onChangeText={(val) => handleInputChange("designation", val)}
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Department</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="e.g. IT / Operations"
                    placeholderTextColor="#94A3B8"
                    value={formData.department}
                    onChangeText={(val) => handleInputChange("department", val)}
                  />
                </View>
              </View>
            </View>
          </View>

          {/* 2. PERSONAL INFORMATION */}
          <View className="bg-white rounded-[24px] p-5 md:p-6 shadow-sm border border-slate-100">
            <View className="flex-row items-center gap-2.5 mb-4 border-b border-slate-100 pb-3">
              <User size={18} color="#5B4FD1" />
              <Text className="text-xs md:text-sm font-black text-brand-dark uppercase tracking-wider">2. Personal Information</Text>
            </View>

            <View className="gap-4">
              <View className="flex-col md:flex-row gap-3">
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Date of Birth</Text>
                  <DateField
                    value={formData.dateOfBirth}
                    onChange={(val) => handleInputChange("dateOfBirth", val)}
                    placeholder="Select date of birth"
                    title="Date of Birth"
                    maximumDate={new Date()}
                    minimumDate={new Date(1950, 0, 1)}
                    openAt={yearsAgo(25)}
                    boxClassName="bg-slate-50 border border-slate-200 rounded-xl p-3"
                    textClassName="text-sm text-brand-dark"
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Gender</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="Male / Female / Other"
                    placeholderTextColor="#94A3B8"
                    value={formData.gender}
                    onChangeText={(val) => handleInputChange("gender", val)}
                  />
                </View>
              </View>

              <View className="flex-col md:flex-row gap-3">
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Marital Status</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="Single / Married"
                    placeholderTextColor="#94A3B8"
                    value={formData.maritalStatus}
                    onChangeText={(val) => handleInputChange("maritalStatus", val)}
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Blood Group</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="e.g. O+ve"
                    placeholderTextColor="#94A3B8"
                    value={formData.bloodGroup}
                    onChangeText={(val) => handleInputChange("bloodGroup", val)}
                  />
                </View>
              </View>

              <View className="flex-col md:flex-row gap-3">
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Nationality & Religion</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="Nationality / Religion"
                    placeholderTextColor="#94A3B8"
                    value={formData.religion}
                    onChangeText={(val) => handleInputChange("religion", val)}
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Family Income</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="Annual Income"
                    placeholderTextColor="#94A3B8"
                    value={formData.familyIncome}
                    onChangeText={(val) => handleInputChange("familyIncome", val)}
                  />
                </View>
              </View>

              <View>
                <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Identification Mark</Text>
                <TextInput 
                  className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                  placeholder="e.g. Mole on right cheek"
                  placeholderTextColor="#94A3B8"
                  value={formData.identificationMark}
                  onChangeText={(val) => handleInputChange("identificationMark", val)}
                />
              </View>

              <View className="flex-col md:flex-row gap-3">
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Aadhaar Number*</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="12-digit Aadhaar"
                    placeholderTextColor="#94A3B8"
                    maxLength={12}
                    keyboardType="numeric"
                    value={formData.aadhaarNumber}
                    onChangeText={(val) => handleInputChange("aadhaarNumber", val)}
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">PAN Number*</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="10-digit PAN"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="characters"
                    maxLength={10}
                    value={formData.panNumber}
                    onChangeText={(val) => handleInputChange("panNumber", val)}
                  />
                </View>
              </View>
            </View>
          </View>

          {/* 3. CONTACT DETAILS */}
          <View className="bg-white rounded-[24px] p-5 md:p-6 shadow-sm border border-slate-100">
            <View className="flex-row items-center gap-2.5 mb-4 border-b border-slate-100 pb-3">
              <MapPin size={18} color="#5B4FD1" />
              <Text className="text-xs md:text-sm font-black text-brand-dark uppercase tracking-wider">3. Contact Details</Text>
            </View>

            <View className="gap-4">
              <View className="flex-col md:flex-row gap-3">
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Mobile Number*</Text>
                  <TextInput 
                    className="bg-slate-100 border border-slate-200 rounded-xl p-3 text-sm text-slate-500"
                    value={formData.mobileNumber}
                    editable={false}
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Email Address*</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="name@example.com"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="none"
                    value={formData.emailAddress}
                    onChangeText={(val) => handleInputChange("emailAddress", val)}
                  />
                </View>
              </View>

              {([["permanentAddress", "Permanent Address"], ["currentAddress", "Current Address"]] as [AddressKind, string][]).map(([kind, title]) => (
                <View key={kind} className="gap-3">
                  <Text className="text-xs font-black text-brand-dark uppercase">{title}</Text>
                  {ADDRESS_FIELDS.map((field) => {
                    const districts = districtsOf(formData[kind].state);
                    const selectBox = "bg-slate-50 border border-slate-200 rounded-xl p-3";
                    return (
                      <View key={field.key}>
                        <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">{field.label}</Text>
                        {field.key === "state" ? (
                          <SelectField
                            value={formData[kind].state}
                            onChange={(val) => handleAddressChange(kind, "state", val)}
                            options={INDIA_STATES}
                            title="State"
                            placeholder="Select state"
                            allowCustom
                            boxClassName={selectBox}
                            textClassName="text-sm text-brand-dark"
                          />
                        ) : field.key === "district" && districts.length ? (
                          <SelectField
                            value={formData[kind].district}
                            onChange={(val) => handleAddressChange(kind, "district", val)}
                            options={districts}
                            title={`District (${matchState(formData[kind].state)})`}
                            placeholder="Select district"
                            allowCustom
                            boxClassName={selectBox}
                            textClassName="text-sm text-brand-dark"
                          />
                        ) : (
                          <TextInput
                            className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                            placeholder={field.placeholder}
                            placeholderTextColor="#94A3B8"
                            keyboardType={field.key === "pincode" ? "number-pad" : "default"}
                            maxLength={field.key === "pincode" ? 6 : undefined}
                            value={formData[kind][field.key]}
                            onChangeText={(val) => handleAddressChange(kind, field.key, val)}
                          />
                        )}
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          </View>

          {/* 4. FAMILY INFORMATION (Fixed multi-column layout for mobile) */}
          <View className="bg-white rounded-[24px] p-5 md:p-6 shadow-sm border border-slate-100">
            <View className="flex-row items-center justify-between mb-4 border-b border-slate-100 pb-3">
              <View className="flex-row items-center gap-2.5">
                <Users size={18} color="#5B4FD1" />
                <Text className="text-xs md:text-sm font-black text-brand-dark uppercase tracking-wider">4. Family Information</Text>
              </View>
              <TouchableOpacity onPress={addFamilyRow} className="bg-indigo-50 px-3 py-1.5 rounded-lg border border-indigo-100">
                <Text className="text-xs font-black text-brand-primary">+ Add Row</Text>
              </TouchableOpacity>
            </View>

            <View className="gap-3">
              {familyMembers.map((member, index) => (
                <View key={index} className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 gap-3">
                  <View className="flex-col md:flex-row gap-2.5">
                    <TextInput 
                      className="flex-1 bg-white border border-slate-200 rounded-xl p-3 text-xs text-brand-dark"
                      placeholder="Name"
                      placeholderTextColor="#94A3B8"
                      value={member.name}
                      onChangeText={(val) => {
                        const updated = [...familyMembers];
                        updated[index].name = val;
                        setFamilyMembers(updated);
                      }}
                    />
                    <TextInput 
                      className="flex-1 bg-white border border-slate-200 rounded-xl p-3 text-xs text-brand-dark"
                      placeholder="Relationship"
                      placeholderTextColor="#94A3B8"
                      value={member.relationship}
                      onChangeText={(val) => {
                        const updated = [...familyMembers];
                        updated[index].relationship = val;
                        setFamilyMembers(updated);
                      }}
                    />
                  </View>
                  <View className="flex-col md:flex-row gap-2.5">
                    <TextInput 
                      className="flex-1 bg-white border border-slate-200 rounded-xl p-3 text-xs text-brand-dark"
                      placeholder="Occupation"
                      placeholderTextColor="#94A3B8"
                      value={member.occupation}
                      onChangeText={(val) => {
                        const updated = [...familyMembers];
                        updated[index].occupation = val;
                        setFamilyMembers(updated);
                      }}
                    />
                    <TextInput 
                      className="flex-1 bg-white border border-slate-200 rounded-xl p-3 text-xs text-brand-dark"
                      placeholder="Contact No"
                      placeholderTextColor="#94A3B8"
                      keyboardType="phone-pad"
                      value={member.contact}
                      onChangeText={(val) => {
                        const updated = [...familyMembers];
                        updated[index].contact = val;
                        setFamilyMembers(updated);
                      }}
                    />
                  </View>
                </View>
              ))}
            </View>
          </View>

          {/* 5. EMERGENCY CONTACT */}
          <View className="bg-white rounded-[24px] p-5 md:p-6 shadow-sm border border-slate-100">
            <View className="flex-row items-center gap-2.5 mb-4 border-b border-slate-100 pb-3">
              <Phone size={18} color="#5B4FD1" />
              <Text className="text-xs md:text-sm font-black text-brand-dark uppercase tracking-wider">5. Emergency Contact</Text>
            </View>

            <View className="gap-4">
              <View className="flex-col md:flex-row gap-3">
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Contact Name*</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="Name"
                    placeholderTextColor="#94A3B8"
                    value={formData.emergencyName}
                    onChangeText={(val) => handleInputChange("emergencyName", val)}
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Relationship*</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="Relationship"
                    placeholderTextColor="#94A3B8"
                    value={formData.emergencyRelationship}
                    onChangeText={(val) => handleInputChange("emergencyRelationship", val)}
                  />
                </View>
              </View>

              <View className="flex-col md:flex-row gap-3">
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Phone Num 1*</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="Primary Phone"
                    placeholderTextColor="#94A3B8"
                    keyboardType="phone-pad"
                    value={formData.emergencyPhone1}
                    onChangeText={(val) => handleInputChange("emergencyPhone1", val)}
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Phone Num 2 (Alt)</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="Alternate Phone"
                    placeholderTextColor="#94A3B8"
                    keyboardType="phone-pad"
                    value={formData.emergencyPhone2}
                    onChangeText={(val) => handleInputChange("emergencyPhone2", val)}
                  />
                </View>
              </View>
            </View>
          </View>

          {/* 6. BANK DETAILS */}
          <View className="bg-white rounded-[24px] p-5 md:p-6 shadow-sm border border-slate-100">
            <View className="flex-row items-center gap-2.5 mb-4 border-b border-slate-100 pb-3">
              <CreditCard size={18} color="#5B4FD1" />
              <Text className="text-xs md:text-sm font-black text-brand-dark uppercase tracking-wider">6. Bank Details (For Salary)</Text>
            </View>

            <View className="gap-4">
              <View className="flex-col md:flex-row gap-3">
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Bank Name*</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="Bank Name"
                    placeholderTextColor="#94A3B8"
                    value={formData.bankName}
                    onChangeText={(val) => handleInputChange("bankName", val)}
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Account Holder Name*</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="Holder Name"
                    placeholderTextColor="#94A3B8"
                    value={formData.accountHolderName}
                    onChangeText={(val) => handleInputChange("accountHolderName", val)}
                  />
                </View>
              </View>

              <View className="flex-col md:flex-row gap-3">
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Account Number*</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="Account Number"
                    placeholderTextColor="#94A3B8"
                    secureTextEntry
                    value={formData.accountNumber}
                    onChangeText={(val) => handleInputChange("accountNumber", val)}
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">IFSC Code*</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="IFSC Code"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="characters"
                    value={formData.ifscCode}
                    onChangeText={(val) => handleInputChange("ifscCode", val)}
                  />
                </View>
              </View>

              <View>
                <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Branch Name*</Text>
                <TextInput 
                  className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                  placeholder="Branch location"
                  placeholderTextColor="#94A3B8"
                  value={formData.branch}
                  onChangeText={(val) => handleInputChange("branch", val)}
                />
              </View>
            </View>
          </View>

          {/* 7. WORK & EXPERIENCE SECTION */}
          <View className="bg-white rounded-[24px] p-5 md:p-6 shadow-sm border border-slate-100">
            <View className="flex-row items-center justify-between mb-4 border-b border-slate-100 pb-3">
              <View className="flex-row items-center gap-2.5 flex-1 pr-2">
                <Briefcase size={18} color="#5B4FD1" />
                <Text className="text-xs md:text-sm font-black text-brand-dark uppercase tracking-wider flex-1" numberOfLines={1}>
                  7. Work & Experience
                </Text>
              </View>
              <View className="flex-row items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 shrink-0">
                <Text className="text-[11px] font-bold text-slate-600">Prior exp?</Text>
                <Switch 
                  value={hasExperience} 
                  onValueChange={setHasExperience}
                  trackColor={{ false: "#CBD5E1", true: "#5B4FD1" }}
                />
              </View>
            </View>

            {hasExperience && (
              <View className="gap-3">
                {workExperience.map((exp, index) => (
                  <View key={index} className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 gap-2.5">
                    <View className="flex-col md:flex-row gap-2.5">
                      <TextInput 
                        className="flex-1 bg-white border border-slate-200 rounded-xl p-3 text-xs text-brand-dark"
                        placeholder="Company Name"
                        placeholderTextColor="#94A3B8"
                        value={exp.company}
                        onChangeText={(val) => {
                          const updated = [...workExperience];
                          updated[index].company = val;
                          setWorkExperience(updated);
                        }}
                      />
                      <TextInput 
                        className="flex-1 bg-white border border-slate-200 rounded-xl p-3 text-xs text-brand-dark"
                        placeholder="Location"
                        placeholderTextColor="#94A3B8"
                        value={exp.location}
                        onChangeText={(val) => {
                          const updated = [...workExperience];
                          updated[index].location = val;
                          setWorkExperience(updated);
                        }}
                      />
                    </View>
                    <View className="flex-col md:flex-row gap-2.5">
                      <TextInput 
                        className="flex-1 bg-white border border-slate-200 rounded-xl p-3 text-xs text-brand-dark"
                        placeholder="Duration (e.g., 2 Years)"
                        placeholderTextColor="#94A3B8"
                        value={exp.duration}
                        onChangeText={(val) => {
                          const updated = [...workExperience];
                          updated[index].duration = val;
                          setWorkExperience(updated);
                        }}
                      />
                      <TextInput 
                        className="flex-1 bg-white border border-slate-200 rounded-xl p-3 text-xs text-brand-dark"
                        placeholder="Role / Designation"
                        placeholderTextColor="#94A3B8"
                        value={exp.role}
                        onChangeText={(val) => {
                          const updated = [...workExperience];
                          updated[index].role = val;
                          setWorkExperience(updated);
                        }}
                      />
                    </View>
                  </View>
                ))}
                <TouchableOpacity 
                  onPress={() => setWorkExperience([...workExperience, { company: "", location: "", duration: "", role: "", salary: "", reason: "" }])}
                  className="bg-indigo-50 py-3 rounded-xl items-center border border-indigo-100"
                >
                  <Text className="text-xs font-black text-brand-primary">+ Add Another Experience</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

{/* 8. EDUCATIONAL QUALIFICATION */}
          <View className="bg-white rounded-[24px] p-5 md:p-6 shadow-sm border border-slate-100">
            <View className="flex-row items-center gap-2.5 mb-4 border-b border-slate-100 pb-3">
              <GraduationCap size={18} color="#5B4FD1" />
              <Text className="text-xs md:text-sm font-black text-brand-dark uppercase tracking-wider">8. Educational Qualification</Text>
            </View>

            <View className="gap-3">
              {[
                { key: "sslc", label: "SSLC (10th)" },
                { key: "hsc", label: "HSC (12th / Diploma)" },
                { key: "ug", label: "Under Graduate (UG)" },
                { key: "pg", label: "Post Graduate (PG)" },
              ].map((item) => (
                <View key={item.key} className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 gap-2.5">
                  <Text className="text-xs font-black text-brand-primary uppercase">{item.label}</Text>
                  
                  {/* Institution Name Full Width */}
                  <TextInput 
                    className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs text-brand-dark"
                    placeholder="Institution Name"
                    placeholderTextColor="#94A3B8"
                    value={(education as any)[item.key].institution}
                    onChangeText={(val) => setEducation({
                      ...education,
                      [item.key]: { ...(education as any)[item.key], institution: val }
                    })}
                  />

                  {/* Strictly Controlled Row using 48% width to prevent boundary bleeding */}
                  <View style={{ flexDirection: "row", justifyContent: "space-between", width: "100%" }}>
                    <TextInput 
                      style={{ width: "48%" }}
                      className="bg-white border border-slate-200 rounded-xl p-3 text-xs text-brand-dark"
                      placeholder="Year of Passing"
                      placeholderTextColor="#94A3B8"
                      keyboardType="numeric"
                      value={(education as any)[item.key].year}
                      onChangeText={(val) => setEducation({
                        ...education,
                        [item.key]: { ...(education as any)[item.key], year: val }
                      })}
                    />
                    <TextInput 
                      style={{ width: "48%" }}
                      className="bg-white border border-slate-200 rounded-xl p-3 text-xs text-brand-dark"
                      placeholder="Percentage %"
                      placeholderTextColor="#94A3B8"
                      keyboardType="numeric"
                      value={(education as any)[item.key].percentage}
                      onChangeText={(val) => setEducation({
                        ...education,
                        [item.key]: { ...(education as any)[item.key], percentage: val }
                      })}
                    />
                  </View>
                </View>
              ))}
            </View>
          </View>

          {/* 9. DOCUMENTS SUBMITTED (Fixed button clipping & text wrapping) */}
          <View className="bg-white rounded-[24px] p-5 md:p-6 shadow-sm border border-slate-100">
            <View className="flex-row items-center gap-2.5 mb-4 border-b border-slate-100 pb-3">
              <Upload size={18} color="#5B4FD1" />
              <Text className="text-xs md:text-sm font-black text-brand-dark uppercase tracking-wider">9. Documents Submitted (Upload)</Text>
            </View>

            <Text className="text-[11px] font-semibold text-brand-muted mb-3">
              PDF, JPG or PNG, up to 10 MB each. Items marked * are required.
            </Text>

            {/* who needs which document */}
            <View className="gap-2 mb-4">
              <View className="flex-row items-center justify-between bg-slate-50 px-3.5 py-2.5 rounded-xl border border-slate-200">
                <Text className="text-xs font-bold text-brand-dark flex-1 pr-2">I hold a Degree / Diploma</Text>
                <Switch value={degreeRequired} onValueChange={setIsDegreeHolder} disabled={degreeRequired && !isDegreeHolder}
                  trackColor={{ false: "#CBD5E1", true: "#5B4FD1" }} />
              </View>
              <View className="flex-row items-center justify-between bg-slate-50 px-3.5 py-2.5 rounded-xl border border-slate-200">
                <Text className="text-xs font-bold text-brand-dark flex-1 pr-2">I am joining as a Sales person</Text>
                <Switch value={licenceRequired} onValueChange={setIsSalesPerson} disabled={licenceRequired && !isSalesPerson}
                  trackColor={{ false: "#CBD5E1", true: "#5B4FD1" }} />
              </View>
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
              <View key={group.title} className="mb-4">
                <Text className="text-[10px] font-black text-brand-primary uppercase tracking-wider mb-2">{group.title}</Text>
                <View className="gap-2.5">
                  {group.docs.map((doc: any) => (
                    <DocRow
                      key={doc.key}
                      label={doc.label}
                      required={doc.required}
                      tag={doc.tag}
                      note={doc.note}
                      file={files[doc.key]}
                      onPick={() => handleFileUpload(doc.key)}
                    />
                  ))}
                </View>
              </View>
            ))}

            {/* extra course certificates: add one, then "Add another" */}
            <View>
              <Text className="text-[10px] font-black text-brand-primary uppercase tracking-wider mb-2">
                Extra Course Certificates (Optional)
              </Text>
              <View className="gap-2.5">
                {courseFiles.map((f, i) => (
                  <DocRow
                    key={`course-${i}`}
                    label={`Course Certificate ${i + 1}`}
                    required={false}
                    file={f}
                    onPick={() => handleCourseFile(i)}
                    onRemove={courseFiles.length > 1 || f ? () => removeCourseSlot(i) : undefined}
                  />
                ))}
                {(() => {
                  const canAdd = !!courseFiles[courseFiles.length - 1] && courseFiles.length < MAX_COURSE_FILES;
                  return (
                    <TouchableOpacity
                      onPress={() => canAdd && setCourseFiles([...courseFiles, null])}
                      disabled={!canAdd}
                      className={`py-3 rounded-xl items-center border ${canAdd ? "bg-indigo-50 border-indigo-100" : "bg-slate-50 border-slate-200"}`}
                    >
                      <Text className={`text-xs font-black ${canAdd ? "text-brand-primary" : "text-slate-400"}`}>
                        {courseFiles.length >= MAX_COURSE_FILES
                          ? `Maximum ${MAX_COURSE_FILES} certificates`
                          : "+ Add Another Certificate"}
                      </Text>
                    </TouchableOpacity>
                  );
                })()}
              </View>
            </View>
          </View>

          {/* 10. REFERENCE DETAILS (OPTIONAL) */}
          <View className="bg-white rounded-[24px] p-5 md:p-6 shadow-sm border border-slate-100">
            <View className="flex-row items-center gap-2.5 mb-4 border-b border-slate-100 pb-3">
              <User size={18} color="#5B4FD1" />
              <Text className="text-xs md:text-sm font-black text-brand-dark uppercase tracking-wider">10. Reference Details (Optional)</Text>
            </View>

            <View className="gap-4">
              <View className="flex-col md:flex-row gap-3">
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Referred Person Name</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="Name"
                    placeholderTextColor="#94A3B8"
                    value={formData.referenceName}
                    onChangeText={(val) => handleInputChange("referenceName", val)}
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Contact No</Text>
                  <TextInput 
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                    placeholder="Phone No"
                    placeholderTextColor="#94A3B8"
                    keyboardType="phone-pad"
                    value={formData.referenceContact}
                    onChangeText={(val) => handleInputChange("referenceContact", val)}
                  />
                </View>
              </View>
              <View>
                <Text className="text-[11px] font-bold text-brand-muted uppercase mb-1">Department</Text>
                <TextInput 
                  className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm text-brand-dark"
                  placeholder="Department"
                  placeholderTextColor="#94A3B8"
                  value={formData.referenceDepartment}
                  onChangeText={(val) => handleInputChange("referenceDepartment", val)}
                />
              </View>
            </View>
          </View>

          {/* 11. EMPLOYEE DECLARATION & SUBMISSION CHECKBOX */}
          <View className="bg-white rounded-[24px] p-5 md:p-6 shadow-sm border border-slate-100 gap-4">
            <View className="flex-row items-center gap-2.5 border-b border-slate-100 pb-3">
              <FileText size={18} color="#5B4FD1" />
              <Text className="text-xs md:text-sm font-black text-brand-dark uppercase tracking-wider">11. Employee Declaration</Text>
            </View>

            <Text className="text-xs text-slate-600 leading-relaxed">
              I hereby declare that the information provided by me is true and accurate to the best of my knowledge. Any false information may lead to termination of employment without notice.
            </Text>

            <TouchableOpacity 
              onPress={() => setDeclarationAccepted(!declarationAccepted)}
              className="flex-row items-center gap-3 bg-indigo-50/60 p-4 rounded-2xl border border-indigo-100"
            >
              {declarationAccepted ? (
                <CheckSquare size={20} color="#5B4FD1" />
              ) : (
                <Square size={20} color="#94A3B8" />
              )}
              <Text className="text-xs font-bold text-brand-dark flex-1 leading-snug">
                I have checked all my details carefully and confirm they are correct.
              </Text>
            </TouchableOpacity>

            <TouchableOpacity 
              onPress={handleSubmitForm}
              disabled={loading}
              activeOpacity={0.85}
              className={`rounded-2xl py-4 items-center shadow-lg mt-2 ${declarationAccepted ? "bg-brand-primary shadow-indigo-900/30" : "bg-slate-300 shadow-none"}`}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-xs md:text-sm font-black text-white uppercase tracking-widest">
                  Submit For Verification
                </Text>
              )}
            </TouchableOpacity>
          </View>

        </View>
      </ScrollView>
    </SafeAreaView>
  );
}