import React, { useState, useMemo } from "react";
import { 
  View, 
  Pressable,
  TouchableOpacity, 
  TextInput, 
  ScrollView, 
  Alert, 
  Platform
} from "react-native";
import {
  ChevronLeft,
  FileSpreadsheet,
  Percent,
  Clock,
  Calculator,
  IndianRupee,
  Layers,
  ShieldCheck,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import ScreenContainer from "../components/ScreenContainer";
import ReportsHub from "../components/reportsHub/ReportsHub";
import SalaryStructureCard from "../components/salaryRules/SalaryStructureCard";
import ShiftEngine from "../components/shiftEngine/ShiftEngine";
import DeductionRules from "../components/salaryRules/DeductionRules";
import { useResponsive } from "../hooks/useResponsive";
import { formatINR } from "../utils/currency";
import { AccessFeature, canEdit, canView, useAccessVersion } from "../services/Access";
import ViewOnlyNote from "../components/ui/ViewOnlyNote";

type TabId = "reports" | "shifts" | "salCalc" | "deductions" | "payslipConfig";

interface AdminReportsScreenProps {
  navigation: any;
}

export default function AdminReportsScreen({ navigation }: AdminReportsScreenProps) {
  const { isWebDesktop } = useResponsive();
  const accessVersion = useAccessVersion();
  // Company Settings > Modules & Access: a tab is shown when the person may at least view its feature;
  // with VIEW only, the rule editors inside open read only (they check canEdit themselves)
  const mayEditPayslip = canEdit("PAYROLL_RULES");
  const visibleTabs = useMemo(
    () =>
      ([
        { id: "reports", label: "Reports Hub", icon: FileSpreadsheet, feature: "REPORTS" },
        { id: "salCalc", label: "Salary Calc", icon: Calculator, feature: "PAYROLL_RULES" },
        { id: "shifts", label: "Shift Schedule", icon: Clock, feature: "SHIFT_MANAGEMENT" },
        { id: "deductions", label: "Deductions", icon: Percent, feature: "PAYROLL_RULES" },
        { id: "payslipConfig", label: "Payslip Format", icon: Layers, feature: "PAYROLL_RULES" },
      ] as { id: TabId; label: string; icon: any; feature: AccessFeature }[]).filter((t) => canView(t.feature)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accessVersion]
  );
  const [activeTab, setActiveTab] = useState<TabId>(visibleTabs[0]?.id ?? "reports");

  // Salary Deduction Percentage Configs
  const [pfPercent, setPfPercent] = useState("12.0");
  const [tdsBasePercent, setTdsBasePercent] = useState("10.0");
  const [healthInsuranceDeduction, setHealthInsuranceDeduction] = useState("80.00");
  const [lopMultiplier, setLopMultiplier] = useState("1.0");

  // Payslip Layout Configs
  const [companyHeader, setCompanyHeader] = useState("PayCore Global Technologies Inc.");
  const [authorizedSignatory, setAuthorizedSignatory] = useState("HR Operations Director");
  const [showYtdTotals, setShowYtdTotals] = useState(true);
  const [showEmployerPfMatch, setShowEmployerPfMatch] = useState(true);
  const [showTaxDeclarationNotes, setShowTaxDeclarationNotes] = useState(true);

  // ==========================================
  // Salary Calculation Simulator State
  // ==========================================
  const [calcMode, setCalcMode] = useState<"MONTHLY" | "DAY_WISE" | "WEEKLY">("MONTHLY");
  const [calcBasicSalary, setCalcBasicSalary] = useState("3200");
  const [totalMonthDays, setTotalMonthDays] = useState("30");
  const [workedDays, setWorkedDays] = useState("30");
  const [workedWeeks, setWorkedWeeks] = useState("4");
  const [allowancesRate, setAllowancesRate] = useState("600");
  const [overtimeHours, setOvertimeHours] = useState("0");
  const [otHourlyRate, setOtHourlyRate] = useState("20");

  // Dynamic Salary Calculations
  const calculatedSalary = useMemo(() => {
    const basic = parseFloat(calcBasicSalary) || 0;
    const mDays = parseFloat(totalMonthDays) || 30;
    const wDays = parseFloat(workedDays) || 0;
    const wWeeks = parseFloat(workedWeeks) || 0;
    const allow = parseFloat(allowancesRate) || 0;
    const otHrs = parseFloat(overtimeHours) || 0;
    const otRate = parseFloat(otHourlyRate) || 0;

    const dailyRate = mDays > 0 ? basic / mDays : 0;
    const weeklyRate = (basic * 12) / 52;

    let earnedBasic = basic;
    if (calcMode === "DAY_WISE") {
      earnedBasic = dailyRate * wDays;
    } else if (calcMode === "WEEKLY") {
      earnedBasic = weeklyRate * wWeeks;
    }

    const otPay = otHrs * otRate;
    const grossSalary = earnedBasic + allow + otPay;

    const pfRate = parseFloat(pfPercent) / 100 || 0.12;
    const tdsRate = parseFloat(tdsBasePercent) / 100 || 0.10;
    const insurance = parseFloat(healthInsuranceDeduction) || 80;

    const pfAmount = earnedBasic * pfRate;
    const tdsAmount = grossSalary * tdsRate;
    const totalDeductions = pfAmount + tdsAmount + insurance;
    const netSalary = Math.max(0, grossSalary - totalDeductions);

    return {
      dailyRate,
      weeklyRate,
      earnedBasic,
      allowances: allow,
      otPay,
      grossSalary,
      pfAmount,
      tdsAmount,
      insurance,
      totalDeductions,
      netSalary,
    };
  }, [
    calcMode,
    calcBasicSalary,
    totalMonthDays,
    workedDays,
    workedWeeks,
    allowancesRate,
    overtimeHours,
    otHourlyRate,
    pfPercent,
    tdsBasePercent,
    healthInsuranceDeduction,
  ]);

  const [companyTaxId, setCompanyTaxId] = useState("US-9928192-A");
const [showPfUan, setShowPfUan] = useState(true);
const [showBankDetails, setShowBankDetails] = useState(true);
const [showOvertime, setShowOvertime] = useState(true);
const [showBonus, setShowBonus] = useState(true);
const [showYtd, setShowYtd] = useState(false); // Advanced MNC metric
const [showHrNotes, setShowHrNotes] = useState(true);
const [hrDisclaimerNote, setHrDisclaimerNote] = useState("For any discrepancies, please contact the HR department within 5 working days.");

  const handleSaveConfig = (sectionName: string) => {
    const msg = `${sectionName} settings have been saved and applied to upcoming payroll cycles.`;
    Platform.OS === "web" ? window.alert(msg) : Alert.alert("Configuration Saved", msg);
  };

  const wide = isWebDesktop;
  const bt = useBrand();
  const fin = finish(bt);
  const tabSpace = useTabBarSpace();
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("Home"));
  // the Reports Hub toolbar floats over the header; the other tabs start below it
  const floats = activeTab === "reports" && visibleTabs.some((t) => t.id === "reports");

  // ================= Header: title, badge, the five tabs =================
  const tabBar = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, alignSelf: wide ? "flex-start" : "stretch", marginTop: wide ? 22 : 18 }}
      contentContainerStyle={{ flexGrow: wide ? 0 : 1 }}>
      <View style={[{ flexDirection: "row", gap: 4, padding: 4, borderRadius: 15, flexGrow: 1 }, glass]}>
        {visibleTabs.map((tab) => {
          const Icon = tab.icon;
          const on = activeTab === tab.id;
          return (
            <Pressable
              key={tab.id}
              onPress={() => setActiveTab(tab.id as any)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              style={(s: any) => ({ height: 40, paddingHorizontal: 15, borderRadius: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
                backgroundColor: on ? "#FFFFFF" : s.hovered ? "rgba(255,255,255,0.12)" : "transparent" })}
            >
              <Icon size={15} color={on ? bt.hero : "rgba(255,255,255,0.85)"} />
              <Text style={{ fontSize: 13.5, fontWeight: on ? "800" : "700", color: on ? bt.hero : "#FFFFFF" }} numberOfLines={1}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
  const badge = (
    <View style={[{ height: 32, paddingHorizontal: 12, borderRadius: 999, flexDirection: "row", alignItems: "center", gap: 6 }, glass]}>
      <ShieldCheck size={14} color="#FFFFFF" />
      <Text style={{ fontSize: 12, fontWeight: "800", letterSpacing: 0.4, color: "#FFFFFF" }}>Admin engine</Text>
    </View>
  );
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>Reports & rules</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={1}>
        Workforce reports, payroll rules & shifts
      </Text>
    </View>
  );
  const backBtn = (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"
      style={(s: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass,
        s.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  );
  const hero = (
    <LinearGradient colors={fin.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
      style={wide
        ? { borderRadius: 28, paddingTop: 26, paddingBottom: floats ? 96 : 26, paddingHorizontal: 26, overflow: "hidden" }
        : { paddingTop: 14, paddingBottom: floats ? 84 : 24, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }}>
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      {wide ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          {backBtn}
          {heroTitle}
          {badge}
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {backBtn}
            <View style={{ flex: 1 }} />
            {badge}
          </View>
          <View style={{ marginTop: 16 }}>{heroTitle}</View>
        </>
      )}
      {visibleTabs.length > 0 ? tabBar : null}
    </LinearGradient>
  );

  const content = (
    <View style={{ marginTop: floats ? 0 : 18 }}>
      {/* ========================================================================= */}
      {/* TAB 1: SAL CALCULATION TAB (UNTOUCHED LOGIC & INPUTS)                     */}
      {/* ========================================================================= */}
      {activeTab === "salCalc" && (() => {
        const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: 24 }, fin.card];
        const label = { fontSize: 11, fontWeight: "800" as const, color: bt.muted, textTransform: "uppercase" as const, letterSpacing: 0.7, marginBottom: 7 };
        const inputBox = { flexDirection: "row" as const, alignItems: "center" as const, height: 46, paddingHorizontal: 14, borderRadius: 14, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, gap: 8 };
        const inputText = (color: string = bt.dark) => [{ flex: 1, minWidth: 0, height: 44, fontSize: 14, color, fontFamily: fontFamilyFor(bt.font, "800"), fontWeight: "normal" as const },
          Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null];
        const field = (title: string, value: string, onChange: (v: string) => void, opts: { color?: string; prefix?: React.ReactNode; suffix?: string } = {}) => (
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={label}>{title}</Text>
            <View style={inputBox}>
              {opts.prefix}
              <TextInput value={value} onChangeText={onChange} keyboardType="numeric" placeholderTextColor={bt.low} style={inputText(opts.color)} accessibilityLabel={title} />
              {opts.suffix ? <Text style={{ fontSize: 12.5, fontWeight: "700", color: bt.muted }}>{opts.suffix}</Text> : null}
            </View>
          </View>
        );
        const line = (title: string, value: string, color: string = bt.dark, last = false) => (
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 12, gap: 10, borderBottomWidth: last ? 0 : 1, borderBottomColor: alpha(bt.hero, 0.07) }}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: bt.muted, flex: 1 }}>{title}</Text>
            <Text style={{ fontSize: 13.5, fontWeight: "900", color }}>{value}</Text>
          </View>
        );
        const modes = [
          { id: "MONTHLY", label: wide ? "Monthly cycle" : "Monthly" },
          { id: "DAY_WISE", label: "Day-wise" },
          { id: "WEEKLY", label: "Weekly" },
        ];

        const inputs = (
          <View style={[card, { padding: wide ? 22 : 18, gap: 18 }]}>
            <View>
              <Text style={label}>Calculation mode</Text>
              <View style={{ flexDirection: "row", backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, borderRadius: 14, padding: 4, gap: 4 }}>
                {modes.map((m) => {
                  const on = calcMode === m.id;
                  return (
                    <TouchableOpacity key={m.id} onPress={() => setCalcMode(m.id as any)} accessibilityRole="button" accessibilityState={{ selected: on }}
                      style={[{ flex: 1, height: 38, paddingHorizontal: 6, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: on ? bt.primary : "transparent" }, on ? fin.primaryGlow : null]}>
                      <Text style={{ fontSize: 13, fontWeight: on ? "900" : "700", color: on ? "#FFFFFF" : bt.muted }} numberOfLines={1}>{m.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {field("Base monthly salary", calcBasicSalary, setCalcBasicSalary, { prefix: <IndianRupee size={15} color={bt.primary} /> })}

            {calcMode === "DAY_WISE" ? (
              <View style={{ flexDirection: "row", gap: 12 }}>
                {field("Month total days", totalMonthDays, setTotalMonthDays, { suffix: "days" })}
                {field("Payable attended days", workedDays, setWorkedDays, { color: bt.primary, suffix: "days" })}
              </View>
            ) : calcMode === "WEEKLY" ? (
              <View style={{ flexDirection: "row", gap: 12 }}>
                {field("Weeks payable", workedWeeks, setWorkedWeeks, { color: bt.primary, suffix: "wk" })}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={label}>Weekly rate</Text>
                  <View style={[inputBox, { backgroundColor: alpha(bt.primary, 0.06), borderColor: alpha(bt.primary, 0.18) }]}>
                    <Text style={{ fontSize: 14, fontWeight: "900", color: bt.primary }} numberOfLines={1}>{formatINR(calculatedSalary.weeklyRate, "always")} / wk</Text>
                  </View>
                </View>
              </View>
            ) : (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, backgroundColor: alpha(bt.primary, 0.06), borderWidth: 1, borderColor: alpha(bt.primary, 0.16) }}>
                <Calculator size={16} color={bt.primary} />
                <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "700", color: bt.muted, lineHeight: 18 }}>
                  Standard daily wage rate:{" "}
                  <Text style={{ fontWeight: "900", color: bt.primary }}>{formatINR(calculatedSalary.dailyRate, "always")} / day</Text>
                  {" "}(based on {totalMonthDays} days)
                </Text>
              </View>
            )}

            <View style={{ flexDirection: "row", gap: 12 }}>
              {field(wide ? "Allowances (HRA / special)" : "Allowances", allowancesRate, setAllowancesRate, { prefix: <IndianRupee size={14} color={bt.muted} /> })}
              {field("Overtime", overtimeHours, setOvertimeHours, { suffix: "hours" })}
            </View>
          </View>
        );

        const result = (
          <View style={{ gap: 14 }}>
            <LinearGradient colors={fin.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }}
              style={[{ borderRadius: 24, padding: 22, overflow: "hidden" }, fin.float]}>
              <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.26), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.4, y: 0.9 }}
                style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
              <Text style={{ fontSize: 11.5, fontWeight: "800", letterSpacing: 0.8, textTransform: "uppercase", color: "rgba(255,255,255,0.75)" }}>Take-home salary</Text>
              <Text style={{ fontSize: wide ? 36 : 32, fontWeight: "900", letterSpacing: -0.8, color: "#FFFFFF", marginTop: 6 }}>{formatINR(calculatedSalary.netSalary, "always")}</Text>
              <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
                <View style={{ flex: 1, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: "rgba(255,255,255,0.18)", backgroundColor: "rgba(255,255,255,0.10)" }}>
                  <Text style={{ fontSize: 11, fontWeight: "700", color: "rgba(255,255,255,0.72)" }}>Gross</Text>
                  <Text style={{ fontSize: 15, fontWeight: "900", color: "#FFFFFF", marginTop: 2 }} numberOfLines={1}>{formatINR(calculatedSalary.grossSalary, "always")}</Text>
                </View>
                <View style={{ flex: 1, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: "rgba(255,255,255,0.18)", backgroundColor: "rgba(255,255,255,0.10)" }}>
                  <Text style={{ fontSize: 11, fontWeight: "700", color: "rgba(255,255,255,0.72)" }}>Deductions</Text>
                  <Text style={{ fontSize: 15, fontWeight: "900", color: "#FFD3CF", marginTop: 2 }} numberOfLines={1}>-{formatINR(calculatedSalary.totalDeductions, "always")}</Text>
                </View>
              </View>
            </LinearGradient>

            <View style={[card, { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 6 }]}>
              <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark, marginBottom: 4 }}>How it is worked out</Text>
              {line("Computed basic pay", formatINR(calculatedSalary.earnedBasic, "always"))}
              {line("Fixed allowances", formatINR(calculatedSalary.allowances, "always"))}
              {calculatedSalary.otPay > 0 && line(`Overtime (${overtimeHours}h @ ${formatINR(otHourlyRate)}/h)`, `+${formatINR(calculatedSalary.otPay, "always")}`, "#15803D")}
              {line(`Employee PF (${pfPercent}%)`, `-${formatINR(calculatedSalary.pfAmount, "always")}`, "#C2352C")}
              {line(`TDS income tax (${tdsBasePercent}%)`, `-${formatINR(calculatedSalary.tdsAmount, "always")}`, "#C2352C")}
              {line("Health insurance", `-${formatINR(calculatedSalary.insurance, "always")}`, "#C2352C", true)}
            </View>
          </View>
        );

        return (
          <View style={{ paddingBottom: 24 }}>
            {/* Company rule: saved, used by real payroll */}
            <SalaryStructureCard wide={wide} />

            {/* What-if simulator below: local only, nothing is saved */}
            <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10, marginTop: 6, marginBottom: 12, paddingHorizontal: 2 }}>
              <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
                <Calculator size={16} color={bt.primary} />
              </View>
              <Text style={{ fontSize: 16, fontWeight: "900", color: bt.dark }}>What-if simulator</Text>
              <View style={{ height: 26, paddingHorizontal: 10, borderRadius: 999, justifyContent: "center", backgroundColor: alpha("#B45309", 0.1) }}>
                <Text style={{ fontSize: 11, fontWeight: "800", color: "#B45309" }}>Not saved · does not change payroll</Text>
              </View>
            </View>
            {wide ? (
              <View style={{ flexDirection: "row", gap: 18, alignItems: "flex-start" }}>
                <View style={{ flex: 1, minWidth: 0 }}>{inputs}</View>
                <View style={{ width: 430 }}>{result}</View>
              </View>
            ) : (
              <View style={{ gap: 14 }}>
                {inputs}
                {result}
              </View>
            )}
          </View>
        );
      })()}


