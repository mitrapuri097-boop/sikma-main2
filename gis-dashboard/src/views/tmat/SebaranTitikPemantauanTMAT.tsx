import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, AlertCircle, CalendarDays, CheckCircle2, ChevronDown, Clock3,
  Database, Droplets, Filter, Layers3, MapPinned, RefreshCw, Search,
  SlidersHorizontal, Waves, X, Download, Eye, LocateFixed
} from "lucide-react";
import {
  Marker, MapContainer, Popup, TileLayer, useMap
} from "react-leaflet";
import { divIcon } from "leaflet";
import "leaflet/dist/leaflet.css";

const API_URL = String(import.meta.env.VITE_API_URL || "http://localhost:3001").replace(/\/+$/, "");
const AIR_API = `${API_URL}/api/tmat/air-gambut`;
const KONSESI_API = `${API_URL}/api/tmat/konsesi`;

type AnyRecord = Record<string, any>;
type Status = "tergenang" | "normal" | "rawan" | "sangat-rawan" | "unknown";

interface TmatPoint {
  id: string;
  name: string;
  company: string;
  code: string;
  province: string;
  regency: string;
  district: string;
  latitude: number | null;
  longitude: number | null;
  waterLevel: number | null;
  rainFall: number | null;
  soilMoisture: number | null;
  updatedAt: string;
  source: string;
  status: Status;
  history: AnyRecord[];
  properties: AnyRecord;
}

interface ApiPayload {
  type?: string;
  features?: Array<{ type?: string; geometry?: any; properties?: AnyRecord }>;
  data?: any;
  statistics?: { hijau?: number; kuning?: number; merah?: number; total?: number };
  tanggal_dari?: string;
  tanggal_sampai?: string;
  [key: string]: any;
}

const numberOrNull = (value: any): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const textValue = (...values: any[]) => {
  const found = values.find((value) => value !== null && value !== undefined && String(value).trim() !== "");
  return found === undefined ? "" : String(found);
};

const statusOf = (p: AnyRecord): Status => {
  // Klasifikasi utama mengikuti ambang TMAT pada legenda resmi (cm).
  const level = numberOrNull(
    p.waterLevel ?? p.water_level ?? p.WaterLevel ?? p.gwl ?? p.rs_water ??
    p.current?.water_level ?? p.detail?.WaterLevel
  );
  if (level !== null) {
    if (level > 0) return "tergenang";
    if (level > -40) return "normal";
    if (level > -80) return "rawan";
    return "sangat-rawan";
  }

  const raw = textValue(
    p.status, p.Status, p.status_tmat, p.kategori_status,
    p.kategori, p.warna, p.class_status, p.status_label, p.current?.status_label
  ).toLowerCase();
  if (/tergenang|biru|\bblue\b/.test(raw)) return "tergenang";
  if (/sangat\s*rawan|sangat\s*bahaya|merah|\bred\b/.test(raw)) return "sangat-rawan";
  if (/rawan|oranye|orange|kuning|waspada|siaga|\bwarning\b/.test(raw)) return "rawan";
  if (/normal|aman|hijau|\bgreen\b/.test(raw)) return "normal";
  return "unknown";
};

const unwrap = (payload: ApiPayload): ApiPayload => {
  let current: any = payload;
  for (let i = 0; i < 4; i += 1) {
    if (current?.type === "FeatureCollection" || Array.isArray(current?.features)) return current;
    if (current?.data && typeof current.data === "object") current = current.data;
    else if (current?.result && typeof current.result === "object") current = current.result;
    else break;
  }
  return current || {};
};

