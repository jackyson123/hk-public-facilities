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
  /** Small bilingual attribute chips (water dispensers: units, type, temperature, indoor/outdoor) */
  tagsZh?: string[];
  tagsEn?: string[];
  code?: string;
  accessible?: boolean;
  source?: string;
  chargerTypes?: string[];
  boxNo?: string;
  weekdayCollectionTime?: string;
  saturdayCollectionTime?: string;
  regionZh?: string;
};

const UA = "Mozilla/5.0 (compatible; HK-Public-Facilities/1.5)";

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

/** Decode a CSV response that may be UTF-16LE (LCSD), UTF-8 with BOM (FEHD/WSD) or plain UTF-8. */
function decodeCsvBytes(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes).replace(/^\uFEFF/, "");
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  return new TextDecoder("utf-8").decode(bytes);
}

/**
 * LCSD ships every record wrapped in one pair of quotes with inner quotes doubled
 * ("…,""Kennedy Town Praya"",…"), i.e. a CSV inside a CSV. Parse the outer layer,
 * then the inner record. Embedded newlines survive because the outer quotes hold them.
 */
function parseLayeredCsv(text: string): string[][] {
  const outer = parseCsv(text);
  const rows: string[][] = [];
  for (const r of outer) {
    if (r.length === 1 && r[0].includes(",")) rows.push(...parseCsv(r[0]));
    else rows.push(r);
  }
  return rows;
}

// ---------- districts ----------

const DISTRICT_TABLE: { zh: string; en: string; keys: string[] }[] = [
  { zh: "中西區", en: "Central and Western", keys: ["central & western", "central and western", "中西", "中環"] },
  { zh: "灣仔區", en: "Wan Chai", keys: ["wan chai", "灣仔"] },
  { zh: "東區", en: "Eastern", keys: ["eastern", "東", "東區"] },
  { zh: "南區", en: "Southern", keys: ["southern", "南", "南區"] },
  { zh: "油尖旺區", en: "Yau Tsim Mong", keys: ["yau tsim mong", "yau tsim", "mong kok", "油尖", "旺角", "油尖旺"] },
  { zh: "深水埗區", en: "Sham Shui Po", keys: ["sham shui po", "深水埗", "深水涉"] },
  { zh: "九龍城區", en: "Kowloon City", keys: ["kowloon city", "九龍城"] },
  { zh: "黃大仙區", en: "Wong Tai Sin", keys: ["wong tai sin", "黃大仙"] },
  { zh: "觀塘區", en: "Kwun Tong", keys: ["kwun tong", "kowloon bay", "觀塘", "九龍灣"] },
  { zh: "葵青區", en: "Kwai Tsing", keys: ["kwai tsing", "葵青", "葵涌", "青衣"] },
  { zh: "荃灣區", en: "Tsuen Wan", keys: ["tsuen wan", "荃灣"] },
  { zh: "屯門區", en: "Tuen Mun", keys: ["tuen mun", "屯門"] },
  { zh: "元朗區", en: "Yuen Long", keys: ["yuen long", "tin shui wai", "元朗", "天水圍"] },
  { zh: "北區", en: "North", keys: ["north", "north district", "北區", "北"] },
  { zh: "大埔區", en: "Tai Po", keys: ["tai po", "大埔"] },
  { zh: "沙田區", en: "Sha Tin", keys: ["sha tin", "shatin", "shan tin", "沙田"] },
  { zh: "西貢區", en: "Sai Kung", keys: ["sai kung", "西貢", "將軍澳"] },
  { zh: "離島區", en: "Islands", keys: ["islands", "island", "離島", "大嶼山"] },
];

function districtKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/district$/i, "")
    .replace(/\s*區\s*$/, "")
    .replace(/　/g, "")
    .trim();
}

const DISTRICT_LOOKUP = new Map<string, { zh: string; en: string }>();
for (const d of DISTRICT_TABLE) {
  for (const k of d.keys) DISTRICT_LOOKUP.set(districtKey(k), { zh: d.zh, en: d.en });
}

