// src/detailKejadian.tsx - ENHANCED VERSION WITH NAVIGATION AND CHARTTABS COMPONENT
import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import './detailKejadian.css';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import StatisticList from './components/detailedstatistic/statisticlist/StatisticList';
import { API_URL } from './api';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from 'recharts';

// Interface untuk data kejadian
interface KejadianData {
  id: number;
  title: string;
  provinsi: string;
  das: string;
  disaster_type: string;
  report_type: string;
  incident_date: string;
  description: string;
  longitude: number;
  latitude: number;
  thumbnail_url: string | null;
  images_urls: string[];
  created_at: string;

  korban_meninggal: number;
  korban_luka_luka: number;
  korban_mengungsi: number;
  rumah_rusak_berat: number;
  rumah_rusak_sedang: number;
  rumah_rusak_ringan: number;
  rumah_rusak_terendam: number;
  infrastruktur_rusak_berat: number;
  infrastruktur_rusak_sedang: number;
  infrastruktur_rusak_ringan: number;
  dampak_kebakaran: string;
  luas_lokasi_kejadian: number;
}

// Interface untuk kejadian map data (sesuai dengan yang digunakan di map)
interface KejadianMapData {
  id: number;
  title: string;
  provinsi: string;
  disaster_type: string;
  report_type: string;
  incident_date: string;
  latitude: number;
  longitude: number;
  thumbnail_url: string | null;
}

// Function to find kejadian closest to today's date - MOVED HERE for reuse
const findClosestToToday = (kejadianList: KejadianMapData[], currentKejadianId: number): number | null => {
  const today = new Date();
  const currentMonth = today.getMonth(); // 0-11
  const currentDay = today.getDate(); // 1-31
  
  let closestKejadian = null;
  let minDaysDifference = Infinity;

  console.log('Finding closest kejadian to today:', { 
    currentMonth: currentMonth + 1, 
    currentDay,
    totalKejadian: kejadianList.length 
  });

  for (const kejadian of kejadianList) {
    // Skip the current kejadian that's being viewed
    if (kejadian.id === currentKejadianId) continue;

    const kejadianDate = new Date(kejadian.incident_date);
    const kejadianMonth = kejadianDate.getMonth();
    const kejadianDay = kejadianDate.getDate();
    
    // Calculate difference in days within the year
    // Convert both dates to day of year for comparison
    const todayDayOfYear = getDayOfYear(currentMonth, currentDay);
    const kejadianDayOfYear = getDayOfYear(kejadianMonth, kejadianDay);
    
    // Calculate minimum distance considering year wrap-around
    let daysDifference = Math.abs(todayDayOfYear - kejadianDayOfYear);
    const yearWrapDifference = 365 - daysDifference;
    daysDifference = Math.min(daysDifference, yearWrapDifference);

    console.log(`Kejadian ${kejadian.id}: ${kejadian.incident_date}, dayOfYear: ${kejadianDayOfYear}, difference: ${daysDifference} days`);

    if (daysDifference < minDaysDifference) {
      minDaysDifference = daysDifference;
      closestKejadian = kejadian.id;
    }
  }

  console.log('Closest kejadian found:', { closestId: closestKejadian, minDays: minDaysDifference });
  return closestKejadian;
};

// Helper function to get day of year from month and day
const getDayOfYear = (month: number, day: number): number => {
  const daysInMonth = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let dayOfYear = day;
  
  for (let i = 0; i < month; i++) {
    dayOfYear += daysInMonth[i];
  }
  
  return dayOfYear;
};

delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

type YearlyStatItem = { year: number; count: number };

