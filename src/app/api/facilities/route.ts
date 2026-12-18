import { NextResponse } from "next/server";

export const revalidate = 3600;

type Fac = {
  id: string;
  type: string;
  nameZh: string;
  nameEn: string;
  addressZh: string;
  addressEn: string;
  lat: number;
  lng: number;
  districtZh: string;
  districtEn: string;
  openHours?: string;
  openHoursEn?: string;
  openSchedule?: string;
  openScheduleByDay?: Record<number, string>;
  busyHours?: string;
  busyHoursEn?: string;
  remarks?: string;
  remarksEn?: string;
  code?: string;
  accessible?: boolean;
  source?: string;
  chargerTypes?: string[];
  boxNo?: string;
  weekdayCollectionTime?: string;
  saturdayCollectionTime?: string;
  regionZh?: string;
};

function parseCoord(s: string): { lat: number; lng: number } | null {
  // supports "22.42306N,113.92585E" or "22.283733,114.151492"
  const cleaned = s.replace(/[NSEW]/gi, "").trim();
  const parts = cleaned.split(/[,;\s]+/).filter(Boolean);
  if (parts.length < 2) return null;
  let lat = parseFloat(parts[0]);
  let lng = parseFloat(parts[1]);
  if (s.toUpperCase().includes("S")) lat = -Math.abs(lat);
  if (s.toUpperCase().includes("W")) lng = -Math.abs(lng);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
  // Hong Kong sanity
  if (lat < 22 || lat > 23 || lng < 113.5 || lng > 114.5) return null;
  return { lat, lng };
}

async function fetchFehdToilets(): Promise<Fac[]> {
  const res = await fetch("https://www.fehd.gov.hk/english/map/fehd_map_e.xml", {
    next: { revalidate: 3600 },
    headers: { "User-Agent": "HK-Public-Facilities/1.2" },
  });
  if (!res.ok) return [];
  const xml = await res.text();
  const mapBlocks = xml.match(/<map>[\s\S]*?<\/map>/gi) || [];
  const districtMap: Record<string, { zh: string; en: string }> = {
    CW: { zh: "中西區", en: "Central and Western" },
    E: { zh: "東區", en: "Eastern" },
    S: { zh: "南區", en: "Southern" },
    Wch: { zh: "灣仔區", en: "Wan Chai" },
    Is: { zh: "離島區", en: "Islands" },
    YT: { zh: "油尖旺區", en: "Yau Tsim Mong" },
    MK: { zh: "油尖旺區", en: "Yau Tsim Mong" },
    SSP: { zh: "深水埗區", en: "Sham Shui Po" },
    KC: { zh: "九龍城區", en: "Kowloon City" },
    WTS: { zh: "黃大仙區", en: "Wong Tai Sin" },
    KT: { zh: "觀塘區", en: "Kwun Tong" },
    TW: { zh: "荃灣區", en: "Tsuen Wan" },
    TM: { zh: "屯門區", en: "Tuen Mun" },
    YL: { zh: "元朗區", en: "Yuen Long" },
    N: { zh: "北區", en: "North" },
    TP: { zh: "大埔區", en: "Tai Po" },
    ST: { zh: "沙田區", en: "Sha Tin" },
    SK: { zh: "西貢區", en: "Sai Kung" },
    KwT: { zh: "葵青區", en: "Kwai Tsing" },
  };
  const out: Fac[] = [];
  for (const block of mapBlocks) {
    const get = (tag: string) => {
      const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "i"));
      return m ? m[1].trim().replace(/&amp;/g, "&") : "";
    };
    const mapType = get("map_type").toLowerCase();
    if (!mapType.includes("toilet")) continue;
    const coord = get("map_coordinate");
    const c = parseCoord(coord);
    if (!c) continue;
    const id = `fehd-${get("mapID") || `${c.lat}-${c.lng}`}`;
    const d = districtMap[get("districtID")] || { zh: "香港", en: "Hong Kong" };
    const nameEn = get("name_e") || "Public Toilet";
    const nameZh = get("name_c") || get("name_e") || "公廁";
    const openHr = get("openHr_e") || get("openHr_c") || "";
    const openSchedule =
      openHr.toLowerCase().includes("24") || openHr.includes("全日") ? "24h" : openHr || undefined;
    out.push({
      id,
      type: "toilet",
      nameZh,
      nameEn,
      addressZh: get("address_c") || get("address_e"),
      addressEn: get("address_e") || get("address_c"),
      lat: c.lat,
      lng: c.lng,
      districtZh: d.zh,
      districtEn: d.en,
      openHours: openHr || undefined,
      openSchedule,
      remarks: (() => {
        const r = get("remarks_e") || get("remarks_c");
        return r && r !== "N/A" ? r : undefined;
      })(),
      accessible:
        nameEn.toLowerCase().includes("accessible") ||
        nameZh.includes("暢通") ||
        nameZh.includes("無障礙"),
      source: "FEHD",
    });
  }
  return out;
}

