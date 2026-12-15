"use strict";

/**
 * SIMITI — titik lokasi rekomendasi & metode mitigasi spesifik.
 *
 * 1. Titik kandidat (L1..Ln) dibuat GIS dari zona risiko kelas tertinggi yang
 *    dibagi grid, jadi tersebar di seluruh wilayah, bukan menumpuk di satu
 *    poligon. Koordinat TIDAK pernah dibuat oleh model.
 * 2. Tiap titik diperkaya atribut kondisi setempat (kelurahan/desa, tutupan
 *    lahan, tanah, lahan kritis, proxy limpasan/erosi, jarak sarana eksisting).
 * 3. Model memilih metode teknis spesifik dari METHOD_CATALOG untuk tiap
 *    intervensi dan menugaskannya ke titik yang kondisinya cocok.
 */

// ------------------------------------------------------------------
// Katalog metode teknis per intervensi. Spesifikasi bersifat indikatif
// (pra-desain); dimensi akhir wajib dihitung dari survei & debit rencana.
// ------------------------------------------------------------------
const m = (id, name, spec, fit) => ({ id, name, spec, fit });

const METHOD_CATALOG = Object.freeze({
  banjir: {
    drainase: [
      m("u_ditch", "Saluran beton pracetak U-ditch", "Lebar 40–100 cm, tinggi 50–120 cm, kemiringan dasar ≥0,2–0,5%; dimensi dari debit rencana kala ulang 2–5 th (drainase tersier/sekunder).", "Permukiman/jalan lingkungan dengan saluran tanah atau saluran rusak."),
      m("box_culvert", "Gorong-gorong / box culvert pada perlintasan jalan", "Box culvert 1×1 m s.d. 2×2 m atau pipa beton Ø60–100 cm; elevasi dasar ≤ saluran hilir agar tidak jadi titik sumbat.", "Titik genangan di persilangan saluran dengan jalan."),
      m("normalisasi_saluran", "Normalisasi & pengerukan sedimen saluran eksisting", "Pengerukan sedimen sampai profil rencana, perbaikan dinding retak, pemasangan saringan sampah (trash rack) di inlet.", "Saluran eksisting yang dangkal/tersumbat sedimen dan sampah."),
      m("saluran_berpori", "Eko-drainase: saluran berpori / bioswale", "Saluran bervegetasi lebar 1–2 m, kemiringan talud 1:3, dasar kerikil + pipa perforasi Ø10–15 cm.", "Lahan terbuka, RTH, median jalan, permukiman tidak terlalu padat."),
      m("pintu_air", "Pintu air / flap gate di outlet saluran", "Flap gate baja/HDPE sesuai dimensi outlet; mencegah aliran balik saat muka air sungai tinggi.", "Outlet saluran ke sungai/kanal yang sering mengalami aliran balik."),
    ],
    retensi: [
      m("kolam_retensi", "Kolam retensi (tampungan tetap)", "Volume dari selisih hidrograf banjir sebelum/sesudah, kedalaman 2–4 m, dilengkapi inlet, pelimpah, dan pintu outlet.", "Lahan terbuka/RTH/lahan kosong cukup luas di dekat zona genangan."),
      m("kolam_detensi_kering", "Kolam detensi kering multifungsi", "Lapangan/taman diturunkan 0,5–1,5 m, terisi hanya saat hujan lebat lalu dikosongkan bertahap.", "Lapangan olahraga/taman di permukiman padat."),
      m("long_storage", "Long storage pada alur sungai/kanal", "Pelebaran/pendalaman alur + bendung karet/pintu untuk menahan air; panjang dan volume dari analisis hidrologi.", "Alur sungai/kanal yang melintasi zona risiko."),
      m("polder", "Sistem polder (tanggul keliling + kolam + pompa)", "Tanggul keliling, kolam tampungan internal, dan rumah pompa; elevasi tanggul > muka air banjir rencana + jagaan 0,5–1 m.", "Kawasan rendah/cekungan permukiman yang tidak bisa dialirkan secara gravitasi."),
    ],
    pompa: [
      m("rehab_pompa", "Rehabilitasi & optimalisasi pompa eksisting", "Audit kapasitas (m³/dtk), overhaul mesin, genset cadangan, SOP operasi saat siaga banjir.", "Wilayah yang sudah memiliki pompa air."),
      m("rumah_pompa", "Rumah pompa permanen di outlet drainase", "Kapasitas dari debit puncak tangkapan lokal (umumnya 0,5–5 m³/dtk), kolam penampung sebelum pompa, genset & panel otomatis.", "Outlet drainase di kawasan rendah tanpa pompa dalam jarak dekat."),
      m("pompa_mobile", "Pompa mobile (portable) siaga banjir", "Pompa 250–500 L/dtk bermesin diesel, ditempatkan di titik genangan saat siaga.", "Titik genangan tersebar/sementara, sebagai pelengkap sarana tetap."),
    ],
    sungai: [
      m("normalisasi_sungai", "Normalisasi sungai (pengerukan & pelebaran penampang)", "Pengerukan sedimen sampai penampang rencana kala ulang 25–50 th, pembersihan bantaran.", "Alur sungai dengan sedimentasi tinggi di sekitar zona risiko."),
      m("naturalisasi", "Naturalisasi sungai (tebing vegetatif + bronjong)", "Bronjong/geotekstil di kaki tebing + vegetasi riparian pada talud 1:2–1:3.", "Tebing sungai yang tergerus namun masih ada ruang sempadan."),
      m("sodetan", "Sodetan / saluran by-pass banjir", "Saluran/terowongan pengalih debit ke sungai lain; dimensi dari pembagian debit rencana.", "Sungai dengan kapasitas jauh di bawah debit banjir dan ada sungai lain di dekatnya."),
    ],
    tanggul: [
      m("tanggul_tanah", "Tanggul tanah dipadatkan", "Tinggi = muka air banjir rencana + jagaan 0,5–1 m, lebar mercu ≥3 m, talud 1:2–1:3, lapis rumput.", "Bantaran dengan ruang cukup di sisi sungai."),
      m("parapet_sheetpile", "Turap sheet pile beton + parapet", "Sheet pile beton/CCSP panjang sesuai analisis geoteknik, parapet 0,5–1,2 m.", "Permukiman padat di tepi sungai tanpa ruang untuk tanggul tanah."),
      m("bronjong_tebing", "Perkuatan tebing bronjong", "Bronjong kawat galvanis 2×1×0,5 m bertangga, dengan matras kaki (apron) anti gerusan.", "Tebing sungai tergerus pada belokan atau di dekat bangunan."),
    ],
    resapan: [
      m("sumur_resapan", "Sumur resapan air hujan (mengacu SNI 8456:2017)", "Ø0,8–1,4 m, kedalaman 1,5–3 m dan dasar di atas muka air tanah, dinding buis beton berlubang, jarak ≥1 m dari fondasi & ≥5 m dari septic tank.", "Permukiman/perkantoran dengan atap luas, tanah cukup lulus air, muka air tanah tidak dangkal."),
      m("biopori", "Lubang resapan biopori (LRB)", "Ø10–30 cm, kedalaman 80–100 cm, jarak 50–100 cm, diisi sampah organik; ±1 lubang per 5–10 m² bidang kedap.", "Pekarangan, halaman sekolah/kantor, taman di permukiman padat."),
      m("parit_resapan", "Parit resapan", "Lebar 0,3–0,6 m, kedalaman 0,6–1 m, diisi kerikil/batu pecah dan pipa perforasi.", "Sepanjang jalan lingkungan, pinggir lapangan, batas kavling."),
      m("perkerasan_berpori", "Perkerasan berpori (paving block/grass block)", "Paving berpori atau grass block di atas lapis pasir & kerikil 20–30 cm.", "Halaman parkir, jalan lingkungan, plaza dengan lalu lintas ringan."),
      m("taman_hujan", "Taman hujan (rain garden)", "Cekungan bervegetasi 15–30 cm, media tanam porous, luas ±10–20% bidang kedap yang dilayani.", "RTH, halaman fasilitas publik, sisa lahan antar bangunan."),
    ],
    ews_banjir: [
      m("awlr_sirine", "Pos duga air (AWLR) + sirine peringatan", "Sensor muka air telemetri di sungai/saluran utama, ambang siaga 1–3, sirine & notifikasi otomatis.", "Hulu atau titik kontrol sebelum kawasan permukiman berisiko."),
      m("papan_duga_cctv", "Papan duga manual + CCTV pemantau", "Papan duga berskala ambang siaga, CCTV pada jembatan/pintu air, dipantau posko.", "Jembatan/pintu air di dalam kawasan berisiko."),
      m("evakuasi_banjir", "Jalur, rambu, dan titik kumpul evakuasi", "Rambu jalur evakuasi, titik kumpul di elevasi lebih tinggi, peta evakuasi kelurahan.", "Kelurahan/desa dengan kepadatan permukiman tinggi di zona risiko."),
    ],
  },
  banjir_bandang: {
    aliran_sedimen: [
      m("sabo_dam", "Sabo dam / check dam beton", "Tinggi 3–10 m, dilengkapi peluap & lubang drainase (slit); ditempatkan berseri pada alur curam.", "Alur sungai curam yang membawa sedimen/batu."),
      m("gully_plug", "Gully plug / dam penahan kecil", "Tumpukan batu/bronjong/kayu tinggi 0,5–2 m pada alur parit/jurang kecil.", "Parit erosi (gully) di lahan terbuka atau semak."),
      m("bronjong_alur", "Bronjong pengendali dasar alur (ground sill)", "Ground sill bronjong melintang alur untuk menahan degradasi dasar sungai.", "Alur dengan gerusan dasar aktif."),
    ],
    sungai: [
      m("normalisasi_alur", "Pembersihan alur dari material kayu/sedimen", "Pengangkatan debris & sedimen pada penyempitan alur dan bawah jembatan.", "Penyempitan alur, jembatan, dan gorong-gorong."),
      m("sempadan", "Penertiban & penghijauan sempadan sungai", "Sempadan 10–100 m sesuai kelas sungai dikembalikan sebagai ruang hijau/riparian.", "Bantaran yang dihuni/dimanfaatkan."),
    ],
    rehab_hulu: [
      m("revegetasi_hulu", "Penanaman pohon berakar dalam (rehabilitasi vegetatif)", "Kerapatan 400–1.100 batang/ha, jenis lokal/MPTS, pemeliharaan 3 tahun.", "Lahan kritis, semak belukar, lahan terbuka di daerah tangkapan."),
      m("agroforestri", "Agroforestri pada lahan pertanian lahan kering", "Kombinasi tanaman kayu & MPTS dengan tanaman semusim, pola lorong (alley cropping).", "Pertanian lahan kering di daerah tangkapan."),
      m("teras_kta", "Teras bangku/gulud + rorak (teknik KTA)", "Teras bangku pada lereng 15–40%, teras gulud <15%, rorak 1×0,5×0,5 m.", "Lahan pertanian berlereng."),
    ],
    ews_banjir_bandang: [
      m("arr_awlr", "Penakar hujan otomatis (ARR) + AWLR telemetri di hulu", "ARR di daerah tangkapan, AWLR di alur, ambang intensitas hujan & muka air untuk peringatan.", "Daerah tangkapan di atas permukiman berisiko."),
      m("sirine_komunitas", "Sirine & sistem komunikasi berbasis komunitas", "Sirine/kentongan dengan protokol relawan, grup pesan siaga.", "Permukiman di dekat alur."),
    ],
    jalur_evakuasi: [
      m("rambu_titik_kumpul", "Rambu jalur evakuasi & titik kumpul aman", "Titik kumpul di luar jangkauan aliran, rambu reflektif, simulasi berkala.", "Permukiman di bantaran/kipas aluvial."),
    ],
  },
  longsor: {
    drainase_lereng: [
      m("saluran_tadah", "Saluran tadah / saluran pengelak di puncak lereng", "Saluran pasangan batu/U-ditch di atas mahkota lereng, dialirkan ke alur aman.", "Lereng dengan limpasan dari atas (permukiman/jalan di puncak)."),
      m("horizontal_drain", "Drainase horizontal (horizontal drain)", "Pipa PVC perforasi Ø5–10 cm dibor 10–30 m ke dalam lereng, kemiringan 5–10°.", "Lereng jenuh air/rembesan."),
      m("subdrain", "Subdrain / saluran bawah permukaan", "Parit kerikil + pipa perforasi + geotekstil pada kaki/badan lereng.", "Lereng dengan muka air tanah dangkal."),
    ],
    stabilisasi_lereng: [
      m("bronjong_penahan", "Dinding penahan bronjong", "Bronjong bertangga tinggi 2–6 m dengan fondasi di tanah keras.", "Lereng tepi jalan/sungai dengan tinggi sedang."),
      m("dpt", "Dinding penahan tanah (DPT) beton/pasangan batu", "DPT kantilever/gravitasi dengan lubang drainase (weep hole) tiap 1–2 m.", "Lereng di dekat permukiman/jalan dengan ruang terbatas."),
      m("soil_nailing", "Soil nailing / ground anchor + shotcrete", "Nail baja Ø25–32 mm panjang 6–12 m, jarak 1,5–2 m, shotcrete/jaring kawat.", "Lereng curam tinggi yang tidak bisa dilandaikan."),
      m("regrading", "Pelandaian & terasering lereng (cut and fill)", "Pemotongan lereng ke kemiringan aman (umumnya ≤1:1,5) dengan berm tiap 5–8 m.", "Lereng tanah dengan ruang di atasnya."),
    ],
    revegetasi: [
      m("vetiver", "Penanaman rumput vetiver", "Baris kontur jarak 1–2 m vertikal, akar 2–3 m.", "Lereng tanah terbuka/baru dipotong."),
      m("pohon_akar_dalam", "Penanaman pohon berakar dalam", "Jenis akar tunjang lokal, jarak 3×3 s.d. 5×5 m, hindari pohon besar di tepi mahkota longsor.", "Lahan kritis/semak di lereng."),
      m("cocomesh", "Cocomesh / geotekstil biodegradable + hydroseeding", "Jaring sabut kelapa dipaku pada lereng + semprotan benih rumput.", "Permukaan lereng tererosi tanpa vegetasi."),
    ],
    erosi_sedimen: [
      m("teras_bangku", "Teras bangku / gulud", "Teras bangku pada lereng 15–40%, gulud pada lereng <15%, saluran pembuangan air (SPA).", "Lahan pertanian berlereng."),
      m("rorak", "Rorak & strip rumput", "Rorak 1×0,5×0,5 m searah kontur, strip rumput lebar 0,5–1 m.", "Kebun/pertanian lahan kering."),
      m("gully_plug_longsor", "Gully plug / dam pengendali", "Bronjong/batu tinggi 0,5–2 m pada parit erosi.", "Parit erosi aktif."),
    ],
    ews_longsor: [
      m("ekstensometer", "Ekstensometer & tiltmeter + sirine", "Sensor pergerakan tanah di retakan/mahkota lereng, ambang pergeseran untuk peringatan.", "Lereng dengan retakan atau riwayat gerakan tanah di dekat permukiman."),
      m("arr_longsor", "Penakar hujan otomatis untuk ambang curah hujan", "ARR dengan ambang hujan kumulatif harian/3 harian sebagai pemicu siaga.", "Kecamatan/desa di zona risiko tinggi."),
    ],
    tata_ruang: [
      m("zonasi", "Zonasi larangan/pembatasan bangunan baru di zona rawan", "Penetapan dalam RDTR/peraturan desa; relokasi bertahap rumah di mahkota/kaki lereng aktif.", "Permukiman di zona risiko tinggi."),
    ],
  },
  karhutla: {
    sekat_kanal: [
      m("sekat_kayu", "Sekat kanal papan kayu/galam", "Sekat dua lapis papan diisi tanah gambut, jarak antar sekat sesuai beda tinggi 20–40 cm muka air.", "Kanal kecil-sedang di lahan gambut."),
      m("sekat_komposit", "Sekat kanal permanen (beton/komposit) dengan pelimpah", "Sekat beton/sheet pile komposit dengan pelimpah untuk mempertahankan TMAT ≤40 cm.", "Kanal besar/primer."),
      m("timbun_kanal", "Penimbunan kanal (canal backfilling)", "Penimbunan kanal yang tidak lagi difungsikan dengan gambut/tanah setempat.", "Kanal terlantar di kawasan lindung gambut."),
    ],
    restorasi_gambut: [
      m("revegetasi_gambut", "Revegetasi spesies lokal gambut", "Jelutung, meranti rawa, belangeran; kerapatan 400–625 batang/ha.", "Gambut terbuka/semak belukar rawa bekas terbakar."),
      m("paludikultur", "Paludikultur (budidaya tanpa drainase)", "Sagu, purun, jelutung pada gambut basah; tanpa pembuatan kanal baru.", "Gambut budidaya masyarakat."),
    ],
    ews_karhutla: [
      m("sensor_tmat", "Sensor tinggi muka air tanah gambut (TMAT) otomatis", "Logger TMAT telemetri, ambang siaga TMAT >40 cm.", "Kesatuan hidrologis gambut rawan kering."),
      m("menara_pantau", "Menara pantau api + CCTV termal", "Menara 15–25 m dengan kamera termal, radius pantau ±5–10 km.", "Kawasan luas rawan karhutla dengan akses sulit."),
    ],
    patroli: [
      m("sekat_bakar", "Sekat bakar (fuel break) & pengelolaan bahan bakar", "Jalur bebas bahan bakar lebar 10–20 m di batas kawasan.", "Batas kebun/hutan dengan lahan terbuka/semak."),
      m("patroli_mpa", "Patroli terpadu & Masyarakat Peduli Api (MPA)", "Patroli rutin musim kemarau, pelatihan dan peralatan pemadaman awal.", "Desa di zona risiko tinggi."),
    ],
    sumber_air: [
      m("sumur_bor_pemadaman", "Sumur bor pemadaman", "Sumur bor dangkal pada gambut, jarak ±200–500 m antar sumur, dilengkapi pompa portable.", "Gambut jauh dari sumber air permukaan."),
      m("embung_pemadaman", "Embung/kolam air pemadaman", "Kolam 10×10×2–3 m pada lokasi aksesibel.", "Lahan mineral/gambut tipis dekat akses jalan."),
    ],
    rehab_lahan: [
      m("rhl_vegetatif", "Rehabilitasi hutan & lahan (penanaman)", "Kerapatan 400–1.100 batang/ha jenis lokal, pemeliharaan 3 tahun.", "Lahan kritis/bekas terbakar."),
    ],
  },
  kekeringan: {
    embung: [
      m("embung_geomembran", "Embung dengan lapisan geomembran", "Volume 500–5.000 m³, kedalaman 2–3 m, geomembran HDPE 0,5–1 mm pada tanah porous.", "Lahan pertanian lahan kering/sawah tadah hujan."),
      m("embung_tanah", "Embung tanah/urugan", "Tanggul tanah dipadatkan, pelimpah, dan saluran pemasukan dari alur.", "Cekungan alami dengan tanah kedap (lempung)."),
    ],
    panen_hujan: [
      m("pah_rumah", "Penampungan air hujan (PAH) rumah tangga", "Tandon 1–5 m³ dari talang atap, filter pertama (first flush).", "Permukiman tanpa akses air bersih memadai."),
      m("pah_komunal", "PAH komunal / bak tampungan fasilitas publik", "Bak 10–50 m³ dari atap sekolah/masjid/kantor desa.", "Pusat desa/fasilitas publik."),
    ],
    infiltrasi: [
      m("sumur_resapan_k", "Sumur resapan", "Ø0,8–1,4 m, kedalaman 1,5–3 m (SNI 8456:2017).", "Permukiman/pekarangan dengan tanah lulus air."),
      m("dam_parit", "Dam parit", "Bendung kecil pada parit/alur, tinggi 1–2 m, menahan & meresapkan aliran.", "Alur intermiten di lahan pertanian."),
      m("biopori_k", "Lubang resapan biopori", "Ø10–30 cm, kedalaman 80–100 cm.", "Pekarangan & kebun."),
    ],
    irigasi: [
      m("irigasi_tetes", "Irigasi tetes / sprinkler hemat air", "Jaringan pipa & emitter 2–4 L/jam per tanaman.", "Hortikultura/perkebunan lahan kering."),
      m("rehab_saluran_irigasi", "Rehabilitasi & lining saluran irigasi", "Lining beton/pasangan batu untuk menekan kehilangan rembesan.", "Daerah irigasi dengan saluran tanah."),
    ],
    sumber_air: [
      m("sumur_bor_dalam", "Sumur bor dalam + pompa tenaga surya", "Kedalaman sesuai akuifer hasil geolistrik, pompa submersible tenaga surya.", "Desa dengan sumber air permukaan kering saat kemarau."),
      m("perpipaan_mata_air", "Perpipaan dari mata air (gravitasi)", "Broncaptering, pipa HDPE, bak pelepas tekan dan reservoir desa.", "Desa di bawah sumber mata air."),
    ],
    konservasi_air: [
      m("mulsa_teras", "Teras, mulsa, dan rorak", "Teras gulud/bangku sesuai lereng, mulsa organik, rorak 1×0,5×0,5 m.", "Pertanian lahan kering."),
      m("rhl_resapan", "Penanaman vegetasi di daerah resapan", "Penanaman jenis konservasi air di sekitar mata air/daerah tangkapan.", "Lahan kritis di daerah tangkapan."),
    ],
  },
  abrasi: {
    mangrove: [
      m("mangrove_apo", "Penanaman mangrove dengan alat pemecah ombak (APO) bambu/hybrid", "APO bambu/hybrid engineering di depan area tanam, bibit Rhizophora/Avicennia jarak 1×1 m.", "Pantai berlumpur dengan gelombang sedang."),
      m("silvofishery", "Silvofishery (tambak ramah mangrove)", "Rasio mangrove : kolam ±60:40–80:20 pada tambak eksisting.", "Kawasan tambak di pesisir."),
    ],
    perlindungan_pantai: [
      m("revetment", "Revetment batu/kubus beton", "Lapis pelindung batu/beton pada kemiringan 1:1,5–1:2, kaki dengan toe protection.", "Pantai tererosi di depan permukiman/jalan."),
      m("groin", "Groin / pemecah gelombang sejajar pantai", "Groin tegak lurus pantai atau breakwater lepas pantai sesuai arah angkutan sedimen.", "Pantai berpasir dengan angkutan sedimen sejajar pantai."),
      m("geotube", "Sabuk pantai geotube/geobag", "Geotube berisi pasir Ø1,5–3 m sejajar garis pantai.", "Pantai berpasir sebagai solusi sementara/cepat."),
    ],
    sempadan_pantai: [
      m("penetapan_sempadan", "Penetapan & penertiban sempadan pantai", "Sempadan minimal 100 m dari titik pasang tertinggi sesuai ketentuan, ditata sebagai zona penyangga.", "Pesisir yang terbangun mendekati garis pantai."),
    ],
    vegetasi_pantai: [
      m("cemara_pandan", "Vegetasi pantai (cemara laut, pandan, ketapang)", "Jalur hijau lebar 50–100 m di belakang garis pantai.", "Pantai berpasir."),
    ],
    monitoring_garis_pantai: [
      m("survei_garis_pantai", "Pemantauan garis pantai (citra & profil pantai)", "Analisis citra tahunan + profil pantai di titik tetap.", "Pesisir yang mengalami perubahan garis pantai."),
    ],
  },
});

