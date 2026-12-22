import { useEffect, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  UserPlus,
  Search,
  Upload,
  Download,
  Pencil,
  Eye,
  Power,
  PowerOff,
  Users,
  EyeOff,
} from 'lucide-react';
import type { AttendanceRecord, BadalRequest, Schedule, UserPublic } from '../types';
import { apiRequest } from '../lib/api';
import { attendanceStatusColor, formatTanggalPendek } from '../lib/format';
import {
  AlertBanner,
  EmptyState,
  FieldLabel,
  Modal,
  PageHeader,
  PrimaryButton,
  SecondaryButton,
  SelectInput,
  TextInput,
} from './ui';

interface TeacherDetail {
  guru: UserPublic;
  schedules: Schedule[];
  attendances: AttendanceRecord[];
  badals: BadalRequest[];
}

interface ImportRow {
  namaLengkap: string;
  username: string;
  password: string;
  nomorHp: string;
  catatan: string;
}

export function TeachersView({ onChanged }: { onChanged?: () => void }) {
  const [teachers, setTeachers] = useState<UserPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'semua' | 'aktif' | 'nonaktif'>('semua');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Form Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<UserPublic | null>(null);
  const [namaLengkap, setNamaLengkap] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [nomorHp, setNomorHp] = useState('');
  const [catatan, setCatatan] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Detail Modal
  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState<TeacherDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Import Modal
  const [importOpen, setImportOpen] = useState(false);
  const [importRows, setImportRows] = useState<ImportRow[]>([]);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  async function loadTeachers() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'semua') qs.set('status', statusFilter);
      const data = await apiRequest<UserPublic[]>(`/api/teachers?${qs.toString()}`);
      setTeachers(data);
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal memuat data guru.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTeachers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const filtered = teachers.filter((t) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      t.namaLengkap.toLowerCase().includes(q) ||
      t.username.toLowerCase().includes(q) ||
      t.guruCode.toLowerCase().includes(q)
    );
  });

  function openAdd() {
    setEditing(null);
    setNamaLengkap('');
    setUsername('');
    setPassword('');
    setNomorHp('');
    setCatatan('');
    setFormError('');
    setShowPw(false);
    setFormOpen(true);
  }

  function openEdit(t: UserPublic) {
    setEditing(t);
    setNamaLengkap(t.namaLengkap);
    setUsername(t.username);
    setPassword('');
    setNomorHp(t.nomorHp);
    setCatatan(t.catatan);
    setFormError('');
    setShowPw(false);
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!namaLengkap.trim() || !username.trim()) {
      setFormError('Nama lengkap dan username wajib diisi.');
      return;
    }
    if (!editing && password.length < 6) {
      setFormError('Password wajib diisi minimal 6 karakter.');
      return;
    }
    if (editing && password && password.length < 6) {
      setFormError('Password baru minimal 6 karakter.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await apiRequest(`/api/teachers/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            namaLengkap: namaLengkap.trim(),
            username: username.trim(),
            password,
            nomorHp: nomorHp.trim(),
            catatan: catatan.trim(),
          }),
        });
        setFeedback({ type: 'success', message: `Data guru "${namaLengkap.trim()}" berhasil diperbarui.` });
      } else {
        await apiRequest('/api/teachers', {
          method: 'POST',
          body: JSON.stringify({
            namaLengkap: namaLengkap.trim(),
            username: username.trim(),
            password,
            nomorHp: nomorHp.trim(),
            catatan: catatan.trim(),
          }),
        });
        setFeedback({ type: 'success', message: `Guru "${namaLengkap.trim()}" berhasil ditambahkan.` });
      }
      setFormOpen(false);
      await loadTeachers();
      onChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan data guru.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStatus(t: UserPublic) {
    const nextStatus = t.status === 'aktif' ? 'nonaktif' : 'aktif';
    try {
      await apiRequest(`/api/teachers/${t.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setFeedback({
        type: 'success',
        message: `Akun "${t.namaLengkap}" berhasil ${nextStatus === 'aktif' ? 'diaktifkan kembali' : 'dinonaktifkan'}.`,
      });
      await loadTeachers();
      onChanged?.();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal mengubah status guru.' });
    }
  }

  async function openDetail(t: UserPublic) {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetail(null);
    try {
      const d = await apiRequest<TeacherDetail>(`/api/teachers/${t.id}`);
      setDetail(d);
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal memuat profil guru.' });
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }

  function downloadTemplate() {
    const ws = XLSX.utils.json_to_sheet([
      {
        nama_lengkap: 'Nama Guru Contoh 1',
        username: 'username_guru1',
        password: 'password123',
        nomor_hp: '081234567890',
        catatan: 'Hapus baris contoh sebelum impor',
      },
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template Guru');
    XLSX.writeFile(wb, 'template-impor-guru-hadir-tpq.xlsx');
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = new Uint8Array(reader.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
        const mapped: ImportRow[] = json
          .map((row) => {
            const get = (...keys: string[]) => {
              for (const k of keys) {
                const match = Object.keys(row).find(
                  (rk) => rk.toLowerCase().replace(/[\s_-]/g, '') === k.toLowerCase().replace(/[\s_-]/g, '')
                );
                if (match && row[match] !== undefined) return String(row[match]).trim();
              }
              return '';
            };
            return {
              namaLengkap: get('nama_lengkap', 'namalengkap', 'nama'),
              username: get('username', 'user'),
              password: get('password', 'kata_sandi', 'sandi'),
              nomorHp: get('nomor_hp', 'no_hp', 'hp', 'telepon'),
              catatan: get('catatan', 'keterangan', 'jabatan'),
            };
          })
          .filter((r) => r.namaLengkap || r.username);
        setImportRows(mapped);
      } catch {
        setFeedback({ type: 'error', message: 'File tidak dapat dibaca. Gunakan format .xlsx, .xls, atau .csv.' });
      }
    };
    reader.readAsArrayBuffer(file);
  }

  async function submitImport() {
    if (importRows.length === 0) return;
    setImporting(true);
    try {
      const res = await apiRequest<{
        importedCount: number;
        skippedCount: number;
        skipped: { row: number; reason: string; nama?: string }[];
      }>('/api/teachers/import', {
        method: 'POST',
        body: JSON.stringify({ rows: importRows }),
      });
      const detailSkip =
        res.skippedCount > 0
          ? ` (${res.skippedCount} dilewati: ${res.skipped.slice(0, 3).map((s) => `baris ${s.row} ${s.reason}`).join('; ')})`
          : '';
      setFeedback({
        type: 'success',
        message: `Berhasil mengimpor ${res.importedCount} guru${detailSkip}.`,
      });
      setImportOpen(false);
      setImportRows([]);
      if (fileRef.current) fileRef.current.value = '';
      await loadTeachers();
      onChanged?.();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal mengimpor data guru.' });
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Data Guru"
        subtitle="Kelola akun guru TPQ Al-Hijrah secara manual atau impor dari file Excel/CSV."
        actions={
          <>
            <SecondaryButton onClick={() => { setImportRows([]); setImportOpen(true); }}>
              <Upload className="w-4 h-4" />
              Impor Excel/CSV
            </SecondaryButton>
            <PrimaryButton onClick={openAdd}>
              <UserPlus className="w-4 h-4" />
              Tambah Guru
            </PrimaryButton>
          </>
        }
      />

      {feedback && (
        <div className="mb-5">
          <AlertBanner
            type={feedback.type}
            message={feedback.message}
            onDismiss={() => setFeedback(null)}
          />
        </div>
      )}

      {/* Search & Status Filter */}
      <div className="flex flex-col sm:flex-row gap-3 mb-5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <TextInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama guru, username, atau ID guru..."
            className="pl-10"
          />
        </div>
        <div className="w-full sm:w-44">
          <SelectInput
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'semua' | 'aktif' | 'nonaktif')}
          >
            <option value="semua">Semua Status</option>
            <option value="aktif">Akun Aktif</option>
            <option value="nonaktif">Akun Nonaktif</option>
          </SelectInput>
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-zinc-200/80 rounded-2xl p-6 space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 bg-zinc-100 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title={teachers.length === 0 ? 'Belum ada data guru' : 'Tidak ada guru yang cocok'}
          description={
            teachers.length === 0
              ? 'Tambahkan guru TPQ Al-Hijrah secara manual menggunakan tombol Tambah Guru atau impor dari file Excel/CSV.'
              : 'Ubah kata kunci pencarian atau filter status.'
          }
          action={
            teachers.length === 0 ? (
              <PrimaryButton onClick={openAdd}>
                <UserPlus className="w-4 h-4" />
                Tambah Guru Pertama
              </PrimaryButton>
            ) : undefined
          }
        />
      ) : (
        <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-zinc-200/80 bg-zinc-50/70 text-xs font-medium text-zinc-500">
                  <th className="py-3 px-4 whitespace-nowrap">ID Guru</th>
                  <th className="py-3 px-4 whitespace-nowrap">Nama Lengkap</th>
                  <th className="py-3 px-4 whitespace-nowrap">Username</th>
                  <th className="py-3 px-4 whitespace-nowrap">Password Terenkripsi</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status Akun</th>
                  <th className="py-3 px-4 whitespace-nowrap">Terdaftar</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filtered.map((t) => (
                  <tr key={t.id} className="hover:bg-lavender-50/40 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-zinc-600 whitespace-nowrap">
                      {t.guruCode}
                    </td>
                    <td className="py-3 px-4 font-medium text-zinc-900 whitespace-nowrap">
                      {t.namaLengkap}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-zinc-600 whitespace-nowrap">
                      {t.username}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-zinc-400 whitespace-nowrap">
                      {t.encryptedPasswordMask}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${
                          t.status === 'aktif' ? 'text-emerald-700' : 'text-zinc-500'
                        }`}
                      >
                        {t.status === 'aktif' ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-500 tabular-nums whitespace-nowrap">
                      {formatTanggalPendek(t.tanggalPendaftaran)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openDetail(t)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-500 hover:text-lavender-700 hover:bg-lavender-50 transition-colors cursor-pointer"
                          title="Lihat detail profil"
                          aria-label={`Lihat detail ${t.namaLengkap}`}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(t)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-500 hover:text-lavender-700 hover:bg-lavender-50 transition-colors cursor-pointer"
                          title="Edit data guru"
                          aria-label={`Edit ${t.namaLengkap}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(t)}
                          className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                            t.status === 'aktif'
                              ? 'text-zinc-500 hover:text-rose-600 hover:bg-rose-50'
                              : 'text-zinc-500 hover:text-emerald-700 hover:bg-emerald-50'
                          }`}
                          title={t.status === 'aktif' ? 'Nonaktifkan akun' : 'Aktifkan kembali'}
                          aria-label={t.status === 'aktif' ? `Nonaktifkan ${t.namaLengkap}` : `Aktifkan ${t.namaLengkap}`}
                        >
                          {t.status === 'aktif' ? (
                            <PowerOff className="w-4 h-4" />
                          ) : (
                            <Power className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Teacher Modal */}
      <Modal
        open={formOpen}
        title={editing ? 'Edit Data Guru' : 'Tambah Guru Baru'}
        subtitle={
          editing
            ? `ID Guru: ${editing.guruCode} · Kosongkan password jika tidak ingin mengganti.`
            : 'Masukkan nama lengkap guru secara manual beserta akun login.'
        }
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && <AlertBanner type="error" message={formError} onDismiss={() => setFormError('')} />}

          <div>
            <FieldLabel required>Nama Lengkap Guru</FieldLabel>
            <TextInput
              value={namaLengkap}
              onChange={(e) => setNamaLengkap(e.target.value)}
              placeholder="Contoh: Ustadz / Ustadzah ..."
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel required>Username Login</FieldLabel>
              <TextInput
                value={username}
                onChange={(e) => setUsername(e.target.value.replace(/\s+/g, ''))}
                placeholder="tanpa spasi"
                required
              />
            </div>
            <div>
              <FieldLabel required={!editing}>
                {editing ? 'Password Baru (Opsional)' : 'Password Login'}
              </FieldLabel>
              <div className="relative">
                <TextInput
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={editing ? 'Kosongkan jika tetap' : 'Minimal 6 karakter'}
                  required={!editing}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-400 hover:text-zinc-700 cursor-pointer"
                  aria-label="Tampilkan atau sembunyikan password"
                >
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <div>
            <FieldLabel>Nomor HP (Opsional)</FieldLabel>
            <TextInput
              value={nomorHp}
              onChange={(e) => setNomorHp(e.target.value)}
              placeholder="08..."
            />
          </div>

          <div>
            <FieldLabel>Catatan / Keterangan (Opsional)</FieldLabel>
            <TextInput
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Contoh: Pengajar Iqra & Tahfidz"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setFormOpen(false)}>
              Batal
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Simpan Guru'}
            </PrimaryButton>
          </div>
        </form>
      </Modal>

      {/* Teacher Profile Detail Modal */}
      <Modal
        open={detailOpen}
        title={detail ? detail.guru.namaLengkap : 'Profil Guru'}
        subtitle={detail ? `${detail.guru.guruCode} · @${detail.guru.username}` : 'Memuat detail...'}
        onClose={() => setDetailOpen(false)}
        maxWidth="max-w-2xl"
      >
        {detailLoading || !detail ? (
          <div className="py-10 text-center text-sm text-zinc-500">Memuat profil guru...</div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-zinc-100">
              <div>
                <div className="text-xs text-zinc-500">Status</div>
                <div className={`text-sm font-semibold mt-0.5 ${detail.guru.status === 'aktif' ? 'text-emerald-700' : 'text-zinc-500'}`}>
                  {detail.guru.status === 'aktif' ? 'Aktif' : 'Nonaktif'}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Terdaftar</div>
                <div className="text-sm font-semibold text-zinc-900 mt-0.5 tabular-nums">
                  {formatTanggalPendek(detail.guru.tanggalPendaftaran)}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">No. HP</div>
                <div className="text-sm font-semibold text-zinc-900 mt-0.5 tabular-nums">
                  {detail.guru.nomorHp || '-'}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Jadwal Aktif</div>
                <div className="text-sm font-semibold text-zinc-900 mt-0.5 tabular-nums">
                  {detail.schedules.filter((s) => s.status === 'aktif').length} sesi
                </div>
              </div>
            </div>

            {detail.guru.catatan && (
              <div className="text-sm text-zinc-600">
                <span className="font-medium text-zinc-800">Catatan: </span>
                {detail.guru.catatan}
              </div>
            )}

            <div>
              <h3 className="text-sm font-semibold text-zinc-900 mb-2">Jadwal Mengajar</h3>
              {detail.schedules.length === 0 ? (
                <p className="text-sm text-zinc-500">Belum ada jadwal yang ditentukan untuk guru ini.</p>
              ) : (
                <div className="divide-y divide-zinc-100 border border-zinc-200/80 rounded-xl overflow-hidden">
                  {detail.schedules.map((s) => (
                    <div key={s.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm">
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-900 truncate">
                          {s.programNama} · {s.shiftNama}
                        </div>
                        <div className="text-xs text-zinc-500 mt-0.5">
                          {s.hariBertugas.join(', ')} · Mulai {s.jamMulai} (toleransi {s.toleransiMenit} mnt)
                        </div>
                      </div>
                      <span className={`text-xs font-medium shrink-0 ${s.status === 'aktif' ? 'text-emerald-700' : 'text-zinc-400'}`}>
                        {s.status === 'aktif' ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="text-sm font-semibold text-zinc-900 mb-2">Riwayat Kehadiran Terbaru</h3>
              {detail.attendances.length === 0 ? (
                <p className="text-sm text-zinc-500">Belum ada catatan kehadiran.</p>
              ) : (
                <div className="divide-y divide-zinc-100 border border-zinc-200/80 rounded-xl overflow-hidden max-h-60 overflow-y-auto">
                  {detail.attendances.slice(0, 15).map((a) => (
                    <div key={a.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-medium text-zinc-900">
                          {a.programNama} · {a.shiftNama} ({a.jenis})
                        </div>
                        <div className="text-zinc-500 mt-0.5 tabular-nums">
                          {formatTanggalPendek(a.tanggal)} · {a.waktuScan}
                        </div>
                      </div>
                      <span className={`font-semibold ${attendanceStatusColor(a.status)}`}>
                        {a.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Import Excel/CSV Modal */}
      <Modal
        open={importOpen}
        title="Impor Daftar Guru dari Excel / CSV"
        subtitle="Kolom yang didukung: nama_lengkap, username, password, nomor_hp, catatan."
        onClose={() => setImportOpen(false)}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-lavender-50 border border-lavender-200/70">
            <div className="text-xs text-lavender-950">
              Belum punya format file? Unduh template Excel terlebih dahulu.
            </div>
            <SecondaryButton type="button" onClick={downloadTemplate} className="min-h-[36px] text-xs px-3 py-1.5">
              <Download className="w-3.5 h-3.5" />
              Unduh Template
            </SecondaryButton>
          </div>

          <div>
            <FieldLabel required>Pilih File (.xlsx, .xls, atau .csv)</FieldLabel>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              className="block w-full text-sm text-zinc-600 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border file:border-zinc-200 file:text-xs file:font-medium file:bg-white file:text-zinc-700 hover:file:bg-zinc-50 cursor-pointer"
            />
          </div>

          {importRows.length > 0 && (
            <div>
              <div className="text-xs font-medium text-zinc-700 mb-2">
                Pratinjau Data ({importRows.length} baris terdeteksi)
              </div>
              <div className="border border-zinc-200 rounded-xl overflow-hidden max-h-60 overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500">
                    <tr>
                      <th className="py-2 px-3">Nama Lengkap</th>
                      <th className="py-2 px-3">Username</th>
                      <th className="py-2 px-3">Password</th>
                      <th className="py-2 px-3">No. HP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {importRows.slice(0, 50).map((r, i) => (
                      <tr key={`${r.username}-${i}`}>
                        <td className="py-2 px-3 text-zinc-900">{r.namaLengkap || '-'}</td>
                        <td className="py-2 px-3 font-mono text-zinc-600">{r.username || '-'}</td>
                        <td className="py-2 px-3 font-mono text-zinc-400">
                          {r.password ? '••••••' : 'Kosong!'}
                        </td>
                        <td className="py-2 px-3 text-zinc-500 tabular-nums">{r.nomorHp || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setImportOpen(false)}>
              Batal
            </SecondaryButton>
            <PrimaryButton
              type="button"
              disabled={importRows.length === 0 || importing}
              onClick={submitImport}
            >
              <Upload className="w-4 h-4" />
              {importing ? 'Mengimpor...' : `Impor ${importRows.length} Guru`}
            </PrimaryButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