function normalizeDistrict(rawZh: string, rawEn: string, fallback = { zh: "香港", en: "Hong Kong" }) {  for (const raw of [rawZh, rawEn]) {
    if (!raw) continue;
    const hit = DISTRICT_LOOKUP.get(districtKey(raw)) ?? DISTRICT_LOOKUP.get(districtKey(raw.replace(/涉/g, "埗")));
    if (hit) return hit;
  }
  if (rawZh || rawEn) return { zh: rawZh || fallback.zh, en: rawEn || fallback.en };
  return fallback;
}

/** FEHD XML uses short district codes (CW, Wch, KwT …) in <districtID>. */
const DISTRICT_BY_CODE: Record<string, { zh: string; en: string }> = {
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
  KwT: { zh: "葵青區", en: "Kwai Tsing" },
  N: { zh: "北區", en: "North" },
  TP: { zh: "大埔區", en: "Tai Po" },
  SK: { zh: "西貢區", en: "Sai Kung" },
  ST: { zh: "沙田區", en: "Sha Tin" },
  TM: { zh: "屯門區", en: "Tuen Mun" },
  YL: { zh: "元朗區", en: "Yuen Long" },
};

// ---------- FEHD public toilets (bilingual: English + Traditional Chinese XML) ----------

function xmlBlocks(xml: string): string[] {
  return xml.match(/<map>[\s\S]*?<\/map>/gi) || [];
}

function xmlGet(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "i"));
  if (!m) return "";
  return m[1]
    .trim()
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function mapById(xml: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of xmlBlocks(xml)) {
    const id = xmlGet(b, "mapID");
    if (id) out.set(id, b);
  }
  return out;
}

/** Fetch one URL, returning "" on any failure so one source cannot break the rest. */
async function fetchText(url: string, revalidate: number): Promise<string> {
  const res = await fetch(url, { next: { revalidate }, headers: { "User-Agent": UA } });
  if (!res.ok) return "";
  return res.text();
}

async function fetchFehdToilets(): Promise<Fac[]> {
  const [enXml, zhXml] = await Promise.all([
    fetchText("https://www.fehd.gov.hk/english/map/fehd_map_e.xml", 86400),
    fetchText("https://www.fehd.gov.hk/english/map/fehd_map_c.xml", 86400),
  ]);
  const en = mapById(enXml);
  const zh = mapById(zhXml);
  const ids = new Set<string>([...en.keys(), ...zh.keys()]);
  const out: Fac[] = [];
  for (const id of ids) {
    const eb = en.get(id) || "";
    const zb = zh.get(id) || "";
    const mapType = (xmlGet(eb, "map_type") || xmlGet(zb, "map_type")).toLowerCase();
    if (!mapType.includes("toilet")) continue;
    const c = parseCoord(xmlGet(eb, "map_coordinate") || xmlGet(zb, "map_coordinate"));
    if (!c) continue;
    const nameEn = xmlGet(eb, "name_e") || xmlGet(zb, "name_c");
    const nameZh = xmlGet(zb, "name_c") || nameEn;
    const code = xmlGet(eb, "districtID") || xmlGet(zb, "districtID");
    const d = DISTRICT_BY_CODE[code] || normalizeDistrict(xmlGet(zb, "districtID"), "");
    const openHrEn = xmlGet(eb, "openHr_e");
    const openHrZh = xmlGet(zb, "openHr_c");
    const openHr = openHrEn || openHrZh;
    const openSchedule =
      openHr.toLowerCase().includes("24") || openHr.includes("全日") || openHrZh.includes("24") ? "24h" : openHr || undefined;
    const remarksZh = xmlGet(zb, "remarks_c");
    const remarksEn = xmlGet(eb, "remarks_e");
    out.push({
      id: `fehd-${id}`,
      type: "toilet",
      nameZh,
      nameEn: nameEn || nameZh,
      addressZh: xmlGet(zb, "address_c") || xmlGet(eb, "address_e"),
      addressEn: xmlGet(eb, "address_e") || xmlGet(zb, "address_c"),
      lat: c.lat,
      lng: c.lng,
      districtZh: d.zh,
      districtEn: d.en,
      openHours: openHrZh || openHrEn || undefined,
      openHoursEn: openHrEn || openHrZh || undefined,
      openSchedule,
      remarks: remarksZh && remarksZh !== "N/A" ? remarksZh : undefined,
      remarksEn: remarksEn && remarksEn !== "N/A" ? remarksEn : undefined,
      accessible:
        nameEn.toLowerCase().includes("accessible") ||
        nameZh.includes("暢通") ||
        nameZh.includes("無障礙"),
      source: "FEHD",
    });
  }
  return out;
}

