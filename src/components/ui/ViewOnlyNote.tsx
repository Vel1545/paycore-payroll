// Shown on a page the person may open but not change (Company Settings > Modules & Access: VIEW).
import React from "react";
import { Text, View } from "react-native";
import { Eye } from "lucide-react-native";

export default function ViewOnlyNote({ text }: { text?: string }) {
  return (
    <View className="flex-row items-center bg-brand-cardTint border border-brand-border rounded-xl px-3 py-2.5 mb-3">
      <Eye size={14} color="#5B4FD1" />
      <Text className="text-[11px] font-bold text-brand-muted ml-2 flex-1">
        {text ?? "View only. Your role can see this page but not change it. Ask your admin if you need to make changes."}
      </Text>
    </View>
  );
}

/** Message for a save that was blocked because the role only has VIEW access. */
export const VIEW_ONLY_MSG = "Your role can view this page but not change it.";