const geometryPoint = (geometry: any): [number, number] | null => {
  if (!geometry || geometry.type !== "Point" || !Array.isArray(geometry.coordinates)) return null;
  const [lng, lat] = geometry.coordinates;
  const latitude = numberOrNull(lat);
  const longitude = numberOrNull(lng);
  if (latitude === null || longitude === null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return [latitude, longitude];
};

const normalizeFeatures = (payload: ApiPayload): TmatPoint[] => {
  const collection = unwrap(payload);
  const features = Array.isArray(collection.features) ? collection.features : [];

  return features.map((feature, index) => {
    const p = feature.properties || {};
    const coords = geometryPoint(feature.geometry);
    const detail = p.detail && typeof p.detail === "object" ? p.detail : {};
    const history = Array.isArray(p.history) ? p.history : [];

    return {
      id: `konsesi-${textValue(p.id, p.Code, p.code, index + 1)}`,
      name: textValue(p.name, p.Code, p.kode_titik_tmat, `Konsesi ${index + 1}`),
      company: textValue(p.kode_perusahaan, p.alamat_perusahaan, "Konsesi"),
      code: textValue(p.kode_titik_tmat, p.Code, p.code, p.id, `KON-${index + 1}`),
      province: textValue(p.Provinsi, p.provinsi, p.province),
      regency: textValue(p.Kabupaten, p.kabupaten, p.regency),
      district: textValue(p.Kecamatan, p.kecamatan, p.district),
      latitude: coords?.[0] ?? numberOrNull(p.latitude ?? p.lat),
      longitude: coords?.[1] ?? numberOrNull(p.longitude ?? p.lng ?? p.lon),
      waterLevel: numberOrNull(detail.WaterLevel ?? detail.water_level ?? p.water_level),
      rainFall: numberOrNull(detail.RainFall ?? detail.rain_fall ?? p.rain_fall),
      soilMoisture: numberOrNull(detail.SoilMoisture ?? detail.soil_moisture ?? p.soil_moisture),
      updatedAt: textValue(p.last_updated, detail.Tanggal, p.updated_at),
      source: textValue(p.source, p.sumber, "Gambut Indonesia"),
      status: statusOf({ ...p, status: p.Status }),
      history,
      properties: p,
    };
  });
};

const metricFromRow = (row: AnyRecord, keys: string[]): number | null => {
  for (const key of keys) {
    const value = numberOrNull(row?.[key]);
    if (value !== null) return value;
  }
  return null;
};

const dateTimeValue = (row: AnyRecord): number => {
  const rawDate = textValue(row?.Tanggal, row?.tanggal, row?.date, row?.data_date);
  const rawTime = textValue(row?.Jam, row?.jam, row?.time);
  let dateMs = 0;

  const namedMonth = rawDate.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (namedMonth) {
    const months: Record<string, number> = {
      jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
      jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
    };
    const month = months[namedMonth[2].toLowerCase()];
    if (month !== undefined) {
      dateMs = new Date(Number(namedMonth[3]), month, Number(namedMonth[1])).getTime();
    }
  } else {
    const parsed = new Date(rawDate).getTime();
    if (Number.isFinite(parsed)) dateMs = parsed;
  }

  const timeMatch = rawTime.match(/^(\d{1,2}):(\d{2})/);
  if (timeMatch) dateMs += (Number(timeMatch[1]) * 60 + Number(timeMatch[2])) * 60 * 1000;
  return dateMs;
};

const latestMetricFromRows = (rows: any[], keys: string[]): number | null => {
  if (!Array.isArray(rows) || !rows.length) return null;
  const valid = rows
    .map((row: AnyRecord, index: number) => ({
      value: metricFromRow(row, keys),
      time: dateTimeValue(row),
      index,
    }))
    .filter((row) => row.value !== null);

  if (!valid.length) return null;
  valid.sort((a, b) => (b.time - a.time) || (b.index - a.index));
  return valid[0].value;
};

const extractAirRecords = (payload: ApiPayload): AnyRecord[] => {
  // Respons Air Gambut dapat berbentuk { data: [...] } atau dibungkus
  // beberapa lapis { success, result: { data: [...] } }.
  const root = unwrap(payload) as AnyRecord;
  const candidates = [root?.data, root?.records, root?.results, root?.items, root?.rows, payload?.data];
  const direct = candidates.find(Array.isArray);
  if (Array.isArray(direct)) return direct;
  for (const value of candidates) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const nested = Object.values(value).find(Array.isArray);
      if (Array.isArray(nested)) return nested as AnyRecord[];
    }
  }
  return [];
};

const normalizeAirData = (payload: ApiPayload): TmatPoint[] => {
  const records = extractAirRecords(payload);

  return records.map((p: AnyRecord, index: number) => {
    const current = p.current && typeof p.current === "object" ? p.current : {};
    const detail = p.detail && typeof p.detail === "object" ? p.detail : {};
    const rawHistory = Array.isArray(p.history) ? p.history : [];
    const tableLineData = Array.isArray(detail.ListTableLineData) ? detail.ListTableLineData : [];
    const rainSensorData = Array.isArray(detail.ListIOTSensorRainFall) ? detail.ListIOTSensorRainFall : [];
    const soilSensorData = Array.isArray(detail.ListIOTSensorSoilMoisture) ? detail.ListIOTSensorSoilMoisture : [];

    // API dapat mengirim current.rain_fall / soil_moisture sebagai "NaN".
    // Ambil nilai valid terakhir dari detail sensor atau ListTableLineData jika current kosong.
    const rainFall =
      metricFromRow(current, ["rain_fall", "RainFall", "rainFall"]) ??
      metricFromRow(detail, ["RainFall", "rain_fall", "rainFall"]) ??
      latestMetricFromRows(rainSensorData, ["RainFall", "rain_fall", "rainFall", "value", "Value"]) ??
      latestMetricFromRows(tableLineData, ["RainFall", "rain_fall", "rainFall", "hujan", "curah_hujan"]);

    const soilMoisture =
      metricFromRow(current, ["soil_moisture", "SoilMoisture", "soilMoisture"]) ??
      metricFromRow(detail, ["SoilMoisture", "soil_moisture", "soilMoisture"]) ??
      latestMetricFromRows(soilSensorData, ["SoilMoisture", "soil_moisture", "soilMoisture", "value", "Value"]) ??
      latestMetricFromRows(tableLineData, ["SoilMoisture", "soil_moisture", "soilMoisture", "kelembaban", "kelembaban_tanah"]);

    // ListTableLineData memuat histori gabungan TMA, hujan, dan kelembaban.
    // Normalisasi nama kolom agar popup dan grafik membaca format yang konsisten.
    const lineHistory = tableLineData.map((row: AnyRecord) => ({
      ...row,
      tanggal: textValue(row.Tanggal, row.tanggal, row.date),
      jam: textValue(row.Jam, row.jam, row.time),
      water_level: metricFromRow(row, ["WaterLevel", "water_level", "waterLevel", "gwl", "tma"]),
      rain_fall: metricFromRow(row, ["RainFall", "rain_fall", "rainFall", "hujan", "curah_hujan"]),
      soil_moisture: metricFromRow(row, ["SoilMoisture", "soil_moisture", "soilMoisture", "kelembaban", "kelembaban_tanah"]),
    }));
    const history = lineHistory.length ? lineHistory : rawHistory;

    return {
      id: `air-${textValue(p.id, p.station_id, p.code, index + 1)}`,
      name: textValue(p.nama, p.lokasi, p.station_name, `Titik Air Gambut ${index + 1}`),
      company: textValue(p.kode_perusahaan, p.perusahaan, "-"),
      code: textValue(p.kode_titik, p.code, p.station_id, p.id, `AIR-${index + 1}`),
      province: textValue(p.provinsi),
      regency: textValue(p.kabupaten),
      district: textValue(p.kecamatan),
      latitude: numberOrNull(p.latitude),
      longitude: numberOrNull(p.longitude),
      waterLevel: numberOrNull(current.water_level ?? p.gwl ?? p.rs_water ?? detail.WaterLevel),
      rainFall,
      soilMoisture,
      updatedAt: textValue(current.data_date, current.tanggal, detail.Tanggal, p.updated_at, p.synced_at),
      source: textValue(current.data_source, p.source, "Air Gambut / SIPALAGA"),
      status: statusOf({ ...p, status: current.status_label ?? p.status }),
      history,
      properties: p,
    };
  });
};

