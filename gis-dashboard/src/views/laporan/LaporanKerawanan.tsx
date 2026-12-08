import React, { useCallback, useEffect, useMemo, useState } from "react";
import { GeoJSON, MapContainer, TileLayer, Tooltip } from "react-leaflet";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./LaporanKerawanan.css";
import { API_URL } from "../../api";

type RiskLayerKey =
  | "risiko_banjir"
  | "risiko_banjir_bandang"
  | "risiko_longsor"
  | "risiko_karhutla"
  | "risiko_kekeringan"
  | "risiko_abrasi";

type RiskFeature = Feature<Geometry, Record<string, any>>;

type RiskLayerOption = {
  id: RiskLayerKey;
  label: string;
  color: string;
};

const RISK_LAYERS: RiskLayerOption[] = [
  { id: "risiko_banjir", label: "Risiko Banjir", color: "#2583e8" },
  { id: "risiko_banjir_bandang", label: "Risiko Banjir Bandang", color: "#0ea5a4" },
  { id: "risiko_longsor", label: "Risiko Longsor", color: "#d97732" },
  { id: "risiko_karhutla", label: "Risiko Karhutla", color: "#e34d59" },
  { id: "risiko_kekeringan", label: "Risiko Kekeringan", color: "#d6a323" },
  { id: "risiko_abrasi", label: "Risiko Abrasi", color: "#8b5cf6" },
];

const CLASS_COLORS: Record<string, string> = {
  "sangat tinggi": "#991b1b",
  tinggi: "#e34d59",
  sedang: "#e5a52e",
  rendah: "#16a36a",
  aman: "#16a36a",
};

const CLASS_ORDER = ["Sangat Tinggi", "Tinggi", "Sedang", "Rendah", "Aman"];
const INDONESIA_BOUNDS: L.LatLngBoundsExpression = [
  [-11.5, 93],
  [6.5, 142.5],
];

const fmt = (value: number) =>
  new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(value);

const normalize = (value: unknown) =>
  String(value ?? "").trim().toLocaleLowerCase("id-ID");

const firstValue = (properties: Record<string, any>, keys: string[]) => {
  for (const key of keys) {
    const value = properties?.[key];
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      return value;
    }
  }
  return "";
};

const getClass = (properties: Record<string, any>) =>
  String(firstValue(properties, [
    "kelas", "kelas_risiko", "tingkat_risiko", "tingkat", "class", "risk_class",
  ]) || "Tidak diklasifikasikan").trim();

const getProvince = (properties: Record<string, any>) =>
  String(firstValue(properties, [
    "provinsi", "nama_provinsi", "province", "nm_prov", "wadmpr",
  ]) || "Provinsi tidak tersedia").trim();

const getDistrict = (properties: Record<string, any>) =>
  String(firstValue(properties, [
    "kab_kota", "kabupaten", "kota", "nama_kabupaten", "nama_kota",
    "kabupaten_kota", "nm_kab", "wadmkk",
  ]) || "Wilayah tidak tersedia").trim();

const getAreaName = (properties: Record<string, any>) =>
  String(firstValue(properties, [
    "nama", "namobj", "nama_wilayah", "lokasi", "label", "wadmkk",
    "kab_kota", "kabupaten", "kota",
  ]) || getDistrict(properties)).trim();

const getAreaHa = (properties: Record<string, any>) => {
  const raw = firstValue(properties, [
    "luas_ha", "luas_ha_total", "area_ha", "luas", "luas_km2",
  ]);
  const value = Number(String(raw).replace(",", "."));
  if (!Number.isFinite(value)) return null;
  return normalize(Object.keys(properties).find((key) => properties[key] === raw)) === "luas_km2"
    ? value * 100
    : value;
};