// ---------- water dispensers ----------
// One shared row shape so LCSD / FEHD / WSD / EPD can be merged and de-duplicated
// with the same rules: pins at the same coordinate become one pin carrying units,
// type, water temperature and indoor/outdoor as bilingual tags.

type WaterRow = {
  src: "LCSD" | "FEHD" | "WSD" | "EPD";
  nameZh: string;
  nameEn: string;
  streetZh: string;
  streetEn: string;
  districtZh: string;
  districtEn: string;
  placeZh: string;
  placeEn: string;
  lat: number;
  lng: number;
  typeZh: string;
  typeEn: string;
  units: number;
  from: string;
  to: string;
  excZh: string;
  excEn: string;
  tempZh: string;
  tempEn: string;
  indoorZh: string;
  indoorEn: string;
  noteZh?: string;
  noteEn?: string;
};

const FEHD_TYPE_EN: Record<string, string> = {
  "BOTTLE-FILLING TYPE": "Bottle-filling type",
  "JET TYPE": "Jet type",
  "CARBOY TYPE": "Carboy type",
  "HYBRID (BOTH JET TYPE & BOTTLE-FILLING TYPE)": "Hybrid (jet & bottle-filling)",
};

const SRC_LABEL: Record<WaterRow["src"], { zh: string; en: string }> = {
  LCSD: { zh: "康文署", en: "LCSD" },
  FEHD: { zh: "食環署", en: "FEHD" },
  WSD: { zh: "水務署", en: "WSD" },
  EPD: { zh: "環保署", en: "EPD" },
};