// Proper CSV parser: quoted fields may contain commas and newlines.
// The EPD header itself spans several physical lines inside quotes, so
// splitting the file on "\n" first misaligns every column (water count 0).
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQ = false;
      } else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") {
      row.push(cur.trim());
      cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur.trim());
      cur = "";
      if (row.some((c) => c)) rows.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(cur.trim());
  if (row.some((c) => c)) rows.push(row);
  return rows;
}

async function fetchEpdWater(): Promise<Fac[]> {
  const res = await fetch("https://www.epd.gov.hk/datagovhk/EPD_Water_Dispenser_Eng.csv", {
    next: { revalidate: 3600 },
    headers: { "User-Agent": "HK-Public-Facilities/1.3" },
  });
  if (!res.ok) return [];
  const text = await res.text();
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const headerIdx = rows.findIndex((r) =>
    r.some((c) => c.toLowerCase().includes("latitude")),
  );
  if (headerIdx < 0) return [];
  const cols = rows[headerIdx].map((c) => c.replace(/\s+/g, " ").trim().toLowerCase());
  const idx = (names: string[]) => {
    for (const n of names) {
      const i = cols.findIndex((c) => c.includes(n));
      if (i >= 0) return i;
    }
    return -1;
  };
  const iName = idx(["name of building", "name"]);
  const iStreet = idx(["street"]);
  const iDistrict = idx(["district"]);
  const iRegion = idx(["region"]);
  const iLoc = idx(["location of water"]);
  const iLat = idx(["latitude"]);
  const iLng = idx(["longitude"]);
  const iFrom = idx(["service hours (from)", "from"]);
  const iTo = idx(["service hours (to)", "to"]);
  const iType = idx(["type of water"]);
  const out: Fac[] = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.length < 5) continue;
    const latRaw = iLat >= 0 ? row[iLat] : "";
    const lngRaw = iLng >= 0 ? row[iLng] : "";
    const c = parseCoord(`${latRaw},${lngRaw}`);
    if (!c) continue;
    const name = (iName >= 0 ? row[iName] : "") || "Water Dispenser";
    const street = iStreet >= 0 ? row[iStreet] : "";
    const district = iDistrict >= 0 ? row[iDistrict] : "";
    const region = iRegion >= 0 ? row[iRegion] : "";
    const loc = iLoc >= 0 ? row[iLoc] : "";
    const from = iFrom >= 0 ? row[iFrom] : "";
    const to = iTo >= 0 ? row[iTo] : "";
    const wtype = iType >= 0 ? row[iType] : "";
    const hours =
      from && to ? `${from}-${to}` : from || to || undefined;
    out.push({
      id: `epd-water-${c.lat.toFixed(5)}-${c.lng.toFixed(5)}-${i}`,
      type: "water",
      nameZh: name,
      nameEn: name,
      addressZh: [loc, street, district].filter(Boolean).join(", "),
      addressEn: [loc, street, district, region].filter(Boolean).join(", "),
      lat: c.lat,
      lng: c.lng,
      districtZh: district || region || "香港",
      districtEn: district || region || "Hong Kong",
      openHours: hours,
      openSchedule: hours,
      remarks: wtype || undefined,
      source: "EPD",
    });
  }
  return out;
}


