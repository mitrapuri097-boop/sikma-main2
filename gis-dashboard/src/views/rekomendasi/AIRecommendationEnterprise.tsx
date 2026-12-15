import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { booleanPointInPolygon, point, centroid } from "@turf/turf";
const API_URL = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  Crosshair,
  Download,
  Droplets,
  Flame,
  Layers3,
  MapPinned,
  Mountain,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  Wind,
  X,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Navigation,
} from "lucide-react";
import "leaflet/dist/leaflet.css";
import "./AIRecommendationEnterprise.css";
import "./AIRecommendationEnterprise.pro.css";
import "./AIRecommendationEnterprise.redesign.css";

type Hazard = "Banjir" | "Longsor" | "Karhutla" | "Kekeringan" | "Abrasi";

const getSmitiToken = (): string | null => {
  // Keep this page aligned with the authentication storage used by
  // other SIMITI GIS pages. Prefer a non-expired JWT when several keys exist.
  const keys = [
    "smiti_token",
    "adminToken",
    "token",
    "access_token",
    "authToken",
  ];
  const tokens: string[] = [];

  for (const key of keys) {
    const local = localStorage.getItem(key);
    const session = sessionStorage.getItem(key);
    if (local) tokens.push(local);
    if (session && session !== local) tokens.push(session);
  }

  const getExp = (token: string): number | null => {
    try {
      const part = token.split(".")[1];
      if (!part) return null;
      const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
      const payload = JSON.parse(atob(normalized));
      return Number.isFinite(Number(payload?.exp)) ? Number(payload.exp) : null;
    } catch {
      return null;
    }
  };

  const now = Math.floor(Date.now() / 1000);
  return (
    tokens.find((token) => {
      const exp = getExp(token);
      return exp === null || exp > now + 15;
    }) ||
    tokens[0] ||
    null
  );
};

/** Bounding box [minLng, minLat, maxLng, maxLat] dari Feature/Geometry GeoJSON. */
const geometryBbox = (input: any): [number, number, number, number] | null => {
  const geometry = input?.type === "Feature" ? input.geometry : input;
  if (!geometry?.coordinates) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const walk = (coords: any) => {
    if (typeof coords?.[0] === "number") {
      const [x, y] = coords;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      return;
    }
    if (Array.isArray(coords)) coords.forEach(walk);
  };
  walk(geometry.coordinates);
  return Number.isFinite(minX) ? [minX, minY, maxX, maxY] : null;
};

