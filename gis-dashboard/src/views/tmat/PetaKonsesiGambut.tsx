import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GeoJSON, MapContainer, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  Activity, Building2, ChevronDown, ChevronLeft, ChevronRight, Download,
  Filter, Layers3, LocateFixed, Map as MapIcon, Maximize2, RefreshCw,
  Search, SlidersHorizontal, Trees, Waves, X, Eye, EyeOff,
} from "lucide-react";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import "./PetaKonsesiGambut.css";

const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:3001").replace(/\/+$/, "");
const MAP_CENTER: [number, number] = [-1.8, 117.2];

type Properties = Record<string, any>;
type SpatialFeature = Feature<Geometry, Properties>;
type SpatialCollection = FeatureCollection<Geometry, Properties>;
type SelectedFeature = { kind: "konsesi" | "tmat"; properties: Properties; latlng?: [number, number] };

const EMPTY: SpatialCollection = { type: "FeatureCollection", features: [] };
const firstValue = (obj: Properties, keys: string[]) => {
  for (const key of keys) {
    const found = Object.keys(obj || {}).find((candidate) => candidate.toLowerCase() === key.toLowerCase());
    const value = found ? obj[found] : undefined;
    if (value !== undefined && value !== null && String(value).trim() !== "") return value;
  }
  return null;
};
const pretty = (value: unknown) => value === null || value === undefined || value === "" ? "—" : String(value);
const formatNumber = (value: number) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(value);
const normalizeCollection = (value: any): SpatialCollection => {
  if (value?.type === "FeatureCollection" && Array.isArray(value.features)) return value;
  if (Array.isArray(value)) return { type: "FeatureCollection", features: value };
  return EMPTY;
};

function FitToFeatures({ data, enabled }: { data: SpatialCollection; enabled: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (!enabled || !data.features.length) return;
    try {
      const bounds = L.geoJSON(data as any).getBounds();
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [32, 32], maxZoom: 11 });
    } catch (error) { console.warn("Gagal menyesuaikan extent layer konsesi", error); }
  }, [data, enabled, map]);
  return null;
}

function MapResize({ leftOpen, rightOpen }: { leftOpen: boolean; rightOpen: boolean }) {
  const map = useMap();
  useEffect(() => {
    const timer = window.setTimeout(() => map.invalidateSize({ pan: false }), 260);
    return () => window.clearTimeout(timer);
  }, [leftOpen, rightOpen, map]);
  return null;
}

