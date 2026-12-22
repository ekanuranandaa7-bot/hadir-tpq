import { useEffect, useState } from 'react';
import { Plus, Check, X, Trash2, UserCheck } from 'lucide-react';
import type { BadalRequest, Program, Shift, UserPublic } from '../types';
import { apiRequest } from '../lib/api';
import { approvalColor, approvalLabel, formatTanggalPendek, getTodayIsoLocal } from '../lib/format';
import {
  AlertBanner,
  EmptyState,
  FieldLabel,
  Modal,
  PageHeader,
  PrimaryButton,
  SecondaryButton,
  SelectInput,
  TextArea,
  TextInput,
} from './ui';

interface MinimalTeacher {
  id: string;
  guruCode: string;
  namaLengkap: string;
  status: string;
}

export function BadalView({
  user,
  timezone,
  onChanged,
}: {
  user: UserPublic;
  timezone: string;
  onChanged?: () => void;
}) {
  const isAdmin = user.role === 'admin';
  const [items, setItems] = useState<BadalRequest[]>([]);
  const [teachers, setTeachers] = useState<MinimalTeacher[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Form Modal
  const [open, setOpen] = useState(false);
  const [guruPenggantiId, setGuruPenggantiId] = useState(isAdmin ? '' : user.id);
  const [guruDigantikanId, setGuruDigantikanId] = useState('');
  const [programId, setProgramId] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [tanggal, setTanggal] = useState(getTodayIsoLocal(timezone));
  const [jamMulai, setJamMulai] = useState('07:30');
  const [toleransiMenit, setToleransiMenit] = useState(15);
  const [alasan, setAlasan] = useState('');
  const [langsungSetujui, setLangsungSetujui] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Decision Modal
  const [decisionItem, setDecisionItem] = useState<{ item: BadalRequest; decision: 'disetujui' | 'ditolak' } | null>(null);
  const [catatanAdmin, setCatatanAdmin] = useState('');

  async function loadAll() {
    setLoading(true);
    try {
      const [b, t, p, s] = await Promise.all([
        apiRequest<BadalRequest[]>('/api/badal'),
        apiRequest<MinimalTeacher[]>('/api/teachers'),
        apiRequest<Program[]>('/api/programs'),
        apiRequest<Shift[]>('/api/shifts'),
      ]);
      setItems(b);
      setTeachers(t.filter((x) => x.status === 'aktif'));
      setPrograms(p);
      setShifts(s);
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal memuat data badal.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  function openAdd() {
    setGuruPenggantiId(isAdmin ? teachers[0]?.id || '' : user.id);
    setGuruDigantikanId('');
    setProgramId(programs[0]?.id || '');
    setShiftId(shifts[0]?.id || '');
    setTanggal(getTodayIsoLocal(timezone));
    setJamMulai('07:30');
    setToleransiMenit(15);
    setAlasan('');
    setLangsungSetujui(true);
    setFormError('');
    setOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!guruPenggantiId || !guruDigantikanId || !programId || !shiftId) {
      setFormError('Lengkapi seluruh pilihan guru, program, dan sesi.');
      return;
    }
    if (guruPenggantiId === guruDigantikanId) {
      setFormError('Guru pengganti dan guru yang digantikan tidak boleh sama.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/badal', {
        method: 'POST',
        body: JSON.stringify({
          guruPenggantiId,
          guruDigantikanId,
          programId,
          shiftId,
          tanggal,
          jamMulai,
          toleransiMenit: Number(toleransiMenit) || 0,
          alasan,
          langsungSetujui: isAdmin ? langsungSetujui : false,
        }),
      });
      setFeedback({
        type: 'success',
        message: isAdmin
          ? 'Penugasan guru badal berhasil disimpan.'
          : 'Pengajuan badal terkirim dan menunggu persetujuan admin.',
      });
      setOpen(false);
      await loadAll();
      onChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan data badal.');
    } finally {
      setSaving(false);
    }
  }

  async function submitDecision() {
    if (!decisionItem) return;
    try {
      await apiRequest(`/api/badal/${decisionItem.item.id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: decisionItem.decision,
          catatanAdmin,
        }),
      });
      setFeedback({
        type: 'success',
        message: `Penugasan badal berhasil ${decisionItem.decision === 'disetujui' ? 'disetujui' : 'ditolak'}.`,
      });
      setDecisionItem(null);
      setCatatanAdmin('');
      await loadAll();
      onChanged?.();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal memproses keputusan.' });
    }
  }

  async function handleDelete(item: BadalRequest) {
    try {
      await apiRequest(`/api/badal/${item.id}`, { method: 'DELETE' });
      setFeedback({ type: 'success', message: 'Data badal berhasil dihapus.' });
      await loadAll();
      onChanged?.();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal menghapus data badal.' });
    }
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title={isAdmin ? 'Sistem Guru Badal' : 'Penugasan Guru Badal'}
        subtitle={
          isAdmin
            ? 'Tentukan guru pengganti dan setujui pengajuan badal. Guru pengganti yang disetujui dapat absen melalui QR.'
            : 'Daftar penugasan badal Anda. Setelah disetujui, sesi badal otomatis muncul saat Scan QR.'
        }
        actions={
          <PrimaryButton onClick={openAdd} disabled={teachers.length < 2}>
            <Plus className="w-4 h-4" />
            {isAdmin ? 'Tambah Badal' : 'Ajukan Badal'}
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

      {teachers.length < 2 && !loading && (
        <div className="mb-5">
          <AlertBanner
            type="info"
            message="Minimal diperlukan 2 akun guru aktif untuk membuat penugasan guru badal."
          />
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-zinc-200/80 rounded-2xl p-6 space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-14 bg-zinc-100 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<UserCheck className="w-5 h-5" />}
          title="Belum ada data guru badal"
          description="Penugasan pengganti akan tampil di sini beserta status persetujuan dan nama guru yang digantikan."
        />
      ) : (
        <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-zinc-200/80 bg-zinc-50/70 text-xs font-medium text-zinc-500">
                  <th className="py-3 px-4 whitespace-nowrap">Tanggal</th>
                  <th className="py-3 px-4 whitespace-nowrap">Guru Pengganti</th>
                  <th className="py-3 px-4 whitespace-nowrap">Menggantikan</th>
                  <th className="py-3 px-4 whitespace-nowrap">Program &amp; Sesi</th>
                  <th className="py-3 px-4 whitespace-nowrap">Jam</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  {isAdmin && <th className="py-3 px-4 text-right whitespace-nowrap">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {items.map((b) => (
                  <tr key={b.id} className="hover:bg-lavender-50/40">
                    <td className="py-3 px-4 text-xs tabular-nums text-zinc-700 whitespace-nowrap">
                      {b.berulangHarian ? (
                        <span className="font-medium text-lavender-700">Setiap Hari</span>
                      ) : (
                        formatTanggalPendek(b.tanggal)
                      )}
                    </td>
                    <td className="py-3 px-4 font-medium text-zinc-900 whitespace-nowrap">
                      {b.guruPenggantiNama}
                    </td>
                    <td className="py-3 px-4 text-zinc-600 whitespace-nowrap">
                      {b.guruDigantikanNama}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-medium text-zinc-900">{b.programNama}</div>
                      <div className="text-xs text-lavender-700">{b.shiftNama}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-zinc-600 whitespace-nowrap">
                      {b.jamMulai} ({b.toleransiMenit} mnt)
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`text-xs font-semibold ${approvalColor(b.status)}`}>
                        {approvalLabel(b.status)}
                      </span>
                      {b.alasan && (
                        <div className="text-xs text-zinc-400 truncate max-w-[180px]" title={b.alasan}>
                          {b.alasan}
                        </div>
                      )}
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {b.status === 'menunggu' && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setCatatanAdmin('');
                                  setDecisionItem({ item: b, decision: 'disetujui' });
                                }}
                                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-medium cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Setujui
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setCatatanAdmin('');
                                  setDecisionItem({ item: b, decision: 'ditolak' });
                                }}
                                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-medium cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                                Tolak
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDelete(b)}
                            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            aria-label="Hapus badal"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Badal Modal */}
      <Modal
        open={open}
        title={isAdmin ? 'Tambah Penugasan Guru Badal' : 'Ajukan Penggantian / Badal'}
        onClose={() => setOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && <AlertBanner type="error" message={formError} onDismiss={() => setFormError('')} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel required>Guru Pengganti</FieldLabel>
              <SelectInput
                value={guruPenggantiId}
                onChange={(e) => setGuruPenggantiId(e.target.value)}
                disabled={!isAdmin}
                required
              >
                <option value="">-- Pilih Guru --</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>{t.namaLengkap}</option>
                ))}
              </SelectInput>
            </div>
            <div>
              <FieldLabel required>Guru yang Digantikan</FieldLabel>
              <SelectInput
                value={guruDigantikanId}
                onChange={(e) => setGuruDigantikanId(e.target.value)}
                required
              >
                <option value="">-- Pilih Guru --</option>
                {teachers
                  .filter((t) => t.id !== guruPenggantiId)
                  .map((t) => (
                    <option key={t.id} value={t.id}>{t.namaLengkap}</option>
                  ))}
              </SelectInput>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel required>Program</FieldLabel>
              <SelectInput value={programId} onChange={(e) => setProgramId(e.target.value)} required>
                <option value="">-- Pilih Program --</option>
                {programs.map((p) => (
                  <option key={p.id} value={p.id}>{p.nama}</option>
                ))}
              </SelectInput>
            </div>
            <div>
              <FieldLabel required>Sesi / Shift</FieldLabel>
              <SelectInput value={shiftId} onChange={(e) => setShiftId(e.target.value)} required>
                <option value="">-- Pilih Shift --</option>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>{s.nama}</option>
                ))}
              </SelectInput>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <FieldLabel required>Tanggal Badal</FieldLabel>
              <TextInput
                type="date"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                required
              />
            </div>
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
              <FieldLabel required>Toleransi (mnt)</FieldLabel>
              <TextInput
                type="number"
                min={0}
                max={180}
                value={toleransiMenit}
                onChange={(e) => setToleransiMenit(Number(e.target.value) || 0)}
                required
              />
            </div>
          </div>

          <div>
            <FieldLabel>Alasan / Catatan</FieldLabel>
            <TextArea
              rows={2}
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              placeholder="Contoh: Guru berhalangan hadir karena urusan keluarga"
            />
          </div>

          {isAdmin && (
            <label className="flex items-center gap-2.5 text-sm text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={langsungSetujui}
                onChange={(e) => setLangsungSetujui(e.target.checked)}
                className="w-4 h-4 accent-lavender-700 rounded"
              />
              <span>Langsung setujui penugasan ini agar guru pengganti dapat absen</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setOpen(false)}>Batal</SecondaryButton>
            <PrimaryButton type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan'}
            </PrimaryButton>
          </div>
        </form>
      </Modal>

      {/* Decision Modal */}
      <Modal
        open={Boolean(decisionItem)}
        title={decisionItem?.decision === 'disetujui' ? 'Setujui Penugasan Badal' : 'Tolak Penugasan Badal'}
        onClose={() => setDecisionItem(null)}
      >
        <div className="space-y-4">
          <p className="text-sm text-zinc-600">
            {decisionItem?.item.guruPenggantiNama} menggantikan {decisionItem?.item.guruDigantikanNama} pada{' '}
            {decisionItem ? formatTanggalPendek(decisionItem.item.tanggal) : ''} ({decisionItem?.item.programNama} ·{' '}
            {decisionItem?.item.shiftNama}).
          </p>
          <div>
            <FieldLabel>Catatan Admin (Opsional)</FieldLabel>
            <TextArea
              rows={2}
              value={catatanAdmin}
              onChange={(e) => setCatatanAdmin(e.target.value)}
              placeholder="Tambahkan catatan persetujuan atau alasan penolakan"
            />
          </div>
          <div className="flex justify-end gap-2">
            <SecondaryButton type="button" onClick={() => setDecisionItem(null)}>Batal</SecondaryButton>
            <PrimaryButton
              type="button"
              onClick={submitDecision}
              className={decisionItem?.decision === 'ditolak' ? 'bg-rose-600 hover:bg-rose-700' : ''}
            >
              {decisionItem?.decision === 'disetujui' ? 'Konfirmasi Setujui' : 'Konfirmasi Tolak'}
            </PrimaryButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