/** Metode teknis untuk satu intervensi. */
function methodsFor(hazard, interventionId) {
  return (METHOD_CATALOG[hazard] || {})[interventionId] || [];
}

// Kode KLHK penutupan lahan (pl2024_id) -> nama, mengikuti mapping_penutupan_lahan.
const LAND_COVER_CODES = Object.freeze({
  2001: "Hutan Lahan Kering Primer", 2002: "Hutan Lahan Kering Sekunder",
  2004: "Hutan Mangrove Primer", 20041: "Hutan Mangrove Sekunder",
  2005: "Hutan Rawa Primer", 20051: "Hutan Rawa Sekunder", 2006: "Hutan Tanaman",
  2007: "Semak Belukar", 20071: "Semak Belukar Rawa", 20091: "Pertanian Lahan Kering",
  20092: "Pertanian Lahan Kering Campur", 20093: "Sawah", 20094: "Tambak",
  2010: "Perkebunan", 2012: "Permukiman", 20121: "Bandara/Pelabuhan",
  20122: "Permukiman Transmigrasi", 2014: "Lahan Terbuka", 20141: "Pertambangan",
  2500: "Awan", 3000: "Savana/Padang Rumput", 5001: "Tubuh Air", 50011: "Rawa",
});

const RISK_ORDER_SQL = `CASE LOWER(BTRIM(kelas))
  WHEN 'sangat tinggi' THEN 1 WHEN 'tinggi' THEN 2 WHEN 'sedang' THEN 3
  WHEN 'rendah' THEN 4 WHEN 'sangat rendah' THEN 5 ELSE 6 END`;

