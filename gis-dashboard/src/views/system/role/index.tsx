import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, AlertCircle, Bell, Building2, CalendarDays, Check, CheckCircle2,
  ChevronDown, ChevronLeft, ChevronRight, Clock3, Download, Eye, Filter,
  KeyRound, LayoutDashboard, LockKeyhole, MoreHorizontal, Plus, RefreshCw,
  Search, Shield, ShieldCheck, SlidersHorizontal, UserCheck, UserCog, Users,
  X, XCircle, CircleHelp, Mail, Phone, Pencil, Trash2, UserRound,
} from "lucide-react";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3001";
const PAGE_SIZE = 10;

type UserStatus = "active" | "inactive" | string;
interface UserRecord {
  id: number;
  username: string;
  email: string;
  full_name: string;
  phone?: string | null;
  role_id?: number | null;
  organization_id?: number | null;
  unit_id?: number | null;
  status: UserStatus;
  avatar?: string | null;
  last_login?: string | null;
  created_at?: string;
  updated_at?: string;
}
interface RoleRecord {
  id: number;
  name: string;
  description?: string | null;
  status?: string;
}
interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
interface ApiResponse<T> {
  success?: boolean;
  message?: string;
  data?: T;
  pagination?: Pagination;
}
interface UserForm {
  username: string;
  email: string;
  password: string;
  full_name: string;
  phone: string;
  role_id: string;
  organization_id: string;
  unit_id: string;
  status: "active" | "inactive";
}
type TabKey = "all" | "public" | "data" | "institution" | "internal" | "admin";

const EMPTY_FORM: UserForm = {
  username: "", email: "", password: "", full_name: "", phone: "",
  role_id: "", organization_id: "", unit_id: "", status: "active",
};

const ROLE_GROUPS: { key: TabKey; label: string; match: string[] }[] = [
  { key: "public", label: "Publik Terdaftar", match: ["publik", "public", "downloader", "download"] },
  { key: "data", label: "Admin Data", match: ["admin data", "data administrator"] },
  { key: "institution", label: "User Instansi", match: ["instansi", "institution", "mitra"] },
  { key: "internal", label: "User Internal", match: ["internal"] },
  { key: "admin", label: "Administrator", match: ["administrator", "admin", "super admin"] },
];

const initials = (name = "") =>
  name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase() || "U";

const formatDate = (value?: string | null, withTime = true) => {
  if (!value) return "Belum pernah";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit", month: "2-digit", year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(date) + (withTime ? " WIB" : "");
};

const roleName = (user: UserRecord, roles: RoleRecord[]) =>
  roles.find((role) => role.id === Number(user.role_id))?.name || (user.role_id ? `Role #${user.role_id}` : "Belum ditetapkan");

const roleGroup = (name: string): TabKey => {
  const normalized = name.toLowerCase();
  const group = ROLE_GROUPS.find((item) => item.match.some((match) => normalized.includes(match)));
  return group?.key || "all";
};