async function fetchHkPostBoxes(): Promise<{ boxes: Fac[]; lastUpdateDate: string | null }> {
  const res = await fetch("https://www.hongkongpost.hk/opendata/street-box.json", {
    next: { revalidate: 86400 },
    headers: { "User-Agent": "HK-Public-Facilities/1.3" },
  });
  if (!res.ok) return { boxes: [], lastUpdateDate: null };
  const json = await res.json();
  const rows: Record<string, string>[] = Array.isArray(json?.data) ? json.data : [];
  const boxes: Fac[] = [];
  rows.forEach((r, i) => {
    const c = parseCoord(`${r.latitude},${r.longitude}`);
    if (!c) return;
    boxes.push({
      id: `hkpost-${r.boxNo || i}-${c.lat.toFixed(5)}-${c.lng.toFixed(5)}`,
      type: "postbox",
      nameZh: `郵筒 ${r.boxNo || ""}`.trim(),
      nameEn: `Post Box ${r.boxNo || ""}`.trim(),
      addressZh: r.locationTC || "",
      addressEn: r.locationEN || "",
      lat: c.lat,
      lng: c.lng,
      districtZh: r.districtTC || "香港",
      districtEn: r.districtEN || "Hong Kong",
      openHours: `平日最後收信 ${r.weekdayCollectionTime || "—"}${r.saturdayCollectionTime ? ` · 星期六 ${r.saturdayCollectionTime}` : " · 星期六無收信"}`,
      remarks: "星期日及公眾假期收信安排以郵筒標示為準",
      source: "Hongkong Post",
      boxNo: r.boxNo,
      weekdayCollectionTime: r.weekdayCollectionTime,
      saturdayCollectionTime: r.saturdayCollectionTime || undefined,
      regionZh: r.regionTC,
    });
  });
  return { boxes, lastUpdateDate: json?.lastUpdateDate || null };
}

// ---------- Hongkong Post: iPostal Station / iPostal Kiosk / Post Office ----------

const HKPOST_HEADERS = {
  // hongkongpost.hk returns 403 to requests without a browser-like User-Agent.
  "User-Agent": "Mozilla/5.0 (compatible; HK-Public-Facilities/1.4)",
};

const ZH_DAY = ["", "一", "二", "三", "四", "五", "六", "日"];
const EN_DAY = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function isHhmm(v?: string): boolean {
  return !!v && /^\d{2}:\d{2}$/.test(v);
}

/** "00:00"-"00:00" means all day; a "00:00" end time means midnight. */
function toRange(from?: string, to?: string): string | null {
  if (!isHhmm(from) || !isHhmm(to)) return null;
  if (from === "00:00" && to === "00:00") return "00:00-24:00";
  return `${from}-${to === "00:00" ? "24:00" : to}`;
}

function fmtRanges(value: string): string {
  return value
    .split(",")
    .map((r) => r.trim().replace("-", "–"))
    .join("、");
}

function fmtRangesEn(value: string): string {
  return value
    .split(",")
    .map((r) => r.trim().replace("-", "–"))
    .join(", ");
}

/** Turn a per-weekday map into a compact human label, grouping consecutive days. */
function summarizeByDay(byDay: Record<number, string>, lang: "zh" | "en"): string {
  const days = [1, 2, 3, 4, 5, 6, 7];
  const val = (d: number) => byDay[d] || "";
  if (days.every((d) => val(d) === "00:00-24:00")) {
    return lang === "zh" ? "24 小時開放" : "Open 24 hours";
  }
  if (days.every((d) => val(d) === val(1))) {
    if (!val(1)) return lang === "zh" ? "休息" : "Closed";
    const r = lang === "zh" ? fmtRanges(val(1)) : fmtRangesEn(val(1));
    return lang === "zh" ? `每日 ${r}` : `Daily ${r}`;
  }
  const groups: { days: number[]; v: string }[] = [];
  for (const d of days) {
    const v = val(d);
    const last = groups[groups.length - 1];
    if (last && last.v === v) last.days.push(d);
    else groups.push({ days: [d], v });
  }
  return groups
    .map((g) => {
      const first = g.days[0];
      const last = g.days[g.days.length - 1];
      let label: string;
      if (lang === "zh") {
        if (g.days.length === 1) label = `星期${ZH_DAY[first]}`;
        else if (g.days.length === 2) label = `星期${ZH_DAY[first]}、${ZH_DAY[last]}`;
        else label = `星期${ZH_DAY[first]}至${ZH_DAY[last]}`;
        return `${label} ${g.v ? fmtRanges(g.v) : "休息"}`;
      }
      if (g.days.length === 1) label = EN_DAY[first];
      else if (g.days.length === 2) label = `${EN_DAY[first]} & ${EN_DAY[last]}`;
      else label = `${EN_DAY[first]}–${EN_DAY[last]}`;
      return `${label} ${g.v ? fmtRangesEn(g.v) : "Closed"}`;
    })
    .join(" · ");
}

