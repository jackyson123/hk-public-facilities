// 香港郵筒偵探王 — check-in collection, stored permanently on device.
const KEY = "hk-postbox-detective-v1";

export interface DetectiveState {
  /** facility ids checked in */
  visited: string[];
  /** districtZh per visited id, for district progress */
  districts: Record<string, string>;
  /** YYYY-MM-DD (HK) of last check-in, for streak */
  lastDay: string | null;
  streak: number;
  points: number;
}

const EMPTY: DetectiveState = { visited: [], districts: {}, lastDay: null, streak: 0, points: 0 };

export function hkToday(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Hong_Kong" });
}

export function getDetective(): DetectiveState {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...EMPTY, ...JSON.parse(raw) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

function save(s: DetectiveState): DetectiveState {
  localStorage.setItem(KEY, JSON.stringify(s));
  return s;
}

/** Check in at a postbox. +100 first visit, +20 district-first bonus. */
export function checkIn(id: string, districtZh: string): { state: DetectiveState; gained: number; isNew: boolean } {
  const s = getDetective();
  if (s.visited.includes(id)) return { state: s, gained: 0, isNew: false };
  const today = hkToday();
  const yesterday = hkToday(new Date(Date.now() - 86400000));
  const streak = s.lastDay === today ? s.streak : s.lastDay === yesterday ? s.streak + 1 : 1;
  const districtFirst = !Object.values(s.districts).includes(districtZh);
  const gained = 100 + (districtFirst ? 20 : 0);
  const next: DetectiveState = {
    visited: [...s.visited, id],
    districts: { ...s.districts, [id]: districtZh },
    lastDay: today,
    streak,
    points: s.points + gained,
  };
  return { state: save(next), gained, isNew: true };
}

export function resetDetective(): DetectiveState {
  return save(EMPTY);
}

export const BADGES: { need: number; zh: string; en: string; emoji: string }[] = [
  { need: 1, zh: "初出茅廬", en: "First Post", emoji: "✉️" },
  { need: 5, zh: "街坊郵差", en: "Neighbourhood Postie", emoji: "📬" },
  { need: 10, zh: "郵筒獵人", en: "Postbox Hunter", emoji: "🔍" },
  { need: 25, zh: "地區偵探", en: "District Detective", emoji: "🗺️" },
  { need: 50, zh: "郵筒達人", en: "Postbox Master", emoji: "🏅" },
  { need: 100, zh: "全港郵王", en: "HK Post King", emoji: "👑" },
];

/** Deterministic daily mission district from the date. */
export function dailyMissionDistrict(districts: string[], now = new Date()): string {
  const seed = hkToday(now).split("-").reduce((a, n) => a * 31 + parseInt(n, 10), 7);
  return districts[Math.abs(seed) % districts.length];
}
