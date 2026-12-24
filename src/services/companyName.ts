// The signed-in company's name (company_details.company_name, sent with the login "user" block).
// Saved on the device so the login header and the website's side menu can show it; components that
// show it subscribe so the name appears as soon as a login / background re-check brings it.
import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

export const COMPANY_NAME_KEY = "paycore_last_company_name";

let current: string | null = null;
const listeners = new Set<(v: string) => void>();

export async function getCompanyName(): Promise<string> {
  if (current !== null) return current;
  try {
    current = (await AsyncStorage.getItem(COMPANY_NAME_KEY)) || "";
  } catch {
    current = "";
  }
  return current;
}

export async function setCompanyName(name: string): Promise<void> {
  const v = name.trim();
  if (!v) return;
  current = v;
  listeners.forEach((l) => l(v));
  try {
    await AsyncStorage.setItem(COMPANY_NAME_KEY, v);
  } catch {
    /* storage problem: the name still shows for this session */
  }
}

/** The company name ("" until known). */
export function useCompanyName(): string {
  const [name, setName] = useState(current ?? "");
  useEffect(() => {
    let alive = true;
    getCompanyName().then((v) => alive && setName(v));
    listeners.add(setName);
    return () => {
      alive = false;
      listeners.delete(setName);
    };
  }, []);
  return name;
}