async function fetchHkpostJson(file: string): Promise<{ rows: Record<string, string>[]; updated: string | null }> {
  const res = await fetch(`https://www.hongkongpost.hk/opendata/${file}`, {
    next: { revalidate: 86400 },
    headers: HKPOST_HEADERS,
  });
  if (!res.ok) return { rows: [], updated: null };
  const json = await res.json();
  const rows: Record<string, string>[] = Array.isArray(json?.data) ? json.data : [];
  return { rows, updated: json?.lastUpdateDate || null };
}

/** Shared mapping for iPostal Station and iPostal Kiosk rows. */
function mapIPostal(
  rows: Record<string, string>[],
  kind: "ipostal" | "kiosk"
): Fac[] {
  const out: Fac[] = [];
  rows.forEach((r, i) => {
    const c = parseCoord(`${r.latitude},${r.longitude}`);
    if (!c) return;
    const code = kind === "ipostal" ? r.ipostalCode : r.apkCode;
    const byDay: Record<number, string> = {};
    const monToFri = toRange(r.normalOpenHourFm, r.normalOpenHourTo);
    const sat = toRange(r.saturdayOpenHourFm, r.saturdayOpenHourTo);
    const sun = toRange(r.sundayOpenHourFm, r.sundayOpenHourTo);
    for (const d of [1, 2, 3, 4, 5]) if (monToFri) byDay[d] = monToFri;
    if (sat) byDay[6] = sat;
    if (sun) byDay[7] = sun;
    const labelZh = kind === "ipostal" ? "智郵站" : "智郵寄";
    const labelEn = kind === "ipostal" ? "iPostal Station" : "iPostal Kiosk";
    const nearZh = r.nearByOfficeTC ? ` · 鄰近${r.nearByOfficeTC}` : "";
    const nearEn = r.nearByOfficeEN ? ` · near ${r.nearByOfficeEN}` : "";
    out.push({
      id: `hkpost-${kind}-${code || i}-${c.lat.toFixed(5)}-${c.lng.toFixed(5)}`,
      type: kind,
      nameZh: r.nameTC || `${labelZh} ${code || ""}`.trim(),
      nameEn: r.nameEN || `${labelEn} ${code || ""}`.trim(),
      addressZh: r.addressTC || "",
      addressEn: r.addressEN || "",
      lat: c.lat,
      lng: c.lng,
      districtZh: r.districtTC || "香港",
      districtEn: r.districtEN || "Hong Kong",
      openHours: summarizeByDay(byDay, "zh"),
      openHoursEn: summarizeByDay(byDay, "en"),
      openSchedule: monToFri || (sat ?? sun ?? undefined),
      openScheduleByDay: Object.keys(byDay).length ? byDay : undefined,
      remarks: `${labelZh}編號 ${code || "—"}${nearZh} · 公眾假期開放時間以香港郵政公布為準`,
      remarksEn: `${labelEn} code ${code || "—"}${nearEn} · Public holiday hours per Hongkong Post`,
      code: code || undefined,
      source: "Hongkong Post",
      regionZh: r.regionTC,
    });
  });
  return out;
}

