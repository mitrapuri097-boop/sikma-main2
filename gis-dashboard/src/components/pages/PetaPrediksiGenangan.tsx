import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { API_URL } from "../../api";

declare global {
  interface Window {
    L?: any;
  }
}

type SourceStatus = "connected" | "pending" | "reference" | "offline";

type SourceItem = {
  id: string;
  name: string;
  description: string;
  endpoint: string;
  status: SourceStatus;
};

const API = {
  // Endpoint ini mengikuti pola endpoint spasial SIMITI yang sudah digunakan.
  riskLayer: (bounds: string, zoom: number) =>
    `/api/layers/risiko_banjir/geojson?bounds=${encodeURIComponent(bounds)}&zoom=${zoom}`,

  // Endpoint berikut adalah kontrak integrasi yang disiapkan untuk backend.
  // Aktifkan setelah route terkait benar-benar tersedia di server.js.
  tmat: "/api/proyeksi-banjir/tmat",
  rainfall: "/api/proyeksi-banjir/curah-hujan",
  riverDischarge: "/api/proyeksi-banjir/debit-sungai",
  stations: "/api/proyeksi-banjir/stasiun",
  sensors: "/api/proyeksi-banjir/sensor",
  simulation: "/api/proyeksi-banjir/simulasi",
  forecast: "/api/proyeksi-banjir/prediksi-genangan",
  health: "/api/layer-overlay/health",
};

const SOURCES: SourceItem[] = [
  {
    id: "awlr",
    name: "TMA / AWLR",
    description: "Telemetri tinggi muka air sungai",
    endpoint: API.tmat,
    status: "pending",
  },
  {
    id: "rain",
    name: "Curah Hujan BMKG",
    description: "Observasi dan prakiraan hujan",
    endpoint: API.rainfall,
    status: "pending",
  },
  {
    id: "sensor",
    name: "Sensor Mandiri SIMITI",
    description: "Sensor sungai dan perangkat telemetri",
    endpoint: API.sensors,
    status: "pending",
  },
  {
    id: "discharge",
    name: "Debit Sungai",
    description: "Debit dan kondisi hidraulik sungai",
    endpoint: API.riverDischarge,
    status: "pending",
  },
  {
    id: "inarisk",
    name: "InaRISK BNPB",
    description: "Layer referensi bahaya dan paparan",
    endpoint: "https://inarisk.bnpb.go.id/",
    status: "reference",
  },
];

const STATUS_LABEL: Record<SourceStatus, string> = {
  connected: "Terhubung",
  pending: "Menunggu API",
  reference: "Referensi",
  offline: "Tidak tersedia",
};

const cx = (...values: Array<string | false | null | undefined>) =>
  values.filter(Boolean).join(" ");