const smitiFetch = async (
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> => {
  const token = getSmitiToken();
  const headers = new Headers(init.headers || {});

  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  return fetch(input, { ...init, headers });
};

const hazardMeta: Record<
  Hazard,
  { icon: typeof Droplets; markerClass: string; label: string }
> = {
  Banjir: { icon: Droplets, markerClass: "hazard-flood", label: "Banjir" },
  Longsor: {
    icon: Mountain,
    markerClass: "hazard-landslide",
    label: "Longsor",
  },
  Karhutla: { icon: Flame, markerClass: "hazard-fire", label: "Karhutla" },
  Kekeringan: {
    icon: Wind,
    markerClass: "hazard-drought",
    label: "Kekeringan",
  },
  Abrasi: {
    icon: Activity,
    markerClass: "hazard-abrasion",
    label: "Abrasi",
  },
};

type Incident = {
  id: number | string;
  title?: string;
  category?: string;
  date?: string;
  location?: string;
  das?: string;
  das_id?: number | string;
  das_name?: string;
  das_area_km2?: number | string;
  longitude?: number | string;
  latitude?: number | string;
  curah_hujan?: number | string | null;
  description?: string;
};

type Candidate = Incident & {
  hazard: Hazard;
  lat: number;
  lng: number;
  area: string;
};

type AdminLevel = "provinsi" | "kabupaten" | "kecamatan" | "kelurahan";
type AdminBoundary = {
  id: string;
  level: AdminLevel;
  label: string;
  provinsi?: string;
  kab_kota?: string;
  kecamatan?: string;
  feature: any;
};

type BnpbFloodEvidence = {
  available: boolean;
  value: number | null;
  rawValue?: string | null;
  service: string;
  queriedAt?: string;
  geometryType?: "point" | "polygon";
  catalogItemCount?: number;
  coverageNote?: string;
  error?: string;
};

const ADMIN_ZOOM_LEVELS: Array<{ min: number; level: AdminLevel }> = [
  { min: 10, level: "kecamatan" },
  { min: 7, level: "kabupaten" },
  { min: 0, level: "provinsi" },
];

const adminLevelForZoom = (zoom: number): AdminLevel =>
  ADMIN_ZOOM_LEVELS.find((item) => zoom >= item.min)?.level || "provinsi";

const adminLabel = (level: AdminLevel, props: any) => {
  if (level === "provinsi") return props?.provinsi || props?.name || "Provinsi";
  if (level === "kabupaten")
    return (
      props?.kab_kota || props?.kabupaten || props?.name || "Kabupaten/Kota"
    );
  if (level === "kecamatan")
    return props?.kecamatan || props?.name || "Kecamatan";
  return props?.kelurahan || props?.desa || props?.name || "Kelurahan/Desa";
};

const hazardMarkerColor = (hazard: Hazard | null) => {
  if (hazard === "Banjir") return "#2563eb";
  if (hazard === "Longsor") return "#7c3aed";
  if (hazard === "Karhutla") return "#ef4444";
  if (hazard === "Kekeringan") return "#eab308";
  return "#f97316";
};

const hazardMarkerGlyph = (hazard: Hazard | null) => {
  if (hazard === "Banjir") return "💧";
  if (hazard === "Longsor") return "⛰️";
  if (hazard === "Karhutla") return "🔥";
  if (hazard === "Kekeringan") return "☀️";
  return "◆";
};

type PriorityLocation = {
  rank: number;
  lat: number;
  lng: number;
  kelas: string;
  luas_ha: number;
  source?: string;
  basis?: string;
};

type SpecificMethod = {
  method_id: string;
  method: string;
  technical_spec: string;
  site_ids: string[];
  site_reason: string;
};

/** Titik lokasi kegiatan: koordinat dari GIS, penugasan metode dari AI. */
type RecommendationSite = {
  site_id: string;
  lat: number;
  lng: number;
  kelas_risiko: string;
  luas_zona_sekitar_ha: number;
  kondisi?: Record<string, any>;
  assigned: Array<{
    rank: number;
    intervention_id: string;
    intervention: string;
    method_id: string;
    method: string;
    technical_spec: string;
    reason: string;
  }>;
};

// Warna titik lokasi mengikuti peringkat rekomendasi pertama yang ditugaskan.
const SITE_RANK_COLORS = ["#dc2626", "#ea580c", "#2563eb", "#7c3aed", "#0d9488"];
const siteColor = (site: RecommendationSite) =>
  site.assigned.length
    ? SITE_RANK_COLORS[(Math.min(...site.assigned.map((a) => a.rank)) - 1) % SITE_RANK_COLORS.length]
    : "#94a3b8";
const SITE_CONDITION_LABELS: Record<string, string> = {
  kel_desa: "Kel./Desa",
  kecamatan: "Kecamatan",
  tutupan_lahan: "Tutupan lahan",
  jenis_tanah: "Jenis tanah",
  lahan_kritis: "Lahan kritis",
  kawasan_hutan: "Kawasan hutan",
  ekosistem_gambut: "Gambut",
  curah_hujan: "Curah hujan",
  rawan_limpasan: "Rawan limpasan",
  rawan_erosi: "Rawan erosi",
  rawan_longsor: "Rawan longsor",
  rawan_karhutla: "Rawan karhutla",
};

type HazardScreeningRow = {
  hazard: string;
  features: number;
  events: number | null;
  score: number;
  high_risk_percent: number;
};

type MapLayers = {
  risk_zones?: any | null;
  critical_land?: any | null;
  existing_mitigation?: any | null;
  omitted?: string[];
};

const RISK_ZONE_COLORS: Record<string, string> = {
  "sangat tinggi": "#991b1b",
  tinggi: "#dc2626",
  sedang: "#f59e0b",
  rendah: "#eab308",
};
const riskZoneColor = (kelas?: string) =>
  RISK_ZONE_COLORS[String(kelas || "").trim().toLowerCase()] || "#94a3b8";
const MITIGATION_LABELS: Record<string, string> = {
  sekat_kanal: "Sekat kanal",
  sumur_bor: "Sumur bor",
  bendung: "Bendung",
  bendungan: "Bendungan",
  embung: "Embung",
  danau: "Danau",
  situ: "Situ",
  pengaman_pantai: "Pengaman pantai",
  pompa_air: "Pompa air",
  pengendali_sedimen: "Pengendali sedimen",
  reforestasi_20232024: "Reforestasi 2023–2024",
  dta_danau: "DTA danau",
  rehabilitasi_das: "Rehabilitasi DAS",
  rehabilitasi_hutan: "Rehabilitasi hutan",
  restorasi_gambut: "Restorasi gambut",
  penerapan_teknik_kta: "Teknik KTA",
};

type AiRecommendation = {
  area?: string;
  map_layers?: MapLayers | null;
  hazard?: string | null;
  hazard_source?: "auto" | "user";
  hazard_screening?: HazardScreeningRow[] | null;
  ai_used?: boolean;
  no_mapped_risk?: boolean;
  priority_locations?: PriorityLocation[];
  recommendation_sites?: RecommendationSite[];
  analysis_unit?: "das" | "administrasi";
  das_context?: {
    nama_das?: string;
    kode_das?: string | null;
    luas_ha?: number;
    jumlah_provinsi?: number;
    provinsi?: string[];
    jumlah_kab_kota?: number;
    jumlah_kecamatan?: number;
    lintas_kabupaten?: boolean;
    kab_kota?: Array<{ provinsi?: string; kab_kota?: string; persen_das?: number | null }>;
    catatan?: string;
  } | null;
  diagnosis?: string;
  risk_level?: string;
  primary_drivers?: string[];
  confidence?: number;
  verification_needed?: boolean;
  verification_reason?: string;
  recommendations?: Array<{
    rank: number;
    intervention_id: string;
    intervention: string;
    priority_score: number;
    urgency: string;
    expected_effect: string;
    why: string;
    evidence: string[];
    implementation_notes: string | string[];
    specific_methods?: SpecificMethod[];
  }>;
  adaptation_measures?: string[];
  data_gaps?: string[];
  mcda?: McdaResult;
  meta?: {
    model?: string;
    source?: string;
    generated_at?: string;
    cached?: boolean;
  };
};

type McdaResult = {
  score: number | null;
  category: string;
  coverage_percent: number;
  low_coverage?: boolean;
  indicators: Array<{
    key: string;
    label: string;
    weight: number;
    available: boolean;
    value: number | null;
    contribution: number;
    basis: string;
  }>;
};

type PointRecommendation = {
  recommendation_id: string;
  model_type: string;
  priority: string;
  suitability_score: number | null;
  constraint_status: string;
  reasons: string[];
  required_checks: string[];
  failed_constraints: string[];
  uncertainty: string[];
  existing_assets: Array<{ table: string; nama?: string | null; jarak_m: number }>;
};

type PointAnalysis = {
  success: boolean;
  analysis_id?: string;
  hazard: string | null;
  no_mapped_risk?: boolean;
  message?: string;
  location?: { lat: number; lng: number; radius_m: number; area_ha: number };
  diagnosis?: Array<{
    issue: string;
    severity: string;
    shares_percent?: { tinggi: number; sedang: number; rendah: number };
    events_in_radius?: number | null;
  }>;
  mcda?: McdaResult;
  recommendations?: PointRecommendation[];
  nearest_assets?: Array<{ table: string; nama?: string | null; jarak_m: number }>;
  data_status?: { missing_data: string[]; data_quality: string };
  limitations?: string[];
  model_version?: string;
  user_layers?: {
    requested: string[];
    layers: Array<{ table: string; status: string; classes?: Array<{ kelas: string; persen_wilayah: number | null }> }>;
  } | null;
  external_data?: {
    bmkg?: {
      available: boolean;
      desa?: string;
      kecamatan?: string;
      hujan_total_mm?: number;
      hujan_maks_mm_per_3jam?: number | null;
      slot_hujan_lebat_atau_petir?: number;
      note?: string;
    } | null;
    firms?: {
      available: boolean;
      hotspots?: number;
      hotspots_high_confidence?: number;
      periode_hari?: number;
      note?: string;
    } | null;
  };
  explanation?: {
    ai_used: boolean;
    model?: string;
    summary: string | null;
    items: Record<string, string>;
    error?: string;
  };
};

const POINT_STATUS_LABEL: Record<string, string> = {
  ELIGIBLE_FOR_FURTHER_TECHNICAL_REVIEW: "Layak dikaji lebih lanjut",
  NEEDS_FIELD_VERIFICATION: "Perlu verifikasi lapangan",
  NEEDS_DATA: "Data belum cukup",
  NOT_ELIGIBLE: "Tidak layak (constraint)",
};

const normalizeHazard = (category = ""): Hazard | null => {
  const value = category.toLowerCase();
  if (value.includes("banjir")) return "Banjir";
  if (value.includes("longsor") || value.includes("erosi")) return "Longsor";
  if (value.includes("kebakaran") || value.includes("karhutla"))
    return "Karhutla";
  if (value.includes("kekeringan")) return "Kekeringan";
  if (
    value.includes("abrasi") ||
    value.includes("pantai") ||
    value.includes("gelombang pasang") ||
    value.includes("rob")
  )
    return "Abrasi";
  return null;
};

const toNumber = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const escapeHtml = (value: unknown) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

const riskClass = (value = "") => {
  const v = value.toLowerCase();
  if (v.includes("tinggi") || v.includes("high")) return "risk-high";
  if (v.includes("sedang") || v.includes("medium")) return "risk-medium";
  return "risk-low";
};

export default function AIRecommendationEnterprise() {
  const mapRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const recommendationLayerRef = useRef<L.LayerGroup | null>(null);
  const boundaryLayerRef = useRef<L.LayerGroup | null>(null);
  const dasSearchLayerRef = useRef<L.GeoJSON | null>(null);
  const dasSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dasSearchRequestRef = useRef(0);
  const riskZoneLayerRef = useRef<L.LayerGroup | null>(null);
  const criticalLayerRef = useRef<L.LayerGroup | null>(null);
  const mitigationLayerRef = useRef<L.LayerGroup | null>(null);
  const siteLayerRef = useRef<L.LayerGroup | null>(null);
  const siteMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const [sitesVisible, setSitesVisible] = useState(true);
  const [aiFallbackSites, setAiFallbackSites] = useState<RecommendationSite[] | null>(null);
  const [incidentLayerVisible, setIncidentLayerVisible] = useState(true);
  const [boundaryLayerVisible, setBoundaryLayerVisible] = useState(true);
  const [riskZoneVisible, setRiskZoneVisible] = useState(true);
  const [criticalVisible, setCriticalVisible] = useState(true);
  const [mitigationVisible, setMitigationVisible] = useState(true);
  // Lapisan peta tetap ditampilkan walau langkah AI gagal (mis. key belum ada).
  const [aiFallbackLayers, setAiFallbackLayers] = useState<MapLayers | null>(
    null,
  );
  // MCDA tetap dikirim backend walaupun langkah OpenAI gagal.
  const [aiFallbackMcda, setAiFallbackMcda] = useState<McdaResult | null>(
    null,
  );
  // Mode klik titik: data kerawanan sekitar titik -> model mitigasi (aturan GIS).
  const [pointMode, setPointMode] = useState(false);
  const [pointRadius, setPointRadius] = useState(1500);
  const [pointLoading, setPointLoading] = useState(false);
  const [pointError, setPointError] = useState("");
  const [pointResult, setPointResult] = useState<PointAnalysis | null>(null);
  const pointLayerRef = useRef<L.LayerGroup | null>(null);
  const pointRadiusRef = useRef(pointRadius);
  const activeLayersRef = useRef<string[]>([]);
  const thematicLayerGroupsRef = useRef<Map<string, L.Layer>>(new Map());
  const thematicRequestSeqRef = useRef(0);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const areaSearchRequestRef = useRef(0);
  // Boundary administratif memakai geometry dari /api/areas/search.
  // Layer tematik mengikuti pola WebGIS Kerawanan: katalog dari /api/layers,
  // WMS GeoServer untuk layer nasional yang sudah dipetakan, dan GeoJSON
  // dengan token + filter administrasi untuk layer yang dipilih pengguna.
  // Endpoint GeoJSON tetap menerapkan otorisasi can_view dari backend.
  const [adminLevel, setAdminLevel] = useState<AdminLevel>("provinsi");
  const [adminBoundaries, setAdminBoundaries] = useState<AdminBoundary[]>([]);

  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selectedId, setSelectedId] = useState<number | string | null>(null);
  const [hazards, setHazards] = useState<Set<Hazard>>(
    new Set(["Banjir", "Longsor", "Karhutla", "Kekeringan", "Abrasi"]),
  );
  const [query, setQuery] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showLayers, setShowLayers] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [layersCount, setLayersCount] = useState<number | null>(null);
  const [layerCatalog, setLayerCatalog] = useState<Array<{
    id: string | number;
    name: string;
    section: "kerawanan" | "mitigasiAdaptasi" | "lainnya" | "kejadian";
    year?: number;
    category?: string;
  }>>([]);
  const [activeSpatialLayers, setActiveSpatialLayers] = useState<Set<string>>(
    new Set(),
  );
  const [spatialLayerLoading, setSpatialLayerLoading] = useState<Set<string>>(
    new Set(),
  );
  const [spatialLayerError, setSpatialLayerError] = useState("");
  const [aiResult, setAiResult] = useState<AiRecommendation | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const [recommendationLayerVisible, setRecommendationLayerVisible] =
    useState(false);
  const [recommendationLimit, setRecommendationLimit] = useState(10);
  const [areaSearchQuery, setAreaSearchQuery] = useState("");
  const [areaSearchResults, setAreaSearchResults] = useState<any[]>([]);
  const [showAreaResults, setShowAreaResults] = useState(false);
  const [areaSearchLoading, setAreaSearchLoading] = useState(false);
  const [areaSearchError, setAreaSearchError] = useState("");
  const [selectedAreaBoundary, setSelectedAreaBoundary] =
    useState<AdminBoundary | null>(null);
  const cascadeLevels = [
    "provinsi",
    "kabupaten",
    "kecamatan",
    "kelurahan",
  ] as const;
  type CascadeLevel = (typeof cascadeLevels)[number];
  const [cascadeSelected, setCascadeSelected] = useState<
    Record<CascadeLevel, any | null>
  >({ provinsi: null, kabupaten: null, kecamatan: null, kelurahan: null });
  const [cascadeQueries, setCascadeQueries] = useState<
    Record<CascadeLevel, string>
  >({ provinsi: "", kabupaten: "", kecamatan: "", kelurahan: "" });
  const [cascadeResults, setCascadeResults] = useState<
    Record<CascadeLevel, any[]>
  >({ provinsi: [], kabupaten: [], kecamatan: [], kelurahan: [] });
  const [cascadeOpen, setCascadeOpen] = useState<CascadeLevel | null>(null);
  const [locationMode, setLocationMode] = useState<"administrasi" | "das">("administrasi");
  const [activeCascadeLevel, setActiveCascadeLevel] = useState<CascadeLevel>("provinsi");
  const [dasSearchQuery, setDasSearchQuery] = useState("");
  const [dasSearchResults, setDasSearchResults] = useState<any[]>([]);
  const [showDasSearchResults, setShowDasSearchResults] = useState(false);
  const [dasSearchLoading, setDasSearchLoading] = useState(false);
  const [cascadeLoading, setCascadeLoading] = useState<CascadeLevel | null>(
    null,
  );
  const cascadeRequestRef = useRef(0);
  const cascadeSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [selectedDas, setSelectedDas] = useState<any | null>(null);
  const [dasLoading, setDasLoading] = useState(false);
  const [dasError, setDasError] = useState("");
  const [bnpbFlood, setBnpbFlood] = useState<BnpbFloodEvidence>({
    available: false,
    value: null,
    service: "InaRISK BNPB — layer_risiko_banjir",
  });
  const [bnpbFloodLoading, setBnpbFloodLoading] = useState(false);

  const fetchDasForArea = useCallback(async (area: AdminBoundary | null) => {
    if (!area?.feature) {
      setSelectedDas(null);
      setDasError("");
      return;
    }

    setDasLoading(true);
    setDasError("");

    try {
      const props = area.feature?.properties || {};
      const params = new URLSearchParams();
      if (props?.provinsi) params.set("provinsi", String(props.provinsi));
      if (props?.kab_kota) params.set("kabupaten", String(props.kab_kota));
      if (props?.kecamatan) params.set("kecamatan", String(props.kecamatan));

      if (![props?.provinsi, props?.kab_kota, props?.kecamatan].some(Boolean)) {
        setSelectedDas(null);
        setDasError("Wilayah administratif belum lengkap untuk pencarian DAS.");
        return;
      }

      const response = await smitiFetch(
        `${API_URL}/api/das/by-location?${params.toString()}`,
        { headers: { Accept: "application/json" } },
      );

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const payload = await response.json();
      const rows = Array.isArray(payload?.dasList) ? payload.dasList : [];

      setSelectedDas(rows[0] || null);
      if (!rows.length) {
        setDasError("DAS belum ditemukan untuk wilayah terpilih.");
      }
    } catch (error: any) {
      console.warn("Gagal mengambil DAS:", error);
      setSelectedDas(null);
      setDasError("Data DAS belum tersedia dari backend untuk wilayah ini.");
    } finally {
      setDasLoading(false);
    }
  }, []);

  const fetchBnpbFloodForArea = useCallback(
    async (area: AdminBoundary | null) => {
      if (!area?.feature?.geometry) {
        setBnpbFlood({
          available: false,
          value: null,
          service: "InaRISK BNPB — layer_risiko_banjir",
        });
        return;
      }

      setBnpbFloodLoading(true);
      setBnpbFlood({
        available: false,
        value: null,
        service: "InaRISK BNPB — layer_risiko_banjir",
      });

      try {
        const service =
          "https://gis.bnpb.go.id/server/rest/services/inarisk/layer_risiko_banjir/ImageServer/identify";
        const geometry = {
          ...area.feature.geometry,
          spatialReference: { wkid: 4326 },
        };
        const params = new URLSearchParams({
          f: "json",
          geometry: JSON.stringify(geometry),
          geometryType: "esriGeometryPolygon",
          sr: "4326",
          returnGeometry: "false",
          returnCatalogItems: "true",
        });

        // IMPORTANT: polygon geometry can be very large. Sending it in the URL
        // causes HTTP 414 (URI Too Long). ArcGIS REST accepts POST form data,
        // so keep the full geometry in the request body instead.
        const response = await fetch(service, {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          },
          body: params.toString(),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const payload = await response.json();
        const raw =
          payload?.value ??
          payload?.properties?.value ??
          payload?.catalogItems?.features?.[0]?.attributes?.PixelValue ??
          null;
        const value = raw === null || raw === "" ? null : Number(raw);
        const catalogItemCount = Array.isArray(payload?.catalogItems?.features)
          ? payload.catalogItems.features.length
          : 0;

        setBnpbFlood({
          available: Number.isFinite(value),
          value: Number.isFinite(value) ? value : null,
          rawValue: raw == null ? null : String(raw),
          service: "InaRISK BNPB — layer_risiko_banjir",
          queriedAt: new Date().toISOString(),
          geometryType: "polygon",
          catalogItemCount,
          coverageNote:
            "Nilai raster yang dikembalikan ImageServer merupakan nilai representatif pada centroid geometri; catalog item menunjukkan raster yang beririsan dengan wilayah terpilih.",
          error: Number.isFinite(value)
            ? undefined
            : "Nilai raster BNPB tidak tersedia untuk wilayah terpilih.",
        });
      } catch (error: any) {
        console.warn("Gagal mengambil indeks risiko banjir BNPB:", error);
        setBnpbFlood({
          available: false,
          value: null,
          service: "InaRISK BNPB — layer_risiko_banjir",
          geometryType: "polygon",
          error: "Data risiko banjir BNPB gagal dibaca untuk wilayah terpilih.",
        });
      } finally {
        setBnpbFloodLoading(false);
      }
    },
    [],
  );

  const candidates = useMemo<Candidate[]>(
    () =>
      incidents
        .map((item) => {
          const lat = toNumber(item.latitude);
          const lng = toNumber(item.longitude);
          const hazard = normalizeHazard(item.category);
          if (lat === null || lng === null || !hazard) return null;
          return {
            ...item,
            lat,
            lng,
            hazard,
            area: item.location || item.das || "Lokasi kejadian",
          };
        })
        .filter(Boolean) as Candidate[],
    [incidents],
  );

  // Wilayah analisis aktif: batas administrasi terpilih, atau batas DAS
  // (mode DAS). Batas DAS di browser hanya untuk tampilan & filter titik;
  // analisis AI memakai batas DAS yang diambil server dari das_adm.
  const dasAnalysisActive = locationMode === "das" && Boolean(selectedDas);
  const dasName = String(
    selectedDas?.nama_das || selectedDas?.das_name || selectedDas?.label || selectedDas?.name || "",
  )
    .trim()
    .replace(/^DAS\s+/i, "");
  const dasLabel = dasName ? `DAS ${dasName}` : "";
  const activeAreaLabel =
    selectedAreaBoundary?.label || (dasAnalysisActive ? dasLabel : "");

  const analysisFeature = useMemo(() => {
    if (selectedAreaBoundary?.feature) return selectedAreaBoundary.feature as any;
    if (locationMode !== "das" || !selectedDas) return null;
    const geometry =
      selectedDas.geom ||
      selectedDas.geometry ||
      selectedDas.geojson?.geometry ||
      (selectedDas.geojson?.type ? selectedDas.geojson : null);
    if (!geometry?.type) return null;
    return geometry.type === "Feature"
      ? geometry
      : { type: "Feature", geometry, properties: {} };
  }, [selectedAreaBoundary, locationMode, selectedDas]);

  const analysisBbox = useMemo(() => geometryBbox(analysisFeature), [analysisFeature]);

  const insideAnalysisArea = useCallback(
    (candidate: Candidate) => {
      if (!analysisFeature) return false;
      // Prefilter bbox: batas DAS bisa ribuan vertex, cek poligon hanya bila perlu.
      if (analysisBbox) {
        const [minX, minY, maxX, maxY] = analysisBbox;
        if (candidate.lng < minX || candidate.lng > maxX || candidate.lat < minY || candidate.lat > maxY) {
          return false;
        }
      }
      try {
        return booleanPointInPolygon(point([candidate.lng, candidate.lat]), analysisFeature);
      } catch {
        return false;
      }
    },
    [analysisFeature, analysisBbox],
  );

  const selectedAreaIncidents = useMemo(() => {
    if (!analysisFeature) return [];
    return candidates.filter(insideAnalysisArea);
  }, [candidates, analysisFeature, insideAnalysisArea]);

  const filteredCandidates = useMemo(
    () =>
      candidates.filter((item) => {
        const text = `${item.title || ""} ${item.area} ${item.category || ""} ${
          item.das || ""
        }`.toLowerCase();
        return hazards.has(item.hazard) && text.includes(query.toLowerCase());
      }),
    [candidates, hazards, query],
  );

  const selectedAreaFilteredCandidates = useMemo(() => {
    if (!analysisFeature) return [];
    return filteredCandidates.filter(insideAnalysisArea);
  }, [filteredCandidates, analysisFeature, insideAnalysisArea]);

  const selected =
    candidates.find((item) => String(item.id) === String(selectedId)) || null;

  const floodEvidence = useMemo(() => {
    const floodIncidents = selectedAreaIncidents.filter(
      (item) => item.hazard === "Banjir",
    );
    const rainfall = floodIncidents
      .map((item) => toNumber(item.curah_hujan))
      .filter((value): value is number => value !== null);

    return {
      count: floodIncidents.length,
      avgRainfall: rainfall.length
        ? rainfall.reduce((sum, value) => sum + value, 0) / rainfall.length
        : null,
      maxRainfall: rainfall.length ? Math.max(...rainfall) : null,
      locations: Array.from(
        new Set(
          floodIncidents
            .map((item) => item.area || item.location || item.title)
            .filter(Boolean),
        ),
      ).slice(0, 4),
    };
  }, [selectedAreaIncidents]);

  const floodRecommendations = useMemo(() => {
    const dasName =
      selectedDas?.nama_das ||
      selectedDas?.name ||
      selectedDas?.das_name ||
      selectedDas?.label ||
      selectedAreaIncidents.find((item) => item.das)?.das ||
      "DAS belum teridentifikasi";

    const recommendations: Array<{
      title: string;
      status: string;
      text: string;
      source: string;
    }> = [];
    const rain = floodEvidence.maxRainfall ?? floodEvidence.avgRainfall;
    const bnpb = bnpbFlood.value;

    if (bnpb != null) {
      recommendations.push({
        title: "Gunakan evidence BNPB",
        status: "DATA TERSEDIA",
        text: `Indeks risiko banjir BNPB terbaca (${bnpb.toFixed(3)}). Gunakan sebagai salah satu evidence untuk menentukan prioritas mitigasi wilayah terpilih.`,
        source: "BNPB / InaRISK",
      });
    } else {
      recommendations.push({
        title: "Verifikasi risiko BNPB",
        status: "VERIFIKASI",
        text: "Indeks risiko banjir BNPB belum terbaca pada titik tengah wilayah; jangan menjadikan nilai BNPB sebagai dasar tunggal sebelum data berhasil diverifikasi.",
        source: "BNPB / InaRISK — belum terbaca",
      });
    }

    if (selectedDas) {
      recommendations.push({
        title: "Mitigasi berbasis DAS",
        status: "EVIDENCE DAS",
        text: `Kelola banjir berbasis DAS ${dasName}: kurangi limpasan di hulu, tingkatkan retensi/infiltrasi, dan jaga kapasitas saluran menuju hilir.`,
        source: `DAS — ${dasName}`,
      });
    } else {
      recommendations.push({
        title: "Identifikasi DAS",
        status: "DATA BELUM TERSEDIA",
        text: "Identifikasi DAS terlebih dahulu agar intervensi tidak berhenti pada titik terdampak dan dapat mencakup sumber limpasan dari hulu.",
        source: "SIMITI DAS — belum teridentifikasi",
      });
    }

    if (rain !== null) {
      recommendations.push({
        title: "Monitoring curah hujan",
        status: "DATA TERSEDIA",
        text: `Curah hujan terdata mencapai ${rain.toFixed(1)} (satuan mengikuti sumber); tingkatkan pemantauan hujan dan tinggi muka air ketika hujan meningkat.`,
        source: "Data kejadian SIMITI",
      });
    } else {
      recommendations.push({
        title: "Integrasikan curah hujan",
        status: "DATA BELUM TERSEDIA",
        text: "Data curah hujan kejadian belum tersedia; hubungkan data hujan historis/real-time sebelum menetapkan ambang operasional lokal.",
        source: "Curah hujan — belum tersedia",
      });
    }

    if (floodEvidence.count > 0) {
      recommendations.push({
        title: "Validasi riwayat kejadian",
        status: "EVIDENCE KEJADIAN",
        text: `Terdapat ${floodEvidence.count} kejadian banjir pada data SIMITI di wilayah terpilih; verifikasi titik berulang untuk prioritas drainase, sungai, dan jalur evakuasi.`,
        source: "SIMITI / Data Kejadian",
      });
    }

    if (bnpb != null && rain !== null && selectedDas) {
      recommendations.push({
        title: "Gabungkan evidence",
        status: "MULTI-EVIDENCE",
        text: "Gabungkan risiko BNPB, karakter DAS, dan curah hujan dalam satu matriks prioritas; gunakan verifikasi lapangan untuk keputusan desain/intervensi fisik.",
        source: "BNPB + DAS + Curah Hujan",
      });
    }

    return recommendations;
  }, [selectedDas, selectedAreaIncidents, floodEvidence, bnpbFlood.value]);

  const locateCandidateAdmin = useCallback(
    (candidate: Candidate, boundaries: AdminBoundary[]) => {
      const pt = point([candidate.lng, candidate.lat]);
      const match = boundaries.find((boundary) => {
        try {
          return booleanPointInPolygon(pt, boundary.feature as any);
        } catch {
          return false;
        }
      });
      return match || null;
    },
    [],
  );

  const groupCandidatesByBoundary = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        label: string;
        level: AdminLevel;
        boundary: AdminBoundary | null;
        candidates: Candidate[];
        center: [number, number];
        hazards: Set<Hazard>;
      }
    >();

    const visibleCandidates = selectedAreaFilteredCandidates;

    visibleCandidates.forEach((candidate) => {
      const boundary = locateCandidateAdmin(candidate, adminBoundaries);
      const fallbackLabel = candidate.area || "Lokasi kejadian";
      const key =
        boundary?.id || `${adminLevel}:fallback:${fallbackLabel.toLowerCase()}`;
      const existing = groups.get(key);
      if (existing) {
        existing.candidates.push(candidate);
        existing.hazards.add(candidate.hazard);
        const [lat, lng] = existing.center;
        const n = existing.candidates.length;
        existing.center = [
          (lat * (n - 1) + candidate.lat) / n,
          (lng * (n - 1) + candidate.lng) / n,
        ];
        return;
      }
      groups.set(key, {
        key,
        label: boundary?.label || fallbackLabel,
        level: adminLevel,
        boundary: boundary || null,
        candidates: [candidate],
        center: [candidate.lat, candidate.lng],
        hazards: new Set([candidate.hazard]),
      });
    });

    return Array.from(groups.values());
  }, [
    selectedAreaFilteredCandidates,
    adminBoundaries,
    adminLevel,
    locateCandidateAdmin,
    selectedAreaBoundary,
  ]);

  const fetchIncidents = useCallback(async () => {
    setLoading(true);
    try {
      const response = await smitiFetch(`${API_URL}/api/kejadian/list`, {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      const rows = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.data)
          ? payload.data
          : [];
      setIncidents(rows);
      // Initial state is map-only: do not auto-select an incident.
      setSelectedId(null);
      setAiResult(null);
      setDrawerOpen(false);
    } catch (error) {
      console.error("Gagal mengambil data kejadian:", error);
      setIncidents([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchLayerCount = useCallback(async () => {
    try {
      const response = await smitiFetch(`${API_URL}/api/layers`, {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      const sections = [
        "kerawanan",
        "mitigasiAdaptasi",
        "lainnya",
        "kejadian",
      ] as const;
      const catalog = sections.flatMap((section) =>
        (Array.isArray(data?.[section]) ? data[section] : []).map((item: any) => ({
          id: item?.id ?? item?.name,
          name: String(item?.name ?? item?.table_name ?? item?.id ?? "").trim(),
          section,
          year: item?.year ? Number(item.year) : undefined,
          category: item?.category,
        })),
      ).filter((item) => item.name);

      setLayerCatalog(catalog);
      setLayersCount(catalog.length);
      setSpatialLayerError("");
    } catch (error: any) {
      setLayersCount(null);
      setSpatialLayerError(
        error?.message || "Katalog layer WebGIS gagal dimuat.",
      );
    }
  }, []);

  const spatialRecommendations = useMemo(() => {
    const source = groupCandidatesByBoundary
      .filter((group) => group.center?.every(Number.isFinite))
      .map((group) => {
        const candidatesInGroup = group.candidates;
        const count = candidatesInGroup.length;
        const rainfallValues = candidatesInGroup
          .map((item) => toNumber(item.curah_hujan))
          .filter((value): value is number => value !== null);
        const rainfallMax = rainfallValues.length
          ? Math.max(...rainfallValues)
          : 0;
        const hazardSet = group.hazards;
        const dominantHazard =
          Array.from(hazardSet).sort(
            (a, b) =>
              candidatesInGroup.filter((x) => x.hazard === b).length -
              candidatesInGroup.filter((x) => x.hazard === a).length,
          )[0] || null;

        const densityScore = Math.min(40, count * 8);
        const rainfallScore =
          dominantHazard === "Banjir" ? Math.min(25, rainfallMax / 8) : 10;
        const multiHazardScore = Math.min(
          20,
          Math.max(0, hazardSet.size - 1) * 10,
        );
        const recencyScore = Math.min(
          15,
          candidatesInGroup.some((item) => {
            if (!item.date) return false;
            const d = new Date(item.date);
            return (
              Number.isFinite(d.getTime()) &&
              Date.now() - d.getTime() <= 365 * 24 * 60 * 60 * 1000
            );
          })
            ? 15
            : 7,
        );

        const score = Math.round(
          Math.min(
            100,
            densityScore + rainfallScore + multiHazardScore + recencyScore,
          ),
        );

        return {
          key: group.key,
          label: group.label,
          center: group.center,
          count,
          hazards: Array.from(hazardSet),
          dominantHazard,
          rainfallMax,
          score,
          representative: candidatesInGroup[0],
          boundary: group.boundary,
        };
      })
      .sort((a, b) => b.score - a.score || b.count - a.count);

    return source.slice(0, Math.max(1, recommendationLimit));
  }, [groupCandidatesByBoundary, recommendationLimit]);

  const requestAi = useCallback(
    async (candidate: Candidate | null, hazardOverride?: string) => {
      // Tanpa kandidat (wilayah tanpa titik kejadian) analisis tetap jalan
      // untuk wilayah terpilih; hazard dari chip filter atau "auto".
      if (!candidate && !selectedAreaBoundary?.feature && !dasAnalysisActive) {
        setAiResult(null);
        return;
      }
      setAiLoading(true);
      setAiError("");
      setAiFallbackMcda(null);
      setAiFallbackLayers(null);
      setAiFallbackSites(null);
      try {
        let areaForAi: {
          label: string;
          level?: string;
          geom?: any;
          das_name?: string;
          source: "selected_area" | "incident_administration" | "das";
        } | null = null;

        const selectedGeometry = selectedAreaBoundary?.feature?.geometry;

        if (dasAnalysisActive && dasName) {
          // Mode DAS: kirim nama saja; server mengambil & menyederhanakan
          // batas DAS dari das_adm (geometri DAS besar bisa > 3 MB).
          areaForAi = { label: dasLabel, level: "das", das_name: dasName, source: "das" };
        } else if (
          selectedGeometry &&
          ["Polygon", "MultiPolygon"].includes(selectedGeometry.type)
        ) {
          areaForAi = {
            label: selectedAreaBoundary!.label,
            level: selectedAreaBoundary!.level,
            geom: selectedGeometry,
            source: "selected_area",
          };
        } else if (!candidate) {
          throw new Error("Pilih wilayah administrasi atau DAS terlebih dahulu.");
        } else {
          const boundaryResponse = await smitiFetch(
            `${API_URL}/api/spatial/area-boundary`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
              },
              body: JSON.stringify({
                latitude: candidate.lat,
                longitude: candidate.lng,
              }),
            },
          );

          const boundaryData = await boundaryResponse.json().catch(() => null);

          if (
            !boundaryResponse.ok ||
            !boundaryData?.success ||
            !boundaryData?.data?.geom
          ) {
            throw new Error(
              boundaryData?.message ||
                "Poligon administrasi lokasi kejadian tidak ditemukan. Pilih wilayah atau periksa koordinat kejadian.",
            );
          }

          areaForAi = {
            label: boundaryData.data.label || candidate.area,
            level: boundaryData.data.level,
            geom: boundaryData.data.geom,
            source: "incident_administration",
          };
        }

        const response = await smitiFetch(
          `${API_URL}/api/ai/mitigation-recommendation`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({
              context: {
                selected_region: areaForAi.label,
                area:
                  areaForAi.source === "das"
                    ? { label: areaForAi.label, level: "das", das_name: areaForAi.das_name }
                    : { label: areaForAi.label, level: areaForAi.level, geom: areaForAi.geom },
                area_source: areaForAi.source,
                location_mode: locationMode,
                hazard: candidate
                  ? candidate.hazard.toLowerCase()
                  : hazardOverride || "auto",
                active_layers: Array.from(activeSpatialLayers),
                incident_id: candidate?.id ?? null,
                incident_title: candidate?.title ?? null,
                category_source: candidate?.category ?? null,
                event_date: candidate?.date ?? null,
                das:
                  candidate?.das ||
                  selectedDas?.nama_das ||
                  selectedDas?.name ||
                  selectedDas?.das_name ||
                  null,
                das_id: selectedDas?.id ?? candidate?.das_id ?? null,
                bnpb_flood_risk_index: bnpbFlood.value,
                bnpb_flood_risk_source: bnpbFlood.service,
                rainfall_average: floodEvidence.avgRainfall,
                rainfall_maximum: floodEvidence.maxRainfall,
                flood_event_count: floodEvidence.count,
                latitude: candidate?.lat ?? null,
                longitude: candidate?.lng ?? null,
                curah_hujan: candidate?.curah_hujan ?? null,
                description: candidate?.description ?? null,
                source: "SIMITI live spatial evidence",
              },
            }),
          },
        );
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.success) {
          if (data?.mcda) setAiFallbackMcda(data.mcda);
          if (data?.map_layers) setAiFallbackLayers(data.map_layers);
          if (Array.isArray(data?.recommendation_sites)) setAiFallbackSites(data.recommendation_sites);
          throw new Error(
            data?.message ||
              (response.status === 401
                ? "Sesi login berakhir. Silakan login ulang."
                : `HTTP ${response.status}`),
          );
        }
        setAiResult(data);
      } catch (error: any) {
        setAiResult(null);
        setAiError(error?.message || "AI recommendation gagal.");
      } finally {
        setAiLoading(false);
      }
    },
    [
      selectedDas,
      bnpbFlood,
      floodEvidence,
      selectedAreaBoundary,
      activeSpatialLayers,
      dasAnalysisActive,
      dasName,
      dasLabel,
      locationMode,
    ],
  );

  useEffect(() => {
    void fetchIncidents();
    void fetchLayerCount();
  }, [fetchIncidents, fetchLayerCount]);

  // Ref ke versi terbaru requestAi: efek seleksi hanya memicu AI saat lokasi
  // yang dipilih berubah, bukan setiap kali data wilayah/evidence ikut berubah.
  const requestAiRef = useRef(requestAi);
  useEffect(() => {
    requestAiRef.current = requestAi;
  }, [requestAi]);
  // Sinkronkan layer tematik dengan katalog WebGIS.
  // Pola mengikuti Kerawanan.tsx: katalog dari /api/layers, data vektor
  // dari endpoint GeoJSON; layer nasional yang sudah terverifikasi memakai WMS GeoServer.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const requestSeq = ++thematicRequestSeqRef.current;
    let cancelled = false;

    thematicLayerGroupsRef.current.forEach((layer) => {
      if (map.hasLayer(layer)) map.removeLayer(layer);
    });
    thematicLayerGroupsRef.current.clear();

    if (!activeSpatialLayers.size) {
      setSpatialLayerLoading(new Set());
      setSpatialLayerError("");
      return;
    }

    const wmsLayerNames: Record<string, string> = {
      risiko_banjir_bandang: "simiti:vw_risiko_banjir_bandang_wms",
      risiko_abrasi: "simiti:vw_risiko_abrasi_wms",
      risiko_longsor: "simiti:vw_risiko_longsor_wms",
      risiko_karhutla: "simiti:vw_risiko_karhutla_repaired_wms",
      bahaya_abrasi_dan_gelombang_ekstrim: "simiti:bahaya_abrasi_dan_gelombang_ekstrim",
      bahaya_banjir_bandang: "simiti:bahaya_banjir_bandang",
      bahaya_banjir: "simiti:bahaya_banjir",
      bahaya_kekeringan: "simiti:bahaya_kekeringan",
      rawan_longsor: "simiti:rawan_longsor",
      rawan_limpasan: "simiti:vw_rawan_limpasan_wms",
      rawan_karhutla: "simiti:vw_rawan_karhutla_wms",
      rawan_erosi: "simiti:rawan_erosi",
    };

    const loadLayers = async () => {
      const pending = new Set(activeSpatialLayers);
      setSpatialLayerLoading(pending);
      setSpatialLayerError("");

      for (const layerName of activeSpatialLayers) {
        if (cancelled || requestSeq !== thematicRequestSeqRef.current) return;
        const catalogItem = layerCatalog.find(
          (item) => item.name === layerName || String(item.id) === layerName,
        );
        if (!catalogItem) continue;

        try {
          const selectedGeometry = selectedAreaBoundary?.feature?.geometry;
          const hasSelectedArea = Boolean(selectedGeometry);
          const mapBounds = hasSelectedArea
            ? L.geoJSON(selectedAreaBoundary!.feature as any).getBounds()
            : map.getBounds();
          if (!mapBounds.isValid()) continue;

          const [[south, west], [north, east]] = [
            [mapBounds.getSouth(), mapBounds.getWest()],
            [mapBounds.getNorth(), mapBounds.getEast()],
          ];
          const bounds = `${south},${west},${north},${east}`;
          const zoom = map.getZoom();

          // Untuk layer risiko/bahaya yang sudah dipetakan di GeoServer,
          // tampilkan WMS nasional saat belum ada wilayah spesifik dipilih.
          if (!hasSelectedArea && wmsLayerNames[layerName]) {
            const wmsUrl = String(
              import.meta.env.VITE_GEOSERVER_WMS_URL || "/geoserver/simiti/wms",
            ).trim();
            const wmsLayer = L.tileLayer.wms(wmsUrl, {
              layers: wmsLayerNames[layerName],
              format: "image/png",
              transparent: true,
              version: "1.1.1",
              srs: "EPSG:4326",
              tiled: false,
            } as L.WMSOptions & { srs?: string });
            wmsLayer.on("tileerror", () => {
              if (!cancelled) {
                setSpatialLayerError(
                  `GeoServer WMS gagal memuat layer ${layerName}. Periksa publikasi layer di workspace simiti.`,
                );
              }
            });
            if (cancelled || requestSeq !== thematicRequestSeqRef.current) return;
            thematicLayerGroupsRef.current.set(layerName, wmsLayer);
            wmsLayer.addTo(map);
            pending.delete(layerName);
            setSpatialLayerLoading(new Set(pending));
            continue;
          }

          const params = new URLSearchParams({
            bounds,
            zoom: String(zoom),
          });
          const props = selectedAreaBoundary?.feature?.properties || {};
          const codeByLevel: Record<AdminLevel, string[]> = {
            provinsi: ["kode_prov", "kode_provinsi", "kdprov", "kode"],
            kabupaten: ["kode_kk", "kode_kab", "kode_kabupaten", "kdkab"],
            kecamatan: ["kode_kec", "kdkec"],
            kelurahan: ["kode_kd", "kode_desa", "kddesa"],
          };
          if (hasSelectedArea) {
            const code = codeByLevel[selectedAreaBoundary!.level]
              .map((key) => props?.[key])
              .find((value) => value !== undefined && value !== null && String(value).trim());
            if (code !== undefined) {
              params.set("adminCodes", JSON.stringify([String(code)]));
              params.set("adminLevel", selectedAreaBoundary!.level);
            }
          }

          const safeName = encodeURIComponent(layerName);
          const response = await smitiFetch(
            `${API_URL}/api/layers/${safeName}/geojson?${params.toString()}`,
            { headers: { Accept: "application/geo+json, application/json" } },
          );
          const payload = await response.json().catch(() => null);
          if (!response.ok) {
            throw new Error(
              payload?.message || payload?.error || `HTTP ${response.status}`,
            );
          }

          const geojson =
            payload?.type === "FeatureCollection"
              ? payload
              : payload?.geojson?.type === "FeatureCollection"
                ? payload.geojson
                : payload?.data?.type === "FeatureCollection"
                  ? payload.data
                  : null;
          if (!geojson || !Array.isArray(geojson.features)) {
            throw new Error("Respons layer bukan FeatureCollection GeoJSON.");
          }
          if (cancelled || requestSeq !== thematicRequestSeqRef.current) return;

          const vectorLayer = L.geoJSON(geojson as any, {
            style: (feature) => {
              const geometryType = feature?.geometry?.type;
              const isRisk = /risiko|bahaya|rawan/i.test(layerName);
              return {
                color: isRisk ? "#b45309" : "#2563eb",
                weight: 1,
                opacity: 0.85,
                fillColor: isRisk ? "#f59e0b" : "#60a5fa",
                fillOpacity: geometryType === "Polygon" || geometryType === "MultiPolygon" ? 0.32 : 0.15,
              };
            },
            pointToLayer: (_feature, latlng) =>
              L.circleMarker(latlng, {
                radius: 5,
                color: "#1d4ed8",
                weight: 1,
                fillColor: "#60a5fa",
                fillOpacity: 0.85,
              }),
            onEachFeature: (feature, featureLayer) => {
              const props = feature?.properties || {};
              const title =
                props.nama || props.namobj || props.name || props.label || layerName;
              featureLayer.bindTooltip(escapeHtml(String(title)), {
                sticky: true,
                className: "simiti-tooltip",
              });
            },
          });
          thematicLayerGroupsRef.current.set(layerName, vectorLayer);
          vectorLayer.addTo(map);
        } catch (error: any) {
          console.error("SIMITI AI: gagal memuat layer tematik", layerName, error);
          if (!cancelled) {
            setSpatialLayerError(
              `${layerName}: ${error?.message || "gagal dimuat"}`,
            );
          }
        } finally {
          pending.delete(layerName);
          if (!cancelled && requestSeq === thematicRequestSeqRef.current) {
            setSpatialLayerLoading(new Set(pending));
          }
        }
      }
    };

    void loadLayers();

    return () => {
      cancelled = true;
    };
  }, [activeSpatialLayers, layerCatalog, selectedAreaBoundary]);

  useEffect(() => {
    if (!selected) return;
    void requestAiRef.current(selected);
    setDrawerOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // Lapisan "dasar keputusan AI": data yang sama yang dibaca backend untuk AI.
  const mapLayers: MapLayers | null = aiResult?.map_layers || aiFallbackLayers;
  useEffect(() => {
    const map = mapInstanceRef.current;
    const zoneLayer = riskZoneLayerRef.current;
    const criticalLayer = criticalLayerRef.current;
    const mitigationLayer = mitigationLayerRef.current;
    if (!map) return;
    zoneLayer?.clearLayers();
    criticalLayer?.clearLayers();
    mitigationLayer?.clearLayers();

    if (zoneLayer && riskZoneVisible && mapLayers?.risk_zones?.features?.length) {
      L.geoJSON(mapLayers.risk_zones, {
        pane: "simitiZonePane",
        style: (feature: any) => {
          const color = riskZoneColor(feature?.properties?.kelas);
          return { color, weight: 1, fillColor: color, fillOpacity: 0.32 };
        },
        onEachFeature: (feature: any, layer) => {
          const p = feature?.properties || {};
          layer.bindTooltip(
            `Risiko ${p.kelas} · ±${p.luas_ha} ha${
              p.persen_wilayah != null ? ` (${p.persen_wilayah}% wilayah)` : ""
            }`,
            { sticky: true },
          );
        },
      }).addTo(zoneLayer);
    }

    if (criticalLayer && criticalVisible && mapLayers?.critical_land?.features?.length) {
      L.geoJSON(mapLayers.critical_land, {
        pane: "simitiCriticalPane",
        style: () => ({
          color: "#7c3aed",
          weight: 1.2,
          dashArray: "4 3",
          fillColor: "#7c3aed",
          fillOpacity: 0.14,
        }),
        onEachFeature: (feature: any, layer) => {
          const p = feature?.properties || {};
          layer.bindTooltip(`Lahan ${p.kelas} · ±${p.luas_ha} ha`, { sticky: true });
        },
      }).addTo(criticalLayer);
    }

    if (mitigationLayer && mitigationVisible && mapLayers?.existing_mitigation?.features?.length) {
      L.geoJSON(mapLayers.existing_mitigation, {
        pointToLayer: (feature: any, latlng) =>
          L.circleMarker(latlng, {
            radius: 6,
            color: "#1d4ed8",
            weight: 2,
            fillColor: feature?.properties?.relevan ? "#3b82f6" : "#bfdbfe",
            fillOpacity: 0.95,
          }),
        onEachFeature: (feature: any, layer) => {
          const p = feature?.properties || {};
          const jenis = MITIGATION_LABELS[p.jenis] || p.jenis;
          layer.bindTooltip(
            `${jenis}${p.nama ? `: ${p.nama}` : ""}${
              p.relevan ? " · relevan untuk bencana ini" : ""
            }`,
          );
        },
      }).addTo(mitigationLayer);
    }
  }, [mapLayers, riskZoneVisible, criticalVisible, mitigationVisible]);

  // Titik lokasi kegiatan mitigasi yang direkomendasikan AI (koordinat dari GIS).
  const recoSites: RecommendationSite[] = useMemo(
    () => aiResult?.recommendation_sites || aiFallbackSites || [],
    [aiResult, aiFallbackSites],
  );
  useEffect(() => {
    const layer = siteLayerRef.current;
    siteMarkersRef.current.clear();
    if (!layer) return;
    layer.clearLayers();
    if (!sitesVisible || !recoSites.length) return;
    recoSites.forEach((site) => {
      const color = siteColor(site);
      const icon = L.divIcon({
        className: "ai-site-pin-wrap",
        html: `<div class="ai-site-pin" style="background:${color}"><span>${escapeHtml(site.site_id)}</span></div>`,
        iconSize: [30, 38],
        iconAnchor: [15, 36],
        popupAnchor: [0, -32],
      });
      const k = site.kondisi || {};
      const conditions = Object.entries(SITE_CONDITION_LABELS)
        .filter(([key]) => k[key])
        .map(([key, label]) => `<li><b>${escapeHtml(label)}:</b> ${escapeHtml(k[key])}</li>`)
        .join("");
      const nearest = Array.isArray(k.sarana_terdekat) && k.sarana_terdekat.length
        ? `<li><b>Sarana terdekat:</b> ${k.sarana_terdekat
          .slice(0, 2)
          .map((x: any) => `${escapeHtml(MITIGATION_LABELS[x.jenis] || x.jenis)} ±${Number(x.jarak_m).toLocaleString("id-ID")} m`)
          .join(", ")}</li>`
        : "";
      const methods = site.assigned.length
        ? site.assigned
          .map(
            (a) => `<div class="ai-site-method"><b>${escapeHtml(a.method)}</b>
              <small>#${a.rank} ${escapeHtml(a.intervention)}</small>
              <p>${escapeHtml(a.technical_spec)}</p>
              ${a.reason ? `<em>${escapeHtml(a.reason)}</em>` : ""}</div>`,
          )
          .join("")
        : `<p class="ai-site-empty">Belum ada metode yang ditugaskan AI ke titik ini.</p>`;
      const marker = L.marker([site.lat, site.lng], { icon, zIndexOffset: 800 })
        .bindTooltip(
          `${escapeHtml(site.site_id)} · ${site.assigned.length ? escapeHtml(site.assigned.map((a) => a.method).join(", ")) : "kandidat lokasi"}`,
        )
        .bindPopup(
          `<div class="ai-site-popup">
            <strong>Lokasi ${escapeHtml(site.site_id)} · risiko ${escapeHtml(site.kelas_risiko)}</strong>
            <small>${site.lat.toFixed(5)}, ${site.lng.toFixed(5)} · zona ±${site.luas_zona_sekitar_ha} ha</small>
            ${methods}
            <ul>${conditions}${nearest}</ul>
            <small>Titik ditentukan GIS dari zona risiko; lokasi pasti perlu survei lapangan.</small>
          </div>`,
          { maxWidth: 320 },
        )
        .addTo(layer);
      siteMarkersRef.current.set(site.site_id, marker);
    });
  }, [recoSites, sitesVisible]);

  const focusSite = useCallback((siteId: string) => {
    const map = mapInstanceRef.current;
    const marker = siteMarkersRef.current.get(siteId);
    setSitesVisible(true);
    if (!map || !marker) return;
    map.flyTo(marker.getLatLng(), Math.max(map.getZoom(), 16), { duration: 0.8 });
    window.setTimeout(() => marker.openPopup(), 850);
  }, []);

  // Sembunyikan/tampilkan layer peta yang benar-benar digambar halaman ini.
  useEffect(() => {
    const map = mapInstanceRef.current;
    const pairs: Array<[L.LayerGroup | null, boolean]> = [
      [markerLayerRef.current, incidentLayerVisible],
      [boundaryLayerRef.current, boundaryLayerVisible],
    ];
    if (!map) return;
    pairs.forEach(([layer, visible]) => {
      if (!layer) return;
      if (visible && !map.hasLayer(layer)) layer.addTo(map);
      if (!visible && map.hasLayer(layer)) map.removeLayer(layer);
    });
  }, [incidentLayerVisible, boundaryLayerVisible]);

  const analyzePoint = useCallback(async (lat: number, lng: number, radius: number) => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (!pointLayerRef.current) pointLayerRef.current = L.layerGroup().addTo(map);
    const layer = pointLayerRef.current;
    layer.clearLayers();
    L.circle([lat, lng], {
      radius,
      color: "#0f766e",
      weight: 2,
      dashArray: "6 4",
      fillColor: "#14b8a6",
      fillOpacity: 0.12,
    }).addTo(layer);
    L.circleMarker([lat, lng], {
      radius: 7,
      color: "#fff",
      weight: 2,
      fillColor: "#0f766e",
      fillOpacity: 1,
    }).addTo(layer);
    setPointLoading(true);
    setPointError("");
    setPointResult(null);
    try {
      const response = await smitiFetch(`${API_URL}/api/ai/point-mitigation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat,
          lng,
          radius_m: radius,
          hazard: "auto",
          active_layers: activeLayersRef.current,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) {
        throw new Error(
          data?.message ||
            (response.status === 401
              ? "Sesi login berakhir. Silakan login ulang."
              : `HTTP ${response.status}`),
        );
      }
      setPointResult(data as PointAnalysis);
    } catch (error: any) {
      setPointError(error?.message || "Analisis titik gagal.");
    } finally {
      setPointLoading(false);
    }
  }, []);

  useEffect(() => {
    pointRadiusRef.current = pointRadius;
  }, [pointRadius]);

  useEffect(() => {
    activeLayersRef.current = Array.from(activeSpatialLayers);
  }, [activeSpatialLayers]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const container = map.getContainer();
    if (!pointMode) {
      container.style.cursor = "";
      return;
    }
    container.style.cursor = "crosshair";
    const onClick = (event: L.LeafletMouseEvent) => {
      void analyzePoint(event.latlng.lat, event.latlng.lng, pointRadiusRef.current);
    };
    map.on("click", onClick);
    return () => {
      map.off("click", onClick);
      container.style.cursor = "";
    };
  }, [pointMode, analyzePoint]);

  useEffect(() => {
    if (pointMode) return;
    pointLayerRef.current?.clearLayers();
    setPointResult(null);
    setPointError("");
  }, [pointMode]);

  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;

    const map = L.map(mapRef.current, {
      zoomControl: false,
      attributionControl: false,
      preferCanvas: true,
    }).setView([-2.5, 118], 5);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      minZoom: 3,
    }).addTo(map);

    L.control.zoom({ position: "topright" }).addTo(map);

    markerLayerRef.current = L.layerGroup().addTo(map);
    recommendationLayerRef.current = L.layerGroup().addTo(map);
    // Zona di bawah garis batas dan titik (overlayPane = 400).
    map.createPane("simitiZonePane").style.zIndex = "350";
    map.createPane("simitiCriticalPane").style.zIndex = "360";
    riskZoneLayerRef.current = L.layerGroup().addTo(map);
    criticalLayerRef.current = L.layerGroup().addTo(map);
    boundaryLayerRef.current = L.layerGroup().addTo(map);
    mitigationLayerRef.current = L.layerGroup().addTo(map);
    siteLayerRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    const syncAdminLevel = () => {
      const nextLevel = adminLevelForZoom(map.getZoom());
      setAdminLevel((current) => (current === nextLevel ? current : nextLevel));
    };
    map.on("zoomend", syncAdminLevel);

    const resize = () => map.invalidateSize(false);
    window.addEventListener("resize", resize);

    // EnterpriseLayout/route transitions can mount this map before the
    // content column has its final dimensions. Force Leaflet to recalculate
    // after the layout settles so tiles are painted immediately.
    const resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(mapRef.current);
    const resizeTimer = window.setTimeout(() => resize(), 80);
    const resizeTimer2 = window.setTimeout(() => resize(), 350);

    return () => {
      window.removeEventListener("resize", resize);
      resizeObserver.disconnect();
      window.clearTimeout(resizeTimer);
      window.clearTimeout(resizeTimer2);
      map.off("zoomend", syncAdminLevel);
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
      map.remove();
      mapInstanceRef.current = null;
      markerLayerRef.current = null;
      recommendationLayerRef.current = null;
      boundaryLayerRef.current = null;
      riskZoneLayerRef.current = null;
      criticalLayerRef.current = null;
      mitigationLayerRef.current = null;
      siteLayerRef.current = null;
      siteMarkersRef.current.clear();
      thematicLayerGroupsRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = markerLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    // First view is intentionally clean: hazards appear only after a
    // province / kabupaten / kecamatan is selected.
    if (!analysisFeature) return;

    groupCandidatesByBoundary.forEach((group) => {
      const first = group.candidates[0];
      if (!first) return;
      const isSelected = group.candidates.some(
        (item) => String(item.id) === String(selectedId),
      );
      const hazardList = Array.from(group.hazards);
      const dominantHazard = hazardList.length === 1 ? hazardList[0] : null;
      const meta = dominantHazard ? hazardMeta[dominantHazard] : null;
      const markerClass = meta?.markerClass || "hazard-mixed";
      const markerColor = hazardMarkerColor(dominantHazard);
      const count = group.candidates.length;
      const size = count >= 100 ? 58 : count >= 10 ? 52 : 46;
      const icon = L.divIcon({
        className: "simiti-admin-group-marker-wrap",
        html: `
          <div class="simiti-admin-group-marker ${markerClass} ${
            isSelected ? "selected" : ""
          }" style="
            width:${size}px;height:${size}px;border-radius:50%;
            background:${markerColor};border:3px solid rgba(255,255,255,.96);
            box-shadow:${isSelected ? "0 0 0 6px rgba(37,99,235,.18)," : ""} 0 5px 16px rgba(15,23,42,.34);
            display:flex;flex-direction:column;align-items:center;justify-content:center;
            color:#fff;font-family:Inter,ui-sans-serif,system-ui,sans-serif;
            cursor:pointer;box-sizing:border-box;
          ">
            <span style="font-size:${size >= 52 ? 15 : 13}px;line-height:1">${hazardMarkerGlyph(dominantHazard)}</span>
            <strong style="font-size:${size >= 52 ? 15 : 13}px;line-height:1.1;margin-top:2px;font-weight:900;text-shadow:0 1px 2px rgba(0,0,0,.25)">${count}</strong>
          </div>
        `,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });

      const marker = L.marker(group.center, { icon });
      const hazardText = hazardList.join(" · ");
      marker.bindTooltip(
        `<strong>${escapeHtml(group.label)}</strong><br/>${count} kejadian<br/>${escapeHtml(
          hazardText,
        )}`,
        {
          direction: "top",
          offset: [0, -(size / 2)],
          className: "simiti-tooltip",
        },
      );

      marker.on("click", () => {
        const selectedCandidate =
          group.candidates.find(
            (item) => String(item.id) === String(selectedId),
          ) || first;
        setSelectedId(selectedCandidate.id);
        setDrawerOpen(true);
        if (group.boundary?.feature) {
          try {
            const bounds = L.geoJSON(group.boundary.feature).getBounds();
            if (bounds.isValid()) {
              map.fitBounds(bounds, {
                padding: [90, 90],
                maxZoom: Math.max(map.getZoom(), 11),
              });
              return;
            }
          } catch {
            // fallback to the incident point below
          }
        }
        map.flyTo(group.center, Math.max(map.getZoom(), 10), { duration: 0.8 });
      });

      marker.addTo(layer);
    });
  }, [groupCandidatesByBoundary, selectedId, analysisFeature]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = recommendationLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    if (!analysisFeature || !recommendationLayerVisible) return;

    spatialRecommendations.forEach((item, index) => {
      const hazard = item.dominantHazard;
      const color =
        item.score >= 75 ? "#dc2626" : item.score >= 55 ? "#f97316" : "#16a34a";

      const icon = L.divIcon({
        className: "simiti-ai-recommendation-marker-wrap",
        html: `
          <div style="
            width:42px;height:42px;border-radius:50%;
            background:${color};border:3px solid rgba(255,255,255,.98);
            box-shadow:0 5px 16px rgba(15,23,42,.35);
            display:flex;flex-direction:column;align-items:center;justify-content:center;
            color:#fff;font-family:Inter,ui-sans-serif,system-ui,sans-serif;
            cursor:pointer;box-sizing:border-box;
          ">
            <span style="font-size:11px;line-height:1">${index + 1}</span>
            <strong style="font-size:11px;line-height:1.1">${item.score}</strong>
          </div>
        `,
        iconSize: [42, 42],
        iconAnchor: [21, 21],
      });

      const marker = L.marker(item.center, { icon });
      marker.bindTooltip(
        `<strong>${escapeHtml(item.label)}</strong><br/>Prioritas #${index + 1} · ${item.score}/100<br/>${escapeHtml(
          hazard || "Multi-risiko",
        )} · ${item.count} kejadian`,
        {
          direction: "top",
          offset: [0, -21],
          className: "simiti-tooltip",
        },
      );

      marker.on("click", () => {
        const candidate = item.representative;
        setSelectedId(candidate.id);
        setDrawerOpen(true);
        map.flyTo(item.center, Math.max(map.getZoom(), 11), { duration: 0.8 });
      });

      marker.addTo(layer);
    });
  }, [
    spatialRecommendations,
    recommendationLayerVisible,
    analysisFeature,
  ]);

  useEffect(() => {
    const layer = boundaryLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    const drawBoundary = (boundary: AdminBoundary, forceSelected = false) => {
      try {
        const isSelected =
          forceSelected || selectedAreaBoundary?.id === boundary.id;
        const boundaryLayer = L.geoJSON(boundary.feature, {
          interactive: true,
          style: {
            color: isSelected ? "#0f766e" : "#64748b",
            weight: isSelected ? 3 : adminLevel === "provinsi" ? 1.6 : 1,
            opacity: isSelected
              ? 0.95
              : adminLevel === "provinsi"
                ? 0.38
                : 0.22,
            fillColor: isSelected ? "#14b8a6" : "#94a3b8",
            fillOpacity: isSelected ? 0.12 : 0.02,
          },
          onEachFeature: (_feature, layerItem) => {
            layerItem.on({
              mouseover: () => {
                if (!isSelected) {
                  (layerItem as L.Path).setStyle({
                    weight: 2,
                    opacity: 0.6,
                    fillOpacity: 0.05,
                  });
                }
              },
              mouseout: () => {
                if (!isSelected) {
                  (layerItem as L.Path).setStyle({
                    weight: adminLevel === "provinsi" ? 1.6 : 1,
                    opacity: adminLevel === "provinsi" ? 0.38 : 0.22,
                    fillOpacity: 0.02,
                  });
                }
              },
              click: () => {
                setSelectedAreaBoundary(boundary);
                setSelectedId(null);
                setAiResult(null);
                setSelectedDas(null);
                setDasError("");
                setDrawerOpen(true);
                void fetchDasForArea(boundary);
                void fetchBnpbFloodForArea(boundary);
                setAreaSearchQuery(boundary.label);
                const bounds = boundaryLayer.getBounds();
                if (bounds.isValid()) {
                  mapInstanceRef.current?.fitBounds(bounds, {
                    padding: [90, 90],
                    maxZoom: adminLevel === "provinsi" ? 8 : 12,
                  });
                }
              },
            });
            layerItem.bindTooltip(escapeHtml(boundary.label), {
              sticky: true,
              className: "simiti-tooltip",
            });
          },
        }).addTo(layer);
      } catch {
        // Ignore malformed boundary geometry from legacy GIS layers.
      }
    };

    adminBoundaries.forEach((boundary) => drawBoundary(boundary));

    // Keep the selected parent area visible while the map zooms into its children.
    if (
      selectedAreaBoundary &&
      !adminBoundaries.some((item) => item.id === selectedAreaBoundary.id)
    ) {
      drawBoundary(selectedAreaBoundary, true);
    }
  }, [adminBoundaries, adminLevel, selectedAreaBoundary]);

  // Pencarian administrasi bersifat bebas: setiap level dapat dicari langsung
  // tanpa harus memilih level induk (provinsi/kabupaten/kecamatan) terlebih dulu.
  const searchCascadeLevel = async (level: CascadeLevel, value: string) => {
    const q = value.trim();
    const requestId = ++cascadeRequestRef.current;
    setCascadeQueries((old) => ({ ...old, [level]: value }));
    setCascadeOpen(level);
    if (q.length < 2) {
      setCascadeResults((old) => ({ ...old, [level]: [] }));
      setCascadeLoading(null);
      return;
    }

    setCascadeLoading(level);
    try {
      const params = new URLSearchParams({ query: q, level });
      const response = await smitiFetch(
        `${API_URL}/api/areas/search?${params.toString()}`,
        { headers: { Accept: "application/json" } },
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      const rows = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.results)
          ? payload.results
          : Array.isArray(payload?.data)
            ? payload.data
            : [];
      if (requestId !== cascadeRequestRef.current) return;
      const filtered = rows
        .filter(
          (item: any) =>
            item &&
            (item.label ||
              item.name ||
              item[level] ||
              item.kelurahan ||
              item.desa ||
              item.kecamatan ||
              item.kab_kota ||
              item.kabupaten ||
              item.provinsi),
        )
        .slice(0, 12);
      setCascadeResults((old) => ({ ...old, [level]: filtered }));
    } catch {
      if (requestId === cascadeRequestRef.current) {
        setCascadeResults((old) => ({ ...old, [level]: [] }));
      }
    } finally {
      if (requestId === cascadeRequestRef.current) setCascadeLoading(null);
    }
  };

  const chooseCascadeArea = (level: CascadeLevel, area: any) => {
    const label = String(
      area?.label ||
        area?.name ||
        area?.[level] ||
        area?.kelurahan ||
        area?.desa ||
        area?.kecamatan ||
        area?.kab_kota ||
        area?.kabupaten ||
        area?.provinsi ||
        "",
    );
    if (cascadeSearchTimerRef.current) clearTimeout(cascadeSearchTimerRef.current);
    setCascadeSelected({
      provinsi: level === "provinsi" ? area : null,
      kabupaten: level === "kabupaten" ? area : null,
      kecamatan: level === "kecamatan" ? area : null,
      kelurahan: level === "kelurahan" ? area : null,
    });
    setCascadeQueries({
      provinsi: level === "provinsi" ? label : "",
      kabupaten: level === "kabupaten" ? label : "",
      kecamatan: level === "kecamatan" ? label : "",
      kelurahan: level === "kelurahan" ? label : "",
    });
    setCascadeResults({ provinsi: [], kabupaten: [], kecamatan: [], kelurahan: [] });
    setCascadeOpen(null);
    setActiveCascadeLevel(level);
    selectArea({ ...area, level });
  };

  useEffect(() => () => {
    if (dasSearchTimerRef.current) clearTimeout(dasSearchTimerRef.current);
    if (cascadeSearchTimerRef.current) clearTimeout(cascadeSearchTimerRef.current);
    dasSearchRequestRef.current += 1;
    cascadeRequestRef.current += 1;
  }, []);

  const searchDasNames = async (query: string) => {
    const q = query.trim();
    const requestId = ++dasSearchRequestRef.current;
    if (q.length < 2) {
      setDasSearchResults([]);
      setShowDasSearchResults(false);
      setDasSearchLoading(false);
      return;
    }
    setDasSearchLoading(true);
    try {
      const response = await smitiFetch(
        `${API_URL}/api/das/search?query=${encodeURIComponent(q)}`,
        { headers: { Accept: "application/json" } },
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      const rows = Array.isArray(payload) ? payload : Array.isArray(payload?.results) ? payload.results : Array.isArray(payload?.data) ? payload.data : [];
      if (requestId !== dasSearchRequestRef.current) return;
      setDasSearchResults(rows.slice(0, 12));
      setShowDasSearchResults(true);
    } catch (error) {
      if (requestId !== dasSearchRequestRef.current) return;
      console.warn("Pencarian DAS gagal:", error);
      setDasSearchResults([]);
      setShowDasSearchResults(true);
    } finally {
      if (requestId === dasSearchRequestRef.current) setDasSearchLoading(false);
    }
  };

  const handleDasSearchInput = (value: string) => {
    setDasSearchQuery(value);
    if (dasSearchTimerRef.current) clearTimeout(dasSearchTimerRef.current);
    if (value.trim().length < 2) {
      dasSearchRequestRef.current += 1;
      setDasSearchResults([]);
      setShowDasSearchResults(false);
      setDasSearchLoading(false);
      return;
    }
    dasSearchTimerRef.current = setTimeout(() => void searchDasNames(value), 280);
  };

  const chooseSearchedDas = (das: any) => {
    const name = das?.nama_das || das?.label || das?.nama || das?.name || "DAS";
    setSelectedDas(das);
    setDasError("");
    setDasSearchQuery(name);
    setDasSearchResults([]);
    setShowDasSearchResults(false);
    setSelectedAreaBoundary(null);
    setSelectedId(null);
    setAiResult(null);
    setDrawerOpen(true);
    boundaryLayerRef.current?.clearLayers();
    dasSearchLayerRef.current?.remove();
    dasSearchLayerRef.current = null;
    const geometry = das?.geom || das?.geometry || das?.geojson?.geometry || (das?.geojson?.type ? das.geojson : null);
    if (geometry && mapInstanceRef.current) {
      try {
        const feature = geometry.type === "Feature" ? geometry : { type: "Feature", geometry, properties: das };
        const layer = L.geoJSON(feature as any, { style: { color: "#2563eb", weight: 3, opacity: 0.95, fillColor: "#60a5fa", fillOpacity: 0.13 } }).addTo(mapInstanceRef.current);
        dasSearchLayerRef.current = layer;
        const bounds = layer.getBounds();
        if (bounds.isValid()) mapInstanceRef.current.fitBounds(bounds, { padding: [70, 70], maxZoom: 11 });
      } catch (error) {
        console.warn("Geometri DAS tidak dapat ditampilkan:", error);
        setDasError("DAS ditemukan, tetapi geometri batasnya tidak dapat ditampilkan.");
      }
    } else {
      setDasError("DAS ditemukan, tetapi data geometri tidak tersedia.");
      const lat = toNumber(das?.latitude ?? das?.lat);
      const lng = toNumber(das?.longitude ?? das?.lng ?? das?.lon);
      if (lat !== null && lng !== null) mapInstanceRef.current?.flyTo([lat, lng], 9, { duration: 0.8 });
    }
  };

  const changeLocationMode = (mode: "administrasi" | "das") => {
    setLocationMode(mode);
    setAiResult(null);
    setAiError("");
    if (mode === "administrasi") {
      setSelectedDas(null);
      setDasSearchQuery("");
      setDasSearchResults([]);
      setShowDasSearchResults(false);
      dasSearchLayerRef.current?.remove();
      dasSearchLayerRef.current = null;
    } else {
      setSelectedAreaBoundary(null);
      setCascadeSelected({ provinsi: null, kabupaten: null, kecamatan: null, kelurahan: null });
      setCascadeQueries({ provinsi: "", kabupaten: "", kecamatan: "", kelurahan: "" });
      setCascadeResults({ provinsi: [], kabupaten: [], kecamatan: [], kelurahan: [] });
      setActiveCascadeLevel("provinsi");
      boundaryLayerRef.current?.clearLayers();
    }
  };

  const normalizeSearchText = (value: unknown) =>
    String(value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("id-ID")
      .trim();

  const searchAreas = async (value: string) => {
    const q = value.trim();
    const requestId = ++areaSearchRequestRef.current;
    if (q.length < 2) {
      setAreaSearchResults([]);
      setShowAreaResults(false);
      setAreaSearchError("");
      setAreaSearchLoading(false);
      return;
    }

    setAreaSearchLoading(true);
    setAreaSearchError("");
    setShowAreaResults(true);
    try {
      const levels = ["provinsi", "kabupaten", "kecamatan", "kelurahan"];
      const responses = await Promise.all(
        levels.map(async (level) => {
          try {
            const response = await smitiFetch(
              `${API_URL}/api/areas/search?query=${encodeURIComponent(q)}&level=${level}`,
              { headers: { Accept: "application/json" } },
            );
            if (!response.ok) return { ok: false, rows: [] as any[] };
            const payload = await response.json();
            const rows = Array.isArray(payload)
              ? payload
              : Array.isArray(payload?.results)
                ? payload.results
                : Array.isArray(payload?.data)
                  ? payload.data
                  : [];
            return { ok: true, rows };
          } catch {
            return { ok: false, rows: [] as any[] };
          }
        }),
      );
      if (requestId !== areaSearchRequestRef.current) return;

      const normalizedQuery = normalizeSearchText(q);
      const seen = new Set<string>();
      const merged = responses
        .flatMap((response) => response.rows)
        .filter((area: any) => {
          const label =
            area?.label ||
            area?.name ||
            area?.kelurahan ||
            area?.kecamatan ||
            area?.kab_kota ||
            area?.kabupaten ||
            area?.provinsi ||
            "";
          const key = `${normalizeSearchText(area?.level)}:${normalizeSearchText(label)}:${normalizeSearchText(area?.provinsi)}:${normalizeSearchText(area?.kab_kota || area?.kabupaten)}`;
          if (!label || seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .sort((a: any, b: any) => {
          const labelA = normalizeSearchText(
            a?.label ||
              a?.name ||
              a?.kelurahan ||
              a?.kecamatan ||
              a?.kab_kota ||
              a?.kabupaten ||
              a?.provinsi,
          );
          const labelB = normalizeSearchText(
            b?.label ||
              b?.name ||
              b?.kelurahan ||
              b?.kecamatan ||
              b?.kab_kota ||
              b?.kabupaten ||
              b?.provinsi,
          );
          const score = (label: string) =>
            label === normalizedQuery
              ? 0
              : label.startsWith(normalizedQuery)
                ? 1
                : label.includes(normalizedQuery)
                  ? 2
                  : 3;
          return (
            score(labelA) - score(labelB) || labelA.localeCompare(labelB, "id")
          );
        })
        .slice(0, 10);

      setAreaSearchResults(merged);
      if (!merged.length && responses.every((response) => !response.ok)) {
        setAreaSearchError(
          "Pencarian wilayah gagal terhubung ke layanan SIMITI. Coba lagi.",
        );
      } else if (!merged.length) {
        setAreaSearchError(
          "Wilayah tidak ditemukan. Coba nama kabupaten atau provinsi.",
        );
      }
    } finally {
      if (requestId === areaSearchRequestRef.current)
        setAreaSearchLoading(false);
    }
  };

  const handleAreaSearch = (value: string) => {
    setAreaSearchQuery(value);
    setAreaSearchError("");
    setShowAreaResults(value.trim().length >= 2);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (value.trim().length < 2) {
      areaSearchRequestRef.current += 1;
      setAreaSearchResults([]);
      setShowAreaResults(false);
      setAreaSearchLoading(false);
      return;
    }
    searchTimerRef.current = setTimeout(() => void searchAreas(value), 320);
  };

  const selectArea = (area: any) => {
    const map = mapInstanceRef.current;
    setShowAreaResults(false);
    const selectedLabel =
      area?.label ||
      area?.name ||
      area?.kelurahan ||
      area?.desa ||
      area?.kecamatan ||
      area?.kab_kota ||
      area?.provinsi ||
      "";
    setAreaSearchQuery(selectedLabel);
    const selectedSearchLevel: AdminLevel =
      area?.level === "kelurahan" || area?.level === "desa"
        ? "kelurahan"
        : area?.level === "kabupaten"
          ? "kabupaten"
          : area?.level === "kecamatan"
            ? "kecamatan"
            : "provinsi";
    setAdminLevel(selectedSearchLevel);
    setSelectedId(null);
    setAiResult(null);
    setDrawerOpen(true);
    setSelectedDas(null);
    setDasError("");

    if (area?.geom) {
      const level = (
        area?.level === "kelurahan" || area?.level === "desa"
          ? "kelurahan"
          : area?.level === "kabupaten"
            ? "kabupaten"
            : area?.level === "kecamatan"
              ? "kecamatan"
              : "provinsi"
      ) as AdminLevel;
      setSelectedAreaBoundary({
        id: `search:${level}:${selectedLabel}`,
        level,
        label: selectedLabel,
        provinsi: area?.provinsi,
        kab_kota: area?.kab_kota,
        kecamatan: area?.kecamatan,
        feature: { type: "Feature", geometry: area.geom, properties: area },
      });
    } else {
      setSelectedAreaBoundary(null);
    }

    const selectedBoundaryForDas: AdminBoundary | null = area?.geom
      ? {
          id: `search:${area?.level || "provinsi"}:${selectedLabel}`,
          level: (area?.level === "kelurahan" || area?.level === "desa"
            ? "kelurahan"
            : area?.level === "kabupaten"
              ? "kabupaten"
              : area?.level === "kecamatan"
                ? "kecamatan"
                : "provinsi") as AdminLevel,
          label: selectedLabel,
          provinsi: area?.provinsi,
          kab_kota: area?.kab_kota,
          kecamatan: area?.kecamatan,
          feature: { type: "Feature", geometry: area.geom, properties: area },
        }
      : null;

    void fetchDasForArea(selectedBoundaryForDas);
    void fetchBnpbFloodForArea(selectedBoundaryForDas);

    if (!map) return;

    boundaryLayerRef.current?.clearLayers();

    if (area?.geom) {
      const boundary = L.geoJSON(
        { type: "Feature", geometry: area.geom, properties: area } as any,
        {
          style: {
            color: "#0f766e",
            weight: 3,
            opacity: 0.9,
            fillColor: "#14b8a6",
            fillOpacity: 0.1,
          },
        },
      ).addTo(boundaryLayerRef.current || map);

      map.fitBounds(boundary.getBounds(), {
        padding: [70, 70],
        maxZoom: 13,
      });
    } else {
      const lat = toNumber(area?.latitude ?? area?.lat);
      const lng = toNumber(area?.longitude ?? area?.lng ?? area?.lon);
      if (lat !== null && lng !== null) {
        map.flyTo([lat, lng], 11, { duration: 0.9 });
      }
    }
  };

  const fallbackGeocode = async () => {
    const q = areaSearchQuery.trim();
    const map = mapInstanceRef.current;
    if (!map || q.length < 3) return;

    try {
      const response = await smitiFetch(
        `${API_URL}/api/geocode/search?q=${encodeURIComponent(q)}`,
        { headers: { Accept: "application/json" } },
      );
      const results = await response.json().catch(() => []);
      const result = Array.isArray(results) ? results[0] : null;
      const lat = toNumber(result?.lat);
      const lng = toNumber(result?.lon);

      if (lat !== null && lng !== null) {
        map.flyTo([lat, lng], 12, { duration: 1 });
        L.marker([lat, lng])
          .addTo(map)
          .bindPopup(escapeHtml(result?.display_name || q))
          .openPopup();
      }
    } catch (error) {
      console.warn("Fallback geocoder gagal:", error);
    }
  };

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([fetchIncidents(), fetchLayerCount()]);
    setRefreshing(false);
  };

  const exportGeoJson = () => {
    const exportSource = analysisFeature
      ? visibleLocations
      : filteredCandidates;
    const priorityFeatures = (aiResult?.priority_locations || []).map((loc) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [loc.lng, loc.lat] },
      properties: {
        type: "priority_location",
        rank: loc.rank,
        kelas_risiko: loc.kelas,
        luas_ha: loc.luas_ha,
        hazard: aiResult?.hazard ?? null,
        source: loc.source ?? null,
        basis: loc.basis ?? null,
      },
    }));
    const siteFeatures = recoSites.map((site) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [site.lng, site.lat] },
      properties: {
        type: "recommendation_site",
        site_id: site.site_id,
        kelas_risiko: site.kelas_risiko,
        hazard: aiResult?.hazard ?? null,
        metode: site.assigned.map((a) => a.method).join("; ") || null,
        intervensi: [...new Set(site.assigned.map((a) => a.intervention))].join("; ") || null,
        alasan: site.assigned.map((a) => a.reason).filter(Boolean).join(" | ") || null,
        ...(site.kondisi || {}),
        sarana_terdekat: site.kondisi?.sarana_terdekat
          ? JSON.stringify(site.kondisi.sarana_terdekat)
          : null,
      },
    }));
    const layerFeatures = [
      ...siteFeatures,
      ...(mapLayers?.risk_zones?.features || []),
      ...(mapLayers?.critical_land?.features || []),
      ...(mapLayers?.existing_mitigation?.features || []),
    ];
    const data = {
      type: "FeatureCollection",
      features: [...priorityFeatures, ...layerFeatures, ...exportSource.map((item) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [item.lng, item.lat] },
        properties: {
          id: item.id,
          title: item.title,
          category: item.category,
          date: item.date,
          location: item.location,
          das: item.das,
          curah_hujan: item.curah_hujan,
          description: item.description,
        },
      }))],
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/geo+json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "simiti-rekomendasi-lokasi.geojson";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const toggleHazard = (hazard: Hazard) => {
    setHazards((current) => {
      const next = new Set(current);
      if (next.has(hazard)) next.delete(hazard);
      else next.add(hazard);
      return next;
    });
  };

  const focusSelected = () => {
    if (!selected || !mapInstanceRef.current) return;
    mapInstanceRef.current.flyTo([selected.lat, selected.lng], 12, {
      duration: 0.8,
    });
    setDrawerOpen(true);
  };

  const risk = aiResult?.risk_level || "Belum dianalisis";
  const topRecommendation = aiResult?.recommendations?.[0];
  const SelectedIcon = selected ? hazardMeta[selected.hazard].icon : MapPinned;

  const hazardCounts = useMemo(() => {
    return (Object.keys(hazardMeta) as Hazard[]).reduce(
      (acc, hazard) => {
        acc[hazard] = candidates.filter(
          (item) => item.hazard === hazard,
        ).length;
        return acc;
      },
      {} as Record<Hazard, number>,
    );
  }, [candidates]);

  const topRecommendations = aiResult?.recommendations?.slice(0, 3) || [];
  const mcdaInfo: McdaResult | null = aiResult?.mcda || aiFallbackMcda;
  const aiAdaptation = aiResult?.adaptation_measures ?? [];
  const adaptationMeasures = aiAdaptation.length
    ? aiAdaptation.slice(0, 4)
    : ["Early Warning System", "Peningkatan kesiapsiagaan", "Jalur evakuasi"];

  const runAnalysis = () => {
    const topSpatial = spatialRecommendations[0];
    const candidate =
      topSpatial?.representative || selectedAreaFilteredCandidates[0] || null;
    setDrawerOpen(true);
    if (!candidate) {
      if (!selectedAreaBoundary?.feature && !dasAnalysisActive) {
        setAiError(
          locationMode === "das"
            ? "Cari dan pilih DAS terlebih dahulu untuk menjalankan analisis AI."
            : "Pilih wilayah (provinsi sampai kecamatan) atau DAS terlebih dahulu untuk menjalankan analisis AI.",
        );
        return;
      }
      // Wilayah tanpa titik kejadian: tetap dianalisis dari data risiko,
      // lingkungan dan sarana. Satu chip bencana aktif = hazard itu; "Semua" = auto.
      const hazardChoice =
        hazards.size === 1 ? Array.from(hazards)[0].toLowerCase() : "auto";
      setSelectedId(null);
      void requestAi(null, hazardChoice);
      return;
    }
    setRecommendationLayerVisible(true);
    if (String(selectedId) === String(candidate.id)) {
      void requestAi(candidate);
    } else {
      setSelectedId(candidate.id); // efek seleksi yang memanggil AI (sekali)
    }
  };

  const openBestLocation = () => {
    if (visibleLocations[0]) {
      setSelectedId(visibleLocations[0].id);
      return;
    }
    const best = aiResult?.priority_locations?.[0];
    if (best) {
      mapInstanceRef.current?.flyTo([best.lat, best.lng], 13, { duration: 0.8 });
    }
  };

  const recommendationScore = topRecommendation
    ? Math.round(Number(topRecommendation.priority_score) || 0)
    : null;
  const selectedSpatialScore = selected
    ? (spatialRecommendations.find(
        (item) => String(item.representative.id) === String(selected.id),
      )?.score ?? null)
    : null;
  const visibleLocations = spatialRecommendations.map(
    (item) => item.representative,
  );

  // Titik lokasi kegiatan AI untuk tabel hasil: yang ditugasi metode dulu,
  // diurutkan skor rekomendasi terbaiknya.
  const aiHazardLabel: Hazard | null = (() => {
    const h = String(aiResult?.hazard || "").toLowerCase();
    if (h.startsWith("banjir")) return "Banjir";
    if (h === "longsor") return "Longsor";
    if (h === "karhutla") return "Karhutla";
    if (h === "kekeringan") return "Kekeringan";
    if (h === "abrasi") return "Abrasi";
    return null;
  })();
  const siteRows = recoSites
    .map((site) => {
      const scores = site.assigned.map((a) =>
        Number(
          aiResult?.recommendations?.find((r) => r.rank === a.rank)?.priority_score,
        ) || 0,
      );
      return { site, score: scores.length ? Math.max(...scores) : null };
    })
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));

  return (
    <div className="simiti-enterprise-page simiti-ai-module">
      <div className="simiti-enterprise-body">
        <main className="simiti-enterprise-main">
          <header className="ai-module-header">
            <div className="ai-module-title">
              <div className="ai-title-icon">
                <BrainCircuit size={22} />
              </div>
              <div>
                <div className="ai-eyebrow">
                  SIMITI • DECISION SUPPORT SYSTEM
                </div>
                <h1>
                  Rekomendasi Lokasi Mitigasi &amp; Adaptasi{" "}
                  <span>Berbasis AI</span>
                </h1>
                <p>
                  Analisis spasial untuk menentukan lokasi prioritas dan model
                  intervensi berdasarkan risiko bencana serta evidence SIMITI.
                </p>
              </div>
            </div>
            <div className="ai-header-actions">
              <div className="ai-live-status">
                <i /> <span>DATA ENGINE</span>
                <b>LIVE</b>
              </div>
              <button
                type="button"
                className="ai-refresh"
                onClick={async () => {
                  setRefreshing(true);
                  await fetchIncidents();
                  await fetchLayerCount();
                  setRefreshing(false);
                }}
                disabled={refreshing}
              >
                <RefreshCw size={15} className={refreshing ? "spin" : ""} />{" "}
                {refreshing ? "Memuat..." : "Refresh Data"}
              </button>
              <button
                type="button"
                className="ai-primary-action"
                onClick={runAnalysis}
              >
                <Sparkles size={16} /> Analisis AI
              </button>
            </div>
          </header>

          <section className="ai-kpi-strip">
            <div className="ai-kpi-card">
              <span className="kpi-icon blue">
                <MapPinned size={17} />
              </span>
              <div>
                <small>
                  {analysisFeature
                    ? dasAnalysisActive && !selectedAreaBoundary
                      ? "TITIK KEJADIAN DI DAS"
                      : "TITIK KEJADIAN DI WILAYAH"
                    : "LOKASI DIANALISIS"}
                </small>
                <strong>
                  {analysisFeature
                    ? selectedAreaFilteredCandidates.length
                    : candidates.length}
                </strong>
                <em>{activeAreaLabel || "Seluruh data SIMITI"}</em>
              </div>
            </div>
            <div className="ai-kpi-card">
              <span className="kpi-icon emerald">
                <Target size={17} />
              </span>
              <div>
                <small>LOKASI PRIORITAS</small>
                <strong>
                  {aiResult?.priority_locations?.length
                    ? aiResult.priority_locations.length
                    : visibleLocations.length}
                </strong>
                <em>
                  {aiResult?.priority_locations?.length
                    ? `Zona risiko ${aiResult.priority_locations[0].kelas} (GIS)`
                    : "Hasil spatial scoring"}
                </em>
              </div>
            </div>
            <div className="ai-kpi-card">
              <span className="kpi-icon amber">
                <AlertTriangle size={17} />
              </span>
              <div>
                <small>RISIKO DOMINAN</small>
                <strong>
                  {aiResult?.hazard
                    ? aiResult.hazard.replace("_", " ").replace(/^./, (c) => c.toUpperCase())
                    : spatialRecommendations[0]?.dominantHazard || "—"}
                </strong>
                <em>
                  {aiResult?.hazard
                    ? (() => {
                        const top = aiResult.hazard_screening?.find(
                          (h) => h.hazard === aiResult.hazard,
                        );
                        const pct = aiResult.map_layers?.risk_zones?.features
                          ?.filter((f: any) => /tinggi/i.test(String(f.properties?.kelas)))
                          .reduce((sum: number, f: any) => sum + (Number(f.properties?.persen_wilayah) || 0), 0);
                        const share = top?.high_risk_percent ?? pct;
                        return `${share ? `${Math.round(share * 10) / 10}% wilayah risiko tinggi` : "Risiko terpetakan"}${
                          aiResult.hazard_source === "auto" ? " · dipilih otomatis" : ""
                        }`;
                      })()
                    : spatialRecommendations[0]
                      ? `${spatialRecommendations[0].count} evidence kejadian`
                      : "Pilih wilayah"}
                </em>
              </div>
            </div>
            <div className="ai-kpi-card">
              <span className="kpi-icon violet">
                <ShieldCheck size={17} />
              </span>
              <div>
                <small>CONFIDENCE AI</small>
                <strong>
                  {aiResult?.confidence != null
                    ? `${Math.round(Number(aiResult.confidence))}%`
                    : "—"}
                </strong>
                <em>{aiResult?.meta?.model || "Menunggu analisis"}</em>
              </div>
            </div>
          </section>

          <section className="ai-workspace">
            <div className="ai-map-column">
              <div className="ai-map-toolbar">
                <div className="ai-location-search" style={{ flex: "1 1 620px", minWidth: 280, maxWidth: 760, display: "flex", flexDirection: "column", gap: 10, padding: 12, border: "1px solid #dbe4ee", borderRadius: 16, background: "#f8fafc" }}>
                  <div role="tablist" aria-label="Mode pencarian wilayah" style={{ display: "flex", gap: 8 }}>
                    <button type="button" role="tab" aria-selected={locationMode === "administrasi"} onClick={() => changeLocationMode("administrasi")} style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 150, padding: "10px 14px", borderRadius: 13, border: locationMode === "administrasi" ? "1px solid #d6e2ec" : "1px solid transparent", background: locationMode === "administrasi" ? "#fff" : "transparent", color: locationMode === "administrasi" ? "#1e293b" : "#64748b", fontWeight: 700, boxShadow: locationMode === "administrasi" ? "0 3px 10px rgba(15,23,42,.06)" : "none" }}>
                      <span style={{ width: 19, height: 19, borderRadius: "50%", border: locationMode === "administrasi" ? "2px solid #059669" : "2px solid #94a3b8", display: "grid", placeItems: "center" }}>{locationMode === "administrasi" && <span style={{ width: 9, height: 9, borderRadius: "50%", background: "#059669" }} />}</span>Administrasi
                    </button>
                    <button type="button" role="tab" aria-selected={locationMode === "das"} onClick={() => changeLocationMode("das")} style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 110, padding: "10px 14px", borderRadius: 13, border: locationMode === "das" ? "1px solid #d6e2ec" : "1px solid transparent", background: locationMode === "das" ? "#fff" : "transparent", color: locationMode === "das" ? "#1e293b" : "#64748b", fontWeight: 700, boxShadow: locationMode === "das" ? "0 3px 10px rgba(15,23,42,.06)" : "none" }}>
                      <span style={{ width: 19, height: 19, borderRadius: "50%", border: locationMode === "das" ? "2px solid #059669" : "2px solid #94a3b8", display: "grid", placeItems: "center" }}>{locationMode === "das" && <span style={{ width: 9, height: 9, borderRadius: "50%", background: "#059669" }} />}</span>DAS
                    </button>
                  </div>
                  <div style={{ border: "1px solid #dbe4ee", borderRadius: 15, background: "#fff", padding: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 10 }}>
                      <div><div style={{ color: "#94a3b8", fontSize: 12, fontWeight: 800, letterSpacing: 1.3 }}>WILAYAH ANALISIS</div><div style={{ color: "#334155", fontSize: 14, marginTop: 3 }}>{locationMode === "administrasi" ? "Administrasi" : "Daerah Aliran Sungai"}</div></div>
                      <span style={{ borderRadius: 999, padding: "7px 12px", color: "#00865b", background: "#ecfdf5", fontSize: 11, fontWeight: 800 }}>{locationMode === "administrasi" ? "ADMIN" : "DAS"}</span>
                    </div>
                    {locationMode === "administrasi" ? <div style={{ display: "grid", gridTemplateColumns: "minmax(130px, 0.7fr) minmax(180px, 1.3fr)", gap: 10, position: "relative" }}>
                      <select value={activeCascadeLevel} onChange={(e) => { const level = e.target.value as CascadeLevel; if (cascadeSearchTimerRef.current) clearTimeout(cascadeSearchTimerRef.current); cascadeRequestRef.current += 1; setCascadeLoading(null); setActiveCascadeLevel(level); setCascadeQueries((old) => ({ ...old, [level]: "" })); setCascadeResults((old) => ({ ...old, [level]: [] })); setCascadeOpen(null); }} style={{ width: "100%", minWidth: 0, height: 48, border: "1px solid #dbe4ee", borderRadius: 14, padding: "0 13px", color: "#475569", background: "#f8fafc", outline: "none" }}>
                        {cascadeLevels.map((level) => { const labels: Record<CascadeLevel,string> = { provinsi: "Provinsi", kabupaten: "Kabupaten/Kota", kecamatan: "Kecamatan", kelurahan: "Kelurahan/Desa" }; return <option key={level} value={level}>{labels[level]}</option>; })}
                      </select>
                      <div style={{ position: "relative" }}>
                        <input value={cascadeQueries[activeCascadeLevel]} onFocus={() => { if (cascadeResults[activeCascadeLevel].length) setCascadeOpen(activeCascadeLevel); }} onChange={(e) => { const value = e.target.value; setCascadeSelected((old) => ({ ...old, [activeCascadeLevel]: null })); setCascadeQueries((old) => ({ ...old, [activeCascadeLevel]: value })); if (cascadeSearchTimerRef.current) clearTimeout(cascadeSearchTimerRef.current); if (value.trim().length < 2) { cascadeRequestRef.current += 1; setCascadeResults((old) => ({ ...old, [activeCascadeLevel]: [] })); setCascadeOpen(null); setCascadeLoading(null); } else { cascadeSearchTimerRef.current = setTimeout(() => void searchCascadeLevel(activeCascadeLevel, value), 280); } }} onKeyDown={(e) => { if (e.key === "Escape") setCascadeOpen(null); if (e.key === "Enter") { e.preventDefault(); if (cascadeSearchTimerRef.current) clearTimeout(cascadeSearchTimerRef.current); void searchCascadeLevel(activeCascadeLevel, cascadeQueries[activeCascadeLevel]); } }} autoComplete="off" placeholder={`Cari ${({provinsi:"provinsi",kabupaten:"kabupaten/kota",kecamatan:"kecamatan",kelurahan:"kelurahan/desa"} as Record<CascadeLevel,string>)[activeCascadeLevel]}...`} style={{ width: "100%", height: 48, boxSizing: "border-box", border: "1px solid #dbe4ee", borderRadius: 14, padding: "0 14px", color: "#334155", background: "#f8fafc", outline: "none" }} />
                        {cascadeLoading === activeCascadeLevel && <span style={{ position: "absolute", right: 12, top: 15 }}><RefreshCw size={16} className="spin" /></span>}
                        {cascadeOpen === activeCascadeLevel && cascadeQueries[activeCascadeLevel].trim().length >= 2 && <div className="ai-cascade-results" role="listbox" style={{ position: "absolute", zIndex: 2500, top: "calc(100% + 5px)", left: 0, right: 0, maxHeight: 230, overflowY: "auto", background: "white", border: "1px solid #dbe4ee", borderRadius: 12, boxShadow: "0 12px 28px rgba(15,23,42,.14)" }}>{cascadeResults[activeCascadeLevel].length ? cascadeResults[activeCascadeLevel].map((area, i) => { const label = area.label || area.name || area[activeCascadeLevel] || area.kelurahan || area.desa || area.kecamatan || area.kab_kota || area.kabupaten || area.provinsi || "Wilayah"; const detail = [area.kecamatan, area.kab_kota || area.kabupaten, area.provinsi].filter((v) => v && normalizeSearchText(v) !== normalizeSearchText(label)).join(" · "); return <button key={`${area.id || activeCascadeLevel}:${label}:${i}`} type="button" role="option" onClick={() => chooseCascadeArea(activeCascadeLevel, area)} style={{ display: "block", width: "100%", padding: "10px 12px", textAlign: "left", border: 0, borderBottom: "1px solid #f1f5f9", background: "white" }}><strong style={{ display: "block", color: "#334155", fontSize: 12 }}>{label}</strong>{detail && <small style={{ color: "#94a3b8", fontSize: 10 }}>{detail}</small>}</button>; }) : <div style={{ padding: 12, color: "#64748b", fontSize: 12 }}>{cascadeLoading === activeCascadeLevel ? "Mencari wilayah..." : "Tidak ada hasil pencarian."}</div>}</div>}
                      </div>
                    </div> : <div style={{ position: "relative" }}>
                      <input value={dasSearchQuery} onChange={(e) => handleDasSearchInput(e.target.value)} onFocus={() => { if (dasSearchResults.length || dasSearchQuery.trim().length >= 2) setShowDasSearchResults(true); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (dasSearchTimerRef.current) clearTimeout(dasSearchTimerRef.current); void searchDasNames(dasSearchQuery); } if (e.key === "Escape") setShowDasSearchResults(false); }} autoComplete="off" placeholder="Cari nama DAS..." style={{ width: "100%", height: 48, boxSizing: "border-box", border: "1px solid #dbe4ee", borderRadius: 14, padding: "0 14px", color: "#334155", background: "#f8fafc", outline: "none" }} />
                      {dasSearchLoading && <span style={{ position: "absolute", right: 12, top: 15 }}><RefreshCw size={16} className="spin" /></span>}
                      {showDasSearchResults && <div style={{ position: "absolute", zIndex: 2500, top: "calc(100% + 5px)", left: 0, right: 0, maxHeight: 230, overflowY: "auto", background: "white", border: "1px solid #dbe4ee", borderRadius: 12, boxShadow: "0 12px 28px rgba(15,23,42,.14)" }}>{dasSearchResults.length ? dasSearchResults.map((das, i) => { const name = das.nama_das || das.label || das.nama || das.name || "DAS"; return <button key={`${das.id || name}:${i}`} type="button" onClick={() => chooseSearchedDas(das)} style={{ display: "block", width: "100%", padding: "10px 12px", textAlign: "left", border: 0, borderBottom: "1px solid #f1f5f9", background: "white" }}><strong style={{ display: "block", color: "#334155", fontSize: 12 }}>{name}</strong><small style={{ color: "#94a3b8", fontSize: 10 }}>Daerah Aliran Sungai</small></button>; }) : <div style={{ padding: 12, color: "#64748b", fontSize: 12 }}>{dasSearchLoading ? "Mencari DAS..." : "DAS tidak ditemukan."}</div>}</div>}
                    </div>}
                    {(dasError || (locationMode === "administrasi" && selectedAreaBoundary?.label) || (locationMode === "das" && selectedDas)) && <div style={{ marginTop: 9, fontSize: 11, color: dasError ? "#b45309" : "#64748b" }}>{dasError || `Wilayah aktif: ${locationMode === "administrasi" ? selectedAreaBoundary?.label : selectedDas?.nama_das || selectedDas?.label || selectedDas?.name}`}</div>}
                  </div>
                </div>
                <div className="ai-map-scope">
                  <span>Wilayah aktif</span>
                  <strong>
                    {selectedAreaBoundary?.label || selectedDas?.nama_das || selectedDas?.label || "Belum dipilih"}
                  </strong>
                </div>
                <button
                  type="button"
                  className="ai-map-tool"
                  onClick={() =>
                    mapInstanceRef.current?.setView([-2.5, 118], 5)
                  }
                  title="Kembali ke Indonesia"
                >
                  <Navigation size={16} />
                </button>
                <button
                  type="button"
                  className={`ai-map-tool ${pointMode ? "active" : ""}`}
                  onClick={() => setPointMode((v) => !v)}
                  aria-pressed={pointMode}
                  title="Analisis titik: klik peta untuk melihat model mitigasi"
                >
                  <Crosshair size={16} />
                </button>
                <button
                  type="button"
                  className="ai-map-tool"
                  onClick={() => setShowLayers((v) => !v)}
                  title="Layer"
                >
                  <Layers3 size={16} />
                </button>
              </div>

              <div className="simiti-map-stage ai-map-stage">
                <div ref={mapRef} className="simiti-map" />

                {pointMode && (
                  <div className="point-card" role="region" aria-label="Analisis titik">
                    <div className="point-card-head">
                      <div>
                        <small>ANALISIS TITIK</small>
                        <h3>Model mitigasi di titik terpilih</h3>
                      </div>
                      <button type="button" onClick={() => setPointMode(false)} aria-label="Tutup">
                        <X size={15} />
                      </button>
                    </div>
                    <label className="point-radius">
                      Radius analisis: <b>{pointRadius >= 1000 ? `${pointRadius / 1000} km` : `${pointRadius} m`}</b>
                      <input
                        type="range"
                        min={500}
                        max={5000}
                        step={500}
                        value={pointRadius}
                        onChange={(e) => setPointRadius(Number(e.target.value))}
                      />
                    </label>
                    {!pointResult && !pointLoading && !pointError && (
                      <p className="point-hint">Klik titik mana pun di peta. Sistem membaca data kerawanan, lahan, dan sarana di sekitar titik, lalu mengusulkan model mitigasi.</p>
                    )}
                    {pointLoading && <p className="point-hint">Menganalisis data di sekitar titik…</p>}
                    {pointError && <p className="point-error">{pointError}</p>}
                    {pointResult?.no_mapped_risk && <p className="point-hint">{pointResult.message}</p>}
                    {pointResult && !pointResult.no_mapped_risk && (
                      <>
                        <div className="point-summary">
                          <div>
                            <small>Bencana dominan</small>
                            <strong>{(pointResult.hazard || "").replace("_", " ")}</strong>
                          </div>
                          <div>
                            <small>Skor MCDA</small>
                            <strong>
                              {pointResult.mcda?.score ?? "—"}
                              {pointResult.mcda?.score != null ? "/100" : ""}
                            </strong>
                          </div>
                          <div>
                            <small>Kelengkapan data</small>
                            <strong>{pointResult.mcda?.coverage_percent ?? "—"}%</strong>
                          </div>
                        </div>
                        {pointResult.explanation?.summary && (
                          <div className="point-ai">
                            <small>PENJELASAN AI</small>
                            <p>{pointResult.explanation.summary}</p>
                          </div>
                        )}
                        {(pointResult.external_data?.bmkg?.available ||
                          pointResult.external_data?.firms?.available) && (
                          <p className="point-userlayers">
                            {pointResult.external_data?.bmkg?.available &&
                              `BMKG (${pointResult.external_data.bmkg.desa}, ${pointResult.external_data.bmkg.kecamatan}): prakiraan hujan ±${pointResult.external_data.bmkg.hujan_total_mm} mm dalam 3 hari${
                                pointResult.external_data.bmkg.slot_hujan_lebat_atau_petir
                                  ? `, ${pointResult.external_data.bmkg.slot_hujan_lebat_atau_petir} slot hujan lebat/petir`
                                  : ""
                              }. `}
                            {pointResult.external_data?.firms?.available &&
                              `NASA FIRMS: ${pointResult.external_data.firms.hotspots} hotspot ${pointResult.external_data.firms.periode_hari} hari terakhir.`}
                          </p>
                        )}
                        {(pointResult.user_layers?.layers?.length ?? 0) > 0 && (
                          <p className="point-userlayers">
                            Layer pilihan Anda ikut dibaca AI:{" "}
                            {pointResult.user_layers!.layers
                              .map((l) => {
                                const top = l.classes?.[0];
                                const name = l.table.replace(/_/g, " ");
                                return l.status === "analysed" && top
                                  ? `${name} (${top.kelas}${top.persen_wilayah != null ? ` ${top.persen_wilayah}%` : ""})`
                                  : l.status === "already_analysed"
                                    ? `${name} (sudah bawaan)`
                                    : `${name} (${l.status === "no_overlap" ? "tidak beririsan" : "tidak dapat dioverlay"})`;
                              })
                              .join("; ")}
                          </p>
                        )}
                        {pointResult.explanation?.error && (
                          <p className="point-hint">{pointResult.explanation.error}</p>
                        )}
                        {pointResult.diagnosis?.[0]?.shares_percent && (
                          <p className="point-diag">
                            Risiko di radius: Tinggi {pointResult.diagnosis[0].shares_percent.tinggi}% · Sedang{" "}
                            {pointResult.diagnosis[0].shares_percent.sedang}% · Rendah{" "}
                            {pointResult.diagnosis[0].shares_percent.rendah}%
                            {pointResult.diagnosis[0].events_in_radius != null
                              ? ` · ${pointResult.diagnosis[0].events_in_radius} kejadian`
                              : ""}
                          </p>
                        )}
                        {(pointResult.recommendations?.length ?? 0) === 0 && (
                          <p className="point-hint">Belum ada model mitigasi yang memenuhi aturan untuk kondisi di titik ini.</p>
                        )}
                        <ol className="point-reco">
                          {pointResult.recommendations?.map((r) => (
                            <li key={r.recommendation_id} className={`status-${r.constraint_status}`}>
                              <div className="point-reco-head">
                                <b>{r.model_type}</b>
                                <span>
                                  {r.suitability_score != null ? `${Math.round(r.suitability_score)}/100 · ` : ""}
                                  {r.priority.replace("_", " ").toLowerCase()}
                                </span>
                              </div>
                              <em className="point-status">{POINT_STATUS_LABEL[r.constraint_status] || r.constraint_status}</em>
                              {pointResult.explanation?.items?.[r.recommendation_id] ? (
                                <p className="point-ai-item">{pointResult.explanation.items[r.recommendation_id]}</p>
                              ) : (
                                r.reasons.map((reason) => <p key={reason}>{reason}</p>)
                              )}
                              {r.required_checks.length > 0 && (
                                <small>Periksa: {r.required_checks.join("; ")}</small>
                              )}
                              {r.uncertainty.length > 0 && (
                                <small className="point-unc">Ketidakpastian: {r.uncertainty.join(" ")}</small>
                              )}
                            </li>
                          ))}
                        </ol>
                        {(pointResult.nearest_assets?.length ?? 0) > 0 && (
                          <details className="point-assets">
                            <summary>Sarana eksisting terdekat</summary>
                            <ul>
                              {pointResult.nearest_assets!
                                .slice()
                                .sort((a, b) => a.jarak_m - b.jarak_m)
                                .slice(0, 6)
                                .map((a) => (
                                  <li key={a.table}>
                                    {a.table.replace(/_/g, " ")}: {a.jarak_m >= 1000 ? `${(a.jarak_m / 1000).toFixed(1)} km` : `${a.jarak_m} m`}
                                    {a.nama ? ` — ${a.nama}` : ""}
                                  </li>
                                ))}
                            </ul>
                          </details>
                        )}
                        <p className="point-foot">
                          Kandidat, belum diverifikasi lapangan.{" "}
                          {pointResult.explanation?.ai_used
                            ? `Narasi disusun AI (${pointResult.explanation.model}) dari hasil analisis GIS; angka dan status berasal dari aturan.`
                            : "Alasan berasal dari aturan dan data GIS."}{" "}
                          {pointResult.limitations?.[0]}
                        </p>
                      </>
                    )}
                  </div>
                )}

                {showLayers && (
                  <div className="simiti-map-layer-card ai-layer-card">
                    <div className="layer-card-head">
                      <div>
                        <small>LAYER PETA</small>
                        <h3>Tematik</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowLayers(false)}
                      >
                        <X size={15} />
                      </button>
                    </div>
                    <p className="layer-group-title">Dasar keputusan AI</p>
                    {!mapLayers && (
                      <p className="layer-note">
                        Pilih wilayah lalu jalankan analisis AI untuk menampilkan
                        data yang dibaca AI.
                      </p>
                    )}
                    {(
                      [
                        [
                          `Zona risiko ${aiResult?.hazard ? aiResult.hazard.replace("_", " ") : ""}`.trim(),
                          mapLayers?.risk_zones?.features?.length ?? 0,
                          "kelas",
                          riskZoneVisible,
                          setRiskZoneVisible,
                        ],
                        [
                          "Lahan kritis",
                          mapLayers?.critical_land?.features?.length ?? 0,
                          "kelas",
                          criticalVisible,
                          setCriticalVisible,
                        ],
                        [
                          "Sarana mitigasi eksisting",
                          mapLayers?.existing_mitigation?.features?.length ?? 0,
                          "titik",
                          mitigationVisible,
                          setMitigationVisible,
                        ],
                        [
                          "Lokasi kegiatan rekomendasi AI",
                          recoSites.length,
                          "titik",
                          sitesVisible,
                          setSitesVisible,
                        ],
                      ] as Array<[string, number, string, boolean, (fn: (v: boolean) => boolean) => void]>
                    )
                      .filter(() => Boolean(mapLayers))
                      .map(([label, count, unit, visible, setVisible]) => (
                        <button
                          type="button"
                          key={label}
                          className={`layer-check ${visible && count ? "active" : ""}`}
                          aria-pressed={visible}
                          disabled={!count}
                          onClick={() => setVisible((v) => !v)}
                        >
                          <span>{count ? (visible ? "✓" : "□") : "–"}</span>
                          <b>{label}</b>
                          <em>{count ? `${count} ${unit}` : "tidak ada"}</em>
                        </button>
                      ))}
                    {(mapLayers?.omitted?.length ?? 0) > 0 && (
                      <p className="layer-note">
                        Sebagian lapisan terlalu besar untuk ditampilkan; pilih
                        wilayah yang lebih kecil.
                      </p>
                    )}

                    <p className="layer-group-title">Data pendukung</p>
                    {(
                      [
                        ["Batas wilayah terpilih", boundaryLayerVisible, setBoundaryLayerVisible],
                        ["Titik kejadian SIMITI", incidentLayerVisible, setIncidentLayerVisible],
                        ["Kandidat dari kejadian", recommendationLayerVisible, setRecommendationLayerVisible],
                      ] as Array<[string, boolean, (fn: (v: boolean) => boolean) => void]>
                    ).map(([label, visible, setVisible]) => (
                      <button
                        type="button"
                        key={label}
                        className={`layer-check ${visible ? "active" : ""}`}
                        aria-pressed={visible}
                        onClick={() => setVisible((v) => !v)}
                      >
                        <span>{visible ? "✓" : "□"}</span>
                        <b>{label}</b>
                      </button>
                    ))}

                    <div className="layer-check active" aria-label="Batas Administrasi aktif">
                      <span>✓</span>
                      <b>Batas Administrasi</b>
                      <small>Referensi wilayah</small>
                    </div>
                    {([
                      ["kerawanan", "Kerawanan"],
                      ["mitigasiAdaptasi", "Mitigasi & Adaptasi"],
                      ["lainnya", "Layer Lainnya"],
                      ["kejadian", "Kejadian"],
                    ] as const).map(([section, title]) => {
                      const items = layerCatalog.filter((item) => item.section === section);
                      if (!items.length) return null;
                      return (
                        <div className="ai-layer-section" key={section}>
                          <div className="ai-layer-section-title">
                            <b>{title}</b>
                            <small>{items.length} layer</small>
                          </div>
                          {items.map((item) => {
                            const key = item.name;
                            const active = activeSpatialLayers.has(key);
                            const isLoading = spatialLayerLoading.has(key);
                            return (
                              <button
                                type="button"
                                className={`layer-check ${active ? "active" : ""}`}
                                key={`${section}:${item.id}:${key}`}
                                aria-pressed={active}
                                disabled={isLoading}
                                title={key}
                                onClick={() => {
                                  setSpatialLayerError("");
                                  setActiveSpatialLayers((current) => {
                                    const next = new Set(current);
                                    if (next.has(key)) next.delete(key);
                                    else next.add(key);
                                    return next;
                                  });
                                }}
                              >
                                <span>{isLoading ? "…" : active ? "✓" : "□"}</span>
                                <b>{key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}</b>
                                <ChevronRight size={13} />
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                    {spatialLayerError && (
                      <div className="ai-layer-error" role="status">
                        {spatialLayerError}
                      </div>
                    )}
                    {!layerCatalog.length && (
                      <div className="ai-layer-empty">
                        {spatialLayerError || "Memuat katalog layer WebGIS…"}
                      </div>
                    )}
                    <div
                      className={`layer-ai-title ${recommendationLayerVisible ? "active" : ""}`}
                      onClick={() => setRecommendationLayerVisible((v) => !v)}
                      role="button"
                      tabIndex={0}
                    >
                      <span>{recommendationLayerVisible ? "✓" : "□"}</span>
                      <b>Titik Rekomendasi AI</b>
                      <ChevronRight size={13} />
                    </div>
                    <div className="layer-legend">
                      {riskZoneVisible && (mapLayers?.risk_zones?.features?.length ?? 0) > 0 &&
                        mapLayers!.risk_zones.features.map((f: any) => (
                          <span key={`z-${f.properties.kelas}`}>
                            <i
                              className="swatch"
                              style={{ background: riskZoneColor(f.properties.kelas) }}
                            />
                            Risiko {f.properties.kelas}
                          </span>
                        ))}
                      {criticalVisible && (mapLayers?.critical_land?.features?.length ?? 0) > 0 && (
                        <span>
                          <i className="swatch critical" /> Lahan kritis
                        </span>
                      )}
                      {mitigationVisible && (mapLayers?.existing_mitigation?.features?.length ?? 0) > 0 && (
                        <span>
                          <i className="swatch dot-blue" /> Sarana mitigasi
                        </span>
                      )}
                      {sitesVisible && recoSites.length > 0 && (
                        <span>
                          <i className="swatch" style={{ background: SITE_RANK_COLORS[0] }} /> Lokasi kegiatan AI
                          (warna = peringkat rekomendasi)
                        </span>
                      )}
                      {recommendationLayerVisible && visibleLocations.length > 0 && (
                        <>
                          <span><span className="dot red" /> Skor kejadian tinggi</span>
                          <span><span className="dot orange" /> Sedang</span>
                          <span><span className="dot green" /> Rendah</span>
                        </>
                      )}
                    </div>
                    <p className="layer-note">
                      Layer tematik lengkap (DAS, tutupan lahan, dll.) ada di menu
                      GIS.
                    </p>
                  </div>
                )}

                <div className="ai-map-status">
                  <span>
                    <i /> DATA SPASIAL LIVE
                  </span>
                  <span>
                    {filteredCandidates.length.toLocaleString("id-ID")} kandidat
                  </span>
                  <span>{layersCount ?? "—"} layer</span>
                  {activeSpatialLayers.size > 0 && (
                    <span>{activeSpatialLayers.size} aktif</span>
                  )}
                </div>
              </div>

              <div className="ai-workflow">
                <div className="workflow-step done">
                  <span>01</span>
                  <div>
                    <b>Integrasi Data Peta</b>
                    <small>PostGIS · layer risiko · DAS · kejadian</small>
                  </div>
                </div>
                <i>→</i>
                <div className="workflow-step done">
                  <span>02</span>
                  <div>
                    <b>Analisis Spasial</b>
                    <small>Overlay · evidence · spatial scoring</small>
                  </div>
                </div>
                <i>→</i>
                <div className="workflow-step active">
                  <span>03</span>
                  <div>
                    <b>AI Recommendation</b>
                    <small>Model mitigasi &amp; adaptasi</small>
                  </div>
                </div>
                <i>→</i>
                <div className="workflow-step">
                  <span>04</span>
                  <div>
                    <b>Visualisasi</b>
                    <small>Titik / layer rekomendasi</small>
                  </div>
                </div>
                <i>→</i>
                <div className="workflow-step">
                  <span>05</span>
                  <div>
                    <b>Output</b>
                    <small>GeoJSON · laporan · evidence</small>
                  </div>
                </div>
              </div>
            </div>

            <aside className="ai-recommendation-panel">
              <div className="ai-panel-head">
                <div>
                  <div className="ai-eyebrow">AI DECISION SUPPORT</div>
                  <h2>Panel Rekomendasi AI</h2>
                  <p>Pilih risiko untuk memfilter kandidat lokasi.</p>
                </div>
                <span className="ai-badge">
                  <Sparkles size={13} /> AI
                </span>
              </div>

              {aiLoading && (
                <div
                  role="status"
                  style={{
                    padding: "10px 12px",
                    marginBottom: 10,
                    borderRadius: 8,
                    background: "#EFF6FF",
                    color: "#1D4ED8",
                    fontSize: 12,
                  }}
                >
                  AI sedang membaca evidence spasial dan menyusun rekomendasi...
                </div>
              )}
              {!aiLoading && aiError && (
                <div
                  role="alert"
                  style={{
                    padding: "10px 12px",
                    marginBottom: 10,
                    borderRadius: 8,
                    background: "#FEF2F2",
                    color: "#B91C1C",
                    fontSize: 12,
                  }}
                >
                  Analisis AI gagal: {aiError}
                </div>
              )}
              {!aiLoading && !aiError && aiResult?.verification_needed && (
                <div
                  role="status"
                  style={{
                    padding: "10px 12px",
                    marginBottom: 10,
                    borderRadius: 8,
                    background: "#FFFBEB",
                    color: "#92400E",
                    fontSize: 12,
                  }}
                >
                  Perlu verifikasi lapangan:{" "}
                  {aiResult.verification_reason ||
                    "Bukti spasial belum cukup untuk memastikan rekomendasi."}
                </div>
              )}
              {!aiLoading &&
                !aiError &&
                aiResult &&
                !aiResult.verification_needed && (
                  <div
                    role="status"
                    style={{
                      padding: "10px 12px",
                      marginBottom: 10,
                      borderRadius: 8,
                      background: "#ECFDF5",
                      color: "#065F46",
                      fontSize: 12,
                    }}
                  >
                    Analisis AI selesai. Tetap verifikasi rekomendasi terhadap
                    kondisi lapangan.
                  </div>
                )}
              <div className="ai-candidate-search" role="search">
                <Search size={16} aria-hidden="true" />
                <input
                  aria-label="Cari kandidat lokasi"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cari lokasi, kejadian, atau DAS…"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Bersihkan pencarian kandidat"
                    onClick={() => setQuery("")}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <div
                className="ai-search-summary"
                role="status"
                aria-live="polite"
              >
                Menampilkan{" "}
                <strong>
                  {filteredCandidates.length.toLocaleString("id-ID")}
                </strong>{" "}
                kandidat dari {candidates.length.toLocaleString("id-ID")} data
                berkoordinat
                {query.trim() && (
                  <button type="button" onClick={() => setQuery("")}>
                    Hapus kata kunci
                  </button>
                )}
              </div>

              <div className="hazard-tabs">
                <button
                  type="button"
                  className={hazards.size === 5 ? "active" : ""}
                  onClick={() =>
                    setHazards(
                      new Set([
                        "Banjir",
                        "Longsor",
                        "Karhutla",
                        "Kekeringan",
                        "Abrasi",
                      ]),
                    )
                  }
                >
                  Semua
                </button>
                {(Object.keys(hazardMeta) as Hazard[]).map((hazard) => {
                  const Icon = hazardMeta[hazard].icon;
                  return (
                    <button
                      type="button"
                      key={hazard}
                      className={
                        hazards.size === 1 && hazards.has(hazard)
                          ? "active"
                          : ""
                      }
                      onClick={() => setHazards(new Set([hazard]))}
                    >
                      <Icon size={14} /> {hazard}
                    </button>
                  );
                })}
              </div>

              <div className="hazard-kpi-grid">
                {(Object.keys(hazardMeta) as Hazard[]).map((hazard) => {
                  const Icon = hazardMeta[hazard].icon;
                  return (
                    <button
                      type="button"
                      key={hazard}
                      className={`hazard-kpi ${hazardMeta[hazard].markerClass}`}
                      onClick={() => setHazards(new Set([hazard]))}
                    >
                      <span>
                        <Icon size={14} />
                      </span>
                      <strong>{hazardCounts[hazard]}</strong>
                      <small>lokasi {hazard}</small>
                    </button>
                  );
                })}
              </div>

              <div className="ai-panel-section-title">
                <div>
                  <small>PRIORITY RANKING</small>
                  <h3>Daftar Rekomendasi Lokasi</h3>
                </div>
                <span>{visibleLocations.length} lokasi</span>
              </div>
              <div className="ai-ranking-list">
                {visibleLocations.slice(0, 8).map((item, index) => {
                  const score = Math.round(
                    Number(spatialRecommendations[index]?.score) || 0,
                  );
                  const Icon = hazardMeta[item.hazard].icon;
                  return (
                    <button
                      type="button"
                      className={`ai-ranking-item ${String(selected?.id) === String(item.id) ? "selected" : ""}`}
                      key={item.id}
                      onClick={() => {
                        setSelectedId(item.id);
                        setRecommendationLayerVisible(true);
                        setDrawerOpen(true);
                      }}
                    >
                      <span
                        className={`rank-marker ${hazardMeta[item.hazard].markerClass}`}
                      >
                        <Icon size={14} />
                      </span>
                      <span className="rank-content">
                        <strong>{item.title || item.area}</strong>
                        <small>{item.area}</small>
                        <em>
                          <b>{item.hazard}</b> ·{" "}
                          {item.das || "DAS belum teridentifikasi"}
                        </em>
                      </span>
                      <span className="rank-score">
                        <b>{score}</b>
                        <small>/100</small>
                        <i>Detail</i>
                      </span>
                    </button>
                  );
                })}
                {!visibleLocations.length && (
                  <div className="ai-empty">
                    <MapPinned size={24} />
                    <strong>Pilih wilayah untuk memunculkan kandidat</strong>
                    <span>
                      Analisis spasial akan menggunakan evidence kejadian SIMITI
                      pada wilayah aktif.
                    </span>
                  </div>
                )}
              </div>

              <div className="ai-panel-footer">
                <button
                  type="button"
                  className="ai-primary-action full"
                  onClick={runAnalysis}
                >
                  <Sparkles size={15} /> Jalankan Analisis AI
                </button>
                <span>
                  <ShieldCheck size={13} /> Output AI menggunakan evidence
                  spasial SIMITI.
                </span>
              </div>
            </aside>
          </section>

          <section className="ai-results-grid">
            <article className="dash-card ranking-card ai-result-card">
              <div className="dash-title">
                <div>
                  <small>SPATIAL ANALYSIS OUTPUT</small>
                  <h3>Hasil Rekomendasi Lokasi</h3>
                </div>
                <div className="result-actions">
                  <span>{siteRows.length + visibleLocations.length} lokasi</span>
                  <button type="button" onClick={exportGeoJson}>
                    <Download size={14} /> GeoJSON
                  </button>
                </div>
              </div>
              <div className="rank-table">
                <div className="rank-row rank-head">
                  <span>No</span>
                  <span>Lokasi</span>
                  <span>Hazard</span>
                  <span>Score</span>
                  <span>Aksi</span>
                </div>
                {siteRows.map(({ site, score }) => {
                  const methods = [...new Set(site.assigned.map((a) => a.method))];
                  const place = [site.kondisi?.kel_desa, site.kondisi?.kecamatan]
                    .filter(Boolean)
                    .join(", ");
                  return (
                    <div className="rank-row ai-site-row" key={`site-${site.site_id}`}>
                      <span className="rank-no">
                        <i
                          className="ai-site-chip"
                          style={{ background: siteColor(site) }}
                        >
                          {site.site_id}
                        </i>
                      </span>
                      <span>
                        <strong>
                          {methods.length
                            ? methods.join(" · ")
                            : "Kandidat lokasi (belum ditugasi metode)"}
                        </strong>
                        <small>
                          {place ? `${place} · ` : ""}risiko {site.kelas_risiko}
                          {site.kondisi?.tutupan_lahan
                            ? ` · ${site.kondisi.tutupan_lahan}`
                            : ""}
                        </small>
                      </span>
                      {aiHazardLabel ? (
                        <span
                          className={`hazard-pill ${hazardMeta[aiHazardLabel].markerClass}`}
                        >
                          {aiHazardLabel}
                        </span>
                      ) : (
                        <span>—</span>
                      )}
                      <b>{score != null ? `${Math.round(score)}/100` : "—"}</b>
                      <button type="button" onClick={() => focusSite(site.site_id)}>
                        <Eye size={14} /> Peta
                      </button>
                    </div>
                  );
                })}
                {siteRows.length > 0 && visibleLocations.length > 0 && (
                  <div className="ai-site-row-divider">Kandidat dari titik kejadian</div>
                )}
                {visibleLocations.map((item, index) => (
                  <div className="rank-row" key={item.id}>
                    <span className="rank-no">{index + 1}</span>
                    <span>
                      <strong>{item.title || item.area}</strong>
                      <small>{item.area}</small>
                    </span>
                    <span
                      className={`hazard-pill ${hazardMeta[item.hazard].markerClass}`}
                    >
                      {item.hazard}
                    </span>
                    <b>
                      {Math.round(
                        Number(spatialRecommendations[index]?.score) || 0,
                      )}
                      /100
                    </b>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(item.id);
                        setDrawerOpen(true);
                        setRecommendationLayerVisible(true);
                      }}
                    >
                      <Eye size={14} /> Detail
                    </button>
                  </div>
                ))}
                {!visibleLocations.length && !siteRows.length && (
                  <div className="dash-empty">
                    Belum ada hasil. Pilih wilayah lalu jalankan analisis.
                  </div>
                )}
              </div>
            </article>

            <article className="dash-card detail-card ai-detail-enterprise">
              <div className="dash-title">
                <div>
                  <small>AI INSIGHT</small>
                  <h3>Detail Rekomendasi #{selected || aiResult ? "01" : "—"}</h3>
                </div>
                {recommendationScore !== null && (
                  <span className="score-badge">{recommendationScore}/100</span>
                )}
              </div>
              {selected || aiResult ? (
                <>
                  <div className="enterprise-location-head">
                    <div className="enterprise-location-icon">
                      <MapPinned size={20} />
                    </div>
                    <div>
                      <small>
                        {(selected?.hazard || aiResult?.hazard || "").toUpperCase()}
                        {!selected && aiResult?.hazard_source === "auto"
                          ? " · DIPILIH OTOMATIS"
                          : ""}
                      </small>
                      <h4>{selected?.title || selected?.area || aiResult?.area || "Wilayah terpilih"}</h4>
                      <p>
                        {selected
                          ? `${selected.area} · ${selected.date || "Tanggal tidak tersedia"}`
                          : "Analisis wilayah · tidak ada titik kejadian tercatat"}
                      </p>
                    </div>
                    <div className="confidence-box">
                      <small>CONFIDENCE</small>
                      <strong>
                        {aiResult?.confidence != null
                          ? `${Math.round(Number(aiResult.confidence))}%`
                          : "—"}
                      </strong>
                    </div>
                  </div>
                  {selected && (
                  <div className="enterprise-factors">
                    <div>
                      <span>Skor Spasial {selected.hazard}</span>
                      <i>
                        <b style={{ width: `${selectedSpatialScore ?? 0}%` }} />
                      </i>
                      <strong>{selectedSpatialScore ?? "—"}</strong>
                    </div>
                    <div>
                      <span>Curah Hujan</span>
                      <i>
                        <b
                          style={{
                            width: `${Math.min(100, Number(selected.curah_hujan) || 0)}%`,
                          }}
                        />
                      </i>
                      <strong>{selected.curah_hujan ?? "—"}</strong>
                    </div>
                    <div>
                      <span>Evidence Kejadian</span>
                      <i>
                        <b
                          style={{
                            width: `${Math.min(100, selectedAreaIncidents.length * 10)}%`,
                          }}
                        />
                      </i>
                      <strong>{selectedAreaIncidents.length}</strong>
                    </div>
                  </div>
                  )}
                  <div className="enterprise-model-columns">
                    <div>
                      <small>MODEL MITIGASI</small>
                      {topRecommendations.slice(0, 3).map((r, i) => (
                        <span key={r.intervention_id || i}>
                          <ShieldCheck size={13} />
                          {r.intervention}
                        </span>
                      ))}
                    </div>
                    <div>
                      <small>MODEL ADAPTASI</small>
                      <span>
                        <ShieldCheck size={13} />
                        Early Warning System
                      </span>
                      <span>
                        <ShieldCheck size={13} />
                        Peningkatan kesiapsiagaan
                      </span>
                      <span>
                        <ShieldCheck size={13} />
                        Jalur evakuasi
                      </span>
                    </div>
                  </div>
                  {mcdaInfo && (
                    <div className="enterprise-mcda">
                      <div className="enterprise-mcda-head">
                        <strong>Skor Prioritas Wilayah (MCDA)</strong>
                        <span>
                          {mcdaInfo.score ?? "—"}
                          {mcdaInfo.score != null ? "/100" : ""} ·{" "}
                          {mcdaInfo.category}
                        </span>
                      </div>
                      <small
                        className={
                          mcdaInfo.low_coverage ? "mcda-coverage low" : "mcda-coverage"
                        }
                      >
                        Kelengkapan data indikator: {mcdaInfo.coverage_percent}%
                        {mcdaInfo.low_coverage
                          ? " — skor perlu dikonfirmasi data/survei tambahan"
                          : ""}
                      </small>
                      {mcdaInfo.indicators.map((indicator) => (
                        <div
                          key={indicator.key}
                          className={
                            indicator.available ? "mcda-row" : "mcda-row missing"
                          }
                          title={indicator.basis}
                        >
                          <span>
                            {indicator.label} <em>({indicator.weight}%)</em>
                          </span>
                          <i>
                            <b style={{ width: `${indicator.value ?? 0}%` }} />
                          </i>
                          <strong>
                            {indicator.available
                              ? Math.round(Number(indicator.value))
                              : "n/a"}
                          </strong>
                        </div>
                      ))}
                    </div>
                  )}
                  {topRecommendations.length > 0 && (
                    <div className="enterprise-reco-list">
                      <strong>Rekomendasi Intervensi</strong>
                      <ol>
                        {topRecommendations.map((r) => (
                          <li key={r.intervention_id}>
                            <div>
                              <b>{r.intervention}</b>
                              <span>
                                {Math.round(Number(r.priority_score) || 0)}/100 ·
                                urgensi {r.urgency}
                              </span>
                            </div>
                            <p>{r.why}</p>
                            {(r.specific_methods?.length ?? 0) > 0 && (
                              <div className="ai-specific-methods">
                                {r.specific_methods!.map((mth) => (
                                  <div className="ai-specific-method" key={mth.method_id}>
                                    <b>{mth.method}</b>
                                    <p>{mth.technical_spec}</p>
                                    {mth.site_ids.length > 0 && (
                                      <div className="ai-site-chips">
                                        <span>Lokasi:</span>
                                        {mth.site_ids.map((id) => (
                                          <button
                                            type="button"
                                            key={id}
                                            className="ai-site-chip"
                                            style={{
                                              background: SITE_RANK_COLORS[(r.rank - 1) % SITE_RANK_COLORS.length],
                                            }}
                                            title={`Tampilkan titik ${id} di peta`}
                                            onClick={() => focusSite(id)}
                                          >
                                            {id}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                    {mth.site_reason && <em>{mth.site_reason}</em>}
                                  </div>
                                ))}
                              </div>
                            )}
                            {r.evidence?.length > 0 && (
                              <small>Bukti: {r.evidence.join("; ")}</small>
                            )}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                  {(aiResult?.priority_locations?.length ?? 0) > 0 && (
                    <div className="enterprise-reco-list">
                      <strong>Zona Prioritas (ditentukan GIS)</strong>
                      <ol>
                        {aiResult!.priority_locations!.map((loc) => (
                          <li key={`${loc.lat},${loc.lng}`}>
                            <div>
                              <b>
                                Zona risiko {loc.kelas} · ±
                                {loc.luas_ha.toLocaleString("id-ID")} ha
                              </b>
                              <button
                                type="button"
                                className="priority-go"
                                onClick={() => {
                                  setRiskZoneVisible(true);
                                  mapInstanceRef.current?.flyTo(
                                    [loc.lat, loc.lng],
                                    14,
                                    { duration: 0.8 },
                                  );
                                }}
                              >
                                Lihat di peta
                              </button>
                            </div>
                          </li>
                        ))}
                      </ol>
                      <small>
                        Zona diambil dari poligon {aiResult?.hazard ? `risiko_${aiResult.hazard}` : "risiko"} kelas
                        tertinggi di wilayah ini. Lokasi tepat penerapan butuh
                        survei lapangan.
                      </small>
                    </div>
                  )}
                  {aiResult?.das_context && (
                    <div className="enterprise-reason ai-das-context">
                      <strong>Konteks DAS {aiResult.das_context.nama_das}</strong>
                      <p>
                        {aiResult.das_context.luas_ha != null &&
                          `Luas ±${Math.round(aiResult.das_context.luas_ha).toLocaleString("id-ID")} ha. `}
                        {aiResult.das_context.jumlah_kab_kota != null &&
                          `Melintasi ${aiResult.das_context.jumlah_kab_kota} kabupaten/kota` +
                            (aiResult.das_context.jumlah_provinsi
                              ? ` di ${aiResult.das_context.jumlah_provinsi} provinsi`
                              : "") +
                            ". "}
                        {(aiResult.das_context.kab_kota || []).length > 0 &&
                          `Porsi terluas: ${(aiResult.das_context.kab_kota || [])
                            .slice(0, 3)
                            .map((k) => `${k.kab_kota}${k.persen_das != null ? ` (${k.persen_das}%)` : ""}`)
                            .join(", ")}.`}
                      </p>
                      {aiResult.das_context.catatan && <small>{aiResult.das_context.catatan}</small>}
                    </div>
                  )}
                  <div className="enterprise-reason">
                    <strong>Alasan Rekomendasi</strong>
                    <p>
                      {topRecommendation?.why ||
                        aiResult?.diagnosis ||
                        "Jalankan analisis AI untuk mendapatkan alasan rekomendasi berbasis evidence SIMITI."}
                    </p>
                  </div>
                </>
              ) : (
                <div className="dash-empty large">
                  <Target size={28} />
                  <strong>Belum ada lokasi terpilih</strong>
                  <p>
                    Klik kandidat pada panel kanan atau jalankan analisis AI.
                  </p>
                </div>
              )}
            </article>
          </section>

          <section className="ai-audit-grid">
            <article className="dash-card process-card">
              <div className="dash-title">
                <div>
                  <small>TRANSPARENCY</small>
                  <h3>Alur Keputusan Sistem</h3>
                </div>
              </div>
              <div className="process-flow enterprise-flow">
                <div>
                  <span>01</span>
                  <b>PostGIS</b>
                  <small>Data spasial &amp; layer risiko</small>
                </div>
                <i>→</i>
                <div>
                  <span>02</span>
                  <b>Spatial Engine</b>
                  <small>Overlay, evidence, scoring</small>
                </div>
                <i>→</i>
                <div>
                  <span>03</span>
                  <b>AI Engine</b>
                  <small>Reasoning &amp; model rekomendasi</small>
                </div>
                <i>→</i>
                <div>
                  <span>04</span>
                  <b>SIMITI UI</b>
                  <small>Peta, ranking &amp; output</small>
                </div>
              </div>
            </article>
            <article className="dash-card json-card">
              <div className="dash-title">
                <div>
                  <small>AUDIT TRAIL</small>
                  <h3>AI Response</h3>
                </div>
                <span>LIVE</span>
              </div>
              <pre>
                {JSON.stringify(
                  aiResult || {
                    status: "waiting",
                    wilayah: activeAreaLabel || null,
                    kandidat: visibleLocations.length,
                  },
                  null,
                  2,
                )}
              </pre>
              <button
                type="button"
                onClick={() =>
                  navigator.clipboard?.writeText(
                    JSON.stringify(aiResult || {}, null, 2),
                  )
                }
              >
                Salin JSON
              </button>
            </article>
          </section>
        </main>

        <aside className={`simiti-assistant-panel ${drawerOpen ? "open" : ""}`}>
          <div className="assistant-head">
            <div className="assistant-avatar">
              <Sparkles size={16} />
            </div>
            <div>
              <strong>AI Assistant — DSS Mitigasi</strong>
              <small>Evidence SIMITI</small>
            </div>
            <button type="button" onClick={() => setDrawerOpen(false)}>
              <X size={16} />
            </button>
          </div>
          <div className="assistant-body">
            <div className="chat-bubble bot">
              Saya dapat membantu membaca hasil spatial scoring dan menjelaskan
              alasan rekomendasi.
            </div>
            {!selected && aiResult && (
              <div className="chat-bubble bot">
                Wilayah aktif: <b>{aiResult.area}</b>
                {aiResult.hazard ? ` · ${aiResult.hazard}` : ""}.{" "}
                {aiResult.ai_used === false
                  ? "Tidak ada risiko terpetakan, AI tidak dipanggil."
                  : `${aiResult.recommendations?.length || 0} rekomendasi, ${aiResult.priority_locations?.length || 0} titik prioritas.`}
              </div>
            )}
            {selected && (
              <div className="chat-bubble bot">
                Lokasi aktif: <b>{selected.area}</b>.{" "}
                {recommendationScore
                  ? `Prioritas ${recommendationScore}/100.`
                  : "Skor belum tersedia."}
              </div>
            )}
            <button type="button" className="chat-action" onClick={runAnalysis}>
              <Sparkles size={13} /> Tampilkan rekomendasi
            </button>
            <button
              type="button"
              className="chat-action secondary"
              onClick={openBestLocation}
            >
              Buka lokasi terbaik
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