function mapPostOffices(rows: Record<string, string>[]): Fac[] {
  const out: Fac[] = [];
  rows.forEach((r, i) => {
    const c = parseCoord(`${r.latitude},${r.longitude}`);
    if (!c) return;
    const openHour = (r as unknown as { openHour?: { dayOfWeekCode: string; timeFm: string; timeTo: string }[] }).openHour || [];
    const busyHour = (r as unknown as { busyHour?: { dayOfWeekCode: string; timeFm: string; timeTo: string }[] }).busyHour || [];
    const group = (items: { dayOfWeekCode: string; timeFm: string; timeTo: string }[]) => {
      const map: Record<number, string[]> = {};
      for (const it of items) {
        const day = parseInt(it.dayOfWeekCode, 10);
        const range = toRange(it.timeFm, it.timeTo);
        if (!day || !range) continue;
        (map[day] ||= []).push(range);
      }
      const byDay: Record<number, string> = {};
      for (const [d, ranges] of Object.entries(map)) byDay[Number(d)] = ranges.join(",");
      return byDay;
    };
    const openByDay = group(openHour);
    const busyByDay = group(busyHour);
    const hasBusy = Object.keys(busyByDay).length > 0;
    out.push({
      id: `hkpost-office-${r.officeCode || i}-${c.lat.toFixed(5)}-${c.lng.toFixed(5)}`,
      type: "postoffice",
      nameZh: r.nameTC || "郵政局",
      nameEn: r.nameEN || "Post Office",
      addressZh: r.addressTC || "",
      addressEn: r.addressEN || "",
      lat: c.lat,
      lng: c.lng,
      districtZh: r.districtTC || "香港",
      districtEn: r.districtEN || "Hong Kong",
      openHours: summarizeByDay(openByDay, "zh"),
      openHoursEn: summarizeByDay(openByDay, "en"),
      openSchedule: openByDay[1] || openByDay[2] || undefined,
      openScheduleByDay: Object.keys(openByDay).length ? openByDay : undefined,
      busyHours: hasBusy ? summarizeByDay(busyByDay, "zh") : undefined,
      busyHoursEn: hasBusy ? summarizeByDay(busyByDay, "en") : undefined,
      remarks: `郵政局編號 ${r.officeCode || "—"} · 公眾假期開放時間以香港郵政公布為準`,
      remarksEn: `Post Office code ${r.officeCode || "—"} · Public holiday hours per Hongkong Post`,
      code: r.officeCode || undefined,
      source: "Hongkong Post",
      regionZh: r.regionTC,
    });
  });
  return out;
}

export async function GET() {
  try {
    const [toilets, water, post, ipostalRaw, kioskRaw, officeRaw] = await Promise.all([
      fetchFehdToilets().catch(() => [] as Fac[]),
      fetchEpdWater().catch(() => [] as Fac[]),
      fetchHkPostBoxes().catch(() => ({ boxes: [] as Fac[], lastUpdateDate: null })),
      fetchHkpostJson("ipostal-station.json").catch(() => ({ rows: [], updated: null })),
      fetchHkpostJson("ipostal-kiosk.json").catch(() => ({ rows: [], updated: null })),
      fetchHkpostJson("post-office.json").catch(() => ({ rows: [], updated: null })),
    ]);

    const ipostal = mapIPostal(ipostalRaw.rows, "ipostal");
    const kiosk = mapIPostal(kioskRaw.rows, "kiosk");
    const postoffices = mapPostOffices(officeRaw.rows);

    return NextResponse.json({
      updatedAt: new Date().toISOString(),
      counts: {
        toilet: toilets.length,
        water: water.length,
        postbox: post.boxes.length,
        ipostal: ipostal.length,
        kiosk: kiosk.length,
        postoffice: postoffices.length,
      },
      facilities: [...toilets, ...water, ...post.boxes, ...ipostal, ...kiosk, ...postoffices],
      postboxLastUpdateDate: post.lastUpdateDate,
      postalLastUpdateDate: {
        ipostal: ipostalRaw.updated,
        kiosk: kioskRaw.updated,
        postoffice: officeRaw.updated,
      },
      sources: {
        toilet: toilets.length ? "FEHD" : null,
        water: water.length ? "EPD" : null,
        postbox: post.boxes.length ? "Hongkong Post" : null,
        ipostal: ipostal.length ? "Hongkong Post" : null,
        kiosk: kiosk.length ? "Hongkong Post" : null,
        postoffice: postoffices.length ? "Hongkong Post" : null,
      },
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Failed to load facilities" }, { status: 500 });
  }
}