const MAX_SITES = Number(process.env.AI_MAX_SITES || 8);

/**
 * Titik kandidat dari zona risiko (GeoJSON hasil loadRiskZones, sudah dipotong
 * ke wilayah). Zona dua kelas teratas dibagi grid ±(sisi wilayah/3,5); tiap sel
 * menyumbang satu titik (ST_PointOnSurface) di bagian zona terluasnya.
 */
async function generateCandidateSites(deps, riskZones, areaM2, limit = MAX_SITES) {
  const { pool, queryWithTimeout } = deps;
  if (!riskZones?.features?.length) return [];
  const sideM = Math.sqrt(Math.max(1, Number(areaM2) || 1));
  const cellDeg = Math.max(0.0015, Math.min(0.5, sideM / 3.5 / 111320));
  const sql = `
    WITH f AS (
      SELECT feat->'properties'->>'kelas' AS kelas,
             ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(feat->>'geometry'), 4326)), 3) AS g
      FROM jsonb_array_elements($1::jsonb->'features') AS feat
    ),
    r AS (SELECT kelas, ${RISK_ORDER_SQL} AS urut, g FROM f WHERE g IS NOT NULL AND NOT ST_IsEmpty(g)),
    top AS (SELECT * FROM r WHERE urut <= (SELECT MIN(urut) FROM r) + 1 AND urut < 4),
    b AS (SELECT ST_Collect(g) AS g FROM top),
    grid AS (SELECT s.i, s.j, s.geom FROM b, ST_SquareGrid($2::float8, b.g) AS s),
    cells AS (
      SELECT grid.i, grid.j, top.kelas, top.urut,
             ST_CollectionExtract(ST_Intersection(top.g, grid.geom), 3) AS g
      FROM top JOIN grid ON ST_Intersects(top.g, grid.geom)
    ),
    best AS (
      SELECT DISTINCT ON (i, j) i, j, kelas, urut, g, ST_Area(g::geography) AS m2
      FROM cells WHERE g IS NOT NULL AND NOT ST_IsEmpty(g)
      ORDER BY i, j, urut, ST_Area(g::geography) DESC
    )
    SELECT kelas, m2,
           ST_Y(ST_PointOnSurface(g)) AS lat,
           ST_X(ST_PointOnSurface(g)) AS lng
    FROM best
    WHERE m2 > 0
    ORDER BY urut, m2 DESC
    LIMIT ${Math.max(1, Math.min(20, Number(limit) | 0))}
  `;
  const result = await queryWithTimeout(pool, sql, [JSON.stringify(riskZones), cellDeg]);
  return (result.rows || [])
    .filter((r) => Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lng)))
    .map((r, i) => ({
      site_id: `L${i + 1}`,
      lat: Math.round(Number(r.lat) * 1e6) / 1e6,
      lng: Math.round(Number(r.lng) * 1e6) / 1e6,
      kelas_risiko: r.kelas,
      luas_zona_sekitar_ha: Math.round(Number(r.m2 || 0) / 100) / 100,
    }));
}

