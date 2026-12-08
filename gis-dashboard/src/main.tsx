import React from "react";
import AccessTracker from "./components/tracking/AccessTracker";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

// ======================================================
// CORE UI
// ======================================================

import "@coreui/coreui/dist/css/coreui.min.css";
import "./index.css";

// ======================================================
// LAYOUT
// ======================================================

import DashboardTMA from "./components/pages/DashboardTMA";
import MonitoringTMA from "./components/pages/MonitoringTMA";
import PetaTMA from "./components/pages/PetaTMA";
import SebaranTitikPemantauanTMAT from "./views/tmat/SebaranTitikPemantauanTMAT";
import PetaKonsesiGambut from "./views/tmat/PetaKonsesiGambut";
import HistorisTMA from "./components/pages/HistorisTMA";
import PetaPrediksiGenangan from "./components/pages/PetaPrediksiGenangan";
import EnterpriseLayout from "./components/layouts/EnterpriseLayout";

// ======================================================
// AUTH
// ======================================================

import Login from "./views/auth/Login";
import RegistrasiInstansi from "./RegistrasiInstansi";
import AuthGuard from "./components/auth/AuthGuard";
import IntegrityDisclaimer from "./components/IntegrityDisclaimer";

// ======================================================
// REKOMENDASI AI
// ======================================================

import AIRecommendationEnterprise from "./views/rekomendasi/AIRecommendationEnterprise";
import ExternalApiManagement from "./views/system/external-api/ExternalApiManagement";
import ExternalApiRegistration from "./views/system/external-api/ExternalApiRegistration";

// ======================================================
// DASHBOARD
// ======================================================

import Dashboard from "./views/dashboard/Dashboard";

// ======================================================
// SYSTEM
// ======================================================

import UserIndex from "./views/system/user/index";
import UserManagement from "./views/system/user/UserManagement";
import RoleIndex from "./views/system/role/index";
import UserAuthorization from "./views/system/user/UserAuthorization";
import LaporanPengguna from "./views/laporan/LaporanPengguna";
import LaporanDownload from "./views/laporan/LaporanDownload";
import LaporanKejadianBencana from "./views/laporan/LaporanKejadianBencana";
import LaporanMitigasi from "./views/laporan/LaporanMitigasi";
import LaporanKerawanan from "./views/laporan/LaporanKerawanan";

// ======================================================
// EWS
// ======================================================

import EwsBanjir from "./views/ews/EwsBanjir";

// ======================================================
// GIS
// ======================================================

import GisCommandCenter from "./views/gis/GisCommandCenter";
import LayerOverlay from "./views/gis/LayerOverlay";
import LokasiSaya from "./views/gis/LokasiSaya";

// ======================================================
// PUBLIC
// ======================================================

import Kerawanan from "./Kerawanan";
import Kebencanaan from "./Kejadian";
import DetailKejadian from "./detailKejadian";
import DetailKejadianDummy from "./DetailKejadianDummy";

// ======================================================
// SPATIAL DATA
// ======================================================

import TambahDataSpasial from "./TambahDataSpasial";
import IndexDataSpasial from "./IndexDataSpasial";

// ======================================================
// INVENTARISASI LOKASI KEGIATAN
// ======================================================

import Datakejadian from "./DataKejadian";
import Lokasi from "./lokasi/Lokasi";
import TambahLokasi from "./lokasi/TambahLokasi";
import MasterKlasifikasiKegiatan from "./lokasi/MasterKlasifikasiKegiatan";

// ======================================================
// ROOT ELEMENT
// ======================================================

import IntegrationHub from "./IntegrationHub";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element #root tidak ditemukan.");
}

// ======================================================
// APPLICATION
// ======================================================