const statusColor: Record<Status, string> = {
  tergenang: "#3B82F6",
  normal: "#10B981",
  rawan: "#F97316",
  "sangat-rawan": "#EF4444",
  unknown: "#64748B",
};

// Marker tetesan air glossy untuk titik pemantauan TMAT.
// Warna mengikuti status yang sama dengan legenda dan popup.
const createTmatWaterDropIcon = (status: Status, selected = false, konsesi = false, markerKey = "point") => {
  const color = statusColor[status];
  const safeKey = String(markerKey).replace(/[^a-zA-Z0-9_-]/g, "-");
  const gradientId = `tmat-drop-${safeKey}`;
  const glossId = `tmat-gloss-${safeKey}`;
  // Marker dibuat lebih kecil agar titik di peta tidak saling menutupi.
  const width = selected ? 22 : (konsesi ? 19 : 18);
  const height = selected ? 27 : (konsesi ? 23 : 22);
  const strokeWidth = selected ? 1.7 : 1.3;

  const html = `
    <div class="tmat-water-drop-marker${selected ? " is-selected" : ""}${konsesi ? " is-konsesi" : ""}"
         style="width:${width}px;height:${height}px;filter:drop-shadow(0 2px 2px rgba(0,0,0,.38));">
      <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"
           viewBox="0 0 40 50" role="img" aria-label="Marker status ${status}">
        <defs>
          <linearGradient id="${gradientId}" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity=".78"/>
            <stop offset="25%" stop-color="${color}" stop-opacity="1"/>
            <stop offset="100%" stop-color="#0F172A" stop-opacity=".42"/>
          </linearGradient>
          <linearGradient id="${glossId}" x1="0" y1="0" x2="0.9" y2="1">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity=".88"/>
            <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <path d="M20 2.5C17.8 2.5 4.2 20.1 4.2 29.2a15.8 15.8 0 1 0 31.6 0C35.8 20.1 22.2 2.5 20 2.5Z"
              fill="url(#${gradientId})"
              stroke="#FFFFFF" stroke-width="${strokeWidth}" />
        <path d="M12.2 27.8c.7-5.2 5.2-12.3 7.1-14.6-3.8 1.6-9.1 9.8-9.1 15.1 0 3.2 1.1 5.6 3.1 7.3-1.1-2.1-1.4-4.7-1.1-7.8Z"
              fill="url(#${glossId})"/>
        <ellipse cx="13.2" cy="21.8" rx="2.1" ry="4.4" transform="rotate(28 13.2 21.8)"
                 fill="#FFFFFF" opacity=".48"/>
        <path d="M9.5 37.2c2.8 4.1 8.4 6.2 13.5 4.4" fill="none"
              stroke="#FFFFFF" stroke-opacity=".55" stroke-width="1.4" stroke-linecap="round"/>
      </svg>
    </div>`;

  return divIcon({
    className: "tmat-water-drop-icon",
    html,
    iconSize: [width, height],
    iconAnchor: [width / 2, height - 2],
    popupAnchor: [0, -height + 5],
  });
};

const statusLabel: Record<Status, string> = {
  tergenang: "Tergenang",
  normal: "Normal",
  rawan: "Rawan",
  "sangat-rawan": "Sangat Rawan",
  unknown: "Belum diklasifikasikan",
};

const formatNumber = (value: number | null, suffix = "") =>
  value === null ? "—" : `${value.toLocaleString("id-ID", { maximumFractionDigits: 2 })}${suffix}`;

const formatDate = (value: string) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("id-ID", {
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
  });
};