/** Titik dalam SRID tabel (mengikuti areaInTableSrid). */
function pointInSrid(srid) {
  if (srid === 4326) return "p.pt";
  if (!srid) return "ST_SetSRID(p.pt, 0)";
  return `ST_Transform(p.pt, ${Number(srid)})`;
}

const SITES_CTE = `
  WITH p AS (
    SELECT s.id, ST_SetSRID(ST_MakePoint(s.lng, s.lat), 4326) AS pt
    FROM unnest($1::text[], $2::float8[], $3::float8[]) AS s(id, lng, lat)
  )
`;

/** Nilai kolom kelas layer poligon di setiap titik. */
async function valueAtSites(deps, entry, column, sites) {
  const { pool, queryWithTimeout, quoteIdent } = deps;
  const qGeom = quoteIdent(entry.geomColumn);
  const rawGeom = entry.srid === 4326 ? `ST_SetSRID(t.${qGeom}, 4326)` : `t.${qGeom}`;
  const pt = pointInSrid(entry.srid);
  // Prefilter && pada kolom asli agar indeks GiST terpakai.
  const sql = `${SITES_CTE}
    SELECT p.id, (
      SELECT NULLIF(BTRIM(t.${quoteIdent(column)}::text), '')
      FROM ${quoteIdent(entry.table)} t
      WHERE t.${qGeom} IS NOT NULL AND t.${qGeom} && ${pt} AND ST_Intersects(${rawGeom}, ${pt})
      LIMIT 1
    ) AS v
    FROM p`;
  const result = await queryWithTimeout(pool, sql, siteParams(sites));
  return new Map((result.rows || []).map((r) => [r.id, r.v]));
}