createRoot(rootElement).render(
  <React.StrictMode>
    <BrowserRouter>
      <AccessTracker />
      <IntegrityDisclaimer />
      <Routes>
        {/* ==================================================
            PUBLIC ROUTES
        ================================================== */}

        <Route path="/login" element={<Login />} />

        <Route
          path="/registrasi-instansi"
          element={<RegistrasiInstansi />}
/>

        <Route path="/kerawanan" element={<Kerawanan />} />

        <Route path="/ews/banjir" element={<EwsBanjir />} />

        <Route path="/administrator-sign-in" element={<Login />} />

        {/* ==================================================
            DEFAULT
        ================================================== */}

        <Route path="/" element={<Navigate to="/kerawanan" replace />} />

        {/* ==================================================
            PROTECTED ENTERPRISE APPLICATION
        ================================================== */}

        <Route element={<AuthGuard />}>
          <Route element={<EnterpriseLayout />}>
            <Route path="/daftar-mitra-api" element={<ExternalApiRegistration />} />
            {/* ==================================================
                DASHBOARD
            ================================================== */}

            <Route path="/dashboard" element={<Dashboard />} />

            <Route path="/tma" element={<DashboardTMA />} />
            <Route path="/tma/monitoring" element={<MonitoringTMA />} />
            <Route path="/tma/peta" element={<PetaTMA />} />
            <Route path="/tma/historis" element={<HistorisTMA />} />
            <Route path="/tmat/peta/sebaran" element={<SebaranTitikPemantauanTMAT />} />
            <Route path="/tmat/peta/konsesi" element={<PetaKonsesiGambut />} />
            <Route path="/proyeksi-banjir/peta-genangan" element={<PetaPrediksiGenangan />} />
            {/* ==================================================
                DATA KEBENCANAAN
            ================================================== */}

            <Route path="/kebencanaan" element={<Kebencanaan />} />
            <Route path="/kejadian" element={<Datakejadian />} />
            <Route path="/detail-kejadian-dummy/:id" element={<DetailKejadianDummy />} />
            <Route path="/detail-kejadian/:id" element={<DetailKejadian />} />

            {/* ==================================================
                WEBGIS COMMAND CENTER
            ================================================== */}

            <Route path="/gis" element={<GisCommandCenter />} />

            {/* ==================================================
                LAYER & OVERLAY
            ================================================== */}

            <Route path="/gis/layeroverlay" element={<LayerOverlay />} />

            <Route path="/layeroverlay" element={<LayerOverlay />} />

            {/* ==================================================
                LOKASI SAYA / GPS
            ================================================== */}

            <Route path="/gis/lokasi-saya" element={<LokasiSaya />} />

            <Route path="/lokasi-saya" element={<LokasiSaya />} />

            <Route path="/lokasi/tambah" element={<TambahLokasi />} />

            {/* ==================================================
                TAMBAH DATA DI PETA
            ================================================== */}

            <Route path="/gis/add-data" element={<TambahDataSpasial />} />

            <Route
              path="/tambah-data-spasial"
              element={<IndexDataSpasial />}
            />

            {/* ==================================================
                INVENTARISASI LOKASI KEGIATAN
            ================================================== */}

            {/* Dashboard / daftar lokasi */}
            <Route path="/lokasi" element={<Lokasi />} />

            {/* Tambah lokasi */}
            <Route path="/lokasi/tambah" element={<Lokasi />} />

            {/* Pemetaan lokasi */}
            <Route path="/lokasi/peta" element={<Lokasi />} />

            {/* Verifikasi lokasi */}
            <Route path="/lokasi/verifikasi" element={<Lokasi />} />

            {/* Dokumentasi kegiatan */}
            <Route path="/lokasi/dokumentasi" element={<Lokasi />} />
            <Route path="/lokasi/master-klasifikasi-kegiatan" element={<MasterKlasifikasiKegiatan />} />

            {/* Import data */}
            <Route path="/lokasi/import" element={<Lokasi />} />

            {/* Backward compatibility */}
            <Route path="/lokasikegiatan" element={<Lokasi />} />

            {/* ==================================================
                REKOMENDASI MITIGASI & ADAPTASI
            ================================================== */}

            <Route
              path="/rekomendasi"
              element={<AIRecommendationEnterprise />}
            />

            <Route path="/interoperabilitas" element={<IntegrationHub />} />

            {/* ==================================================
                SYSTEM ADMINISTRATION
            ================================================== */}

            <Route path="/system/users" element={<UserManagement />} />
            <Route path="/system/external-api" element={<ExternalApiManagement />} />

            <Route path="/system/users/directory" element={<UserIndex />} />

            <Route path="/system/roles" element={<RoleIndex />} />

            <Route path="/system/user-authorization" element={<UserAuthorization />} />

            <Route path="/laporan/pengguna" element={<LaporanPengguna />} />

            <Route path="/laporan/download" element={<LaporanDownload />} />
            <Route path="/laporan/kejadian-bencana" element={<LaporanKejadianBencana />} />
            <Route path="/laporan/kerawanan" element={<LaporanKerawanan />} />
            <Route path="/laporan/mitigasi" element={<LaporanMitigasi />} />
          </Route>
        </Route>

        {/* ==================================================
            404 / FALLBACK
        ================================================== */}

        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
);