const PetaPrediksiGenangan: React.FC = () => {
  const mapElementRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const riskLayerRef = useRef<any>(null);

  const [mapMode, setMapMode] = useState<"street" | "satellite" | "terrain">("satellite");
  const [das, setDas] = useState("DAS Ciliwung");
  const [horizon, setHorizon] = useState(3);
  const [model, setModel] = useState("HEC-RAS 2D");
  const [rainScenario, setRainScenario] = useState("100");
  const [activeTab, setActiveTab] = useState("summary");
  const [loadingLayer, setLoadingLayer] = useState(false);
  const [layerMessage, setLayerMessage] = useState("Menyiapkan layer spasial SIMITI");
  const [simulationState, setSimulationState] = useState<"idle" | "queued">("idle");
  const [apiHealth, setApiHealth] = useState<"checking" | "ok" | "unknown">("checking");
  const [selectedSource, setSelectedSource] = useState<string | null>(null);

  const apiUrl = useCallback(
    (path: string) => `${String(API_URL || "").replace(/\/$/, "")}${path}`,
    [],
  );

  const openApi = useCallback(
    (path: string) => window.open(apiUrl(path), "_blank", "noopener,noreferrer"),
    [apiUrl],
  );

  const sourceItems = useMemo(() => SOURCES, []);

  // Peta menggunakan Leaflet global yang telah dipakai pada modul GIS SIMITI.
  useEffect(() => {
    if (!mapElementRef.current || !window.L || mapRef.current) return;

    const L = window.L;
    const map = L.map(mapElementRef.current, {
      zoomControl: false,
      attributionControl: true,
      preferCanvas: true,
    }).setView([-6.55, 106.82], 11);

    const tileLayers: Record<string, any> = {
      street: L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap",
      }),
      satellite: L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        { maxZoom: 19, attribution: "Tiles &copy; Esri" },
      ),
      terrain: L.tileLayer(
        "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
        { maxZoom: 17, attribution: "&copy; OpenTopoMap" },
      ),
    };

    tileLayers.satellite.addTo(map);
    (map as any).__simititiles = tileLayers;

    L.control.zoom({ position: "topleft" }).addTo(map);
    mapRef.current = map;

    const resize = () => map.invalidateSize();
    window.addEventListener("resize", resize);
    const timer = window.setTimeout(resize, 250);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", resize);
      map.remove();
      mapRef.current = null;
      riskLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.__simititiles) return;
    Object.values(map.__simititiles).forEach((layer: any) => {
      if (map.hasLayer(layer)) map.removeLayer(layer);
    });
    map.__simititiles[mapMode]?.addTo(map);
  }, [mapMode]);

  const loadRiskLayer = useCallback(async () => {
    const map = mapRef.current;
    if (!map) {
      setLayerMessage("Library peta Leaflet belum tersedia pada halaman ini.");
      return;
    }

    setLoadingLayer(true);
    setLayerMessage("Mengambil layer risiko banjir dari API spasial SIMITI...");

    try {
      const bounds = map.getBounds();
      const boundsText = [
        bounds.getSouth(),
        bounds.getWest(),
        bounds.getNorth(),
        bounds.getEast(),
      ].join(",");
      const url = apiUrl(API.riskLayer(boundsText, map.getZoom()));
      const response = await fetch(url, {
        headers: { Accept: "application/geo+json, application/json" },
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error(`API layer mengembalikan HTTP ${response.status}`);
      }

      const geojson = await response.json();
      if (riskLayerRef.current) map.removeLayer(riskLayerRef.current);

      riskLayerRef.current = window.L.geoJSON(geojson, {
        style: (feature: any) => {
          const raw = String(
            feature?.properties?.kelas ??
            feature?.properties?.class ??
            feature?.properties?.tingkat ??
            "",
          ).toLowerCase();

          const color =
            raw.includes("tinggi") || raw.includes("high")
              ? "#ef4444"
              : raw.includes("sedang") || raw.includes("medium")
                ? "#f59e0b"
                : "#facc15";

          return {
            color,
            weight: 1,
            opacity: 0.9,
            fillColor: color,
            fillOpacity: 0.42,
          };
        },
        onEachFeature: (feature: any, layer: any) => {
          const props = feature?.properties || {};
          const title = props.nama || props.kecamatan || props.kelurahan || "Area risiko banjir";
          const klass = props.kelas || props.tingkat || "Tidak diklasifikasikan";
          layer.bindPopup(
            `<div style="min-width:170px"><b>${String(title)}</b><br/>Kelas: ${String(klass)}</div>`,
          );
        },
      }).addTo(map);

      const count = Array.isArray(geojson?.features) ? geojson.features.length : 0;
      setLayerMessage(
        count > 0
          ? `${count.toLocaleString("id-ID")} fitur layer risiko berhasil dimuat. Ini layer risiko eksisting, bukan hasil simulasi genangan.`
          : "API berhasil diakses, tetapi tidak mengembalikan fitur pada area peta.",
      );
    } catch (error: any) {
      setLayerMessage(
        `${error?.message || "Gagal mengambil layer"}. Periksa koneksi API dan parameter bounds.`,
      );
    } finally {
      setLoadingLayer(false);
    }
  }, [apiUrl]);

  useEffect(() => {
    if (!mapRef.current) return;
    loadRiskLayer();
    const map = mapRef.current;
    map.on("moveend", loadRiskLayer);
    return () => map.off("moveend", loadRiskLayer);
  }, [loadRiskLayer]);

  useEffect(() => {
    let alive = true;
    fetch(apiUrl(API.health), { credentials: "include" })
      .then((response) => {
        if (!alive) return;
        setApiHealth(response.ok ? "ok" : "unknown");
      })
      .catch(() => {
        if (alive) setApiHealth("unknown");
      });
    return () => {
      alive = false;
    };
  }, [apiUrl]);

  const runSimulation = () => {
    // UI tidak mengirim simulasi palsu. Tombol menampilkan status sampai
    // kontrak POST backend /api/proyeksi-banjir/simulasi diimplementasikan.
    setSimulationState("queued");
    setLayerMessage(
      `Parameter simulasi disiapkan: ${das}, +${horizon} jam, ${model}, hujan ${rainScenario} mm/jam. Endpoint simulasi perlu diaktifkan di backend.`,
    );
  };

  const card = "rounded-xl border border-slate-200 bg-white shadow-sm";
  const smallLabel = "text-[11px] font-semibold uppercase tracking-wide text-slate-500";

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto bg-slate-100 p-3 text-slate-800">
      <style>{`
        .ppg-scroll::-webkit-scrollbar{width:6px;height:6px}
        .ppg-scroll::-webkit-scrollbar-thumb{background:#cbd5e1;border-radius:8px}
        .ppg-map-legend{box-shadow:0 5px 20px rgba(15,23,42,.18)}
        .ppg-map-legend-row{display:flex;align-items:center;gap:8px;font-size:11px;padding:3px 0}
        .ppg-dot{width:10px;height:10px;border-radius:50%;display:inline-block;flex:none}
        .ppg-source-link{font-size:11px;font-weight:700;color:#2563eb}
      `}</style>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>Proyeksi Banjir</span><span>/</span><span className="font-semibold text-blue-700">Peta Prediksi Genangan</span>
          </div>
          <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900">Peta Prediksi Genangan</h1>
          <p className="mt-0.5 text-xs text-slate-500">Pemodelan potensi genangan berbasis data hidrologi, curah hujan, dan kondisi sungai</p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
          <span className={cx("h-2 w-2 rounded-full", apiHealth === "ok" ? "bg-emerald-500" : "bg-amber-500")} />
          <span>API Spasial: {apiHealth === "ok" ? "Merespons" : apiHealth === "checking" ? "Memeriksa" : "Belum terverifikasi"}</span>
          <button onClick={() => openApi(API.health)} className="ml-1 font-semibold text-blue-600">Buka API ↗</button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { title: "Luas Potensi Genangan", value: "Belum dihitung", note: "Menunggu output model", color: "text-blue-600", icon: "▥" },
          { title: "Wilayah Terdampak", value: "Menunggu simulasi", note: "Desa / kelurahan", color: "text-amber-600", icon: "⌂" },
          { title: "Stasiun Terpantau", value: "Menunggu API", note: "AWLR dan sensor aktif", color: "text-emerald-600", icon: "⌁" },
          { title: "Status Proyeksi", value: "BELUM DIJALANKAN", note: "Pilih parameter simulasi", color: "text-rose-600", icon: "!" },
        ].map((item) => (
          <div key={item.title} className={`${card} flex min-h-[86px] items-center gap-3 p-3`}>
            <div className={`flex h-11 w-11 items-center justify-center rounded-xl bg-slate-50 text-2xl font-bold ${item.color}`}>{item.icon}</div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-500">{item.title}</div>
              <div className="truncate text-lg font-bold text-slate-900">{item.value}</div>
              <div className="text-[10px] text-slate-400">{item.note}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid min-h-[520px] grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_350px]">
        <section className={`${card} relative min-h-[500px] overflow-hidden`}>
          <div className="absolute left-3 top-3 z-[500] flex gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow">
            {(["street", "satellite", "terrain"] as const).map((mode) => (
              <button key={mode} onClick={() => setMapMode(mode)} className={cx("rounded-md px-3 py-2 text-xs font-semibold", mapMode === mode ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100")}>
                {mode === "street" ? "Peta" : mode === "satellite" ? "Satelit" : "Terrain"}
              </button>
            ))}
          </div>

          <div ref={mapElementRef} className="absolute inset-0 z-0 min-h-[500px] bg-slate-200" />

          <div className="ppg-map-legend absolute bottom-4 left-4 z-[500] w-48 rounded-xl border border-slate-200 bg-white/95 p-3 backdrop-blur">
            <div className="mb-2 text-xs font-bold text-slate-800">Legenda Kedalaman Genangan</div>
            <div className="ppg-map-legend-row"><span className="h-3 w-5 rounded-sm bg-yellow-300" /> &lt; 30 cm</div>
            <div className="ppg-map-legend-row"><span className="h-3 w-5 rounded-sm bg-amber-500" /> 30–100 cm</div>
            <div className="ppg-map-legend-row"><span className="h-3 w-5 rounded-sm bg-red-500" /> &gt; 100 cm</div>
            <div className="my-2 border-t border-slate-200" />
            <div className="ppg-map-legend-row"><span className="ppg-dot bg-blue-600" /> AWLR / TMA</div>
            <div className="ppg-map-legend-row"><span className="ppg-dot bg-emerald-600" /> Sensor SIMITI</div>
            <div className="ppg-map-legend-row"><span className="ppg-dot bg-violet-600" /> Pos Hujan</div>
          </div>

          <div className="absolute bottom-4 right-4 z-[500] max-w-[min(440px,calc(100%-2rem))] rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-[11px] text-slate-600 shadow">
            <div className="font-bold text-slate-800">Status layer</div>
            <div>{layerMessage}</div>
            <button onClick={loadRiskLayer} disabled={loadingLayer} className="mt-1 font-semibold text-blue-600 disabled:opacity-50">
              {loadingLayer ? "Memuat..." : "Muat ulang layer"}
            </button>
          </div>
        </section>

        <aside className={`${card} flex min-h-0 flex-col overflow-hidden`}>
          <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
            <div className="font-bold">Parameter Proyeksi</div>
            <span className="text-lg">⚙</span>
          </div>
          <div className="ppg-scroll flex-1 space-y-4 overflow-y-auto p-4">
            <label className="block">
              <span className={smallLabel}>Daerah Aliran Sungai (DAS)</span>
              <select value={das} onChange={(e) => setDas(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                <option>DAS Ciliwung</option><option>DAS Cisadane</option><option>DAS Citarum</option><option>DAS Cileungsi</option>
              </select>
            </label>

            <div>
              <div className={smallLabel}>Horizon Prediksi</div>
              <div className="mt-2 grid grid-cols-4 gap-1">
                {[3, 6, 12, 24].map((value) => (
                  <button key={value} onClick={() => setHorizon(value)} className={cx("rounded-lg border px-1 py-2 text-xs font-bold", horizon === value ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50")}>+{value} jam</button>
                ))}
              </div>
            </div>

            <label className="block">
              <span className={smallLabel}>Model Hidraulik</span>
              <select value={model} onChange={(e) => setModel(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                <option>HEC-RAS 2D</option><option>HEC-RAS 1D</option><option>Model empiris SIMITI</option>
              </select>
            </label>

            <label className="block">
              <span className={smallLabel}>Skenario Curah Hujan</span>
              <select value={rainScenario} onChange={(e) => setRainScenario(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                <option value="20">Hujan ringan (20 mm/jam)</option>
                <option value="50">Hujan sedang (50 mm/jam)</option>
                <option value="100">Hujan ekstrem (100 mm/jam)</option>
                <option value="150">Hujan sangat ekstrem (150 mm/jam)</option>
              </select>
            </label>

            <button onClick={runSimulation} className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-blue-700">
              ▶ {simulationState === "queued" ? "Parameter Disiapkan" : "Jalankan Simulasi"}
            </button>
            <p className="text-[10px] leading-relaxed text-amber-700">
              Tombol ini belum menjalankan model hidraulik. Backend simulasi perlu dihubungkan ke worker/model dan endpoint POST sebelum hasil prediksi dapat ditampilkan.
            </p>

            <div className="border-t border-slate-200 pt-3">
              <div className="mb-2 flex items-center justify-between">
                <div className="text-sm font-bold text-slate-800">Sumber Data Terintegrasi</div>
                <span className="text-[10px] text-slate-400">API / referensi</span>
              </div>
              <div className="space-y-1">
                {sourceItems.map((source) => (
                  <div key={source.id} className="rounded-lg border border-slate-100 px-2.5 py-2">
                    <div className="flex items-center gap-2">
                      <span className={cx("ppg-dot", source.status === "connected" ? "bg-emerald-500" : source.status === "reference" ? "bg-blue-500" : "bg-amber-500")} />
                      <button className="min-w-0 flex-1 truncate text-left text-xs font-semibold text-slate-700" onClick={() => setSelectedSource(selectedSource === source.id ? null : source.id)}>{source.name}</button>
                      <span className="rounded-full bg-amber-50 px-2 py-1 text-[9px] font-semibold text-amber-700">{STATUS_LABEL[source.status]}</span>
                      <button className="ppg-source-link" onClick={() => source.endpoint.startsWith("http") ? window.open(source.endpoint, "_blank", "noopener,noreferrer") : openApi(source.endpoint)}>Buka ↗</button>
                    </div>
                    {selectedSource === source.id && (
                      <div className="mt-2 break-all border-t border-slate-100 pt-2 text-[10px] text-slate-500">
                        {source.description}<br />
                        <span className="font-mono">{source.endpoint}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </aside>
      </div>

      <section className={`${card} overflow-hidden`}>
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 px-3 pt-2">
          {[
            ["summary", "▥ Ringkasan Genangan"],
            ["impact", "⌖ Wilayah Terdampak"],
            ["hydro", "⌁ Grafik Hidrologi"],
            ["logs", "▤ Log Proyeksi"],
          ].map(([id, label]) => (
            <button key={id} onClick={() => setActiveTab(id)} className={cx("border-b-2 px-3 py-3 text-xs font-bold", activeTab === id ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800")}>{label}</button>
          ))}
        </div>

        <div className="p-3">
          {activeTab === "summary" && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[650px] border-collapse text-left text-xs">
                <thead><tr className="bg-slate-100 text-slate-600">
                  {["Wilayah", "Kedalaman Maks.", "Luas", "Status", "Sumber"].map((h) => <th key={h} className="border border-slate-200 px-3 py-2 font-bold">{h}</th>)}
                </tr></thead>
                <tbody><tr><td colSpan={5} className="border border-slate-200 px-3 py-6 text-center text-slate-500">Belum ada hasil simulasi. Jalankan model setelah API simulasi dan data input tersedia.</td></tr></tbody>
              </table>
            </div>
          )}
          {activeTab === "impact" && <div className="rounded-lg bg-slate-50 p-5 text-center text-xs text-slate-500">Daftar desa/kelurahan terdampak akan diisi dari output poligon prediksi genangan dan overlay batas administrasi.</div>}
          {activeTab === "hydro" && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="text-xs font-bold">Grafik TMA & Curah Hujan</div>
                <div className="mt-2 flex h-28 items-center justify-center rounded bg-slate-50 text-xs text-slate-400">Menunggu deret waktu API TMA dan curah hujan</div>
                <button onClick={() => openApi(API.tmat)} className="mt-2 text-xs font-semibold text-blue-600">Buka API TMA ↗</button>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="text-xs font-bold">Debit & Kondisi Sungai</div>
                <div className="mt-2 flex h-28 items-center justify-center rounded bg-slate-50 text-xs text-slate-400">Menunggu data debit sungai</div>
                <button onClick={() => openApi(API.riverDischarge)} className="mt-2 text-xs font-semibold text-blue-600">Buka API Debit ↗</button>
              </div>
            </div>
          )}
          {activeTab === "logs" && <div className="rounded-lg bg-slate-50 p-5 text-center text-xs text-slate-500">Log permintaan, validasi input, waktu proses model, versi model, dan status output akan ditampilkan setelah endpoint log proyeksi tersedia.</div>}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 text-[10px] text-slate-400">
        <span>SIMITI · Modul Proyeksi Banjir · Peta Prediksi Genangan</span>
        <span>Layer risiko eksisting tidak ditafsirkan sebagai hasil prediksi genangan.</span>
      </div>
    </div>
  );
};

export default PetaPrediksiGenangan;