/** Jarak (m) ke fitur terdekat sebuah tabel sarana, dibatasi radius. */
async function nearestAtSites(deps, entry, sites, maxM) {
  const { pool, queryWithTimeout, quoteIdent } = deps;
  const qGeom = quoteIdent(entry.geomColumn);
  const geom4326 = entry.srid === 4326 || !entry.srid
    ? `ST_SetSRID(t.${qGeom}, 4326)`
    : `ST_Transform(t.${qGeom}, 4326)`;
  // Prefilter kotak (derajat, longgar) pada kolom asli agar indeks GiST terpakai.
  const boxDeg = (Number(maxM) / 111320) * 1.5;
  const box = `ST_Expand(${pointInSrid(entry.srid)}, ${entry.srid === 4326 || !entry.srid ? "$5" : "$4"})`;
  const sql = `${SITES_CTE}
    SELECT p.id, (
      SELECT ST_Distance(${geom4326}::geography, p.pt::geography)
      FROM ${quoteIdent(entry.table)} t
      WHERE t.${qGeom} IS NOT NULL
        AND t.${qGeom} && ${box}
        AND ST_DWithin(${geom4326}::geography, p.pt::geography, $4)
      ORDER BY ST_Distance(${geom4326}::geography, p.pt::geography)
      LIMIT 1
    ) AS d
    FROM p`;
  const params = [...siteParams(sites), maxM];
  if (entry.srid === 4326 || !entry.srid) params.push(boxDeg);
  const result = await queryWithTimeout(pool, sql, params);
  return new Map((result.rows || []).map((r) => [r.id, r.d == null ? null : Math.round(Number(r.d))]));
}