export default function ManajemenPengguna() {
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1,
  });
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [tab, setTab] = useState<TabKey>("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [modal, setModal] = useState<"create" | "edit" | "view" | "delete" | null>(null);
  const [selected, setSelected] = useState<UserRecord | null>(null);
  const [form, setForm] = useState<UserForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [menuUserId, setMenuUserId] = useState<number | null>(null);

  const authHeaders = (): HeadersInit => {
    const token = localStorage.getItem("smiti_token") || sessionStorage.getItem("smiti_token");
    return { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  };

  const notify = (type: "success" | "error", message: string) => {
    setToast({ type, message });
    window.setTimeout(() => setToast(null), 3500);
  };

  const loadRoles = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/api/roles?page=1&limit=100`, { headers: authHeaders() });
      const result: ApiResponse<RoleRecord[]> = await response.json();
      if (!response.ok || result.success === false) throw new Error(result.message || "Gagal mengambil role.");
      setRoles(result.data || []);
    } catch (err) {
      console.warn("Daftar role tidak dapat dimuat:", err);
    }
  }, []);

  const loadUsers = useCallback(async (
    page = 1, refresh = false, query = search, status = statusFilter,
  ) => {
    try {
      refresh ? setRefreshing(true) : setLoading(true);
      setError("");
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (query.trim()) params.set("search", query.trim());
      if (status !== "all") params.set("status", status);
      const response = await fetch(`${API_URL}/api/users?${params.toString()}`, {
        method: "GET", headers: authHeaders(),
      });
      const result: ApiResponse<UserRecord[]> = await response.json();
      if (!response.ok || result.success === false) throw new Error(result.message || "Gagal mengambil data pengguna.");
      setUsers(result.data || []);
      setPagination(result.pagination || {
        page, limit: PAGE_SIZE, total: result.data?.length || 0, totalPages: 1,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal mengambil data pengguna.";
      setError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search, statusFilter]);

  useEffect(() => { loadRoles(); }, [loadRoles]);
  useEffect(() => { loadUsers(1, false, search, statusFilter); }, [loadUsers, search, statusFilter]);

  const filteredUsers = useMemo(() => {
    return users.filter((user) => {
      const currentRoleName = roleName(user, roles).toLowerCase();
      const matchesRole = roleFilter === "all" || String(user.role_id ?? "") === roleFilter;
      const matchesTab = tab === "all" || roleGroup(currentRoleName) === tab;
      return matchesRole && matchesTab;
    });
  }, [users, roles, roleFilter, tab]);

  const metrics = useMemo(() => {
    const active = users.filter((user) => user.status === "active").length;
    const inactive = users.filter((user) => user.status !== "active").length;
    const loggedIn = users.filter((user) => Boolean(user.last_login)).length;
    const assignedRole = users.filter((user) => Boolean(user.role_id)).length;
    return { total: pagination.total, active, inactive, loggedIn, assignedRole };
  }, [users, pagination.total]);

  const distribution = useMemo(() => {
    const counts = ROLE_GROUPS.map((group) => ({
      ...group,
      count: users.filter((user) => roleGroup(roleName(user, roles)) === group.key).length,
    }));
    const denominator = counts.reduce((sum, item) => sum + item.count, 0) || 1;
    return counts.map((item) => ({ ...item, percent: (item.count / denominator) * 100 }));
  }, [users, roles]);

  const recentUsers = useMemo(() => [...users]
    .filter((user) => user.last_login || user.created_at)
    .sort((a, b) => new Date(b.last_login || b.created_at || 0).getTime() - new Date(a.last_login || a.created_at || 0).getTime())
    .slice(0, 4), [users]);

  const closeModal = () => {
    setModal(null); setSelected(null); setForm(EMPTY_FORM);
  };

  const openCreate = () => {
    setSelected(null); setForm(EMPTY_FORM); setModal("create");
  };

  const openEdit = (user: UserRecord) => {
    setSelected(user);
    setForm({
      username: user.username || "", email: user.email || "", password: "",
      full_name: user.full_name || "", phone: user.phone || "",
      role_id: user.role_id ? String(user.role_id) : "",
      organization_id: user.organization_id ? String(user.organization_id) : "",
      unit_id: user.unit_id ? String(user.unit_id) : "",
      status: user.status === "active" ? "active" : "inactive",
    });
    setModal("edit");
    setMenuUserId(null);
  };

  const openView = (user: UserRecord) => {
    setSelected(user); setModal("view"); setMenuUserId(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.full_name.trim() || !form.username.trim() || !form.email.trim()) {
      notify("error", "Nama lengkap, username, dan email wajib diisi."); return;
    }
    if (modal === "create" && form.password.length < 8) {
      notify("error", "Password minimal 8 karakter."); return;
    }
    try {
      setSaving(true);
      const isEdit = modal === "edit";
      const payload = {
        username: form.username.trim(),
        email: form.email.trim().toLowerCase(),
        full_name: form.full_name.trim(),
        phone: form.phone.trim() || null,
        role_id: form.role_id ? Number(form.role_id) : null,
        organization_id: form.organization_id ? Number(form.organization_id) : null,
        unit_id: form.unit_id ? Number(form.unit_id) : null,
        status: form.status,
        ...(form.password ? { password: form.password } : {}),
      };
      const response = await fetch(isEdit ? `${API_URL}/api/users/${selected?.id}` : `${API_URL}/api/users`, {
        method: isEdit ? "PUT" : "POST",
        headers: authHeaders(),
        body: JSON.stringify(isEdit ? payload : { ...payload, password: form.password }),
      });
      const result: ApiResponse<UserRecord> = await response.json();
      if (!response.ok || result.success === false) throw new Error(result.message || "Gagal menyimpan pengguna.");
      notify("success", isEdit ? "Data pengguna berhasil diperbarui." : "Pengguna berhasil ditambahkan.");
      closeModal();
      await loadUsers(isEdit ? pagination.page : 1, true);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Gagal menyimpan pengguna.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selected) return;
    try {
      setSaving(true);
      const response = await fetch(`${API_URL}/api/users/${selected.id}`, {
        method: "DELETE", headers: authHeaders(),
      });
      const result: ApiResponse<UserRecord> = await response.json();
      if (!response.ok || result.success === false) throw new Error(result.message || "Gagal menghapus pengguna.");
      notify("success", "Pengguna berhasil dihapus.");
      const nextPage = users.length === 1 && pagination.page > 1 ? pagination.page - 1 : pagination.page;
      closeModal();
      await loadUsers(nextPage, true);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Gagal menghapus pengguna.");
    } finally {
      setSaving(false);
    }
  };

  const exportVisible = () => {
    const headers = ["ID", "Nama", "Username", "Email", "Role", "ID Instansi", "ID Unit", "Status", "Login Terakhir"];
    const rows = filteredUsers.map((user) => [
      user.id, user.full_name, user.username, user.email, roleName(user, roles),
      user.organization_id ?? "", user.unit_id ?? "", user.status, user.last_login ?? "",
    ]);
    const csv = [headers, ...rows].map((row) => row.map((value) =>
      `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "daftar-pengguna-simiti.csv"; anchor.click();
    URL.revokeObjectURL(url);
  };

  const statusBadge = (status: string) => status === "active"
    ? <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700"><span className="h-2 w-2 rounded-full bg-emerald-500" />Aktif</span>
    : <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600"><span className="h-2 w-2 rounded-full bg-slate-400" />Nonaktif</span>;

  const tabCount = (key: TabKey) => key === "all"
    ? pagination.total
    : users.filter((user) => roleGroup(roleName(user, roles)) === key).length;

  const tabItems: { key: TabKey; label: string }[] = [
    { key: "all", label: "Semua Pengguna" },
    { key: "public", label: "Publik Terdaftar" },
    { key: "data", label: "Admin Data" },
    { key: "institution", label: "User Instansi" },
    { key: "internal", label: "User Internal" },
    { key: "admin", label: "Administrator" },
  ];

  const inputClass = "mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-3 focus:ring-blue-100";
  const fieldLabel = "text-xs font-semibold text-slate-600";

  return (
    <div className="min-h-screen bg-[#eef3fb] text-slate-800">
      {toast && (
        <div className={`fixed right-5 top-5 z-[150] flex max-w-md items-center gap-3 rounded-xl border bg-white px-4 py-3 shadow-xl ${toast.type === "success" ? "border-emerald-200" : "border-rose-200"}`}>
          {toast.type === "success" ? <CheckCircle2 className="text-emerald-600" size={19} /> : <XCircle className="text-rose-600" size={19} />}
          <span className="text-sm font-semibold">{toast.message}</span>
          <button onClick={() => setToast(null)} className="ml-2 text-slate-400 hover:text-slate-700"><X size={16} /></button>
        </div>
      )}

      <div className="mx-auto max-w-[1800px] space-y-3.5 px-4 py-5 sm:px-6 xl:px-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>Manajemen Sistem</span><ChevronRight size={14} />
            <span className="font-semibold text-slate-800">Manajemen Pengguna</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm sm:flex">
              <CalendarDays size={16} className="text-slate-500" />
              <div><p className="text-[10px] text-slate-500">Data pengguna</p><p className="text-[11px] font-semibold text-slate-700">Sinkron dari server</p></div>
            </div>
            <button onClick={() => loadUsers(pagination.page, true)} disabled={refreshing} className="flex h-10 w-10 items-center justify-center rounded-xl border border-blue-100 bg-blue-50 text-blue-700 transition hover:bg-blue-100 disabled:opacity-60" title="Muat ulang">
              <RefreshCw size={17} className={refreshing ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        <header className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-blue-100 text-blue-600 shadow-sm"><Users size={29} /></div>
          <div className="min-w-0">
            <h1 className="text-2xl font-extrabold tracking-tight text-[#10234b] sm:text-[28px]">Manajemen Pengguna</h1>
            <p className="mt-1 text-sm text-slate-600">Kelola akun, peran, hak akses, dan status pengguna SIMITI secara terpusat.</p>
          </div>
        </header>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <AlertCircle size={17} className="mt-0.5 shrink-0" />
            <div className="flex-1">{error}<p className="mt-1 text-xs text-rose-600">Pastikan backend aktif dan endpoint /api/users dapat diakses.</p></div>
            <button onClick={() => loadUsers(1)} className="text-xs font-bold underline">Coba lagi</button>
          </div>
        )}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {[
            { label: "Total Pengguna", value: metrics.total, icon: Users, color: "blue", note: "Total akun pada server" },
            { label: "Aktif", value: metrics.active, icon: Check, color: "emerald", note: "Pada halaman data ini" },
            { label: "Nonaktif", value: metrics.inactive, icon: LockKeyhole, color: "slate", note: "Pada halaman data ini" },
            { label: "Login Tercatat", value: metrics.loggedIn, icon: Clock3, color: "amber", note: "Memiliki riwayat login" },
            { label: "Role Terpasang", value: metrics.assignedRole, icon: ShieldCheck, color: "violet", note: "Pada halaman data ini" },
          ].map((item) => {
            const Icon = item.icon;
            const palette: Record<string, string> = {
              blue: "bg-blue-600 text-white", emerald: "bg-emerald-500 text-white",
              slate: "bg-slate-500 text-white", amber: "bg-amber-500 text-white",
              violet: "bg-violet-500 text-white",
            };
            return (
              <article key={item.label} className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white px-4 py-4 shadow-[0_3px_12px_rgba(15,35,75,.05)]">
                <div className="flex items-center gap-3">
                  <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full shadow-sm ${palette[item.color]}`}><Icon size={20} /></div>
                  <div className="min-w-0"><p className="text-xs font-medium text-slate-500">{item.label}</p><p className="mt-0.5 text-[25px] font-extrabold leading-7 tracking-tight text-[#14264d] tabular-nums">{loading ? "—" : item.value.toLocaleString("id-ID")}</p><p className="mt-1 text-[10px] text-slate-400">{item.note}</p></div>
                </div>
                <div className={`pointer-events-none absolute -bottom-7 -right-3 h-16 w-28 rounded-[50%] opacity-[.08] ${palette[item.color].split(" ")[0]}`} />
              </article>
            );
          })}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white px-4 py-4 shadow-[0_3px_12px_rgba(15,35,75,.05)] sm:px-5">
          <div className="mb-3 flex items-center gap-2"><div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><LayoutDashboard size={18} /></div><div><h2 className="text-sm font-bold text-[#14264d]">Distribusi Pengguna</h2><p className="text-[10px] text-slate-400">Komposisi berdasarkan role pada data yang sedang dimuat</p></div></div>
          <div className="flex h-8 w-full overflow-hidden rounded-lg bg-slate-100">
            {distribution.map((item, index) => (
              <div key={item.key} title={`${item.label}: ${item.count}`} style={{ width: `${item.percent}%` }} className={`${["bg-blue-600", "bg-emerald-500", "bg-amber-500", "bg-violet-500", "bg-[#1e2d65]"][index]} flex min-w-0 items-center justify-center text-[10px] font-bold text-white transition-all`}>
                {item.percent >= 9 ? `${item.percent.toFixed(1).replace(".", ",")}%` : ""}
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-2">
            {distribution.map((item, index) => <div key={item.key} className="flex items-center gap-2 text-[11px] text-slate-600"><span className={`h-2.5 w-2.5 rounded-full ${["bg-blue-600", "bg-emerald-500", "bg-amber-500", "bg-violet-500", "bg-[#1e2d65]"][index]}`} />{item.label}<span className="font-bold text-slate-800">{item.count}</span></div>)}
          </div>
        </section>

        <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_270px]">
          <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_3px_12px_rgba(15,35,75,.05)]">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-5">
              <div className="flex items-center gap-2"><Users size={20} className="text-blue-600" /><h2 className="text-base font-extrabold text-[#14264d]">Daftar Pengguna</h2></div>
              <button onClick={openCreate} className="inline-flex h-9 items-center gap-2 rounded-lg bg-blue-600 px-3.5 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700"><Plus size={15} /> Tambah Pengguna</button>
            </div>

            <div className="mt-3 flex gap-1 overflow-x-auto border-b border-slate-200 px-3 sm:px-4">
              {tabItems.map((item) => (
                <button key={item.key} onClick={() => setTab(item.key)} className={`shrink-0 border-b-2 px-3 py-3 text-[11px] font-semibold transition ${tab === item.key ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
                  {item.label} <span className={tab === item.key ? "text-blue-500" : "text-slate-400"}>({tabCount(item.key).toLocaleString("id-ID")})</span>
                </button>
              ))}
            </div>

            <div className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(180px,1fr)_145px_130px_auto] sm:px-5">
              <div className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari nama, email, username..." className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs outline-none transition focus:border-blue-400 focus:ring-3 focus:ring-blue-100" /></div>
              <select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)} className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-blue-400"><option value="all">Role: Semua</option>{roles.map((role) => <option key={role.id} value={String(role.id)}>{role.name}</option>)}</select>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-blue-400"><option value="all">Status: Semua</option><option value="active">Aktif</option><option value="inactive">Nonaktif</option></select>
              <button onClick={exportVisible} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"><Download size={14} /> Ekspor</button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-left">
                <thead><tr className="border-y border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  <th className="w-10 px-4 py-3"><input type="checkbox" aria-label="Pilih semua" className="rounded border-slate-300" /></th>
                  <th className="px-3 py-3">Pengguna</th><th className="px-3 py-3">Role</th><th className="px-3 py-3">Instansi / Unit</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Login Terakhir</th><th className="px-3 py-3">Masa Akun</th><th className="px-3 py-3 text-right">Aksi</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? <tr><td colSpan={8} className="px-4 py-16 text-center"><RefreshCw className="mx-auto animate-spin text-blue-600" size={22} /><p className="mt-2 text-xs text-slate-500">Memuat data pengguna...</p></td></tr>
                  : filteredUsers.length === 0 ? <tr><td colSpan={8} className="px-4 py-16 text-center"><Users className="mx-auto text-slate-300" size={28} /><p className="mt-2 text-sm font-semibold text-slate-600">Belum ada pengguna yang cocok</p><p className="mt-1 text-xs text-slate-400">Ubah kata kunci atau filter yang digunakan.</p></td></tr>
                  : filteredUsers.map((user) => (
                    <tr key={user.id} className="transition hover:bg-blue-50/40">
                      <td className="px-4 py-3.5"><input type="checkbox" aria-label={`Pilih ${user.full_name}`} className="rounded border-slate-300" /></td>
                      <td className="px-3 py-3.5"><div className="flex min-w-[190px] items-center gap-2.5"><div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold text-white ${["bg-blue-500", "bg-emerald-500", "bg-violet-500", "bg-cyan-600", "bg-orange-500"][user.id % 5]}`}>{initials(user.full_name)}</div><div className="min-w-0"><p className="truncate text-xs font-bold text-slate-800">{user.full_name}</p><p className="truncate text-[10px] text-slate-400">{user.email}</p></div></div></td>
                      <td className="px-3 py-3.5"><span className="inline-flex max-w-[160px] rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-bold text-blue-700">{roleName(user, roles)}</span></td>
                      <td className="px-3 py-3.5"><p className="text-[11px] font-medium text-slate-700">{user.organization_id ? `Instansi #${user.organization_id}` : "—"}</p><p className="text-[10px] text-slate-400">{user.unit_id ? `Unit #${user.unit_id}` : "—"}</p></td>
                      <td className="px-3 py-3.5">{statusBadge(user.status)}</td>
                      <td className="px-3 py-3.5 text-[10px] leading-4 text-slate-600">{user.last_login ? <>{formatDate(user.last_login, false)}<br /><span className="text-slate-400">{new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(new Date(user.last_login))} WIB</span></> : <span className="text-slate-400">Belum login</span>}</td>
                      <td className="px-3 py-3.5 text-[10px] text-slate-500">{user.created_at ? formatDate(user.created_at, false) : "—"}</td>
                      <td className="relative px-3 py-3.5 text-right"><button onClick={() => setMenuUserId(menuUserId === user.id ? null : user.id)} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"><MoreHorizontal size={17} /></button>
                        {menuUserId === user.id && <div className="absolute right-8 top-12 z-30 w-40 rounded-xl border border-slate-200 bg-white p-1.5 text-left shadow-xl"><button onClick={() => openView(user)} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-50"><Eye size={14} /> Detail pengguna</button><button onClick={() => openEdit(user)} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-50"><Pencil size={14} /> Edit pengguna</button><button onClick={() => { setSelected(user); setModal("delete"); setMenuUserId(null); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-rose-600 hover:bg-rose-50"><Trash2 size={14} /> Hapus pengguna</button></div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3.5 sm:px-5">
              <p className="text-[11px] text-slate-500">Menampilkan <span className="font-bold text-slate-700">{filteredUsers.length}</span> data pada halaman ini dari <span className="font-bold text-slate-700">{pagination.total.toLocaleString("id-ID")}</span> pengguna.</p>
              <div className="flex items-center gap-1">
                <button disabled={pagination.page <= 1 || loading} onClick={() => loadUsers(pagination.page - 1)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 disabled:opacity-40"><ChevronLeft size={15} /></button>
                <span className="px-2 text-xs font-bold text-blue-700">{pagination.page} / {Math.max(pagination.totalPages, 1)}</span>
                <button disabled={pagination.page >= pagination.totalPages || loading} onClick={() => loadUsers(pagination.page + 1)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 disabled:opacity-40"><ChevronRight size={15} /></button>
              </div>
            </div>
          </section>

          <aside className="space-y-3">
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_3px_12px_rgba(15,35,75,.05)]">
              <div className="flex items-center gap-2"><div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600"><ShieldCheck size={18} /></div><h2 className="text-sm font-extrabold text-[#14264d]">Kontrol Akses</h2></div>
              <div className="mt-5 space-y-4">
                <div><div className="mb-1.5 flex items-center justify-between text-[11px]"><span className="font-medium text-slate-600">Akun aktif pada halaman</span><b className="text-slate-800">{users.length ? Math.round((metrics.active / users.length) * 100) : 0}%</b></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${users.length ? (metrics.active / users.length) * 100 : 0}%` }} /></div></div>
                <div className="flex items-start gap-3 rounded-xl bg-amber-50 p-3"><Clock3 size={20} className="mt-0.5 shrink-0 text-amber-500" /><div><p className="text-[11px] font-bold text-slate-800">Review permission</p><p className="mt-0.5 text-[10px] leading-4 text-slate-500">Pastikan role dan ruang lingkup akses sesuai tugas pengguna.</p><p className="mt-1 text-[10px] font-bold text-amber-700">{users.filter((user) => !user.role_id).length} akun belum memiliki role</p></div></div>
                <div><div className="mb-1.5 flex items-center justify-between text-[11px]"><span className="font-medium text-slate-600">Kelengkapan role</span><b className="text-slate-800">{users.length ? Math.round((metrics.assignedRole / users.length) * 100) : 0}%</b></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600" style={{ width: `${users.length ? (metrics.assignedRole / users.length) * 100 : 0}%` }} /></div></div>
              </div>
              <p className="mt-4 border-t border-slate-100 pt-3 text-[10px] leading-4 text-slate-400">Indikator dihitung dari data pengguna yang sedang dimuat. MFA dan masa berlaku akses belum tersedia pada respons API pengguna saat ini.</p>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_3px_12px_rgba(15,35,75,.05)]">
              <div className="flex items-center justify-between"><div className="flex items-center gap-2"><Activity size={18} className="text-blue-600" /><h2 className="text-sm font-extrabold text-[#14264d]">Aktivitas Terbaru</h2></div><span className="text-[9px] font-semibold text-slate-400">Data akun</span></div>
              <div className="relative mt-4 space-y-4 before:absolute before:bottom-2 before:left-[6px] before:top-2 before:w-px before:bg-slate-200">
                {recentUsers.length ? recentUsers.map((user, index) => (
                  <div key={user.id} className="relative flex gap-3 pl-0.5"><span className={`relative z-10 mt-1 h-3 w-3 shrink-0 rounded-full border-2 border-white ${["bg-emerald-500", "bg-blue-600", "bg-violet-500", "bg-amber-500"][index]}`} /><div className="min-w-0 flex-1"><p className="text-[11px] font-semibold leading-4 text-slate-700">{user.last_login ? "Login terakhir" : "Akun dibuat"}</p><p className="mt-0.5 truncate text-[10px] text-slate-500">{user.full_name}</p><p className="mt-1 text-[9px] text-slate-400">{formatDate(user.last_login || user.created_at)}</p></div></div>
                )) : <p className="py-5 text-center text-xs text-slate-400">Belum ada aktivitas akun.</p>}
              </div>
            </section>
          </aside>
        </div>

        {modal && (
          <div className="fixed inset-0 z-[140] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal(); }}>
            <div className="my-auto w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <div><h2 className="text-base font-extrabold text-slate-900">{modal === "create" ? "Tambah Pengguna" : modal === "edit" ? "Edit Pengguna" : modal === "view" ? "Detail Pengguna" : "Hapus Pengguna"}</h2><p className="mt-0.5 text-[11px] text-slate-500">{modal === "delete" ? "Tindakan ini akan menghapus akun dari sistem." : "Informasi akun dan pengaturan akses SIMITI."}</p></div>
                <button onClick={closeModal} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
              </div>

              {modal === "delete" ? (
                <div className="p-5"><div className="rounded-xl border border-rose-200 bg-rose-50 p-4"><p className="text-sm font-bold text-rose-800">Yakin ingin menghapus akun ini?</p><p className="mt-1 text-xs text-rose-700">{selected?.full_name} ({selected?.email})</p><p className="mt-2 text-[11px] leading-5 text-rose-700">Penghapusan mengikuti validasi relasi di server. Akun yang sedang digunakan tidak dapat dihapus.</p></div><div className="mt-5 flex justify-end gap-2"><button onClick={closeModal} className="h-9 rounded-lg border border-slate-200 px-4 text-xs font-semibold text-slate-600">Batal</button><button onClick={handleDelete} disabled={saving} className="h-9 rounded-lg bg-rose-600 px-4 text-xs font-bold text-white disabled:opacity-50">{saving ? "Menghapus..." : "Ya, Hapus Pengguna"}</button></div></div>
              ) : modal === "view" && selected ? (
                <div className="p-5"><div className="flex items-center gap-3 rounded-xl bg-slate-50 p-4"><div className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-600 text-sm font-extrabold text-white">{initials(selected.full_name)}</div><div><p className="text-sm font-bold text-slate-900">{selected.full_name}</p><p className="text-xs text-slate-500">{selected.email}</p><div className="mt-1">{statusBadge(selected.status)}</div></div></div><div className="mt-4 grid gap-3 sm:grid-cols-2">{[["Username", selected.username], ["Telepon", selected.phone || "—"], ["Role", roleName(selected, roles)], ["ID Instansi", selected.organization_id ?? "—"], ["ID Unit", selected.unit_id ?? "—"], ["Login terakhir", formatDate(selected.last_login)], ["Dibuat", formatDate(selected.created_at)], ["Diperbarui", formatDate(selected.updated_at)]].map(([label, value]) => <div key={String(label)} className="rounded-lg border border-slate-200 p-3"><p className="text-[10px] font-semibold uppercase text-slate-400">{label}</p><p className="mt-1 break-words text-xs font-semibold text-slate-700">{value}</p></div>)}</div><div className="mt-5 flex justify-end"><button onClick={() => openEdit(selected)} className="inline-flex h-9 items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-bold text-white"><Pencil size={14} /> Edit Pengguna</button></div></div>
              ) : (
                <form onSubmit={handleSubmit} className="p-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className={fieldLabel}>Nama lengkap<input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className={inputClass} placeholder="Nama lengkap pengguna" /></label>
                    <label className={fieldLabel}>Username<input required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className={inputClass} placeholder="username" /></label>
                    <label className={fieldLabel}>Email<input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} placeholder="nama@email.go.id" /></label>
                    <label className={fieldLabel}>Nomor telepon<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputClass} placeholder="08xxxxxxxxxx" /></label>
                    <label className={fieldLabel}>Role<select value={form.role_id} onChange={(e) => setForm({ ...form, role_id: e.target.value })} className={inputClass}><option value="">Pilih role</option>{roles.filter((role) => role.status !== "inactive").map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
                    <label className={fieldLabel}>Status akun<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as "active" | "inactive" })} className={inputClass}><option value="active">Aktif</option><option value="inactive">Nonaktif</option></select></label>
                    <label className={fieldLabel}>ID Instansi (opsional)<input type="number" min="1" value={form.organization_id} onChange={(e) => setForm({ ...form, organization_id: e.target.value })} className={inputClass} placeholder="ID organisasi" /></label>
                    <label className={fieldLabel}>ID Unit (opsional)<input type="number" min="1" value={form.unit_id} onChange={(e) => setForm({ ...form, unit_id: e.target.value })} className={inputClass} placeholder="ID unit kerja" /></label>
                    <label className="sm:col-span-2 text-xs font-semibold text-slate-600">{modal === "create" ? "Password (minimal 8 karakter)" : "Password baru (kosongkan jika tidak diubah)"}<input type="password" required={modal === "create"} minLength={modal === "create" ? 8 : undefined} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputClass} placeholder={modal === "create" ? "Masukkan password awal" : "Opsional"} /></label>
                  </div>
                  <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-[10px] leading-4 text-blue-800">Form mengikuti field yang diterima endpoint pengguna saat ini. ID instansi dan unit ditampilkan karena endpoint belum mengembalikan nama relasi.</div>
                  <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={closeModal} className="h-9 rounded-lg border border-slate-200 px-4 text-xs font-semibold text-slate-600">Batal</button><button type="submit" disabled={saving} className="inline-flex h-9 items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-bold text-white disabled:opacity-50">{saving ? "Menyimpan..." : <><Check size={14} /> Simpan Pengguna</>}</button></div>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
