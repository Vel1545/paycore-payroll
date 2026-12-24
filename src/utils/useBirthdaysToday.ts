import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { BASE_HOST } from "../constants/config";

// Today's birthdays from the Celebrations API (GET /api/celebrations -> birthdaysToday).
// Shared by the once-a-day popup (App.tsx) and the Home card, with a small cache so both make one call.
// The cache belongs to ONE signed-in employee: after logout + login as someone else (maybe another company)
// the old list is never shown, a new one is asked for.

export type BirthdayPerson = { empId: string; name: string; department?: string | null };
export type BirthdaysToday = { today: string; people: BirthdayPerson[] };

const TTL_MS = 10 * 60 * 1000;
let cache: { owner: string; at: number; data: BirthdaysToday } | null = null;
let inflight: { owner: string; p: Promise<BirthdaysToday | null> } | null = null;

const ownerKey = (empId?: string | null) => String(empId || "").trim().toUpperCase();

function localYmd(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function fresh(owner: string): boolean {
  return !!owner && !!cache && cache.owner === owner && Date.now() - cache.at < TTL_MS && cache.data.today === localYmd();
}

async function load(owner: string, force = false): Promise<BirthdaysToday | null> {
  if (!owner) return null;
  if (!force && fresh(owner)) return cache!.data;
  if (inflight && inflight.owner === owner) return inflight.p;
  const ticket = { owner } as { owner: string; p: Promise<BirthdaysToday | null> };
  ticket.p = (async () => {
    const mine = () => (cache && cache.owner === owner ? cache.data : null);
    try {
      const res = await fetch(`${BASE_HOST}/api/celebrations`, { cache: "no-store" });
      if (!res.ok) return mine();
      const j: any = await res.json();
      const people: BirthdayPerson[] = (Array.isArray(j?.birthdaysToday) ? j.birthdaysToday : [])
        .filter((p: any) => p?.empId)
        .map((p: any) => ({ empId: String(p.empId), name: String(p.name || p.empId), department: p.department ?? null }));
      const data: BirthdaysToday = { today: String(j?.today || localYmd()), people };
      cache = { owner, at: Date.now(), data };
      return data;
    } catch {
      return mine(); // offline: keep what we had for this same employee
    } finally {
      if (inflight === ticket) inflight = null;
    }
  })();
  inflight = ticket;
  return ticket.p;
}

/** Forget the list (call on logout). */
export function clearBirthdaysCache() {
  cache = null;
  inflight = null;
}

/** "Raju", "Raju and Priya", "Raju, Priya and Kumar", "Raju, Priya and 3 others" */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] || "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}

/** empId = the signed-in employee; nothing is loaded or shown without one. */
export function useBirthdaysToday(empId?: string | null) {
  const owner = ownerKey(empId);
  const [state, setState] = useState<{ owner: string; data: BirthdaysToday } | null>(
    fresh(owner) ? { owner, data: cache!.data } : null,
  );

  const refresh = useCallback(async (force = false) => {
    const d = await load(owner, force);
    if (d) setState({ owner, data: d });
  }, [owner]);

  useEffect(() => {
    if (!owner) return;
    refresh();
    // back in the app (maybe the next day): the cache decides whether to ask again
    const sub = AppState.addEventListener("change", (s) => s === "active" && refresh());
    return () => sub.remove();
  }, [owner, refresh]);

  // a list loaded for the previous employee is never returned
  const data = state && owner && state.owner === owner ? state.data : null;
  return { data, refresh };
}