function siteParams(sites) {
  return [sites.map((s) => s.site_id), sites.map((s) => s.lng), sites.map((s) => s.lat)];
}

const SITE_LAYERS = [
  ["land_cover", "tutupan_lahan"],
  ["critical_land", "lahan_kritis"],
  ["soil", "jenis_tanah"],
  ["forest_area", "kawasan_hutan"],
  ["peat", "ekosistem_gambut"],
  ["rainfall", "curah_hujan"],
];

/**
 * Perkaya titik dengan kondisi setempat. Setiap atribut gagal = dilewati,
 * tidak menggagalkan analisis.
 */
async function enrichSites(deps, hazard, sites, evidence) {
  if (!sites.length) return sites;
  const { loadSpatialCatalog, pool, RELEVANT_MITIGATION } = deps;
  const catalog = await loadSpatialCatalog(pool);
  const attrs = new Map(sites.map((s) => [s.site_id, {}]));
  const jobs = [];
  const safe = (name, fn) => jobs.push(fn().catch((error) => {
    console.warn("[AI MITIGATION] site attribute failed:", name, error?.code || String(error?.message || "").slice(0, 120));
  }));

  // Kelurahan/desa, kecamatan, kab/kota.
  const admin = catalog.get("kel_desa");
  if (admin) {
    const cols = new Set(admin.columns.map((c) => c.name));
    const pick = (...names) => names.find((n) => cols.has(n));
    const desaCol = pick("kel_desa", "name", "nama");
    const kecCol = pick("kecamatan");
    const kabCol = pick("kab_kota");
    for (const [col, key] of [[desaCol, "kel_desa"], [kecCol, "kecamatan"], [kabCol, "kab_kota"]]) {
      if (!col) continue;
      safe(`kel_desa.${col}`, async () => {
        const values = await valueAtSites(deps, admin, col, sites);
        for (const [id, v] of values) if (v) attrs.get(id)[key] = v;
      });
    }
  }

  // Layer pendukung yang kolom kelasnya sudah terdeteksi di evidence.
  for (const [key, label] of SITE_LAYERS) {
    const layer = evidence?.supporting_layers?.[key];
    if (!layer?.available || !layer.source_table) continue;
    const entry = catalog.get(layer.source_table);
    if (!entry) continue;
    // Tutupan lahan: kode KLHK lebih andal daripada kolom nama yang sering "-".
    const hasPlCode = key === "land_cover" && entry.columns.some((c) => c.name === "pl2024_id");
    const column = hasPlCode ? "pl2024_id" : layer.class_column;
    if (!column) continue;
    safe(`${key}.${column}`, async () => {
      const values = await valueAtSites(deps, entry, column, sites);
      for (const [id, v] of values) {
        if (!v) continue;
        if (hasPlCode) attrs.get(id)[label] = LAND_COVER_CODES[Number(v)] || `Kode ${v}`;
        // Kode angka murni (mis. fungsi kawasan "100700") tidak bermakna bagi AI.
        else if (!/^[\d.\-\s]+$/.test(v)) attrs.get(id)[label] = v;
      }
    });
  }

  // Proxy hidrologi (rawan limpasan/erosi, dsb.).
  for (const layer of evidence?.supporting_layers?.hydro_proxy?.layers || []) {
    if (!layer?.available || !layer.class_column) continue;
    const entry = catalog.get(layer.source_table);
    if (!entry) continue;
    safe(`${layer.source_table}`, async () => {
      const values = await valueAtSites(deps, entry, layer.class_column, sites);
      for (const [id, v] of values) if (v) attrs.get(id)[layer.source_table] = v;
    });
  }

  // Sarana mitigasi relevan terdekat (≤3 km).
  const relevant = (RELEVANT_MITIGATION[hazard] || []).filter((t) => catalog.has(t));
  for (const table of relevant) {
    safe(`nearest.${table}`, async () => {
      const values = await nearestAtSites(deps, catalog.get(table), sites, 3000);
      for (const [id, d] of values) {
        if (d == null) continue;
        const a = attrs.get(id);
        (a.sarana_terdekat ||= []).push({ jenis: table, jarak_m: d });
      }
    });
  }

  await Promise.all(jobs);
  return sites.map((s) => {
    const a = attrs.get(s.site_id) || {};
    if (a.sarana_terdekat) a.sarana_terdekat.sort((x, y) => x.jarak_m - y.jarak_m);
    return { ...s, kondisi: a };
  });
}

