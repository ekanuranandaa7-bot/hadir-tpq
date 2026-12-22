import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, BookOpen, Clock } from 'lucide-react';
import type { Program, Shift } from '../types';
import { apiRequest } from '../lib/api';
import {
  AlertBanner,
  FieldLabel,
  Modal,
  PageHeader,
  PrimaryButton,
  SecondaryButton,
  SelectInput,
  TextInput,
} from './ui';

export function ProgramsShiftsView() {
  const [tab, setTab] = useState<'programs' | 'shifts'>('programs');
  const [programs, setPrograms] = useState<Program[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Program modal
  const [progOpen, setProgOpen] = useState(false);
  const [editProg, setEditProg] = useState<Program | null>(null);
  const [progNama, setProgNama] = useState('');
  const [progDeskripsi, setProgDeskripsi] = useState('');
  const [progSesi, setProgSesi] = useState<string[]>([]);
  const [progStatus, setProgStatus] = useState<'aktif' | 'nonaktif'>('aktif');

  // Shift modal
  const [shiftOpen, setShiftOpen] = useState(false);
  const [editShift, setEditShift] = useState<Shift | null>(null);
  const [shiftNama, setShiftNama] = useState('');
  const [shiftDeskripsi, setShiftDeskripsi] = useState('');
  const [shiftUrutan, setShiftUrutan] = useState(1);

  const [saving, setSaving] = useState(false);

  async function loadAll() {
    setLoading(true);
    try {
      const [p, s] = await Promise.all([
        apiRequest<Program[]>('/api/programs'),
        apiRequest<Shift[]>('/api/shifts'),
      ]);
      setPrograms(p);
      setShifts(s);
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal memuat data.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  function openAddProg() {
    setEditProg(null);
    setProgNama('');
    setProgDeskripsi('');
    setProgSesi([]);
    setProgStatus('aktif');
    setProgOpen(true);
  }

  function openEditProg(p: Program) {
    setEditProg(p);
    setProgNama(p.nama);
    setProgDeskripsi(p.deskripsi);
    setProgSesi(p.sesiTerkait || []);
    setProgStatus(p.status);
    setProgOpen(true);
  }

  async function saveProg(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editProg) {
        await apiRequest(`/api/programs/${editProg.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            nama: progNama,
            deskripsi: progDeskripsi,
            sesiTerkait: progSesi,
            status: progStatus,
          }),
        });
        setFeedback({ type: 'success', message: `Program "${progNama}" berhasil diperbarui.` });
      } else {
        await apiRequest('/api/programs', {
          method: 'POST',
          body: JSON.stringify({
            nama: progNama,
            deskripsi: progDeskripsi,
            sesiTerkait: progSesi,
          }),
        });
        setFeedback({ type: 'success', message: `Program "${progNama}" berhasil ditambahkan.` });
      }
      setProgOpen(false);
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal menyimpan program.' });
    } finally {
      setSaving(false);
    }
  }

  async function deleteProg(p: Program) {
    try {
      await apiRequest(`/api/programs/${p.id}`, { method: 'DELETE' });
      setFeedback({ type: 'success', message: `Program "${p.nama}" telah dihapus.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal menghapus program.' });
    }
  }

  function openAddShift() {
    setEditShift(null);
    setShiftNama('');
    setShiftDeskripsi('');
    setShiftUrutan(shifts.length + 1);
    setShiftOpen(true);
  }

  function openEditShift(s: Shift) {
    setEditShift(s);
    setShiftNama(s.nama);
    setShiftDeskripsi(s.deskripsi);
    setShiftUrutan(s.urutan);
    setShiftOpen(true);
  }

  async function saveShift(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editShift) {
        await apiRequest(`/api/shifts/${editShift.id}`, {
          method: 'PUT',
          body: JSON.stringify({ nama: shiftNama, deskripsi: shiftDeskripsi, urutan: shiftUrutan }),
        });
        setFeedback({ type: 'success', message: `Shift "${shiftNama}" berhasil diperbarui.` });
      } else {
        await apiRequest('/api/shifts', {
          method: 'POST',
          body: JSON.stringify({ nama: shiftNama, deskripsi: shiftDeskripsi, urutan: shiftUrutan }),
        });
        setFeedback({ type: 'success', message: `Shift "${shiftNama}" berhasil ditambahkan.` });
      }
      setShiftOpen(false);
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal menyimpan shift.' });
    } finally {
      setSaving(false);
    }
  }

  async function deleteShift(s: Shift) {
    try {
      await apiRequest(`/api/shifts/${s.id}`, { method: 'DELETE' });
      setFeedback({ type: 'success', message: `Shift "${s.nama}" telah dihapus.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal menghapus shift.' });
    }
  }

  function toggleSesi(name: string) {
    setProgSesi((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Program Mengajar & Shift"
        subtitle="Kelola daftar program belajar dan kategori shift. Waktu masuk dan toleransi diatur pada tiap jadwal guru."
        actions={
          tab === 'programs' ? (
            <PrimaryButton onClick={openAddProg}>
              <Plus className="w-4 h-4" />
              Tambah Program
            </PrimaryButton>
          ) : (
            <PrimaryButton onClick={openAddShift}>
              <Plus className="w-4 h-4" />
              Tambah Shift
            </PrimaryButton>
          )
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

      {/* Segmented Tabs */}
      <div className="inline-flex p-1 bg-zinc-100 rounded-xl mb-5">
        <button
          type="button"
          onClick={() => setTab('programs')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
            tab === 'programs' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600 hover:text-zinc-900'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          Program Mengajar ({programs.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('shifts')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
            tab === 'shifts' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600 hover:text-zinc-900'
          }`}
        >
          <Clock className="w-4 h-4" />
          Kategori Shift ({shifts.length})
        </button>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 bg-white border border-zinc-200/80 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : tab === 'programs' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {programs.map((p) => (
            <div
              key={p.id}
              className="bg-white border border-zinc-200/80 rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-xs text-zinc-400">{p.kode}</span>
                  <span
                    className={`text-xs font-medium ${
                      p.status === 'aktif' ? 'text-emerald-700' : 'text-zinc-400'
                    }`}
                  >
                    {p.status === 'aktif' ? 'Aktif' : 'Nonaktif'}
                  </span>
                </div>
                <h3 className="text-base font-semibold text-zinc-900 mt-1">{p.nama}</h3>
                <p className="text-sm text-zinc-500 mt-1">
                  {p.deskripsi || 'Program pembelajaran TPQ Al-Hijrah'}
                </p>
                <div className="text-xs text-lavender-700 font-medium mt-3">
                  Sesi: {p.sesiTerkait.length > 0 ? p.sesiTerkait.join(', ') : 'Fleksibel'}
                </div>
              </div>
              <div className="flex items-center justify-end gap-1 pt-3 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => openEditProg(p)}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg text-xs font-medium text-zinc-600 hover:text-lavender-700 hover:bg-lavender-50 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => deleteProg(p)}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hapus
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-zinc-200/80 bg-zinc-50/70 text-xs font-medium text-zinc-500">
                  <th className="py-3 px-4">Urutan</th>
                  <th className="py-3 px-4">Kode</th>
                  <th className="py-3 px-4">Nama Shift</th>
                  <th className="py-3 px-4">Deskripsi</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {shifts.map((s) => (
                  <tr key={s.id} className="hover:bg-lavender-50/40">
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-zinc-500">{s.urutan}</td>
                    <td className="py-3 px-4 font-mono text-xs text-zinc-500">{s.kode}</td>
                    <td className="py-3 px-4 font-semibold text-zinc-900">{s.nama}</td>
                    <td className="py-3 px-4 text-zinc-500">{s.deskripsi || '-'}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditShift(s)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-500 hover:text-lavender-700 hover:bg-lavender-50 cursor-pointer"
                          aria-label={`Edit shift ${s.nama}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteShift(s)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          aria-label={`Hapus shift ${s.nama}`}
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

      {/* Program Modal */}
      <Modal
        open={progOpen}
        title={editProg ? 'Edit Program Mengajar' : 'Tambah Program Mengajar'}
        onClose={() => setProgOpen(false)}
      >
        <form onSubmit={saveProg} className="space-y-4">
          <div>
            <FieldLabel required>Nama Program</FieldLabel>
            <TextInput
              value={progNama}
              onChange={(e) => setProgNama(e.target.value)}
              placeholder="Contoh: TPQ Pagi"
              required
            />
          </div>
          <div>
            <FieldLabel>Deskripsi</FieldLabel>
            <TextInput
              value={progDeskripsi}
              onChange={(e) => setProgDeskripsi(e.target.value)}
              placeholder="Keterangan singkat program"
            />
          </div>
          <div>
            <FieldLabel>Sesi / Shift Terkait</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {shifts.map((sh) => {
                const selected = progSesi.includes(sh.nama);
                return (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => toggleSesi(sh.nama)}
                    className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                      selected
                        ? 'bg-lavender-700 text-white border-lavender-700'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:border-lavender-300'
                    }`}
                  >
                    {sh.nama}
                  </button>
                );
              })}
            </div>
          </div>
          {editProg && (
            <div>
              <FieldLabel>Status Program</FieldLabel>
              <SelectInput
                value={progStatus}
                onChange={(e) => setProgStatus(e.target.value as 'aktif' | 'nonaktif')}
              >
                <option value="aktif">Aktif</option>
                <option value="nonaktif">Nonaktif</option>
              </SelectInput>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setProgOpen(false)}>
              Batal
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Program'}
            </PrimaryButton>
          </div>
        </form>
      </Modal>

      {/* Shift Modal */}
      <Modal
        open={shiftOpen}
        title={editShift ? 'Edit Kategori Shift' : 'Tambah Kategori Shift'}
        onClose={() => setShiftOpen(false)}
      >
        <form onSubmit={saveShift} className="space-y-4">
          <div>
            <FieldLabel required>Nama Shift</FieldLabel>
            <TextInput
              value={shiftNama}
              onChange={(e) => setShiftNama(e.target.value)}
              placeholder="Contoh: Pagi"
              required
            />
          </div>
          <div>
            <FieldLabel>Deskripsi</FieldLabel>
            <TextInput
              value={shiftDeskripsi}
              onChange={(e) => setShiftDeskripsi(e.target.value)}
              placeholder="Keterangan singkat sesi"
            />
          </div>
          <div>
            <FieldLabel>Urutan Tampilan</FieldLabel>
            <TextInput
              type="number"
              min={1}
              value={shiftUrutan}
              onChange={(e) => setShiftUrutan(Number(e.target.value) || 1)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setShiftOpen(false)}>
              Batal
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Shift'}
            </PrimaryButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}
