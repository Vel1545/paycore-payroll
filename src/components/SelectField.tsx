// A dropdown box: tap it to open a list with a search box and pick one value.
// allowCustom: when the search finds nothing, a "Use '<typed text>'" row lets the user keep their own value
// (e.g. a district that is not in the list). A saved value that is not in the list is still shown and kept.
import React, { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, Text, TextInput, TouchableOpacity, View, StyleProp, ViewStyle } from "react-native";
import { Check, ChevronDown, Search, X } from "lucide-react-native";

import { themeColor } from "../theme/brandTheme";
export default function SelectField({
  value,
  onChange,
  options,
  placeholder = "Select",
  title,
  allowCustom = false,
  searchable,
  disabled = false,
  clearable = false,
  boxClassName = "bg-brand-canvas border border-brand-border rounded-xl p-3",
  textClassName = "text-xs font-bold text-brand-dark",
  style,
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
  placeholder?: string;
  /** heading of the list */
  title?: string;
  allowCustom?: boolean;
  /** default: on when there are more than 8 options */
  searchable?: boolean;
  disabled?: boolean;
  clearable?: boolean;
  boxClassName?: string;
  textClassName?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const showSearch = searchable ?? options.length > 8;
  const current = String(value || "").trim();

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? options.filter((o) => o.toLowerCase().includes(t)) : options;
  }, [q, options]);
  const typed = q.trim();
  const canUseTyped = allowCustom && typed.length > 0 && !options.some((o) => o.toLowerCase() === typed.toLowerCase());

  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
    setQ("");
  };

  return (
    <>
      <TouchableOpacity
        onPress={() => !disabled && setOpen(true)}
        activeOpacity={0.7}
        disabled={disabled}
        className={boxClassName}
        style={[{ flexDirection: "row", alignItems: "center", opacity: disabled ? 0.55 : 1 }, style]}
        accessibilityRole="button"
        accessibilityLabel={`${title || placeholder}: ${current || "not selected"}`}
      >
        <Text className={textClassName} style={[{ flex: 1 }, current ? null : { color: themeColor.low }]} numberOfLines={1}>
          {current || placeholder}
        </Text>
        {clearable && current && !disabled ? (
          <TouchableOpacity onPress={() => onChange("")} hitSlop={8} accessibilityLabel="Clear" style={{ marginRight: 6 }}>
            <X size={14} color={themeColor.low} />
          </TouchableOpacity>
        ) : null}
        <ChevronDown size={16} color={themeColor.primary} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 20 }}>
          <Pressable
            onPress={() => setOpen(false)}
            accessibilityLabel="Close list"
            style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(31,27,61,0.45)" }}
          />
          <View
            style={{
              width: "100%",
              maxWidth: 420,
              maxHeight: "80%",
              backgroundColor: "#FFFFFF",
              borderRadius: 20,
              overflow: "hidden",
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", padding: 16, borderBottomWidth: 1, borderBottomColor: themeColor.cardTint }}>
              <Text style={{ flex: 1, fontSize: 15, fontWeight: "900", color: themeColor.dark }}>{title || placeholder}</Text>
              <TouchableOpacity onPress={() => setOpen(false)} hitSlop={8} accessibilityLabel="Close">
                <X size={18} color={themeColor.muted} />
              </TouchableOpacity>
            </View>

            {showSearch || allowCustom ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  margin: 12,
                  paddingHorizontal: 12,
                  borderWidth: 1,
                  borderColor: themeColor.border,
                  borderRadius: 12,
                  backgroundColor: themeColor.canvas,
                }}
              >
                <Search size={14} color={themeColor.low} />
                <TextInput
                  value={q}
                  onChangeText={setQ}
                  placeholder={allowCustom ? "Search or type a name" : "Search"}
                  placeholderTextColor={themeColor.low}
                  autoFocus
                  style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 8, fontSize: 13, fontWeight: "700", color: themeColor.dark }}
                />
              </View>
            ) : null}

            <FlatList
              data={shown}
              keyExtractor={(o) => o}
              keyboardShouldPersistTaps="handled"
              ListHeaderComponent={
                canUseTyped ? (
                  <TouchableOpacity
                    onPress={() => pick(typed)}
                    style={{ paddingVertical: 13, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: themeColor.line }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: "800", color: themeColor.primary }}>Use "{typed}"</Text>
                  </TouchableOpacity>
                ) : null
              }
              ListEmptyComponent={
                canUseTyped ? null : (
                  <Text style={{ padding: 16, fontSize: 12, fontWeight: "700", color: themeColor.low }}>No match.</Text>
                )
              }
              renderItem={({ item }) => {
                const on = item.toLowerCase() === current.toLowerCase();
                return (
                  <TouchableOpacity
                    onPress={() => pick(item)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      paddingVertical: 13,
                      paddingHorizontal: 16,
                      borderBottomWidth: 1,
                      borderBottomColor: themeColor.line,
                      backgroundColor: on ? themeColor.cardTint : "#FFFFFF",
                    }}
                  >
                    <Text style={{ flex: 1, fontSize: 13, fontWeight: on ? "900" : "700", color: on ? themeColor.primary : themeColor.dark }}>{item}</Text>
                    {on ? <Check size={16} color={themeColor.primary} /> : null}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}