export default function PetaKonsesiGambut() {
  const mapWrapRef = useRef<HTMLDivElement | null>(null);
  const [konsesi, setKonsesi] = useState<SpatialCollection>(EMPTY);
  const [tmat, setTmat] = useState<SpatialCollection>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [showKonsesi, setShowKonsesi] = useState(true);
  const [showTmat, setShowTmat] = useState(true);
  const [search, setSearch] = useState("");
  const [province, setProvince] = useState("");
  const [company, setCompany] = useState("");
  const [selected, setSelected] = useState<SelectedFeature | null>(null);
  const [fitRequested, setFitRequested] = useState(false);

  const requestHeaders = useMemo(() => {
    const token = localStorage.getItem("smiti_token") || sessionStorage.getItem("smiti_token");
    return token ? { Accept: "application/json", Authorization: `Bearer ${token}` } : { Accept: "application/json" };
  }, []);

  const fetchLayer = useCallback(async (table: string) => {
    const response = await fetch(`${API_URL}/api/layers/${table}/geojson?zoom=5`, {
      headers: requestHeaders,
      credentials: "include",
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.message || payload?.error || `HTTP ${response.status} saat memuat ${table}`);
    return normalizeCollection(payload);
  }, [requestHeaders]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const peatPromise = (async () => {
        try { return await fetchLayer("lahan_gambut"); }
        catch (firstError) {
          try { return await fetchLayer("lahan_gambut_2"); }
          catch { throw firstError; }
        }
      })();
      const [peat, stations] = await Promise.all([peatPromise, fetchLayer("tmat")]);
      setKonsesi(peat);
      setTmat(stations);
      setLastUpdated(new Date());
      setFitRequested(true);
      if (!peat.features.length && !stations.features.length) setError("Belum ada fitur spasial yang dikembalikan oleh layer konsesi gambut dan TMAT.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal memuat data peta.";
      setError(message);
      console.error("Peta Konsesi Gambut load error:", err);
    } finally { setLoading(false); }
  }, [fetchLayer]);

  useEffect(() => { void loadData(); }, [loadData]);

  const provinces = useMemo(() => Array.from(new Set(konsesi.features
    .map((feature) => String(firstValue(feature.properties || {}, ["provinsi", "province", "prov_name"]) || "").trim())
    .filter(Boolean))).sort((a, b) => a.localeCompare(b, "id")), [konsesi]);
  const companies = useMemo(() => Array.from(new Set(konsesi.features
    .map((feature) => String(firstValue(feature.properties || {}, ["nama_perusahaan", "perusahaan", "company", "kode_perusahaan", "pemegang_izin"]) || "").trim())
    .filter(Boolean))).sort((a, b) => a.localeCompare(b, "id")), [konsesi]);

  const filteredKonsesi = useMemo(() => ({
    type: "FeatureCollection" as const,
    features: konsesi.features.filter((feature) => {
      const p = feature.properties || {};
      const prov = String(firstValue(p, ["provinsi", "province", "prov_name"]) || "");
      const comp = String(firstValue(p, ["nama_perusahaan", "perusahaan", "company", "kode_perusahaan", "pemegang_izin"]) || "");
      const name = String(firstValue(p, ["nama_konsesi", "nama", "company", "perusahaan", "kode_perusahaan", "id"]) || "");
      return (!province || prov === province) && (!company || comp === company) && (!search || `${name} ${prov} ${comp}`.toLowerCase().includes(search.toLowerCase()));
    }),
  }), [konsesi, province, company, search]);

  const filteredTmat = useMemo(() => ({
    type: "FeatureCollection" as const,
    features: tmat.features.filter((feature) => {
      const p = feature.properties || {};
      const prov = String(firstValue(p, ["provinsi", "province"]) || "");
      const name = String(firstValue(p, ["nama", "station_id", "code", "lokasi"]) || "");
      return (!province || !prov || prov === province) && (!search || `${name} ${prov}`.toLowerCase().includes(search.toLowerCase()));
    }),
  }), [tmat, province, search]);

  const totalArea = useMemo(() => filteredKonsesi.features.reduce((sum, feature) => {
    const raw = firstValue(feature.properties || {}, ["luas_ha", "luas_konsesi_ha", "area_ha"]);
    const number = Number(raw);
    return Number.isFinite(number) ? sum + number : sum;
  }, 0), [filteredKonsesi]);
  const areaAvailable = filteredKonsesi.features.some((feature) => firstValue(feature.properties || {}, ["luas_ha", "luas_konsesi_ha", "area_ha"]) !== null);
  const uniqueCompanies = new Set(filteredKonsesi.features.map((feature) => String(firstValue(feature.properties || {}, ["nama_perusahaan", "perusahaan", "company", "kode_perusahaan", "pemegang_izin"]) || "")).filter(Boolean)).size;
  const activeStations = filteredTmat.features.filter((feature) => {
    const status = String(firstValue(feature.properties || {}, ["status", "current", "ref_status"]) || "").toLowerCase();
    return status === "aktif" || status === "active" || status === "true" || status === "1";
  }).length;

  const resetFilters = () => { setSearch(""); setProvince(""); setCompany(""); setSelected(null); };
  const exportCsv = () => {
    const rows = filteredKonsesi.features.map((feature) => feature.properties || {});
    if (!rows.length) return;
    const headers = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
    const escapeCsv = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const csv = [headers.map(escapeCsv).join(","), ...rows.map((row) => headers.map((key) => escapeCsv(row[key])).join(","))].join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = url; link.download = "data-konsesi-gambut.csv"; link.click(); URL.revokeObjectURL(url);
  };
  const fullscreen = () => {
    const node = mapWrapRef.current;
    if (!node) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (node.requestFullscreen) void node.requestFullscreen();
  };

  const polygonStyle = useCallback(() => ({ color: "#24734E", weight: 1.35, opacity: 0.9, fillColor: "#77B77A", fillOpacity: 0.25 }), []);
  const pointToLayer = useCallback((_feature: any, latlng: L.LatLng) => L.circleMarker(latlng, {
    radius: 6, color: "#FFFFFF", weight: 1.8, fillColor: "#0F9D83", fillOpacity: 0.98,
  }), []);

  const renderDetails = () => {
    if (!selected) return <div className="peat-empty"><div className="peat-empty-icon"><MapIcon size={22} /></div><strong>Belum ada objek dipilih</strong><span>Pilih polygon konsesi atau titik TMAT pada peta untuk melihat informasi detail.</span></div>;
    const p = selected.properties;
    const fields = selected.kind === "tmat" ? [
      ["Nama stasiun", firstValue(p, ["nama", "station_id", "code"])], ["ID stasiun", firstValue(p, ["station_id", "id", "code"])],
      ["Lokasi", firstValue(p, ["lokasi", "detail"])], ["Status", firstValue(p, ["status", "ref_status", "current"])],
      ["GWL / TMAT", firstValue(p, ["gwl", "rs_water"])], ["Perusahaan", firstValue(p, ["kode_perusahaan", "perusahaan"])],
      ["Kabupaten", firstValue(p, ["kabupaten", "kab_kota"])], ["Provinsi", firstValue(p, ["provinsi"])],
      ["Pembaruan", firstValue(p, ["synced_at", "updated_at", "created_at"])],
    ] : [
      ["Nama konsesi", firstValue(p, ["nama_konsesi", "nama", "company", "perusahaan", "id"])],
      ["Perusahaan", firstValue(p, ["nama_perusahaan", "perusahaan", "company", "pemegang_izin", "kode_perusahaan"])],
      ["Kode konsesi", firstValue(p, ["kode_konsesi", "kode_izin", "id", "gid"])],
      ["Provinsi", firstValue(p, ["provinsi", "province", "prov_name"])],
      ["Kabupaten", firstValue(p, ["kabupaten", "kab_kota", "kabkot_nam"])],
      ["Luas (Ha)", firstValue(p, ["luas_ha", "luas_konsesi_ha", "area_ha"])],
      ["Status", firstValue(p, ["status", "status_izin"])],
    ];
    return <div className="peat-detail-content">
      <div className="peat-detail-type"><span className={selected.kind === "tmat" ? "peat-dot peat-dot-tmat" : "peat-dot peat-dot-area"} />{selected.kind === "tmat" ? "TITIK MONITORING TMAT" : "AREA KONSESI GAMBUT"}</div>
      <h3>{pretty(firstValue(p, selected.kind === "tmat" ? ["nama", "station_id", "code"] : ["nama_konsesi", "nama", "company", "perusahaan"]))}</h3>
      <div className="peat-detail-grid">{fields.map(([label, value]) => <div className="peat-detail-row" key={String(label)}><span>{label}</span><strong>{pretty(value)}</strong></div>)}</div>
      <button className="peat-clear-selection" onClick={() => setSelected(null)}>Tutup detail</button>
    </div>;
  };

  return <main className="peat-page">
    <header className="peat-header">
      <div className="peat-heading">
        <div className="peat-kicker"><span className="peat-kicker-mark"><Trees size={15} /></span> SIMITI / MONITORING TMAT <span className="peat-breadcrumb-sep">/</span> PETA KONSESI</div>
        <div className="peat-title-row"><div><h1>Peta Konsesi Gambut</h1><p>Monitoring spasial kawasan konsesi dan sebaran titik muka air tanah</p></div><div className="peat-header-actions"><span className="peat-live"><i /> GIS LIVE</span><button className="peat-btn peat-btn-light" onClick={exportCsv} disabled={!filteredKonsesi.features.length}><Download size={15} /> <span>Ekspor</span></button><button className="peat-btn peat-btn-primary" onClick={() => void loadData()} disabled={loading}><RefreshCw size={15} className={loading ? "peat-spin" : ""} /><span>{loading ? "Memuat" : "Refresh data"}</span></button></div></div>
      </div>
    </header>

    <section className="peat-kpis">
      <article className="peat-kpi"><div className="peat-kpi-icon peat-green"><Trees size={18} /></div><div><span>Total area konsesi</span><strong>{areaAvailable ? formatNumber(totalArea) : "—"}</strong><small>{areaAvailable ? "Hektare · berdasarkan atribut layer" : "Atribut luas belum tersedia"}</small></div></article>
      <article className="peat-kpi"><div className="peat-kpi-icon peat-blue"><MapIcon size={18} /></div><div><span>Polygon konsesi</span><strong>{formatNumber(filteredKonsesi.features.length)}</strong><small>Dari fitur yang berhasil dimuat</small></div></article>
      <article className="peat-kpi"><div className="peat-kpi-icon peat-purple"><Building2 size={18} /></div><div><span>Perusahaan teridentifikasi</span><strong>{formatNumber(uniqueCompanies)}</strong><small>Berdasarkan atribut perusahaan</small></div></article>
      <article className="peat-kpi"><div className="peat-kpi-icon peat-teal"><Activity size={18} /></div><div><span>Titik TMAT dimuat</span><strong>{formatNumber(filteredTmat.features.length)}</strong><small>{activeStations} berstatus aktif/active · hasil API</small></div></article>
    </section>

    {error && <div className="peat-alert"><span>{error}</span><button onClick={() => void loadData()}>Coba lagi</button></div>}

    <section className="peat-workspace">
      <div className="peat-map-toolbar"><div className="peat-map-label"><span className="peat-map-label-icon"><MapIcon size={16} /></span><div><strong>Geospatial Command View</strong><small>{lastUpdated ? `Data diperbarui ${lastUpdated.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}` : "Menunggu data peta"}</small></div></div><div className="peat-map-tools"><button title="Tampilkan/sembunyikan filter" onClick={() => setLeftOpen((v) => !v)}><SlidersHorizontal size={16} /></button><button title="Zoom ke data" onClick={() => setFitRequested(true)}><LocateFixed size={16} /></button><button title="Fullscreen peta" onClick={fullscreen}><Maximize2 size={16} /></button><button title="Tampilkan/sembunyikan detail" onClick={() => setRightOpen((v) => !v)}><Layers3 size={16} /></button></div></div>
      <div className={`peat-map-layout ${!leftOpen ? "left-collapsed" : ""} ${!rightOpen ? "right-collapsed" : ""}`}>
        {leftOpen && <aside className="peat-side-panel peat-filter-panel">
          <div className="peat-panel-heading"><div><span>CONTROL CENTER</span><h2>Filter & Layer</h2></div><button className="peat-icon-btn" onClick={() => setLeftOpen(false)} title="Tutup panel"><ChevronLeft size={17} /></button></div>
          <label className="peat-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari konsesi / stasiun..." /><kbd>⌕</kbd></label>
          <div className="peat-filter-block"><label>Provinsi</label><div className="peat-select-wrap"><select value={province} onChange={(event) => setProvince(event.target.value)}><option value="">Seluruh provinsi</option>{provinces.map((item) => <option key={item} value={item}>{item}</option>)}</select><ChevronDown size={14} /></div></div>
          <div className="peat-filter-block"><label>Perusahaan / pemegang izin</label><div className="peat-select-wrap"><select value={company} onChange={(event) => setCompany(event.target.value)}><option value="">Seluruh perusahaan</option>{companies.map((item) => <option key={item} value={item}>{item}</option>)}</select><ChevronDown size={14} /></div></div>
          <button className="peat-reset" onClick={resetFilters}><RefreshCw size={13} /> Reset filter</button>
          <div className="peat-panel-divider" />
          <div className="peat-layer-heading"><div><span>MAP CONTENT</span><strong>Layer peta</strong></div><Filter size={15} /></div>
          <button className={`peat-layer-toggle ${showKonsesi ? "is-active" : ""}`} onClick={() => setShowKonsesi((v) => !v)}><span className="peat-layer-symbol peat-polygon-symbol" /><span className="peat-layer-copy"><strong>Konsesi gambut</strong><small>{filteredKonsesi.features.length.toLocaleString("id-ID")} polygon</small></span>{showKonsesi ? <Eye size={16} /> : <EyeOff size={16} />}</button>
          <button className={`peat-layer-toggle ${showTmat ? "is-active" : ""}`} onClick={() => setShowTmat((v) => !v)}><span className="peat-layer-symbol peat-point-symbol" /><span className="peat-layer-copy"><strong>Titik TMAT</strong><small>{filteredTmat.features.length.toLocaleString("id-ID")} titik</small></span>{showTmat ? <Eye size={16} /> : <EyeOff size={16} />}</button>
          <div className="peat-legend"><span>LEGENDA</span><div><i className="peat-legend-polygon" /> Area konsesi gambut</div><div><i className="peat-legend-point" /> Stasiun pemantauan TMAT</div></div>
          <div className="peat-panel-foot"><span className="peat-foot-dot" /> Layer bersumber dari database SIMITI</div>
        </aside>}

        <div className="peat-map-canvas" ref={mapWrapRef}>
          {!leftOpen && <button className="peat-floating-open peat-left-open" onClick={() => setLeftOpen(true)}><ChevronRight size={17} /> Filter</button>}
          {!rightOpen && <button className="peat-floating-open peat-right-open" onClick={() => setRightOpen(true)}>Detail <ChevronLeft size={17} /></button>}
          <MapContainer center={MAP_CENTER} zoom={4.5} minZoom={3} maxZoom={18} scrollWheelZoom zoomControl className="peat-leaflet-map">
            <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            {showKonsesi && filteredKonsesi.features.length > 0 && <GeoJSON key={`peat-${filteredKonsesi.features.length}-${province}-${company}-${search}`} data={filteredKonsesi as any} style={polygonStyle} onEachFeature={(feature, layer) => { layer.on({ click: () => setSelected({ kind: "konsesi", properties: feature.properties || {} }) }); layer.bindTooltip(String(firstValue(feature.properties || {}, ["nama_konsesi", "nama", "perusahaan", "company"]) || "Area konsesi gambut"), { sticky: true, className: "peat-map-tooltip" }); }} />}
            {showTmat && filteredTmat.features.length > 0 && <GeoJSON key={`tmat-${filteredTmat.features.length}-${province}-${search}`} data={filteredTmat as any} pointToLayer={pointToLayer as any} onEachFeature={(feature, layer) => { layer.on({ click: (event: any) => setSelected({ kind: "tmat", properties: feature.properties || {}, latlng: [event.latlng.lat, event.latlng.lng] }) }); layer.bindTooltip(String(firstValue(feature.properties || {}, ["nama", "station_id", "code"]) || "Titik TMAT"), { direction: "top" }); }} />}
            <FitToFeatures data={filteredKonsesi} enabled={fitRequested} />
            <MapResize leftOpen={leftOpen} rightOpen={rightOpen} />
          </MapContainer>
          {loading && <div className="peat-map-loading"><span className="peat-loader" /> Memuat data spasial...</div>}
          <div className="peat-map-attribution">SIMITI GIS · Peta dasar © OpenStreetMap</div>
          <div className="peat-map-scale">INDONESIA <span>WGS 84 · EPSG:4326</span></div>
        </div>

        {rightOpen && <aside className="peat-side-panel peat-detail-panel"><div className="peat-panel-heading"><div><span>OBJECT INSPECTOR</span><h2>Informasi Objek</h2></div><button className="peat-icon-btn" onClick={() => setRightOpen(false)} title="Tutup panel"><ChevronRight size={17} /></button></div>{renderDetails()}<div className="peat-detail-footer"><Waves size={15} /><span>Nilai GWL/TMAT ditampilkan sesuai atribut data sumber.</span></div></aside>}
      </div>
    </section>
    <footer className="peat-footer"><span>© SIMITI · Sistem Informasi Mitigasi</span><span>{filteredKonsesi.features.length.toLocaleString("id-ID")} polygon · {filteredTmat.features.length.toLocaleString("id-ID")} titik · {lastUpdated ? `Sinkronisasi ${lastUpdated.toLocaleString("id-ID")}` : "Belum disinkronkan"}</span></footer>
  </main>;
}