function YearlyIncidentCharts({ stats }: { stats: YearlyStatItem[] }) {
  const [chartMode, setChartMode] = useState<'bar' | 'line'>('bar');

  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 md:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-800">Analisis Kejadian</h2>
          <p className="text-sm text-slate-500">Tren jumlah kejadian berdasarkan tahun</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setChartMode('bar')}
            className={`rounded-lg px-3 py-2 text-sm ${chartMode === 'bar' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'}`}
          >
            Batang
          </button>
          <button
            type="button"
            onClick={() => setChartMode('line')}
            className={`rounded-lg px-3 py-2 text-sm ${chartMode === 'line' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'}`}
          >
            Tren
          </button>
        </div>
      </div>
      {stats.length > 0 ? (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {chartMode === 'bar' ? (
              <BarChart data={stats} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="year" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" name="Jumlah kejadian" fill="#2563eb" radius={[5, 5, 0, 0]} />
              </BarChart>
            ) : (
              <LineChart data={stats} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="year" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Line type="monotone" dataKey="count" name="Jumlah kejadian" stroke="#2563eb" strokeWidth={3} dot={{ r: 4 }} />
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="flex h-48 items-center justify-center rounded-lg bg-slate-50 text-sm text-slate-500">
          Data statistik tahunan belum tersedia.
        </div>
      )}
    </section>
  );
}