const extractFeatureCollection = (payload: any): FeatureCollection => {
  const candidate =
    payload?.type === "FeatureCollection" ? payload :
    payload?.geojson?.type === "FeatureCollection" ? payload.geojson :
    payload?.data?.type === "FeatureCollection" ? payload.data :
    payload?.result?.type === "FeatureCollection" ? payload.result :
    null;

  if (!candidate || !Array.isArray(candidate.features)) {
    throw new Error(payload?.message || payload?.error || "Respons API tidak berisi GeoJSON FeatureCollection.");
  }
  return candidate as FeatureCollection;
};

function Glyph({ children }: { children: React.ReactNode }) {
  return <span className="lb-glyph" aria-hidden="true">{children}</span>;
}

function Panel({
  title, subtitle, action, children, className = "",
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`lb-panel ${className}`}>
      <header className="lb-panel-head">
        <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        {action && <div className="lb-panel-action">{action}</div>}
      </header>
      <div className="lb-panel-body">{children}</div>
    </section>
  );
}

function classColor(value: string) {
  return CLASS_COLORS[normalize(value)] || "#64748b";
}

export default function LaporanKerawanan() {
  const [layer, setLayer] = useState<RiskLayerKey>("risiko_banjir");
  const [riskClass, setRiskClass] = useState("Semua kelas");
  const [province, setProvince] = useState("Semua provinsi");
  const [search, setSearch] = useState("");
  const [mapType, setMapType] = useState<"street" | "satellite">("satellite");
  const [showAll, setShowAll] = useState(false);
  const [features, setFeatures] = useState<RiskFeature[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const selectedLayer = RISK_LAYERS.find((item) => item.id === layer)!;

  const loadLayer = useCallback(async (layerKey: RiskLayerKey, signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const bounds = "93,-11.5,142.5,6.5";
      const url = `${API_URL}/api/layers/${encodeURIComponent(layerKey)}/geojson?bounds=${encodeURIComponent(bounds)}&zoom=5`;
      const headers: Record<string, string> = {
        Accept: "application/geo+json, application/json",
      };
      let token = "";
      try {
        token = localStorage.getItem("smiti_token") || "";
      } catch {
        token = "";
      }
      if (token) headers.Authorization = `Bearer ${token}`;

      const response = await fetch(url, {
        method: "GET",
        headers,
        credentials: "same-origin",
        signal,
      });
      const text = await response.text();
      let payload: any = null;
      try {
        payload = text ? JSON.parse(text) : null;
      } catch {
        throw new Error(`Respons API bukan JSON yang valid (HTTP ${response.status}).`);
      }
      if (!response.ok) {
        throw new Error(
          payload?.message || payload?.error || `Gagal memuat data (HTTP ${response.status}).`,
        );
      }

      const collection = extractFeatureCollection(payload);
      setFeatures(collection.features.filter(
        (feature: any) => feature?.geometry && feature?.properties,
      ) as RiskFeature[]);
      setLastUpdated(new Date());
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      console.error("SIMITI Laporan Lokasi Rawan:", err);
      setFeatures([]);
      setError(err?.message || "Terjadi kesalahan saat mengambil data kerawanan.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadLayer(layer, controller.signal);
    return () => controller.abort();
  }, [layer, loadLayer]);

  const provinces = useMemo(() => {
    return [...new Set(features.map((feature) => getProvince(feature.properties || {})))]
      .filter((value) => value !== "Provinsi tidak tersedia")
      .sort((a, b) => a.localeCompare(b, "id"));
  }, [features]);

  const classes = useMemo(() => {
    const found = [...new Set(features.map((feature) => getClass(feature.properties || {})))];
    return [
      ...CLASS_ORDER.filter((item) => found.some((value) => normalize(value) === normalize(item))),
      ...found.filter((value) => !CLASS_ORDER.some((item) => normalize(item) === normalize(value)))
        .sort((a, b) => a.localeCompare(b, "id")),
    ];
  }, [features]);

  const filtered = useMemo(() => features.filter((feature) => {
    const props = feature.properties || {};
    const className = getClass(props);
    const provinceName = getProvince(props);
    const haystack = [
      getAreaName(props), getDistrict(props), provinceName, className,
      ...Object.values(props).filter((value) => typeof value === "string"),
    ].join(" ").toLocaleLowerCase("id-ID");
    return (
      (riskClass === "Semua kelas" || normalize(className) === normalize(riskClass)) &&
      (province === "Semua provinsi" || provinceName === province) &&
      haystack.includes(search.trim().toLocaleLowerCase("id-ID"))
    );
  }), [features, riskClass, province, search]);

  const classSummary = useMemo(() => {
    const map = new Map<string, number>();
    filtered.forEach((feature) => {
      const label = getClass(feature.properties || {});
      map.set(label, (map.get(label) || 0) + 1);
    });
    return [...map.entries()].sort((a, b) => {
      const ai = CLASS_ORDER.findIndex((value) => normalize(value) === normalize(a[0]));
      const bi = CLASS_ORDER.findIndex((value) => normalize(value) === normalize(b[0]));
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    });
  }, [filtered]);

  const regionSummary = useMemo(() => {
    const map = new Map<string, number>();
    filtered.forEach((feature) => {
      const name = getProvince(feature.properties || {});
      map.set(name, (map.get(name) || 0) + 1);
    });
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [filtered]);

  const highRisk = filtered.filter((feature) =>
    ["sangat tinggi", "tinggi"].includes(normalize(getClass(feature.properties || {}))),
  ).length;
  const mediumRisk = filtered.filter((feature) =>
    normalize(getClass(feature.properties || {})) === "sedang",
  ).length;
  const lowRisk = filtered.filter((feature) =>
    ["rendah", "aman"].includes(normalize(getClass(feature.properties || {}))),
  ).length;
  const maxClass = Math.max(1, ...classSummary.map((item) => item[1]));
  const maxRegion = Math.max(1, ...regionSummary.map((item) => item[1]));

  const resetFilters = () => {
    setRiskClass("Semua kelas");
    setProvince("Semua provinsi");
    setSearch("");
  };

  const exportCsv = () => {
    const rows = [
      ["Jenis Kerawanan", "Kelas Risiko", "Nama Lokasi", "Kabupaten/Kota", "Provinsi", "Luas (Ha)"],
      ...filtered.map((feature) => {
        const props = feature.properties || {};
        return [
          selectedLayer.label,
          getClass(props),
          getAreaName(props),
          getDistrict(props),
          getProvince(props),
          getAreaHa(props) ?? "",
        ];
      }),
    ];
    const csv = "\uFEFF" + rows.map((row) =>
      row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","),
    ).join("\r\n");
    const blobUrl = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const anchor = document.createElement("a");
    anchor.href = blobUrl;
    anchor.download = `laporan-lokasi-rawan-${layer}-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(blobUrl);
  };

  const featureStyle = (feature?: any) => ({
    color: "#ffffff",
    weight: 0.8,
    opacity: 0.9,
    fillColor: classColor(getClass(feature?.properties || {})),
    fillOpacity: 0.72,
  });

  const onEachFeature = (_feature: any, leafletLayer: L.Layer) => {
    const props = _feature?.properties || {};
    const content = `
      <div class="lr-map-tooltip">
        <strong>${getAreaName(props)}</strong>
        <span>${getDistrict(props)} · ${getProvince(props)}</span>
        <b>${getClass(props)}</b>
      </div>`;
    leafletLayer.bindTooltip(content, { sticky: true });
  };

  const refresh = () => loadLayer(layer);

  return (
    <main className="lb-page lr-page">
      <div className="lb-topline">
        <div className="lb-breadcrumb">Pelaporan <span>/</span> <strong>Laporan Lokasi Rawan</strong></div>
        <div className="lb-live"><i /> <span>SPATIAL RISK MONITORING</span><b>{loading ? "MEMUAT" : error ? "PERIKSA API" : "LIVE DATA"}</b></div>
      </div>

      <header className="lb-hero">
        <div className="lb-brand-mark"><Glyph>⌁</Glyph></div>
        <div className="lb-heading">
          <div className="lb-eyebrow">SIMITI ENTERPRISE GIS <span>•</span> DISASTER INTELLIGENCE</div>
          <h1>Laporan Lokasi Rawan</h1>
          <p>Analisis sebaran spasial, klasifikasi tingkat risiko, dan identifikasi wilayah prioritas penanganan bencana.</p>
        </div>
        <div className="lb-toolbar">
          <button className="lb-btn lb-btn-primary" onClick={exportCsv} disabled={filtered.length === 0}>
            <Glyph>↓</Glyph> Ekspor CSV
          </button>
          <button className="lb-btn lb-btn-outline" onClick={() => window.print()}>
            <Glyph>▤</Glyph> Cetak
          </button>
        </div>
      </header>

      <section className="lb-filterbar">
        <div className="lb-filter-caption">
          <Glyph>☷</Glyph>
          <div><strong>Filter analisis</strong><small>Filter diterapkan ke peta, indikator, grafik, dan tabel</small></div>
        </div>
        <label>
          <span>Jenis kerawanan</span>
          <select value={layer} onChange={(event) => setLayer(event.target.value as RiskLayerKey)}>
            {RISK_LAYERS.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label>
          <span>Tingkat risiko</span>
          <select value={riskClass} onChange={(event) => setRiskClass(event.target.value)}>
            <option>Semua kelas</option>
            {classes.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label>
          <span>Provinsi</span>
          <select value={province} onChange={(event) => setProvince(event.target.value)}>
            <option>Semua provinsi</option>
            {provinces.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="lb-search">
          <span>Pencarian</span>
          <div><Glyph>⌕</Glyph><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari lokasi atau wilayah…" /></div>
        </label>
        <button className="lb-reset" onClick={resetFilters}><Glyph>↻</Glyph> Reset</button>
      </section>

      <section className="lb-kpi-grid lr-kpi-grid">
        <article className="lb-kpi lb-kpi-primary">
          <div className="lb-kpi-top"><span>Total unit wilayah</span><i className="lb-kpi-icon">⌁</i></div>
          <div className="lb-kpi-bottom"><strong>{fmt(filtered.length)}</strong><span className="lb-kpi-note">fitur pada hasil filter</span></div>
          <div className="lb-kpi-foot"><span>●</span> Mengikuti filter aktif</div>
        </article>
        <article className="lb-kpi" style={{ "--accent": "#e34d59" } as React.CSSProperties}>
          <div className="lb-kpi-top"><span>Risiko tinggi</span><i className="lb-kpi-icon">▲</i></div>
          <div className="lb-kpi-bottom"><strong>{fmt(highRisk)}</strong><span className="lb-kpi-note">sangat tinggi + tinggi</span></div>
          <div className="lb-kpi-meter"><i style={{ width: `${highRisk / Math.max(1, filtered.length) * 100}%` }} /></div>
        </article>
        <article className="lb-kpi" style={{ "--accent": "#e5a52e" } as React.CSSProperties}>
          <div className="lb-kpi-top"><span>Risiko sedang</span><i className="lb-kpi-icon">◆</i></div>
          <div className="lb-kpi-bottom"><strong>{fmt(mediumRisk)}</strong><span className="lb-kpi-note">kelas sedang</span></div>
          <div className="lb-kpi-meter"><i style={{ width: `${mediumRisk / Math.max(1, filtered.length) * 100}%` }} /></div>
        </article>
        <article className="lb-kpi" style={{ "--accent": "#16a36a" } as React.CSSProperties}>
          <div className="lb-kpi-top"><span>Risiko rendah / aman</span><i className="lb-kpi-icon">●</i></div>
          <div className="lb-kpi-bottom"><strong>{fmt(lowRisk)}</strong><span className="lb-kpi-note">rendah + aman</span></div>
          <div className="lb-kpi-meter"><i style={{ width: `${lowRisk / Math.max(1, filtered.length) * 100}%` }} /></div>
        </article>
      </section>

      <section className="lb-status-strip lr-status-strip">
        <div><span className="lb-status-dot urgent" /><span>Risiko tinggi</span><strong>{fmt(highRisk)}</strong></div>
        <div><span className="lb-status-dot watch" /><span>Risiko sedang</span><strong>{fmt(mediumRisk)}</strong></div>
        <div><span className="lb-status-dot done" /><span>Risiko rendah / aman</span><strong>{fmt(lowRisk)}</strong></div>
        <div className="lb-status-context">{selectedLayer.label} · {lastUpdated ? `Diperbarui ${lastUpdated.toLocaleTimeString("id-ID")}` : "Menunggu data API"}</div>
      </section>

      {error && (
        <div className="lr-error" role="alert">
          <strong>Data kerawanan belum dapat dimuat</strong>
          <span>{error}</span>
          <button onClick={refresh}>Coba lagi</button>
        </div>
      )}

      <div className="lb-main-grid lr-main-grid">
        <Panel
          title="Peta Sebaran Lokasi Rawan"
          subtitle={`Distribusi spasial ${selectedLayer.label.toLocaleLowerCase("id-ID")} berdasarkan kelas risiko`}
          className="lb-map-panel"
          action={
            <div className="lb-map-actions">
              <button className={mapType === "satellite" ? "active" : ""} onClick={() => setMapType("satellite")}>Satelit</button>
              <button className={mapType === "street" ? "active" : ""} onClick={() => setMapType("street")}>Peta jalan</button>
            </div>
          }
        >
          <div className="lb-map lr-map">
            <MapContainer bounds={INDONESIA_BOUNDS} maxBounds={INDONESIA_BOUNDS} maxBoundsViscosity={0.8} minZoom={3} maxZoom={13} scrollWheelZoom className="lb-leaflet" zoomControl>
              {mapType === "street"
                ? <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                : <TileLayer attribution="Tiles &copy; Esri" url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" />}
              {filtered.length > 0 && (
                <GeoJSON
                  key={`${layer}-${riskClass}-${province}-${search}`}
                  data={{ type: "FeatureCollection", features: filtered } as FeatureCollection}
                  style={featureStyle as any}
                  onEachFeature={onEachFeature}
                />
              )}
            </MapContainer>
            <div className="lb-map-legend">
              <strong>Legenda tingkat risiko</strong>
              {CLASS_ORDER.map((item) => (
                <span key={item}><i style={{ background: classColor(item) }} />{item}</span>
              ))}
            </div>
            <div className="lb-map-counter"><small>FITUR TERFILTER</small><strong>{fmt(filtered.length)} <span>lokasi</span></strong></div>
            <div className="lb-map-scale">INDONESIA <span>•</span> {selectedLayer.label.toUpperCase()}</div>
            {loading && <div className="lr-map-loading">Memuat data spasial…</div>}
          </div>
        </Panel>

        <Panel title="Komposisi Tingkat Risiko" subtitle="Jumlah fitur berdasarkan kelas risiko" className="lb-type-panel" action={<span className="lb-panel-tag">{fmt(filtered.length)} data</span>}>
          <div className="lb-type-chart">
            {classSummary.length ? classSummary.map(([name, count]) => (
              <div className="lb-type-row" key={name}>
                <div className="lb-type-label"><span><i style={{ background: classColor(name) }} />{name}</span><b>{fmt(count)}</b></div>
                <div className="lb-track"><i style={{ width: `${count / maxClass * 100}%`, background: classColor(name) }} /></div>
              </div>
            )) : <div className="lb-empty">Belum ada data kelas untuk filter ini.</div>}
          </div>
          <div className="lb-chart-foot"><span>Total unit wilayah</span><strong>{fmt(filtered.length)} fitur</strong></div>
          <p className="lb-chart-note">Rekap dihitung dari fitur GeoJSON yang diterima dari API.</p>
        </Panel>

        <Panel title="Sebaran Wilayah" subtitle="Provinsi dengan jumlah fitur terbanyak" className="lb-region-panel">
          <div className="lb-region-list">
            {regionSummary.length ? regionSummary.map(([name, count], index) => (
              <div className="lb-region" key={name}>
                <div className="lb-region-line"><span><b>{String(index + 1).padStart(2, "0")}</b>{name}</span><strong>{fmt(count)}</strong></div>
                <div className="lb-track"><i style={{ width: `${count / maxRegion * 100}%` }} /></div>
              </div>
            )) : <div className="lb-empty">Belum ada informasi provinsi pada hasil API.</div>}
          </div>
          <div className="lb-insight">
            <span className="lb-insight-icon"><Glyph>↗</Glyph></span>
            <div><strong>Catatan analisis</strong><p>Gunakan filter provinsi dan kelas risiko untuk menentukan fokus wilayah prioritas.</p></div>
          </div>
        </Panel>

        <Panel title="Distribusi Kelas Risiko" subtitle="Proporsi kelas pada seluruh hasil filter" className="lb-trend-panel">
          <div className="lr-class-distribution">
            {classSummary.length ? classSummary.map(([name, count]) => (
              <div className="lr-distribution-row" key={name}>
                <span className="lr-distribution-name"><i style={{ background: classColor(name) }} />{name}</span>
                <div className="lr-distribution-track"><i style={{ width: `${count / Math.max(1, filtered.length) * 100}%`, background: classColor(name) }} /></div>
                <strong>{filtered.length ? `${(count / filtered.length * 100).toFixed(1)}%` : "0%"}</strong>
              </div>
            )) : <div className="lb-empty">Data distribusi belum tersedia.</div>}
          </div>
          <div className="lr-data-note">Visualisasi mengikuti kelas yang tersedia pada properti GeoJSON layer terpilih.</div>
        </Panel>

        <Panel
          title="Daftar Lokasi Rawan"
          subtitle={`${fmt(filtered.length)} fitur sesuai filter analisis`}
          className="lb-table-panel"
          action={<button className="lb-text-btn" onClick={() => setShowAll((value) => !value)}>{showAll ? "Ringkas" : "Lihat semua"} <span>{showAll ? "↑" : "→"}</span></button>}
        >
          <div className="lb-table-toolbar"><span><i /> Data spasial dari API SIMITI</span><span>{fmt(filtered.length)} baris</span></div>
          <div className="lb-table-scroll">
            <table className="lb-table">
              <thead><tr><th>TINGKAT RISIKO</th><th>LOKASI</th><th>PROVINSI</th><th>LUAS (HA)</th></tr></thead>
              <tbody>
                {(showAll ? filtered : filtered.slice(0, 8)).map((feature, index) => {
                  const props = feature.properties || {};
                  const className = getClass(props);
                  const area = getAreaHa(props);
                  return (
                    <tr key={`${feature.id ?? "feature"}-${index}`}>
                      <td><span className="lb-type-pill"><i style={{ background: classColor(className) }} />{className}</span></td>
                      <td><strong>{getAreaName(props)}</strong><small>{getDistrict(props)}</small></td>
                      <td>{getProvince(props)}</td>
                      <td className="lb-date-cell">{area === null ? "—" : fmt(area)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!loading && filtered.length === 0 && <div className="lb-empty">Tidak ada lokasi yang cocok dengan filter. Periksa pilihan layer atau parameter pencarian.</div>}
          </div>
        </Panel>
      </div>

      <footer className="lb-footer">
        <span><i /> SIMITI <b>ENTERPRISE GIS</b></span>
        <span>Sumber: API GeoJSON SIMITI · Layer: {selectedLayer.id} · {lastUpdated ? `Pembaruan ${lastUpdated.toLocaleString("id-ID")}` : "Belum ada pembaruan data"}</span>
      </footer>
    </main>
  );
}