{/* ========================================================================= */}
{/* TAB 2: REPORTS HUB - completed periods only; pending work links to its page */}
{/* ========================================================================= */}
{visibleTabs.length === 0 && (
  <View className="py-10 items-center">
    <Text className="text-sm font-black text-brand-dark">Nothing here for your role</Text>
    <Text className="text-xs text-brand-muted mt-1 text-center">
      Ask your admin to give your role access in Company Settings › Modules & Access.
    </Text>
  </View>
)}
{activeTab === "reports" && visibleTabs.some((t) => t.id === "reports") && (
  <View style={{ paddingBottom: 24 }}>
    <View className="max-w-5xl web:lg:max-w-page mx-auto w-full">
      <ReportsHub navigation={navigation} isDesktop={isWebDesktop} floatTop={isWebDesktop ? -66 : -60} />
    </View>
  </View>
)}

      {/* ========================================================================= */}
      {/* TAB 3: SHIFT ENGINE - templates + day / week / month roster (saved, used by attendance) */}
      {/* ========================================================================= */}
      {activeTab === "shifts" && (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }} className="flex-1">
          <ShiftEngine isDesktop={isWebDesktop} />
        </ScrollView>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: DEDUCTIONS - PF / ESI / PT / LOP rules, saved and used by payroll       */}
      {/* ========================================================================= */}
      {activeTab === "deductions" && (
        <View style={{ paddingBottom: 24 }}>
          <View className="max-w-5xl web:lg:max-w-page mx-auto w-full">
            <DeductionRules wide={isWebDesktop} />
          </View>
        </View>
      )}
      {/* ========================================================================= */}
      {/* TAB 5: PAYSLIP CONFIG TAB (UNTOUCHED LOGIC & INPUTS)                      */}
      {/* ========================================================================= */}
     {activeTab === "payslipConfig" && (
  <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }} className="flex-1">
    <View className="bg-white border border-brand-border rounded-3xl p-6 shadow-xs gap-6 mb-4">
      
      {/* Header Info */}
      <View className="flex-row justify-between items-center pb-3 border-b border-slate-100">
        <View>
          <Text className="text-sm font-black text-brand-dark">MNC Payslip Template & Parameter Builder</Text>
          <Text className="text-[10px] font-semibold text-brand-muted">Configure statutory fields, corporate identifiers, and salary head toggles</Text>
        </View>
        <Layers size={18} color="#5B4FD1" />
      </View>

      {/* SECTION 1: Corporate Identity & Signatory */}
      <View className="gap-3">
        <Text className="text-xs font-black text-brand-primary uppercase tracking-wider">1. Corporate Identity</Text>
        
        <View>
          <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">Company Legal Entity Title</Text>
          <TextInput 
            value={companyHeader} 
            onChangeText={setCompanyHeader}
            placeholder="e.g. PayCore Global Technologies Inc."
            className="bg-brand-canvas border border-brand-border rounded-xl p-3 text-xs font-bold text-brand-dark" 
          />
        </View>

        <View className="flex-row gap-3">
          <View className="flex-1">
            <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">Corporate Tax / EIN ID</Text>
            <TextInput 
              value={companyTaxId} 
              onChangeText={setCompanyTaxId}
              placeholder="e.g. XX-XXXXXXX"
              className="bg-brand-canvas border border-brand-border rounded-xl p-3 text-xs font-bold text-brand-dark" 
            />
          </View>
          <View className="flex-1">
            <Text className="text-[10px] font-bold text-brand-muted uppercase tracking-wider mb-1.5">Authorized Signatory Title</Text>
            <TextInput 
              value={authorizedSignatory} 
              onChangeText={setAuthorizedSignatory}
              placeholder="e.g. HR Operations Director"
              className="bg-brand-canvas border border-brand-border rounded-xl p-3 text-xs font-bold text-brand-dark" 
            />
          </View>
        </View>
      </View>

      {/* SECTION 2: MNC Mandatory Display Toggles (Add / Remove Params) */}
      <View className="gap-3 pt-2 border-t border-slate-100">
        <Text className="text-xs font-black text-brand-primary uppercase tracking-wider">2. Template Field Toggles (Add / Remove Params)</Text>
        <Text className="text-[10px] text-brand-muted">Enable or disable specific blocks to comply with regional MNC payroll requirements.</Text>

        {/* View, not <div>: a <div> crashes this tab on Android / iOS. Two columns on the desktop website, one on phones. */}
        <View className="flex-row flex-wrap gap-3 mt-1">
          {[
            { id: "showPfUan", label: "Statutory IDs (PF / UAN / Insurance)", state: showPfUan, setter: setShowPfUan },
            { id: "showBankDetails", label: "Bank Account & Routing Info", state: showBankDetails, setter: setShowBankDetails },
            { id: "showOvertime", label: "Overtime & Extra Hours Breakdown", state: showOvertime, setter: setShowOvertime },
            { id: "showBonus", label: "Performance Bonus & Incentives", state: showBonus, setter: setShowBonus },
            { id: "showYtd", label: "YTD (Year-to-Date) Earnings Summary", state: showYtd, setter: setShowYtd },
            { id: "showHrNotes", label: "Standard HR Policy Disclaimer Footnote", state: showHrNotes, setter: setShowHrNotes },
          ].map((toggle) => (
            <TouchableOpacity
              key={toggle.id}
              onPress={() => toggle.setter(!toggle.state)}
              style={{ width: isWebDesktop ? "48.5%" : "100%" }}
              className="flex-row items-center justify-between p-3 bg-brand-canvas border border-brand-border rounded-xl"
            >
              <Text className="text-xs font-bold text-brand-dark">{toggle.label}</Text>
              <View className={`w-5 h-5 rounded-md border items-center justify-center ${toggle.state ? "bg-brand-primary border-brand-primary" : "border-slate-300 bg-white"}`}>
                {toggle.state && <Text className="text-white text-xs font-black">✓</Text>}
              </View>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* SECTION 3: Standard Custom Footer / Disclaimer */}
      <View className="gap-3 pt-2 border-t border-slate-100">
        <Text className="text-xs font-black text-brand-primary uppercase tracking-wider">3. HR Footnote Note</Text>
        <TextInput 
          value={hrDisclaimerNote}
          onChangeText={setHrDisclaimerNote}
          multiline
          numberOfLines={3}
          placeholder="For any discrepancies, please contact HR within 5 working days."
          className="bg-brand-canvas border border-brand-border rounded-xl p-3 text-xs font-semibold text-brand-dark h-20 text-top"
        />
      </View>

      {/* Save Button (EDIT access only) */}
      {mayEditPayslip ? (
      <TouchableOpacity
        onPress={() => handleSaveConfig("MNC Payslip Template layout & parameters")}
        className="bg-brand-primary py-4 rounded-xl items-center mt-2 shadow-xs active:opacity-90"
      >
        <Text className="text-white font-black text-xs uppercase tracking-wider">Commit MNC Template Settings</Text>
      </TouchableOpacity>
      ) : (
        <ViewOnlyNote />
      )}

    </View>
  </ScrollView>
)}
    </View>
  );

  return (
    <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
      {wide ? (
        <ScreenContainer>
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
    </View>
  );
}