/** "24:00:00" / "9:00" → "24:00" / "09:00" */
function hhmm(v: string): string {
  const m = v.trim().match(/^(\d{1,2})[:：](\d{2})(?::\d{2})?$/);
  if (!m) return "";
  const h = parseInt(m[1], 10);
  if (h > 24) return "";
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

/** A service range as an open-schedule token. 00:00-24:00 becomes "24h". */
function toSchedule(fromRaw: string, toRaw: string): { schedule: string; is24: boolean } {
  const f = hhmm(fromRaw);
  let t = hhmm(toRaw);
  if (!f || !t) return { schedule: "", is24: false };
  if (t === "00:00" || t === "23:59") t = "24:00";
  if (f === "00:00" && t === "24:00") return { schedule: "24h", is24: true };
  return { schedule: `${f}-${t}`, is24: false };
}

function fmtRange(fromRaw: string, toRaw: string, is24: boolean): string {
  if (is24) return "24";
  const f = hhmm(fromRaw);
  let t = hhmm(toRaw);
  if (!f || !t) return "";
  if (t === "00:00" || t === "23:59") t = "24:00";
  return `${f}–${t}`;
}

/** Trim the long exceptions down to something readable in a card. */
function shortException(zh: string, en: string): { zh: string; en: string } {
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  const z = clean(zh);
  const e = clean(en);
  const pick = (raw: string) => {
    if (!raw) return "";
    if (/定期保養日/i.test(raw)) return "定期保養日暫停";
    if (/maintenance day/i.test(raw)) return "Closed on maintenance day";
    if (/每周大清潔日|session breaks/i.test(raw)) return raw.length > 64 ? "設清潔時段及每週大清潔日" : raw;
    if (/公眾假期均全日休息|public holidays/i.test(raw)) return raw.length > 64 ? "公眾假期另有開放安排" : raw;
    if (/營期時間外/i.test(raw)) return "營期時間外";
    if (/outside camping period/i.test(raw)) return "Outside camping period";
    if (/只於已租用時段開放/i.test(raw)) return "只於已租用時段開放";
    if (/open at hiring time interval only/i.test(raw)) return "Open during booked sessions only";
    if (/跑馬日/i.test(raw)) return "跑馬日暫停";
    if (/^逢星期[一二三四五六日]休息$/.test(raw)) return raw;
    if (/^every\s+wednesday$/i.test(raw)) return "Every Wednesday";
    return raw.length > 64 ? `${raw.slice(0, 62)}…` : raw;
  };
  return { zh: pick(z), en: pick(e) };
}

function waterPins(rows: WaterRow[]): Fac[] {
  type Group = {
    rows: WaterRow[];
    units: number;
    typesZh: string[];
    typesEn: string[];
    tempsZh: string[];
    tempsEn: string[];
    indoorZh: string[];
    indoorEn: string[];
    placesZh: string[];
    placesEn: string[];
    schedules: string[];
    ranges: string[];
    is24: boolean;
    anyTimed: boolean;
    excZh: string[];
    excEn: string[];
    notesZh: string[];
    notesEn: string[];
  };
  const groups = new Map<string, Group>();
  const push = (arr: string[], v: string) => {
    const t = v.replace(/\s+/g, " ").trim();
    if (t && !arr.includes(t)) arr.push(t);
  };

  for (const r of rows) {
    const key = `${r.src}:${r.lat.toFixed(5)}:${r.lng.toFixed(5)}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        rows: [],
        units: 0,
        typesZh: [],
        typesEn: [],
        tempsZh: [],
        tempsEn: [],
        indoorZh: [],
        indoorEn: [],
        placesZh: [],
        placesEn: [],
        schedules: [],
        ranges: [],
        is24: false,
        anyTimed: false,
        excZh: [],
        excEn: [],
        notesZh: [],
        notesEn: [],
      };
      groups.set(key, g);
    }
    g.rows.push(r);
    g.units += Number.isFinite(r.units) && r.units > 0 ? r.units : 1;
    push(g.typesZh, r.typeZh);
    push(g.typesEn, r.typeEn);
    push(g.tempsZh, r.tempZh);
    push(g.tempsEn, r.tempEn);
    push(g.indoorZh, r.indoorZh);
    push(g.indoorEn, r.indoorEn);
    if (r.placeZh && districtKey(r.placeZh) !== districtKey(r.nameZh)) push(g.placesZh, r.placeZh);
    if (r.placeEn && districtKey(r.placeEn) !== districtKey(r.nameEn)) push(g.placesEn, r.placeEn);
    const { schedule, is24 } = toSchedule(r.from, r.to);
    if (schedule) push(g.schedules, schedule);
    if (is24) g.is24 = true;
    else {
      const f = fmtRange(r.from, r.to, false);
      if (f) {
        g.anyTimed = true;
        push(g.ranges, f);
      }
    }
    const exc = shortException(r.excZh, r.excEn);
    push(g.excZh, exc.zh);
    push(g.excEn, exc.en);
    if (r.noteZh) push(g.notesZh, r.noteZh);
    if (r.noteEn) push(g.notesEn, r.noteEn);
  }

  const out: Fac[] = [];
  for (const g of groups.values()) {
    const first = g.rows[0];
    const label = SRC_LABEL[first.src];
    const allDay = g.anyTimed ? false : g.is24;
    const hoursZh = allDay ? "24 小時開放" : g.ranges.join("、");
    const hoursEn = allDay ? "Open 24 hours" : g.ranges.join(", ");
    const schedule = allDay ? "24h" : g.schedules.join(",");
    const tagsZh = [
      `${g.units} 部`,
      g.typesZh.join("、"),
      g.tempsZh.join("、"),
      g.indoorZh.join("、"),
    ].filter(Boolean);
    const tagsEn = [
      `${g.units} dispenser${g.units > 1 ? "s" : ""}`,
      g.typesEn.join(" / "),
      g.tempsEn.join(" / "),
      g.indoorEn.join(" / "),
    ].filter(Boolean);
    const remarksZh = [
      g.placesZh.length ? `位置：${g.placesZh.join("、")}` : "",
      g.excZh.join("；"),
      g.notesZh.join("；"),
      label.zh,
    ]
      .filter(Boolean)
      .join(" · ");
    const remarksEn = [
      g.placesEn.length ? `Location: ${g.placesEn.join("; ")}` : "",
      g.excEn.join("; "),
      g.notesEn.join("; "),
      label.en,
    ]
      .filter(Boolean)
      .join(" · ");
    out.push({
      id: `water-${first.src.toLowerCase()}-${first.lat.toFixed(5)}-${first.lng.toFixed(5)}`,
      type: "water",
      nameZh: first.nameZh,
      nameEn: first.nameEn || first.nameZh,
      addressZh: [first.streetZh, first.districtZh].filter(Boolean).join("，"),
      addressEn: [first.streetEn, first.districtEn].filter(Boolean).join(", "),
      lat: first.lat,
      lng: first.lng,
      districtZh: first.districtZh,
      districtEn: first.districtEn,
      openHours: hoursZh || undefined,
      openHoursEn: hoursEn || undefined,
      openSchedule: schedule || undefined,
      remarks: remarksZh || undefined,
      remarksEn: remarksEn || undefined,
      tagsZh,
      tagsEn,
      source: label.en,
    });
  }
  return out;
}

/** LCSD venues: UTF-16LE CSVs, one CSV inside another, EN + TC aligned row by row. */
async function fetchLcsdWater(): Promise<Fac[]> {
  const load = async (url: string) => {
    const res = await fetch(url, { next: { revalidate: 86400 }, headers: { "User-Agent": UA } });
    if (!res.ok) return [] as string[][];
    return parseLayeredCsv(decodeCsvBytes(await res.arrayBuffer()));
  };
  const [enRows, zhRows] = await Promise.all([
    load("https://www.lcsd.gov.hk/datagovhk/fac-wd/lcsd_wd_en.csv"),
    load("https://www.lcsd.gov.hk/datagovhk/fac-wd/lcsd_wd_tc.csv"),
  ]);
  if (enRows.length < 2) return [];

  // English rows are 15 columns, but a name containing a comma ("King George V
  // Memorial Park, Hong Kong") shifts the row to 16 — anchor on the lat/lng pair
  // instead of trusting fixed offsets.
  const findLat = (row: string[]) => {
    for (let i = 2; i < row.length - 1; i++) {
      if (/^2[23]\.\d+$/.test(row[i].trim()) && /^11[34]\.\d+$/.test(row[i + 1].trim())) return i;
    }
    return -1;
  };

  const zhData = zhRows.slice(1).filter((r) => r.length >= 15);
  const out: WaterRow[] = [];
  enRows.slice(1).forEach((row, idx) => {
    const iLat = findLat(row);
    if (iLat < 5) return;
    const c = parseCoord(`${row[iLat]},${row[iLat + 1]}`);
    if (!c) return;
    const zh = zhData[idx];
    const zhOk =
      !!zh &&
      Math.abs(parseFloat(zh[5]) - c.lat) < 0.001 &&
      Math.abs(parseFloat(zh[6]) - c.lng) < 0.001;
    const nameEn = row.slice(0, iLat - 4).join(", ") || "Water Dispenser";
    const typeEn = row[iLat + 2] || "";
    const d = normalizeDistrict(zhOk ? zh[2] : "", row[iLat - 3] || "");
    out.push({
      src: "LCSD",
      nameZh: zhOk && zh[0] ? zh[0] : nameEn,
      nameEn,
      streetZh: zhOk ? zh[1] : "",
      streetEn: row[iLat - 4] || "",
      districtZh: d.zh,
      districtEn: d.en,
      placeZh: zhOk ? zh[4] : "",
      placeEn: row[iLat - 1] || "",
      lat: c.lat,
      lng: c.lng,
      typeZh: zhOk ? zh[7] : typeEn,
      typeEn,
      units: parseInt(row[iLat + 3], 10) || 1,
      from: row[iLat + 4] || "",
      to: row[iLat + 5] || "",
      excZh: zhOk ? zh[11] : "",
      excEn: row[iLat + 6] || "",
      tempZh: zhOk ? zh[12] : "",
      tempEn: row[iLat + 7] || "",
      indoorZh: zhOk ? zh[13] : "",
      indoorEn: row[iLat + 8] || "",
      noteZh: zhOk ? zh[14] : "",
      noteEn: row.slice(iLat + 9).join(", "),
    });
  });
  return waterPins(out);
}

/** FEHD venues: UTF-8 BOM CSVs, 13 columns, EN + TC row by row. */
async function fetchFehdWater(): Promise<Fac[]> {
  const load = async (url: string) => {
    const res = await fetch(url, { next: { revalidate: 86400 }, headers: { "User-Agent": UA } });
    if (!res.ok) return [] as string[][];
    return parseCsv(decodeCsvBytes(await res.arrayBuffer()));
  };
  const [enRows, zhRows] = await Promise.all([
    load("https://www.fehd.gov.hk/datagovhk/water_dispenser/english/waterdispenser.csv"),
    load("https://www.fehd.gov.hk/datagovhk/water_dispenser/tc_chi/waterdispenser.csv"),
  ]);
  if (enRows.length < 2) return [];
  const zhData = zhRows.slice(1);
  const out: WaterRow[] = [];
  enRows.slice(1).forEach((row, idx) => {
    if (row.length < 13) return;
    const c = parseCoord(`${row[5]},${row[6]}`);
    if (!c) return;
    const zh = zhData[idx];
    const zhOk = !!zh && zh.length >= 13 && Math.abs(parseFloat(zh[5]) - c.lat) < 0.001;
    const d = normalizeDistrict(zhOk ? zh[2] : "", row[2] || "");
    const remarksZh = zhOk ? zh[12] : "";
    out.push({
      src: "FEHD",
      nameZh: zhOk && zh[0] ? zh[0] : row[0],
      nameEn: row[0],
      streetZh: zhOk ? zh[1] : "",
      streetEn: row[1] || "",
      districtZh: d.zh,
      districtEn: d.en,
      placeZh: zhOk ? zh[4] : "",
      placeEn: row[4] || "",
      lat: c.lat,
      lng: c.lng,
      typeZh: zhOk ? zh[7] : row[7],
      typeEn: FEHD_TYPE_EN[row[7].trim().toUpperCase()] || row[7] || "",
      units: parseInt(row[8], 10) || 1,
      from: row[9] || "",
      to: row[10] || "",
      excZh: zhOk ? zh[11] : "",
      excEn: row[11] || "",
      tempZh: "",
      tempEn: "",
      indoorZh: "",
      indoorEn: "",
      noteZh: /服務中/.test(remarksZh) ? "" : remarksZh,
      noteEn: /in use/i.test(row[12] || "") ? "" : row[12] || "",
    });
  });
  return waterPins(out);
}

/** "上午10時" → "10:00", "下午6時" → "18:00" */
function zhClock(v: string): string {
  const m = v.trim().match(/(上午|下午|中午)?\s*(\d{1,2})\s*時/);
  if (!m) return "";
  let h = parseInt(m[2], 10);
  if (m[1] === "下午" && h < 12) h += 12;
  if (m[1] === "中午" && h < 11) h += 12;
  return `${String(h).padStart(2, "0")}:00`;
}

/** WSD venues: UTF-8 BOM CSVs, 15 columns, 3 dispensers at H2OPE Centre. */
async function fetchWsdWater(): Promise<Fac[]> {
  const load = async (url: string) => {
    const res = await fetch(url, { next: { revalidate: 86400 }, headers: { "User-Agent": UA } });
    if (!res.ok) return [] as string[][];
    return parseCsv(decodeCsvBytes(await res.arrayBuffer()));
  };
  const [enRows, zhRows] = await Promise.all([
    load("https://www.wsd.gov.hk/datagovhk/en-data/water_dispensers_in_wsd_venues_en.csv"),
    load("https://www.wsd.gov.hk/datagovhk/tc-data/water_dispensers_in_wsd_venues_tc.csv"),
  ]);
  if (enRows.length < 2) return [];
  const zhData = zhRows.slice(1);
  const out: WaterRow[] = [];
  enRows.slice(1).forEach((row, idx) => {
    if (row.length < 15) return;
    const c = parseCoord(`${row[5]},${row[6]}`);
    if (!c) return;
    const zh = zhData[idx];
    const zhOk = !!zh && zh.length >= 15 && Math.abs(parseFloat(zh[5]) - c.lat) < 0.001;
    const d = normalizeDistrict(zhOk ? zh[2] : "", row[2] || "");
    // The Chinese sheet says 上午10時–下午6時; the English sheet prints "6am",
    // which is the same venue's closing at 6pm. Times follow the Chinese listing.
    const from = zhOk ? zhClock(zh[9]) : "";
    const to = zhOk ? zhClock(zh[10]) : "";
    out.push({
      src: "WSD",
      nameZh: zhOk && zh[0] ? zh[0] : row[0],
      nameEn: row[0],
      streetZh: zhOk ? zh[1] : "",
      streetEn: row[1] || "",
      districtZh: d.zh,
      districtEn: d.en,
      placeZh: zhOk ? zh[4] : "",
      placeEn: row[4] || "",
      lat: c.lat,
      lng: c.lng,
      typeZh: zhOk ? zh[7] : "非噴射式飲水機",
      typeEn: row[7] || "",
      units: parseInt(row[8], 10) || 1,
      from: from || row[9] || "",
      to: to || row[10] || "",
      excZh: zhOk ? zh[11] : "",
      excEn: row[11] || "",
      tempZh: zhOk ? zh[12] : "",
      tempEn: row[12] || "",
      indoorZh: zhOk ? zh[13] : "",
      indoorEn: row[13] || "",
      noteZh: "開放時間以水務署公布為準",
      noteEn: "Opening hours per WSD",
    });
  });
  return waterPins(out);
}

const EPD_TYPE_ZH: Record<string, string> = {
  "fountain type": "噴射式",
  "non-fountain type": "非噴射式",
};
const EPD_TEMP_ZH: Record<string, string> = {
  "ambient temp": "環境溫度",
  cold: "冷水",
  "cold and hot": "冷水／熱水",
  hot: "熱水",
};
const EPD_INDOOR_ZH: Record<string, string> = { indoor: "室內", outdoor: "室外" };

/** EPD venues (English-only CSV, 5 dispensers at 4 sites). */
async function fetchEpdWater(): Promise<Fac[]> {
  const res = await fetch("https://www.epd.gov.hk/datagovhk/EPD_Water_Dispenser_Eng.csv", {
    next: { revalidate: 86400 },
    headers: { "User-Agent": UA },
  });
  if (!res.ok) return [];
  const rows = parseCsv(decodeCsvBytes(await res.arrayBuffer()));
  const headerIdx = rows.findIndex((r) => r.some((c) => c.toLowerCase().includes("latitude")));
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
  const iLoc = idx(["location of water"]);
  const iLat = idx(["latitude"]);
  const iLng = idx(["longitude"]);
  const iFrom = idx(["service hours (from)", "from"]);
  const iTo = idx(["service hours (to)", "to"]);
  const iExc = idx(["service hours (exception)"]);
  const iType = idx(["type of water"]);
  const iUnits = idx(["number of water"]);
  const iTemp = idx(["temperature"]);
  const iIn = idx(["indoor"]);
  const iRem = idx(["remarks"]);
  const out: WaterRow[] = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.length < 5) continue;
    const c = parseCoord(`${iLat >= 0 ? row[iLat] : ""},${iLng >= 0 ? row[iLng] : ""}`);
    if (!c) continue;
    const name = (iName >= 0 ? row[iName] : "") || "Water Dispenser";
    const typeEn = iType >= 0 ? row[iType] : "";
    const tempEn = iTemp >= 0 ? row[iTemp] : "";
    const inEn = iIn >= 0 ? row[iIn] : "";
    const d = normalizeDistrict("", iDistrict >= 0 ? row[iDistrict] : "");
    const notes = [iRem >= 0 ? row[iRem] : ""].filter(Boolean);
    const streetEn = iStreet >= 0 ? row[iStreet] : "";
    const placeEn = iLoc >= 0 ? row[iLoc] : "";
    out.push({
      src: "EPD",
      nameZh: name,
      nameEn: name,
      // EPD publishes English only; keep the English street in both modes rather than
      // dropping the address from the Chinese card.
      streetZh: streetEn,
      streetEn,
      districtZh: d.zh,
      districtEn: d.en,
      placeZh: placeEn,
      placeEn,
      lat: c.lat,
      lng: c.lng,
      typeZh: EPD_TYPE_ZH[typeEn.trim().toLowerCase()] || "飲水機",
      typeEn,
      units: parseInt(iUnits >= 0 ? row[iUnits] : "1", 10) || 1,
      from: iFrom >= 0 ? row[iFrom] : "",
      to: iTo >= 0 ? row[iTo] : "",
      excZh: iExc >= 0 ? row[iExc] : "",
      excEn: iExc >= 0 ? row[iExc] : "",
      tempZh: EPD_TEMP_ZH[tempEn.trim().toLowerCase()] || "",
      tempEn,
      indoorZh: EPD_INDOOR_ZH[inEn.trim().toLowerCase()] || "",
      indoorEn: inEn,
      noteZh: notes.join(" · "),
      noteEn: notes.join(" · "),
    });
  }
  return waterPins(out);
}

// ---------- Hongkong Post ----------

async function fetchHkPostBoxes(): Promise<{ boxes: Fac[]; lastUpdateDate: string | null }> {
  const res = await fetch("https://www.hongkongpost.hk/opendata/street-box.json", {
    next: { revalidate: 86400 },
    headers: { "User-Agent": UA },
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
  "User-Agent": "Mozilla/5.0 (compatible; HK-Public-Facilities/1.5)",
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
    const [toilets, epdWater, lcsdWater, fehdWater, wsdWater, post, ipostalRaw, kioskRaw, officeRaw] =
      await Promise.all([
        fetchFehdToilets().catch(() => [] as Fac[]),
        fetchEpdWater().catch(() => [] as Fac[]),
        fetchLcsdWater().catch(() => [] as Fac[]),
        fetchFehdWater().catch(() => [] as Fac[]),
        fetchWsdWater().catch(() => [] as Fac[]),
        fetchHkPostBoxes().catch(() => ({ boxes: [] as Fac[], lastUpdateDate: null })),
        fetchHkpostJson("ipostal-station.json").catch(() => ({ rows: [], updated: null })),
        fetchHkpostJson("ipostal-kiosk.json").catch(() => ({ rows: [], updated: null })),
        fetchHkpostJson("post-office.json").catch(() => ({ rows: [], updated: null })),
      ]);

    const water = [...lcsdWater, ...fehdWater, ...wsdWater, ...epdWater];
    const ipostal = mapIPostal(ipostalRaw.rows, "ipostal");
    const kiosk = mapIPostal(kioskRaw.rows, "kiosk");
    const postoffices = mapPostOffices(officeRaw.rows);

    const waterSources = [
      lcsdWater.length ? `LCSD ${lcsdWater.length}` : null,
      fehdWater.length ? `FEHD ${fehdWater.length}` : null,
      wsdWater.length ? `WSD ${wsdWater.length}` : null,
      epdWater.length ? `EPD ${epdWater.length}` : null,
    ].filter(Boolean);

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
      waterBreakdown: {
        lcsd: lcsdWater.length,
        fehd: fehdWater.length,
        wsd: wsdWater.length,
        epd: epdWater.length,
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
        water: waterSources.length ? waterSources.join(" / ") : null,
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