function FitSelectedPoint({ point }: { point: TmatPoint | null }) {
  const map = useMap();
  useEffect(() => {
    if (point?.latitude !== null && point?.latitude !== undefined &&
        point?.longitude !== null && point?.longitude !== undefined) {
      map.flyTo([point.latitude, point.longitude], Math.max(map.getZoom(), 9), { duration: 0.7 });
    }
  }, [point, map]);
  return null;
}

function HistoryChart({ point }: { point: TmatPoint | null }) {
  const rows = point?.history || [];
  const valid = rows.map((row) => ({
    date: textValue(row.tanggal, row.date),
    value: numberOrNull(row.water_level),
  })).filter((row) => row.value !== null);
  if (!valid.length) {
    return <div className="flex h-36 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-400">Histori pengukuran belum tersedia untuk titik ini.</div>;
  }
  const values = valid.map((row) => row.value as number);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 1);
  const points = values.map((value, index) => {
    const x = valid.length === 1 ? 50 : (index / (valid.length - 1)) * 100;
    const y = 88 - ((value - min) / span) * 72;
    return `${x},${y}`;
  }).join(" ");
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-bold text-slate-700">Histori Tinggi Muka Air</span>
        <span className="text-[10px] text-slate-400">{valid.length} catatan</span>
      </div>
      <svg viewBox="0 0 100 100" className="h-28 w-full overflow-visible" preserveAspectRatio="none" role="img" aria-label="Grafik histori tinggi muka air">
        {[20, 45, 70, 95].map((y) => <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="#E2E8F0" strokeDasharray="2 2" />)}
        <polyline points={points} fill="none" stroke="#0284C7" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
        {values.map((value, index) => {
          const x = valid.length === 1 ? 50 : (index / (valid.length - 1)) * 100;
          const y = 88 - ((value - min) / span) * 72;
          return <circle key={`${valid[index].date}-${index}`} cx={x} cy={y} r="1.8" fill="#0284C7" />;
        })}
      </svg>
      <div className="mt-1 flex justify-between text-[10px] text-slate-400">
        <span>{valid[0].date || "Awal"}</span><span>{valid[valid.length - 1].date || "Terakhir"}</span>
      </div>
    </div>
  );
}