/**
 * Titik kandidat lengkap. Cadangan bila zona risiko tidak tersedia:
 * priority_locations (satu titik per poligon risiko terbesar).
 */
async function loadRecommendationSites(deps, hazard, evidence, mapLayers) {
  let sites = [];
  try {
    sites = await generateCandidateSites(deps, mapLayers?.risk_zones, evidence?.area_m2);
  } catch (error) {
    console.warn("[AI MITIGATION] candidate sites failed:", error?.code || String(error?.message || "").slice(0, 140));
  }
  if (!sites.length) {
    sites = (evidence?.priority_locations || []).map((loc, i) => ({
      site_id: `L${i + 1}`,
      lat: loc.lat,
      lng: loc.lng,
      kelas_risiko: loc.kelas,
      luas_zona_sekitar_ha: loc.luas_ha,
    }));
  }
  if (!sites.length) return [];
  try {
    return await enrichSites(deps, hazard, sites, evidence);
  } catch (error) {
    console.warn("[AI MITIGATION] site enrichment failed:", error?.code || String(error?.message || "").slice(0, 140));
    return sites.map((s) => ({ ...s, kondisi: {} }));
  }
}

/** Ringkasan titik untuk prompt (tanpa koordinat). */
function compactSitesForPrompt(sites) {
  return (sites || []).map((s) => ({
    site_id: s.site_id,
    kelas_risiko: s.kelas_risiko,
    luas_zona_sekitar_ha: s.luas_zona_sekitar_ha,
    ...Object.fromEntries(
      Object.entries(s.kondisi || {}).map(([k, v]) => [k, k === "sarana_terdekat" ? v.slice(0, 3) : v]),
    ),
  }));
}