export function DetailKejadian() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<KejadianData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedPhotoIndex, setSelectedPhotoIndex] = useState<number | null>(null);
  const [yearlyStats, setYearlyStats] = useState<Array<{year: number, count: number}>>([]);
  
  // States for year selection
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [isYearLoading, setIsYearLoading] = useState(false);

  // Load data kejadian from API
  useEffect(() => {
    const fetchKejadianData = async () => {
      try {
        setLoading(true);
        const response = await fetch(`${API_URL}/api/kejadian?id=${id}`);
        
        if (!response.ok) {
          throw new Error('Failed to fetch kejadian data');
        }
        
        const kejadianList = await response.json();
        
        // Find the specific kejadian by ID
        const kejadianData = kejadianList.find((item: any) => item.id === parseInt(id || '0'));
        
        if (!kejadianData) {
          throw new Error('Kejadian not found');
        }
        
        setData(kejadianData);
        
        // Set default selected year to the year of current kejadian
        const currentYear = new Date(kejadianData.incident_date).getFullYear();
        setSelectedYear(currentYear);
        
        // Fetch yearly statistics based on kejadian data
        await fetchYearlyStats(kejadianData);
        
      } catch (err) {
        console.error('Error fetching kejadian:', err);
        setError(err instanceof Error ? err.message : 'An error occurred');
      } finally {
        setLoading(false);
      }
    };

    if (id) {
      fetchKejadianData();
    }
  }, [id]);

  const fetchYearlyStats = async (kejadianData: KejadianData) => {
    try {
      const params = new URLSearchParams();
      
      // Selalu filter berdasarkan report_type dan disaster_type
      if (kejadianData.report_type) {
        params.append('report_type', kejadianData.report_type);
      }
      if (kejadianData.disaster_type) {
        params.append('disaster_type', kejadianData.disaster_type);
      }
      
      // Cek filter context dari sessionStorage untuk menentukan level filtering
      const storedFilterData = getStoredFilterData();
      
      if (storedFilterData) {
        // Jika filter berdasarkan DAS, gunakan DAS
        if (storedFilterData.locationType === 'DAS') {
          if (kejadianData.das && kejadianData.das.trim() !== '') {
            params.append('das', kejadianData.das);
          }
        } 
        // Jika filter berdasarkan Provinsi, gunakan Provinsi (dan abaikan DAS)
        else if (storedFilterData.locationType === 'Daerah Administratif') {
          if (kejadianData.provinsi) {
            params.append('provinsi', kejadianData.provinsi);
          }
        }
      } else {
        // Fallback: prioritas DAS, jika tidak ada gunakan provinsi
        if (kejadianData.das && kejadianData.das.trim() !== '') {
          params.append('das', kejadianData.das);
        } else if (kejadianData.provinsi) {
          params.append('provinsi', kejadianData.provinsi);
        }
      }
      
      console.log('Fetching yearly stats with context-aware filters:', {
        report_type: kejadianData.report_type,
        disaster_type: kejadianData.disaster_type,
        filterContext: storedFilterData?.locationType,
        usingLocation: storedFilterData?.locationType === 'DAS' ? kejadianData.das : kejadianData.provinsi
      });

      const response = await fetch(`${API_URL}/api/kejadian/yearly-stats?${params.toString()}`);
      if (response.ok) {
        const stats = await response.json();
        setYearlyStats(stats);
        console.log('Yearly stats loaded:', stats);
      } else {
        console.error('Failed to fetch yearly statistics');
        setYearlyStats([]);
      }
    } catch (error) {
      console.error('Error fetching yearly statistics:', error);
      setYearlyStats([]);
    }
  };

  // ENHANCED: Handle year selection with navigation to closest incident
  const handleYearClick = async (year: number) => {
    if (!data) return;
    
    const currentKejadianYear = new Date(data.incident_date).getFullYear();
    
    // If same year as current kejadian, no need to navigate
    if (year === currentKejadianYear) {
      setSelectedYear(year);
      return;
    }
    
    console.log(`Year ${year} clicked, finding closest kejadian and navigating...`);
    setIsYearLoading(true);
    
    try {
      // Fetch kejadian data for the selected year
      const params = new URLSearchParams();
      
      const startDate = `${year}-01-01`;
      const endDate = `${year}-12-31`;
      
      params.append('start_date', startDate);
      params.append('end_date', endDate);
      
      // Apply same filters as current kejadian
      if (data.report_type) {
        params.append('report_type', data.report_type);
      }
      if (data.disaster_type) {
        params.append('disaster_type', data.disaster_type);
      }
      
      // Apply location filter based on stored filter context
      const storedFilterData = getStoredFilterData();
      if (storedFilterData) {
        if (storedFilterData.locationType === 'DAS' && data.das?.trim()) {
          params.append('das', data.das);
        } else if (storedFilterData.locationType === 'Daerah Administratif') {
          params.append('provinsi', data.provinsi);
        }
      } else {
        // Fallback
        if (data.das?.trim()) {
          params.append('das', data.das);
        } else {
          params.append('provinsi', data.provinsi);
        }
      }

      console.log('Fetching kejadian for year with params:', params.toString());

      const response = await fetch(`${API_URL}/api/kejadian?${params.toString()}`);
      
      if (response.ok) {
        const yearKejadianData: KejadianMapData[] = await response.json();
        console.log(`Found ${yearKejadianData.length} kejadian for year ${year}`);
        
        if (yearKejadianData.length > 0) {
          // Find closest kejadian to today's date
          const closestKejadianId = findClosestToToday(yearKejadianData, data.id);
          const targetKejadianId = closestKejadianId || yearKejadianData[0].id;
          
          console.log(`Navigating to kejadian ID: ${targetKejadianId} (closest to today)`);
          
          // Store filter data for the new page
          if (storedFilterData) {
            sessionStorage.setItem('lastFilterData', JSON.stringify(storedFilterData));
          }
          
          // Navigate to the closest kejadian's detail page
          navigate(`/detail-kejadian/${targetKejadianId}`);
        } else {
          console.log(`No kejadian found for year ${year}`);
          // Just update the selected year without navigation
          setSelectedYear(year);
        }
      } else {
        console.error('Failed to fetch kejadian for selected year');
        setSelectedYear(year);
      }
    } catch (error) {
      console.error('Error in handleYearClick:', error);
      setSelectedYear(year);
    } finally {
      setIsYearLoading(false);
    }
  };

  // Get filter data from sessionStorage (from previous filter selection)
  const getStoredFilterData = () => {
    try {
      const stored = sessionStorage.getItem('lastFilterData');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  };

  const storedFilterData = getStoredFilterData();

  const handlePhotoClick = (index: number) => {
    setSelectedPhotoIndex(index);
  };

  const handleCloseModal = () => {
    setSelectedPhotoIndex(null);
  };

  const goToPrevPhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (selectedPhotoIndex !== null && selectedPhotoIndex > 0 && data) {
      setSelectedPhotoIndex(selectedPhotoIndex - 1);
    }
  };

  const goToNextPhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (selectedPhotoIndex !== null && data && selectedPhotoIndex < data.images_urls.length - 1) {
      setSelectedPhotoIndex(selectedPhotoIndex + 1);
    }
  };

  // Loading state
  if (loading) {
    return (
      <div className="detail-bencana">
        <div className="loading-state" style={{ textAlign: 'center', padding: '2rem' }}>
          <p>Memuat data kejadian...</p>
        </div>
      </div>
    );
  }

  // Error state
  if (error || !data) {
    return (
      <div className="detail-bencana">
        <div className="error-state" style={{ textAlign: 'center', padding: '2rem' }}>
          <p>Error: {error || 'Data tidak ditemukan'}</p>
          <button onClick={() => window.history.back()}>Kembali</button>
        </div>
      </div>
    );
  }

  // Default image for missing photos
  const defaultImage = 'https://via.placeholder.com/300x200?text=No+Image';
  
  // Prepare photos array with actual data
  const photos = data.images_urls.length > 0 ? data.images_urls.map(url => `${API_URL}${url}`) : [defaultImage];
  
  // Add thumbnail as first image if it exists and is different from images
  if (data.thumbnail_url && !data.images_urls.includes(data.thumbnail_url)) {
    photos.unshift(`${API_URL}${data.thumbnail_url}`);
  }

  const visiblePhotos = photos.slice(0, 4);
  const extraPhotosCount = photos.length - 4;

  // Map position from data coordinates
  const mapPosition: [number, number] = [data.latitude, data.longitude];

  const incidentDate = new Date(data.incident_date);
  const formattedDate = Number.isNaN(incidentDate.getTime())
    ? '-'
    : incidentDate.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' });
  const heroPhoto = photos[0] || defaultImage;
  const totalInfrastructure =
    (data.infrastruktur_rusak_ringan || 0) +
    (data.infrastruktur_rusak_sedang || 0) +
    (data.infrastruktur_rusak_berat || 0);
  const totalHouseDamage =
    (data.rumah_rusak_ringan || 0) +
    (data.rumah_rusak_sedang || 0) +
    (data.rumah_rusak_berat || 0) +
    (data.rumah_rusak_terendam || 0);
  const isKerawanan = data.report_type === 'Kerawanan';
  const panelStyle: React.CSSProperties = {
    background: '#fff', border: '1px solid #e2e8f0', borderRadius: 13,
    boxShadow: '0 2px 8px rgba(15,23,42,.04)', minWidth: 0
  };
  const sectionTitleStyle: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 9, margin: 0,
    color: '#10265a', fontSize: 16, fontWeight: 750
  };
  const metaStyle: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 7, color: '#334155',
    fontSize: 13, fontWeight: 550
  };

  return (
    <div className="detail-bencana" style={{
      width: '100%', boxSizing: 'border-box', padding: '20px clamp(14px, 2vw, 28px) 30px',
      background: '#f7f9fe', color: '#0f1f46', minHeight: '100%'
    }}>
      <style>{`
        .dk-grid { display:grid; gap:14px; }
        .dk-hero-grid { grid-template-columns:minmax(0, 2fr) minmax(220px, 1fr) minmax(220px, 1.08fr); }
        .dk-summary-grid { grid-template-columns:minmax(0, 1fr) minmax(0, .95fr); }
        .dk-lower-grid { grid-template-columns:minmax(0, 2.1fr) minmax(270px, .9fr); }
        .dk-photo-tile { position:relative; overflow:hidden; border-radius:9px; background:#e2e8f0; cursor:pointer; min-height:0; }
        .dk-photo-tile img { width:100%; height:100%; object-fit:cover; display:block; transition:transform .2s ease; }
        .dk-photo-tile:hover img { transform:scale(1.025); }
        .dk-tab { border:0; background:transparent; padding:13px 15px; color:#475569; font-weight:650; cursor:pointer; border-bottom:2px solid transparent; }
        .dk-tab:focus-visible { outline:2px solid #2563eb; outline-offset:2px; }
        .dk-stat-card { border-radius:10px; padding:14px 10px; text-align:center; min-width:0; }
        @media(max-width:1050px) { .dk-hero-grid { grid-template-columns:minmax(0,1.5fr) minmax(200px,1fr); } .dk-gallery { grid-column:1/-1; grid-template-columns:repeat(4,minmax(0,1fr)) !important; height:130px !important; } }
        @media(max-width:760px) { .dk-hero-grid,.dk-summary-grid,.dk-lower-grid { grid-template-columns:1fr; } .dk-hero { height:230px !important; } .dk-map-top { height:230px !important; } .dk-gallery { height:110px !important; } .dk-impact { grid-template-columns:repeat(2,minmax(0,1fr)) !important; } }
      `}</style>

      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:12, flexWrap:'wrap', marginBottom:12 }}>
        <button type="button" onClick={() => navigate(-1)} style={{
          display:'inline-flex', alignItems:'center', gap:8, border:'1px solid #cbd5e1',
          background:'#fff', borderRadius:9, padding:'8px 13px', color:'#1e3a6d',
          fontWeight:650, cursor:'pointer'
        }}>← Kembali ke Daftar</button>
        <span style={{ color:'#64748b', fontSize:12 }}>Detail Kejadian</span>
      </div>

      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:18, flexWrap:'wrap', marginBottom:16 }}>
        <div style={{ minWidth:0, flex:1 }}>
          <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap', marginBottom:8 }}>
            <span style={{ background:'#fee2e2', color:'#b91c1c', borderRadius:20, padding:'5px 11px', fontSize:12, fontWeight:750 }}>
              ● {data.disaster_type || data.report_type || 'Kejadian'}
            </span>
            <span style={metaStyle}>▦ {formattedDate}</span>
            <span style={metaStyle}>📍 {data.provinsi || '-'}</span>
            {data.das && <span style={metaStyle}>⌖ DAS {data.das}</span>}
          </div>
          <h1 className="title" style={{ margin:'0 0 6px', color:'#10265a', fontSize:'clamp(22px,2.1vw,30px)', lineHeight:1.2, fontWeight:800 }}>
            {data.title}
          </h1>
          <p style={{ margin:0, color:'#64748b', fontSize:13 }}>
            {data.description && data.description !== '1' ? data.description.slice(0,190) : `${data.disaster_type || 'Kejadian'} di ${data.provinsi || 'wilayah tercatat'}`}
            {data.description && data.description.length > 190 ? '…' : ''}
          </p>
        </div>
      </div>

      <div className="dk-grid dk-hero-grid" style={{ marginBottom:14 }}>
        <div className="dk-photo-tile dk-hero" style={{ height:226, cursor:'pointer' }} onClick={() => handlePhotoClick(0)}>
          <img src={heroPhoto} alt={data.title} onError={(e) => { (e.target as HTMLImageElement).src = defaultImage; }} />
          <div style={{ position:'absolute', inset:'auto 0 0', padding:'30px 13px 11px', color:'#fff', fontSize:12, fontWeight:700, background:'linear-gradient(transparent,rgba(2,6,23,.72))' }}>
            ▦ {formattedDate}
          </div>
        </div>

        <div className="dk-map-top" style={{ ...panelStyle, height:226, overflow:'hidden', position:'relative' }}>
          <MapContainer center={mapPosition} zoom={11} style={{ height:'100%', width:'100%' }}>
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
            <Marker position={mapPosition}>
              <Popup><strong>{data.title}</strong><br />{data.provinsi}<br />{formattedDate}</Popup>
            </Marker>
          </MapContainer>
          <div style={{ position:'absolute', zIndex:500, left:10, bottom:10, background:'rgba(255,255,255,.94)', padding:'5px 8px', borderRadius:6, fontSize:11, fontWeight:700 }}>
            📍 Lokasi Kejadian
          </div>
        </div>

        <div className="dk-gallery" style={{ display:'grid', gridTemplateColumns:'repeat(2,minmax(0,1fr))', gridTemplateRows:'repeat(2,minmax(0,1fr))', gap:7, height:226 }}>
          {visiblePhotos.map((photo, index) => (
            <div key={`${photo}-${index}`} className="dk-photo-tile" onClick={() => handlePhotoClick(index)}>
              <img src={photo} alt={`Foto kejadian ${index + 1}`} onError={(e) => { (e.target as HTMLImageElement).src = defaultImage; }} />
              {index === 3 && extraPhotosCount > 0 && (
                <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center', color:'#fff', fontWeight:800, background:'rgba(15,23,42,.58)' }}>
                  Lihat Semua ({photos.length})
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {!isKerawanan && (
        <div className="dk-grid dk-summary-grid" style={{ marginBottom:14 }}>
          <section style={{ ...panelStyle, padding:16 }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:10, flexWrap:'wrap', marginBottom:12 }}>
              <h2 style={sectionTitleStyle}><span style={{ color:'#1677ed', fontSize:20 }}>▥</span> Intensitas Kejadian per Tahun</h2>
              <span style={{ fontSize:11, color:'#64748b' }}>Pilih tahun untuk melihat kejadian</span>
            </div>
            <div style={{ display:'flex', flexWrap:'wrap', gap:7, marginBottom:12 }}>
              {yearlyStats.map((stat, index) => (
                <button key={stat.year} type="button" disabled={isYearLoading} onClick={() => handleYearClick(stat.year)} style={{
                  border:`1px solid ${selectedYear === stat.year ? '#1677ed' : '#cbd5e1'}`,
                  background:selectedYear === stat.year ? '#1677ed' : '#fff',
                  color:selectedYear === stat.year ? '#fff' : '#1e293b',
                  borderRadius:20, padding:'5px 12px', fontSize:12, fontWeight:700, cursor:'pointer'
                }}>{stat.year}</button>
              ))}
            </div>
            <YearlyIncidentCharts stats={yearlyStats} />
            {isYearLoading && <p style={{ color:'#64748b', fontSize:12, marginBottom:0 }}>Mencari kejadian pada tahun terpilih…</p>}
            <p style={{ margin:'8px 0 0', color:'#94a3b8', fontSize:11 }}>*Berdasarkan rekap data kejadian yang tersedia.</p>
          </section>

          <section style={{ ...panelStyle, padding:16 }}>
            <h2 style={{ ...sectionTitleStyle, marginBottom:13 }}><span style={{ color:'#f97316', fontSize:19 }}>▣</span> Data Dampak Kejadian</h2>
            <div className="dk-grid dk-impact" style={{ gridTemplateColumns:'repeat(2,minmax(0,1fr))', gap:9 }}>
              <div className="dk-stat-card" style={{ background:'#fff1f2' }}>
                <div style={{ color:'#dc2626', fontSize:23 }}>♟</div>
                <div style={{ fontSize:12, color:'#334155' }}>Korban Meninggal</div>
                <strong style={{ display:'block', color:'#b91c1c', fontSize:23 }}>{data.korban_meninggal || 0} <small style={{ fontSize:12 }}>Jiwa</small></strong>
              </div>
              <div className="dk-stat-card" style={{ background:'#fff7ed' }}>
                <div style={{ color:'#f97316', fontSize:23 }}>⌂</div>
                <div style={{ fontSize:12, color:'#334155' }}>Rumah Terdampak</div>
                <strong style={{ display:'block', color:'#9a3412', fontSize:23 }}>{totalHouseDamage} <small style={{ fontSize:12 }}>Unit</small></strong>
              </div>
              <div className="dk-stat-card" style={{ background:'#eff6ff' }}>
                <div style={{ color:'#2563eb', fontSize:23 }}>▤</div>
                <div style={{ fontSize:12, color:'#334155' }}>Infrastruktur Rusak</div>
                <strong style={{ display:'block', color:'#1d4ed8', fontSize:23 }}>{totalInfrastructure} <small style={{ fontSize:12 }}>Unit</small></strong>
              </div>
              <div className="dk-stat-card" style={{ background:'#f0fdf4' }}>
                <div style={{ color:'#16a34a', fontSize:23 }}>♧</div>
                <div style={{ fontSize:12, color:'#334155' }}>Luas Lokasi Kejadian</div>
                <strong style={{ display:'block', color:'#15803d', fontSize:23 }}>{data.luas_lokasi_kejadian || 0} <small style={{ fontSize:12 }}>km²</small></strong>
              </div>
            </div>
            <div style={{ display:'flex', justifyContent:'space-between', gap:8, marginTop:12, paddingTop:10, borderTop:'1px solid #e2e8f0', fontSize:12 }}>
              <span style={{ color:'#64748b' }}>Korban luka-luka</span><strong>{data.korban_luka_luka || 0} jiwa</strong>
            </div>
            <div style={{ display:'flex', justifyContent:'space-between', gap:8, marginTop:8, fontSize:12 }}>
              <span style={{ color:'#64748b' }}>Korban mengungsi</span><strong>{data.korban_mengungsi || 0} jiwa</strong>
            </div>
          </section>
        </div>
      )}

      <div className="dk-grid dk-lower-grid">
        <section style={{ ...panelStyle, overflow:'hidden' }}>
          <div style={{ display:'flex', alignItems:'center', gap:4, borderBottom:'1px solid #e2e8f0', padding:'0 8px', flexWrap:'wrap' }}>
            <span className="dk-tab" style={{ color:'#1677ed', borderBottom:'2px solid #1677ed' }}>☷ Overview</span>
            <span className="dk-tab">📍 Peta & Lokasi</span>
            <span className="dk-tab">▧ Galeri Foto</span>
            <span className="dk-tab">▤ Laporan</span>
          </div>
          <div style={{ padding:15 }}>
            <h2 style={{ color:'#10265a', fontSize:16, fontWeight:750, margin:'0 0 8px' }}>Deskripsi Kejadian</h2>
            <p style={{ color:'#334155', fontSize:13, lineHeight:1.75, margin:'0 0 18px', whiteSpace:'pre-wrap' }}>
              {data.description && data.description.trim() !== '' && data.description !== '1' ? data.description : 'Deskripsi kejadian belum tersedia.'}
            </p>
            <h3 style={{ color:'#10265a', fontSize:15, fontWeight:750, margin:'0 0 9px' }}>Informasi Lokasi</h3>
            <div style={{ display:'flex', gap:18, flexWrap:'wrap', color:'#475569', fontSize:12 }}>
              <span>📍 {data.provinsi || 'Lokasi tidak tersedia'}</span>
              {data.das && <span>🌊 DAS {data.das}</span>}
              <span>⌖ {Number.isFinite(data.latitude) && Number.isFinite(data.longitude) ? `${data.latitude}, ${data.longitude}` : 'Koordinat tidak tersedia'}</span>
            </div>
            <div style={{ height:250, marginTop:15, borderRadius:9, overflow:'hidden', border:'1px solid #e2e8f0' }}>
              <MapContainer center={mapPosition} zoom={10} style={{ height:'100%', width:'100%' }}>
                <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
                <Marker position={mapPosition}><Popup>{data.title}</Popup></Marker>
              </MapContainer>
            </div>
          </div>
        </section>

        <aside style={{ ...panelStyle, padding:16, alignSelf:'start' }}>
          <h2 style={{ ...sectionTitleStyle, marginBottom:14 }}><span style={{ color:'#1677ed', fontSize:20 }}>▰</span> Informasi Tambahan</h2>
          <div style={{ display:'flex', justifyContent:'space-between', gap:8, padding:'11px 0', borderTop:'1px solid #e2e8f0', fontSize:12 }}>
            <span style={{ color:'#64748b' }}>Jenis Laporan</span><strong style={{ textAlign:'right' }}>{data.report_type || '-'}</strong>
          </div>
          <div style={{ display:'flex', justifyContent:'space-between', gap:8, padding:'11px 0', borderTop:'1px solid #e2e8f0', fontSize:12 }}>
            <span style={{ color:'#64748b' }}>Jenis Bencana</span><strong style={{ textAlign:'right' }}>{data.disaster_type || '-'}</strong>
          </div>
          <div style={{ display:'flex', justifyContent:'space-between', gap:8, padding:'11px 0', borderTop:'1px solid #e2e8f0', fontSize:12 }}>
            <span style={{ color:'#64748b' }}>Provinsi</span><strong style={{ textAlign:'right' }}>{data.provinsi || '-'}</strong>
          </div>
          <div style={{ display:'flex', justifyContent:'space-between', gap:8, padding:'11px 0', borderTop:'1px solid #e2e8f0', fontSize:12 }}>
            <span style={{ color:'#64748b' }}>Tanggal Kejadian</span><strong style={{ textAlign:'right' }}>{formattedDate}</strong>
          </div>
          {data.dampak_kebakaran && (
            <div style={{ padding:'11px 0', borderTop:'1px solid #e2e8f0', fontSize:12 }}>
              <div style={{ color:'#64748b', marginBottom:5 }}>Dampak Kebakaran</div>
              <strong style={{ whiteSpace:'pre-wrap' }}>{data.dampak_kebakaran}</strong>
            </div>
          )}
        </aside>
      </div>

      {/* Rincian dampak lengkap tetap menggunakan komponen dan data asli */}
      {!isKerawanan && (
        <section style={{ ...panelStyle, padding:16, marginTop:14 }}>
          <h2 style={{ ...sectionTitleStyle, marginBottom:14 }}>Rincian Data Dampak Lengkap</h2>
          <div className="row3">
            <div className="col">
              <StatisticList image="/images/death.png" imageSize={50} number={data.korban_meninggal || 0} metric="Jiwa" description="Hilang / Meninggal Dunia" />
              <StatisticList image="/images/person.png" imageSize={50} number={data.korban_luka_luka || 0} metric="Jiwa" description="Luka-luka" />
              <StatisticList image="/images/family.png" imageSize={50} number={data.korban_mengungsi || 0} metric="Jiwa" description="Menderita dan Terdampak bencana" />
            </div>
            <div className="col">
              <StatisticList image="/images/house-lighter-pink.png" imageSize={50} number={data.rumah_rusak_ringan || 0} metric="Unit" description="Rumah Rusak Ringan" />
              <StatisticList image="/images/house-pink.png" imageSize={50} number={data.rumah_rusak_sedang || 0} metric="Unit" description="Rumah Rusak Sedang" />
              <StatisticList image="/images/house-red.png" imageSize={50} number={data.rumah_rusak_berat || 0} metric="Unit" description="Rumah Rusak Berat" />
              <StatisticList image="/images/house-drowned.png" imageSize={50} number={data.rumah_rusak_terendam || 0} metric="Unit" description="Rumah Tergenang" />
            </div>
            <div className="col">
              <StatisticList image="/images/bridge.png" imageSize={90} number={totalInfrastructure} metric="Unit" description={`Infrastruktur Rusak: ${data.infrastruktur_rusak_ringan || 0} ringan, ${data.infrastruktur_rusak_sedang || 0} sedang, ${data.infrastruktur_rusak_berat || 0} berat.`} />
            </div>
            <div className="col">
              <StatisticList image="/images/trees.png" imageSize={70} number={data.luas_lokasi_kejadian || 0} metric="km²" description="Luas Lokasi Kejadian" />
            </div>
          </div>
        </section>
      )}

      {/* Modal for Photo Gallery */}
      {selectedPhotoIndex !== null && (
        <div className="photo-modal-overlay" onClick={handleCloseModal}>
          <button
            className="modal-prev-button"
            onClick={goToPrevPhoto}
            disabled={selectedPhotoIndex === 0}
            aria-label="Foto Sebelumnya"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"/>
              <path d="m14 16-4-4 4-4"/>
            </svg>
          </button>

          <div className="photo-modal-content" onClick={(e) => e.stopPropagation()}>
            <button
              className="modal-close-button"
              onClick={handleCloseModal}
              aria-label="Tutup Galeri"
            >
              ×
            </button>
            <img
              src={photos[selectedPhotoIndex]}
              alt={`Foto Besar ${selectedPhotoIndex + 1}`}
              className="photo-modal-image"
              onError={(e) => {
                (e.target as HTMLImageElement).src = defaultImage;
              }}
            />
            <div className="photo-modal-thumbnails">
              {photos.map((photo, index) => (
                <img
                  key={index}
                  src={photo}
                  alt={`Thumbnail Foto ${index + 1}`}
                  className={`photo-thumbnail ${index === selectedPhotoIndex ? 'active' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedPhotoIndex(index);
                  }}
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = defaultImage;
                  }}
                />
              ))}
            </div>
          </div>

          <button
            className="modal-next-button"
            onClick={goToNextPhoto}
            disabled={selectedPhotoIndex === photos.length - 1}
            aria-label="Foto Berikutnya"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"/>
              <path d="m10 8 4 4-4 4"/>
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}

export default DetailKejadian;