const formatPopupDate = (value: any) => {
  const raw = textValue(value);
  if (!raw) return "—";
  const dayFirst = raw.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (dayFirst) return raw;
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[3]}-${match[2]}-${match[1]}`;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return `${String(parsed.getDate()).padStart(2, "0")}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${parsed.getFullYear()}`;
};

const formatPopupTma = (value: number | null) =>
  value === null ? "—" : value.toFixed(2);

const formatPopupMetric = (value: number | null) =>
  value === null ? "—" : String(value);

const popupStatus = (point: TmatPoint) => statusLabel[point.status].toUpperCase();

const popupStatusColor = (label: string) => {
  const value = label.toLowerCase();
  if (/tergenang|biru|blue/.test(value)) return statusColor.tergenang;
  if (/sangat\s*rawan|sangat\s*bahaya|merah|red/.test(value)) return statusColor["sangat-rawan"];
  if (/rawan|oranye|orange|kuning|waspada|siaga/.test(value)) return statusColor.rawan;
  if (/aman|normal|hijau|green/.test(value)) return statusColor.normal;
  return statusColor.unknown;
};

function TmatMapPopup({ point }: { point: TmatPoint }) {
  const rawHistory = Array.isArray(point.history) ? point.history : [];
  const dateValue = (value: any) => {
    const raw = textValue(value);
    const dayFirst = raw.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (dayFirst) return new Date(Number(dayFirst[3]), Number(dayFirst[2]) - 1, Number(dayFirst[1])).getTime();
    const parsed = new Date(raw).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  };
  const history = [...rawHistory]
    .sort((a, b) => {
      const dateA = dateValue(a.tanggal ?? a.Tanggal ?? a.date ?? a.data_date);
      const dateB = dateValue(b.tanggal ?? b.Tanggal ?? b.date ?? b.data_date);
      const timeValue = (row: AnyRecord) => {
        const match = textValue(row.jam, row.Jam, row.time).match(/^(\d{1,2}):(\d{2})/);
        return match ? (Number(match[1]) * 60 + Number(match[2])) * 60 * 1000 : 0;
      };
      return (dateB + timeValue(b)) - (dateA + timeValue(a));
    })
    .slice(0, 7);
  const status = popupStatus(point);
  const badgeColor = popupStatusColor(status);
  const station = textValue(
    point.properties?.station_id,
    point.properties?.station,
    point.properties?.kode_stasiun,
    point.properties?.station_code,
    point.code
  );
  const titleCode = textValue(
    point.properties?.id,
    point.properties?.kode_titik_tmat,
    point.properties?.kode_titik,
    point.properties?.code,
    point.code
  );
  const date = textValue(
    point.properties?.current?.data_date,
    point.properties?.current?.tanggal,
    point.updatedAt
  );
  return (
    <div className="w-[270px] max-w-[calc(100vw-72px)] overflow-hidden rounded-xl bg-white text-[11px] text-slate-800">
      <div className="mb-1.5 pr-5 text-[13px] font-extrabold leading-snug text-slate-800">
        TMAT Masyarakat - {titleCode}
      </div>

      <div className="space-y-0.5">
        {[
          ["Status", <span className="inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold text-white" style={{ backgroundColor: badgeColor }}>{status}</span>],
          ["Stasiun", station],
          ["Tanggal", formatPopupDate(date)],
          ["Tinggi Muka Air", `${formatPopupTma(point.waterLevel)} cm`],
          ["Curah Hujan", formatPopupMetric(point.rainFall)],
          ["Kelembaban Tanah", formatPopupMetric(point.soilMoisture)],
        ].map(([label, value], index) => (
          <div key={String(label)} className={`grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-1.5 px-1.5 py-1 ${index % 2 === 0 ? "bg-slate-100" : "bg-white"}`}>
            <span className="font-bold text-slate-700">{label}</span>
            <span className="min-w-0 text-left font-medium text-slate-700">{value}</span>
          </div>
        ))}
      </div>

      <div className="mt-1.5 border-t border-slate-200 pt-1.5">
        <div className="mb-1 font-extrabold text-slate-700">7 Hari Terakhir</div>
        <div className="max-h-[155px] overflow-y-auto overscroll-contain">
          <table className="w-full border-collapse text-[10px]">
            <thead className="sticky top-0 z-10 bg-white">
              <tr className="border-b border-slate-200 text-left font-bold text-slate-700">
                <th className="px-1 py-1">Tanggal</th>
                <th className="px-1 py-1">TMA</th>
                <th className="px-1 py-1">Hujan</th>
                <th className="px-1 py-1">Lembab</th>
              </tr>
            </thead>
            <tbody>
              {history.length ? history.map((row, index) => (
                <tr key={`${textValue(row.tanggal, row.date, row.data_date)}-${index}`} className={index % 2 === 0 ? "bg-slate-100" : "bg-white"}>
                  <td className="whitespace-nowrap px-1 py-1">{formatPopupDate(textValue(row.tanggal, row.date, row.data_date))}</td>
                  <td className="px-1 py-1">{formatPopupTma(numberOrNull(row.water_level ?? row.waterLevel ?? row.gwl ?? row.tma))}</td>
                  <td className="px-1 py-1">{formatPopupMetric(numberOrNull(row.rain_fall ?? row.rainFall ?? row.hujan ?? row.curah_hujan))}</td>
                  <td className="px-1 py-1">{formatPopupMetric(numberOrNull(row.soil_moisture ?? row.soilMoisture ?? row.kelembaban ?? row.kelembaban_tanah))}</td>
                </tr>
              )) : (
                <tr><td colSpan={4} className="px-2 py-4 text-center text-slate-400">Histori 7 hari belum tersedia</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default function SebaranTitikPemantauanTMAT() {
  const [points, setPoints] = useState<TmatPoint[]>([]);
  const [konsesiPoints, setKonsesiPoints] = useState<TmatPoint[]>([]);
  const [konsesiCount, setKonsesiCount] = useState<number | null>(null);
  const [selected, setSelected] = useState<TmatPoint | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState("");
  const [search, setSearch] = useState("");
  const [province, setProvince] = useState("");
  const [company, setCompany] = useState("");
  const [status, setStatus] = useState("");
  const [showTable, setShowTable] = useState(true);
  const [showAir, setShowAir] = useState(true);
  const [showKonsesi, setShowKonsesi] = useState(false);
  const [tableSource, setTableSource] = useState<"masyarakat" | "konsesi">("masyarakat");

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setError("");

    try {
      const [airResponse, konsesiResponse] = await Promise.all([
        fetch(AIR_API, { headers: { Accept: "application/json" }, credentials: "include" }),
        fetch(KONSESI_API, { headers: { Accept: "application/json" }, credentials: "include" }).catch(() => null),
      ]);

      if (!airResponse.ok) {
        throw new Error(`API Air Gambut gagal (HTTP ${airResponse.status}).`);
      }

      const airPayload = await airResponse.json() as ApiPayload;
      const normalizedAir = normalizeAirData(airPayload);
      if (!normalizedAir.length) {
        console.warn("[TMAT] Air Gambut berhasil diakses, tetapi struktur data tidak dikenali.", airPayload);
      }

      console.info(`[TMAT] Air Gambut/Masyarakat: ${normalizedAir.length} record diterima.`);
      setPoints(normalizedAir);
      setSelected((current) =>
        current
          ? normalizedAir.find((p) => p.id === current.id) || normalizedAir[0] || null
          : normalizedAir[0] || null
      );

      if (konsesiResponse?.ok) {
        const konsesiPayload = await konsesiResponse.json() as ApiPayload;
        const normalizedKonsesi = normalizeFeatures(konsesiPayload);
        setKonsesiPoints(normalizedKonsesi);
        setKonsesiCount(normalizedKonsesi.length);
      } else {
        setKonsesiPoints([]);
        setKonsesiCount(null);
      }

      setLastUpdated(textValue(
        airPayload.tanggal_sampai,
        airPayload.data?.[0]?.current?.data_date,
        new Date().toISOString()
      ));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengambil data TMAT.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  const allPoints = useMemo(() => [...points, ...konsesiPoints], [points, konsesiPoints]);
  const provinces = useMemo(() => [...new Set(allPoints.map((p) => p.province).filter(Boolean))].sort(), [allPoints]);
  const companies = useMemo(() => [...new Set(allPoints.map((p) => p.company).filter((v) => v && v !== "-"))].sort(), [allPoints]);

  const filtered = useMemo(() => points.filter((p) => {
    const q = search.trim().toLowerCase();
    const matchesSearch = !q || [p.name, p.code, p.company, p.province, p.regency].join(" ").toLowerCase().includes(q);
    return matchesSearch && (!province || p.province === province) &&
      (!company || p.company === company) && (!status || p.status === status);
  }), [points, search, province, company, status]);

  const filteredKonsesi = useMemo(() => konsesiPoints.filter((p) => {
    const q = search.trim().toLowerCase();
    const matchesSearch = !q || [p.name, p.code, p.company, p.province, p.regency].join(" ").toLowerCase().includes(q);
    return matchesSearch && (!province || p.province === province) &&
      (!company || p.company === company) && (!status || p.status === status);
  }), [konsesiPoints, search, province, company, status]);

  const countByStatus = (rows: TmatPoint[]) => ({
    total: rows.length,
    tergenang: rows.filter((p) => p.status === "tergenang").length,
    normal: rows.filter((p) => p.status === "normal").length,
    rawan: rows.filter((p) => p.status === "rawan").length,
    sangatRawan: rows.filter((p) => p.status === "sangat-rawan").length,
    unknown: rows.filter((p) => p.status === "unknown").length,
  });
  const communityStats = useMemo(() => countByStatus(points), [points]);
  const konsesiClassStats = useMemo(() => countByStatus(konsesiPoints), [konsesiPoints]);

  const tableRows = tableSource === "masyarakat" ? filtered : filteredKonsesi;

  const downloadCsv = () => {
    const exportRows = tableRows;
    const columns = ["Sumber Data", "Kode Titik", "Nama Titik", "Perusahaan", "Provinsi", "Kabupaten", "Latitude", "Longitude", "Water Level", "Rain Fall", "Soil Moisture", "Status", "Update"];
    const rows = exportRows.map((p) => [tableSource === "masyarakat" ? "Masyarakat" : "Konsesi", p.code, p.name, p.company, p.province, p.regency, p.latitude, p.longitude, p.waterLevel, p.rainFall, p.soilMoisture, statusLabel[p.status], p.updatedAt]);
    const csv = [columns, ...rows].map((row) => row.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = "sebaran-titik-tmat.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-full space-y-4 bg-slate-50 p-3 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-500 text-white shadow-lg shadow-cyan-500/20"><MapPinned size={25} /></div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[.18em] text-cyan-700">Monitoring TMAT / Peta Monitoring</div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Sebaran Titik Pemantauan</h1>
            <p className="mt-1 text-xs text-slate-500">Monitoring tinggi muka air tanah dan kondisi air gambut berbasis data API.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-2 text-[11px] font-bold ${error ? "border-rose-200 bg-rose-50 text-rose-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
            <span className={`h-2 w-2 rounded-full ${error ? "bg-rose-500" : "bg-emerald-500"}`} />{error ? "Koneksi bermasalah" : "Sumber API TMAT"}
          </span>
          <button onClick={() => void loadData(true)} disabled={refreshing} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-bold text-white shadow hover:bg-slate-800 disabled:opacity-60">
            <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} /> Perbarui
          </button>
        </div>
      </div>

      {error && <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700"><AlertCircle size={16} className="mt-0.5 shrink-0" /><div><b>Data belum berhasil dimuat.</b><div className="mt-1">{error} Pastikan TMAT_API_KEY sudah disetel di backend dan server sudah direstart.</div></div></div>}

      <section className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {[
          { title: "Pemantauan Masyarakat", subtitle: "API Air Gambut", stats: communityStats, icon: Waves, accent: "#0EA5E9" },
          { title: "Pemantauan Konsesi", subtitle: "API Gambut Indonesia", stats: konsesiClassStats, icon: MapPinned, accent: "#6366F1" },
        ].map((group) => {
          const Icon = group.icon;
          const items: { key: Status; label: string; value: number }[] = [
            { key: "tergenang", label: "Tergenang", value: group.stats.tergenang },
            { key: "normal", label: "Normal", value: group.stats.normal },
            { key: "rawan", label: "Rawan", value: group.stats.rawan },
            { key: "sangat-rawan", label: "Sangat Rawan", value: group.stats.sangatRawan },
          ];
          return <div key={group.title} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-50 text-slate-700 ring-1 ring-slate-200"><Icon size={19} /></span>
                <div><div className="text-sm font-extrabold text-slate-800">{group.title}</div><div className="mt-0.5 text-[10px] font-medium text-slate-400">{group.subtitle}</div></div>
              </div>
              <div className="text-right"><div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Total titik</div><div className="text-2xl font-black tabular-nums text-slate-900">{loading ? "—" : group.stats.total.toLocaleString("id-ID")}</div></div>
            </div>
            <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 sm:grid-cols-4 sm:divide-y-0">
              {items.map((item) => <div key={item.key} className="px-3 py-3">
                <div className="mb-2 flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full ring-2 ring-white shadow-sm" style={{ backgroundColor: statusColor[item.key] }} /><span className="text-[10px] font-semibold text-slate-500">{item.label}</span></div>
                <div className="text-xl font-extrabold tabular-nums text-slate-800">{loading ? "—" : item.value.toLocaleString("id-ID")}</div>
              </div>)}
            </div>
          </div>;
        })}
      </section>

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="mr-auto flex items-center gap-2 text-xs font-bold text-slate-700"><SlidersHorizontal size={16} className="text-cyan-600" /> Filter Data</div>
        <label className="min-w-[170px] flex-1 text-[10px] font-semibold text-slate-500">Provinsi<select value={province} onChange={(e) => setProvince(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"><option value="">Semua Provinsi</option>{provinces.map((v) => <option key={v}>{v}</option>)}</select></label>
        <label className="min-w-[170px] flex-1 text-[10px] font-semibold text-slate-500">Perusahaan<select value={company} onChange={(e) => setCompany(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"><option value="">Semua Perusahaan</option>{companies.map((v) => <option key={v}>{v}</option>)}</select></label>
        <label className="min-w-[150px] flex-1 text-[10px] font-semibold text-slate-500">Status<select value={status} onChange={(e) => setStatus(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"><option value="">Semua Status</option><option value="tergenang">Tergenang</option><option value="normal">Normal</option><option value="rawan">Rawan</option><option value="sangat-rawan">Sangat Rawan</option><option value="unknown">Belum diklasifikasikan</option></select></label>
        <button onClick={() => { setProvince(""); setCompany(""); setStatus(""); setSearch(""); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"><X size={13} className="mr-1 inline" />Reset</button>
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#082B52] px-4 py-3 text-white">
            <div className="flex items-center gap-2 text-sm font-bold"><Layers3 size={17} /> Peta Sebaran Titik Pemantauan TMAT</div>
            <div className="flex flex-wrap items-center gap-3 text-[10px]"><span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: statusColor.tergenang }} /> Tergenang</span><span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: statusColor.normal }} /> Normal</span><span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: statusColor.rawan }} /> Rawan</span><span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: statusColor["sangat-rawan"] }} /> Sangat Rawan</span><button onClick={() => setShowAir((v) => !v)} className={`rounded-lg px-2.5 py-1.5 ${showAir ? "bg-emerald-500 text-white" : "bg-white/10 hover:bg-white/20"}`}><Waves size={12} className="mr-1 inline" />Masyarakat ({points.length.toLocaleString("id-ID")})</button><button onClick={() => setShowKonsesi((v) => !v)} className={`rounded-lg px-2.5 py-1.5 ${showKonsesi ? "bg-cyan-500" : "bg-white/10 hover:bg-white/20"}`}><Layers3 size={12} className="mr-1 inline" />Konsesi {konsesiCount === null ? "" : `(${konsesiCount})`}</button></div>
          </div>
          <div className="relative h-[430px] md:h-[560px]">
            <MapContainer center={[-2.5, 118]} zoom={5} scrollWheelZoom zoomControl={true} className="h-full w-full">
              <TileLayer attribution='Tiles &copy; Esri' url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" />
              <FitSelectedPoint point={selected} />
              {showAir && filtered.filter((p) => p.latitude !== null && p.longitude !== null).map((p) => (
                <Marker
                  key={p.id}
                  position={[p.latitude as number, p.longitude as number]}
                  icon={createTmatWaterDropIcon(p.status, selected?.id === p.id, false, p.id)}
                  zIndexOffset={selected?.id === p.id ? 1000 : 0}
                  eventHandlers={{ click: () => setSelected(p) }}
                >
                  <Popup minWidth={280} maxWidth={300} closeButton={true} autoPan={true} className="tmat-detail-popup">
                    <TmatMapPopup point={p} />
                  </Popup>
                </Marker>
              ))}

              {showKonsesi && konsesiPoints
                .filter((p) => p.latitude !== null && p.longitude !== null)
                .map((p) => (
                  <Marker
                    key={p.id}
                    position={[p.latitude as number, p.longitude as number]}
                    icon={createTmatWaterDropIcon(p.status, selected?.id === p.id, true, `konsesi-${p.id}`)}
                    zIndexOffset={selected?.id === p.id ? 1100 : 100}
                    eventHandlers={{ click: () => setSelected(p) }}
                  >
                    <Popup minWidth={280} maxWidth={300} closeButton={true} autoPan={true} className="tmat-detail-popup">
                      <TmatMapPopup point={p} />
                    </Popup>
                  </Marker>
                ))}
            </MapContainer>
            <div className="absolute bottom-3 left-3 z-[500] min-w-[190px] rounded-xl border border-white/20 bg-slate-950/90 px-3 py-2.5 text-[10px] text-white shadow-xl backdrop-blur-sm">
              <div className="mb-2 font-bold tracking-wide">LEGENDA TMAT</div>
              <div className="space-y-1.5">
                {[
                  { key: "tergenang" as Status, label: "Tergenang", range: "Nilai TMAT > 0 cm" },
                  { key: "normal" as Status, label: "Normal", range: "−40 cm < nilai ≤ 0 cm" },
                  { key: "rawan" as Status, label: "Rawan", range: "−80 cm < nilai ≤ −40 cm" },
                  { key: "sangat-rawan" as Status, label: "Sangat Rawan", range: "Nilai TMAT ≤ −80 cm" },
                ].map((item) => <div key={item.key} className="flex items-center justify-between gap-4"><span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: statusColor[item.key] }} />{item.label}</span><span className="text-[9px] text-slate-300">{item.range}</span></div>)}
              </div>
            </div>
            {loading && <div className="absolute inset-0 z-[600] flex items-center justify-center bg-white/75 text-sm font-semibold text-slate-600"><RefreshCw size={17} className="mr-2 animate-spin" />Mengambil data TMAT…</div>}
            {!loading && !((showAir && filtered.some((p) => p.latitude !== null && p.longitude !== null)) || (showKonsesi && konsesiPoints.some((p) => p.latitude !== null && p.longitude !== null))) && <div className="absolute right-3 top-3 z-[500] rounded-lg bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800 shadow">Belum ada koordinat Point yang dapat dipetakan dari response API.</div>}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-2 text-[10px] text-slate-500">
            <span>
              Masyarakat: {showAir ? filtered.filter((p) => p.latitude !== null && p.longitude !== null).length.toLocaleString("id-ID") : "layer nonaktif"} titik
              {" | "}
              Konsesi: {showKonsesi
                ? konsesiPoints.filter((p) => p.latitude !== null && p.longitude !== null).length.toLocaleString("id-ID")
                : "layer nonaktif"}
            </span>
            <span>Basemap: Esri World Imagery</span>
          </div>
        </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div><div className="text-sm font-extrabold text-slate-900">Daftar Titik Pemantauan TMAT</div><div className="mt-0.5 text-[10px] text-slate-500">Pilih sumber data untuk melihat Masyarakat atau Konsesi.</div></div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
              <button onClick={() => setTableSource("masyarakat")} className={`rounded-md px-3 py-1.5 text-[11px] font-bold ${tableSource === "masyarakat" ? "bg-white text-cyan-700 shadow-sm" : "text-slate-500"}`}>Masyarakat ({points.length})</button>
              <button onClick={() => setTableSource("konsesi")} className={`rounded-md px-3 py-1.5 text-[11px] font-bold ${tableSource === "konsesi" ? "bg-white text-cyan-700 shadow-sm" : "text-slate-500"}`}>Konsesi ({konsesiPoints.length})</button>
            </div>
            <div className="relative"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari kode, nama, perusahaan…" className="w-56 rounded-lg border border-slate-200 py-2 pl-8 pr-3 text-xs outline-none focus:border-cyan-500" /></div>
            <button onClick={downloadCsv} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"><Download size={13} /> CSV</button>
            <button onClick={() => setShowTable((v) => !v)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600">{showTable ? "Sembunyikan" : "Tampilkan"}</button>
          </div>
        </div>
        {showTable && <div className="max-h-[430px] overflow-auto">
          <table className="min-w-[1050px] w-full border-collapse text-left text-[10px]">
            <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500"><tr>{["No", "Kode Titik", "Nama Titik", "Perusahaan", "Provinsi", "Kabupaten/Kota", "Koordinat", "Water Level", "Status", "Update"].map((h) => <th key={h} className="border-b border-slate-200 px-3 py-3">{h}</th>)}</tr></thead>
            <tbody>{tableRows.map((p, index) => <tr key={p.id} onClick={() => setSelected(p)} className={`cursor-pointer border-b border-slate-100 hover:bg-cyan-50/60 ${selected?.id === p.id ? "bg-cyan-50" : ""}`}><td className="px-3 py-3 text-slate-400">{index + 1}</td><td className="px-3 py-3 font-bold text-slate-800">{p.code}</td><td className="px-3 py-3 font-semibold text-slate-700">{p.name}</td><td className="px-3 py-3 text-slate-600">{p.company}</td><td className="px-3 py-3 text-slate-600">{p.province || "—"}</td><td className="px-3 py-3 text-slate-600">{p.regency || "—"}</td><td className="px-3 py-3 font-mono text-[10px] text-slate-500">{p.latitude === null || p.longitude === null ? "—" : `${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)}`}</td><td className="px-3 py-3 font-bold text-slate-700">{formatNumber(p.waterLevel, " cm")}</td><td className="px-3 py-3"><span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: statusColor[p.status] }}><i className="h-2 w-2 rounded-full" style={{ backgroundColor: statusColor[p.status] }} />{statusLabel[p.status]}</span></td><td className="px-3 py-3 text-slate-500">{p.updatedAt || "—"}</td></tr>)}
              {!tableRows.length && <tr><td colSpan={10} className="px-4 py-12 text-center text-slate-400">{loading ? "Memuat data…" : "Tidak ada data sesuai filter."}</td></tr>}
            </tbody>
          </table>
        </div>}
        <div className="border-t border-slate-100 px-4 py-2 text-[10px] text-slate-500">Menampilkan {tableRows.length.toLocaleString("id-ID")} titik {tableSource === "masyarakat" ? "Masyarakat" : "Konsesi"} dari {(tableSource === "masyarakat" ? points : konsesiPoints).length.toLocaleString("id-ID")} data API.</div>
      </section>
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 text-[10px] text-slate-400"><span className="inline-flex items-center gap-1"><CalendarDays size={12} /> Rentang data API: {lastUpdated ? formatDate(lastUpdated) : "belum diketahui"}</span><span>Koordinat hanya ditampilkan jika geometry/koordinat valid tersedia pada response.</span></div>
    </div>
  );
}
