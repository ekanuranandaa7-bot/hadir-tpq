import { useEffect, useState } from 'react';
import { CalendarPlus, Pencil, Trash2, CalendarClock } from 'lucide-react';
import type { DayName, Program, Schedule, Shift, UserPublic } from '../types';
import { apiRequest } from '../lib/api';
import { ALL_DAYS, formatTanggalPendek, getTodayIsoLocal } from '../lib/format';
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

export function SchedulesView({ timezone }: { timezone: string }) {
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [teachers, setTeachers] = useState<UserPublic[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Filters
  const [filterGuru, setFilterGuru] = useState('');
  const [filterProgram, setFilterProgram] = useState('');
  const [filterShift, setFilterShift] = useState('');

  // Modal Form
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Schedule | null>(null);
  const [guruId, setGuruId] = useState('');
  const [programId, setProgramId] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [hariBertugas, setHariBertugas] = useState<DayName[]>(['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat']);
  const [tanggalMulai, setTanggalMulai] = useState(getTodayIsoLocal(timezone));
  const [tanggalAkhir, setTanggalAkhir] = useState('');
  const [jamMulai, setJamMulai] = useState('07:30');
  const [toleransiMenit, setToleransiMenit] = useState(15);
  const [status, setStatus] = useState<'aktif' | 'nonaktif'>('aktif');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  async function loadAll() {
    setLoading(true);
    try {
      const [sc, tc, pr, sh] = await Promise.all([
        apiRequest<Schedule[]>('/api/schedules'),
        apiRequest<UserPublic[]>('/api/teachers'),
        apiRequest<Program[]>('/api/programs'),
        apiRequest<Shift[]>('/api/shifts'),
      ]);
      setSchedules(sc);
      setTeachers(tc);
      setPrograms(pr);
      setShifts(sh);
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal memuat jadwal.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  function openAdd() {
    setEditing(null);
    setGuruId(teachers[0]?.id || '');
    setProgramId(programs[0]?.id || '');
    setShiftId(shifts[0]?.id || '');
    setHariBertugas(['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat']);
    setTanggalMulai(getTodayIsoLocal(timezone));
    setTanggalAkhir('');
    setJamMulai('07:30');
    setToleransiMenit(15);
    setStatus('aktif');
    setFormError('');
    setOpen(true);
  }

  function openEdit(s: Schedule) {
    setEditing(s);
    setGuruId(s.guruId);
    setProgramId(s.programId);
    setShiftId(s.shiftId);
    setHariBertugas([...s.hariBertugas]);
    setTanggalMulai(s.tanggalMulai);
    setTanggalAkhir(s.tanggalAkhir || '');
    setJamMulai(s.jamMulai);
    setToleransiMenit(s.toleransiMenit);
    setStatus(s.status);
    setFormError('');
    setOpen(true);
  }

  function toggleDay(day: DayName) {
    setHariBertugas((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!guruId || !programId || !shiftId) {
      setFormError('Pilih guru, program, dan shift.');
      return;
    }
    if (hariBertugas.length === 0) {
      setFormError('Pilih minimal satu hari bertugas.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        guruId,
        programId,
        shiftId,
        hariBertugas,
        tanggalMulai,
        tanggalAkhir: tanggalAkhir || null,
        jamMulai,
        toleransiMenit: Number(toleransiMenit) || 0,
        status,
      };
      if (editing) {
        await apiRequest(`/api/schedules/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedback({ type: 'success', message: 'Jadwal guru berhasil diperbarui.' });
      } else {
        await apiRequest('/api/schedules', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback({ type: 'success', message: 'Jadwal guru berhasil ditambahkan.' });
      }
      setOpen(false);
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan jadwal.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(s: Schedule) {
    try {
      await apiRequest(`/api/schedules/${s.id}`, { method: 'DELETE' });
      setFeedback({ type: 'success', message: `Jadwal ${s.guruNama} berhasil dihapus.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal menghapus jadwal.' });
    }
  }

  const filtered = schedules.filter((s) => {
    if (filterGuru && s.guruId !== filterGuru) return false;
    if (filterProgram && s.programId !== filterProgram) return false;
    if (filterShift && s.shiftId !== filterShift) return false;
    return true;
  });

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Pengaturan Jadwal Guru"
        subtitle="Atur jadwal per sesi untuk setiap guru. Penilaian tepat waktu atau terlambat mengacu pada jam mulai & toleransi masing-masing jadwal."
        actions={
          <PrimaryButton onClick={openAdd} disabled={teachers.length === 0}>
            <CalendarPlus className="w-4 h-4" />
            Tambah Jadwal
          </PrimaryButton>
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

      {teachers.length === 0 && !loading && (
        <div className="mb-5">
          <AlertBanner
            type="info"
            message="Tambahkan data guru terlebih dahulu di menu Data Guru sebelum mengatur jadwal mengajar."
          />
        </div>
      )}

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
        <SelectInput value={filterGuru} onChange={(e) => setFilterGuru(e.target.value)}>
          <option value="">Semua Guru</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>{t.namaLengkap}</option>
          ))}
        </SelectInput>
        <SelectInput value={filterProgram} onChange={(e) => setFilterProgram(e.target.value)}>
          <option value="">Semua Program</option>
          {programs.map((p) => (
            <option key={p.id} value={p.id}>{p.nama}</option>
          ))}
        </SelectInput>
        <SelectInput value={filterShift} onChange={(e) => setFilterShift(e.target.value)}>
          <option value="">Semua Shift</option>
          {shifts.map((s) => (
            <option key={s.id} value={s.id}>{s.nama}</option>
          ))}
        </SelectInput>
      </div>

      {loading ? (
        <div className="bg-white border border-zinc-200/80 rounded-2xl p-6 space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 bg-zinc-100 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<CalendarClock className="w-5 h-5" />}
          title="Belum ada jadwal mengajar"
          description="Setiap guru dapat memiliki satu hingga beberapa sesi mengajar berbeda per hari."
          action={
            teachers.length > 0 ? (
              <PrimaryButton onClick={openAdd}>
                <CalendarPlus className="w-4 h-4" />
                Buat Jadwal Pertama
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
                  <th className="py-3 px-4 whitespace-nowrap">Guru</th>
                  <th className="py-3 px-4 whitespace-nowrap">Program &amp; Shift</th>
                  <th className="py-3 px-4 whitespace-nowrap">Hari Bertugas</th>
                  <th className="py-3 px-4 whitespace-nowrap">Periode</th>
                  <th className="py-3 px-4 whitespace-nowrap">Jam Mulai</th>
                  <th className="py-3 px-4 whitespace-nowrap">Toleransi</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-lavender-50/40">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-medium text-zinc-900">{s.guruNama}</div>
                      <div className="text-xs font-mono text-zinc-400">{s.guruCode}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-medium text-zinc-900">{s.programNama}</div>
                      <div className="text-xs text-lavender-700">{s.shiftNama}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-600 max-w-[200px]">
                      {s.hariBertugas.join(', ')}
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-500 tabular-nums whitespace-nowrap">
                      {formatTanggalPendek(s.tanggalMulai)}
                      {s.tanggalAkhir ? ` – ${formatTanggalPendek(s.tanggalAkhir)}` : ' – Seterusnya'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-semibold tabular-nums text-zinc-900 whitespace-nowrap">
                      {s.jamMulai}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-zinc-600 whitespace-nowrap">
                      {s.toleransiMenit} mnt
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`text-xs font-medium ${s.status === 'aktif' ? 'text-emerald-700' : 'text-zinc-400'}`}>
                        {s.status === 'aktif' ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(s)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-500 hover:text-lavender-700 hover:bg-lavender-50 cursor-pointer"
                          aria-label="Edit jadwal"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(s)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          aria-label="Hapus jadwal"
                        >
                          <Trash2 className="w-4 h-4" />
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

      {/* Schedule Form Modal */}
      <Modal
        open={open}
        title={editing ? 'Edit Jadwal Guru' : 'Tambah Jadwal Guru'}
        subtitle="Gunakan ketentuan jam mulai & toleransi spesifik untuk sesi ini."
        onClose={() => setOpen(false)}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && <AlertBanner type="error" message={formError} onDismiss={() => setFormError('')} />}

          <div>
            <FieldLabel required>Guru</FieldLabel>
            <SelectInput value={guruId} onChange={(e) => setGuruId(e.target.value)} required>
              <option value="">-- Pilih Guru --</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.namaLengkap} ({t.guruCode}){t.status === 'nonaktif' ? ' [Nonaktif]' : ''}
                </option>
              ))}
            </SelectInput>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel required>Program Mengajar</FieldLabel>
              <SelectInput value={programId} onChange={(e) => setProgramId(e.target.value)} required>
                <option value="">-- Pilih Program --</option>
                {programs.map((p) => (
                  <option key={p.id} value={p.id}>{p.nama}</option>
                ))}
              </SelectInput>
            </div>
            <div>
              <FieldLabel required>Shift / Sesi</FieldLabel>
              <SelectInput value={shiftId} onChange={(e) => setShiftId(e.target.value)} required>
                <option value="">-- Pilih Shift --</option>
                {shifts.map((sh) => (
                  <option key={sh.id} value={sh.id}>{sh.nama}</option>
                ))}
              </SelectInput>
            </div>
          </div>

          <div>
            <FieldLabel required>Hari Bertugas</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {ALL_DAYS.map((day) => {
                const active = hariBertugas.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleDay(day)}
                    className={`min-h-[38px] px-3 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-lavender-700 text-white border-lavender-700'
                        : 'bg-white text-zinc-600 border-zinc-200 hover:border-lavender-300'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel required>Tanggal Mulai Jadwal</FieldLabel>
              <TextInput
                type="date"
                value={tanggalMulai}
                onChange={(e) => setTanggalMulai(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel>Tanggal Akhir (Opsional)</FieldLabel>
              <TextInput
                type="date"
                value={tanggalAkhir}
                onChange={(e) => setTanggalAkhir(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <FieldLabel required>Jam Mulai</FieldLabel>
              <TextInput
                type="time"
                value={jamMulai}
                onChange={(e) => setJamMulai(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel required>Toleransi (Menit)</FieldLabel>
              <TextInput
                type="number"
                min={0}
                max={180}
                value={toleransiMenit}
                onChange={(e) => setToleransiMenit(Number(e.target.value) || 0)}
                required
              />
            </div>
            <div>
              <FieldLabel>Status Jadwal</FieldLabel>
              <SelectInput
                value={status}
                onChange={(e) => setStatus(e.target.value as 'aktif' | 'nonaktif')}
              >
                <option value="aktif">Aktif</option>
                <option value="nonaktif">Nonaktif</option>
              </SelectInput>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setOpen(false)}>
              Batal
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Jadwal'}
            </PrimaryButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}