/** Katalog metode untuk intervensi-intervensi yang boleh dipilih. */
function methodCatalogForPrompt(hazard, catalogIds) {
  const out = {};
  for (const id of catalogIds) {
    const methods = methodsFor(hazard, id);
    if (methods.length) {
      out[id] = methods.map((x) => ({ method_id: x.id, method: x.name, spesifikasi_indikatif: x.spec, cocok_untuk: x.fit }));
    }
  }
  return out;
}

/**
 * Validasi specific_methods dari model: method_id harus ada di katalog
 * intervensi tersebut, site_ids harus titik yang dikirim. Nama metode diambil
 * dari katalog (bukan teks model).
 */
function normalizeSpecificMethods(hazard, recommendation, siteIds) {
  const allowed = methodsFor(hazard, recommendation.intervention_id);
  const validSites = new Set(siteIds);
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(recommendation.specific_methods) ? recommendation.specific_methods : []) {
    const id = String(item?.method_id || "").trim().toLowerCase();
    const name = String(item?.method || "").trim().toLowerCase();
    const match = allowed.find((x) => x.id === id) || allowed.find((x) => x.name.toLowerCase() === name);
    if (!match || seen.has(match.id)) continue;
    seen.add(match.id);
    const sites = [...new Set((Array.isArray(item.site_ids) ? item.site_ids : [])
      .map((x) => String(x).trim().toUpperCase())
      .filter((x) => validSites.has(x)))];
    out.push({
      method_id: match.id,
      method: match.name,
      technical_spec: String(item.technical_spec || "").trim() || match.spec,
      site_ids: sites,
      site_reason: String(item.site_reason || "").trim(),
    });
  }
  return out.slice(0, 3);
}

/** Gabungkan penugasan metode ke titik: titik mana mendapat metode apa. */
function buildRecommendationSites(sites, recommendations) {
  return (sites || []).map((s) => {
    const assigned = [];
    for (const r of recommendations || []) {
      for (const mth of r.specific_methods || []) {
        if (mth.site_ids.includes(s.site_id)) {
          assigned.push({
            rank: r.rank,
            intervention_id: r.intervention_id,
            intervention: r.intervention,
            method_id: mth.method_id,
            method: mth.method,
            technical_spec: mth.technical_spec,
            reason: mth.site_reason,
          });
        }
      }
    }
    return { ...s, assigned };
  });
}

module.exports = {
  METHOD_CATALOG,
  LAND_COVER_CODES,
  methodsFor,
  loadRecommendationSites,
  compactSitesForPrompt,
  methodCatalogForPrompt,
  normalizeSpecificMethods,
  buildRecommendationSites,
  _internal: { generateCandidateSites, enrichSites, pointInSrid },
};
