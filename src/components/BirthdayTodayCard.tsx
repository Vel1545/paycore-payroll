// Home screen strip, all day: "Today's birthdays" + Wish button (opens Celebrations). Hidden when nobody has a birthday.
import React from "react";
import { TouchableOpacity, View } from "react-native";
import { Text } from "./ui/AppText";
import { finish, RADIUS } from "../theme/finish";
import { Cake } from "lucide-react-native";
import { useBirthdaysToday, joinNames } from "../utils/useBirthdaysToday";
import { useHomeTheme } from "../theme/homeTheme";

type Props = { empId?: string | null; onOpen: () => void };

export default function BirthdayTodayCard({ empId, onOpen }: Props) {
  const { data } = useBirthdaysToday(empId);
  const t = useHomeTheme();
  const f = finish(t);
  if (!data || data.people.length === 0) return null;

  const meId = (empId || "").toUpperCase();
  const isMe = data.people.some((p) => p.empId.toUpperCase() === meId);
  const onlyMe = isMe && data.people.length === 1;
  const names = joinNames(data.people.map((p) => (p.empId.toUpperCase() === meId ? `${p.name} (you)` : p.name)));

  return (
    <View
      className="flex-row items-center"
      style={[{ backgroundColor: t.card, borderRadius: RADIUS.card, padding: 14, gap: 12 }, f.card]}
    >
      <View style={{ width: 46, height: 46, borderRadius: RADIUS.tile, backgroundColor: t.accentSoft }} className="items-center justify-center">
        <Cake size={23} color={t.accentText} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14, fontWeight: "700", color: t.dark }} numberOfLines={2}>
          {onlyMe ? "Happy birthday to you!" : `${names}'s ${data.people.length === 1 ? "birthday" : "birthdays"}`}
        </Text>
        <Text style={{ fontSize: 12, fontWeight: "500", color: t.low, marginTop: 3 }}>
          {onlyMe ? "Your team is wishing you today" : "Wishes open only today"}
        </Text>
      </View>
      <TouchableOpacity
        onPress={onOpen}
        activeOpacity={0.8}
        style={{ height: 36, paddingHorizontal: 14, borderRadius: RADIUS.pill, backgroundColor: t.cardTint, justifyContent: "center" }}
      >
        <Text style={{ fontSize: 12.5, fontWeight: "700", color: t.primary }}>{onlyMe ? "See wishes" : "Wish"}</Text>
      </TouchableOpacity>
    </View>
  );
}
