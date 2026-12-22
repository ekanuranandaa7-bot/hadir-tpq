import { useEffect, useState } from 'react';
import { Plus, Check, X, FilePenLine, Paperclip, Upload } from 'lucide-react';
import type { CorrectionProof, CorrectionRequest, Program, Shift, UserPublic } from '../types';
import { apiRequest } from '../lib/api';
import { approvalColor, approvalLabel, formatBytes, formatTanggalPendek, getTodayIsoLocal } from '../lib/format';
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

const MAX_SIZE = 2 * 1024 * 1024;
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];

export function CorrectionsView({
  user,
  timezone,
  onChanged,
}: {
  user: UserPublic;
  timezone: string;
  onChanged?: () => void;
}) {
  const isAdmin = user.role === 'admin';
  const [items, setItems] = useState<CorrectionRequest[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Teacher submit modal
  const [open, setOpen] = useState(false);
  const [programId, setProgramId] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [tanggal, setTanggal] = useState(getTodayIsoLocal(timezone));
  const [kategoriAlasan, setKategoriAlasan] = useState<CorrectionRequest['kategoriAlasan']>('Lupa melakukan scan');
  const [statusDiajukan, setStatusDiajukan] = useState<CorrectionRequest['statusDiajukan']>('Hadir');
  const [alasan, setAlasan] = useState('');
  const [bukti, setBukti] = useState<CorrectionProof | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Proof preview modal
  const [previewProof, setPreviewProof] = useState<CorrectionProof | null>(null);

  // Admin decision modal
  const [decisionItem, setDecisionItem] = useState<{ item: CorrectionRequest; decision: 'disetujui' | 'ditolak' } | null>(null);
  const [catatanAdmin, setCatatanAdmin] = useState('');

  async function loadAll() {
    setLoading(true);
    try {
      const [c, p, s] = await Promise.all([
        apiRequest<CorrectionRequest[]>('/api/corrections'),
        apiRequest<Program[]>('/api/programs'),
        apiRequest<Shift[]>('/api/shifts'),
      ]);
      setItems(c);
      setPrograms(p);
      setShifts(s);
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal memuat data koreksi.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  function openAdd() {
    setProgramId(programs[0]?.id || '');
    setShiftId(shifts[0]?.id || '');
    setTanggal(getTodayIsoLocal(timezone));
    setKategoriAlasan('Lupa melakukan scan');
    setStatusDiajukan('Hadir');
    setAlasan('');
    setBukti(null);
    setFormError('');
    setOpen(true);
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    setFormError('');
    const file = e.target.files?.[0];
    if (!file) {
      setBukti(null);
      return;
    }
    if (!ALLOWED_TYPES.includes(file.type)) {
      setFormError('Format bukti hanya mendukung PNG, JPG, WEBP, atau PDF.');
      return;
    }
    if (file.size > MAX_SIZE) {
      setFormError('Ukuran file bukti maksimal 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setBukti({
          fileName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          dataUrl: reader.result,
        });
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!programId || !shiftId || !tanggal || !alasan.trim()) {
      setFormError('Lengkapi program, sesi, tanggal, dan alasan koreksi.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/corrections', {
        method: 'POST',
        body: JSON.stringify({
          programId,
          shiftId,
          tanggal,
          kategoriAlasan,
          statusDiajukan,
          alasan: alasan.trim(),
          bukti,
        }),
      });
      setFeedback({ type: 'success', message: 'Pengajuan koreksi berhasil dikirim dan menunggu persetujuan admin.' });
      setOpen(false);
      await loadAll();
      onChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal mengirim pengajuan koreksi.');
    } finally {
      setSaving(false);
    }
  }

  async function submitDecision() {
    if (!decisionItem) return;
    try {
      await apiRequest(`/api/corrections/${decisionItem.item.id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: decisionItem.decision,
          catatanAdmin,
        }),
      });
      setFeedback({
        type: 'success',
        message:
          decisionItem.decision === 'disetujui'
            ? 'Pengajuan koreksi disetujui & data kehadiran telah diperbarui serta dicatat di log aktivitas.'
            : 'Pengajuan koreksi telah ditolak.',
      });
      setDecisionItem(null);
      setCatatanAdmin('');
      await loadAll();
      onChanged?.();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal memproses koreksi.' });
    }
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Pengajuan Koreksi Absensi"
        subtitle={
          isAdmin
            ? 'Tinjau pengajuan koreksi kehadiran dari guru. Setiap keputusan otomatis tercatat di riwayat aktivitas.'
            : 'Ajukan koreksi bila lupa scan QR, terjadi gangguan QR Code, atau kesalahan pencatatan.'
        }
        actions={
          !isAdmin ? (
            <PrimaryButton onClick={openAdd}>
              <Plus className="w-4 h-4" />
              Ajukan Koreksi
            </PrimaryButton>
          ) : undefined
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

      {loading ? (
        <div className="bg-white border border-zinc-200/80 rounded-2xl p-6 space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-14 bg-zinc-100 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<FilePenLine className="w-5 h-5" />}
          title="Belum ada pengajuan koreksi"
          description={
            isAdmin
              ? 'Pengajuan koreksi absensi dari guru akan tampil di sini untuk Anda setujui atau tolak.'
              : 'Klik tombol Ajukan Koreksi apabila terdapat kendala saat melakukan absensi.'
          }
        />
      ) : (
        <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-zinc-200/80 bg-zinc-50/70 text-xs font-medium text-zinc-500">
                  <th className="py-3 px-4 whitespace-nowrap">Tanggal</th>
                  {isAdmin && <th className="py-3 px-4 whitespace-nowrap">Guru</th>}
                  <th className="py-3 px-4 whitespace-nowrap">Program &amp; Sesi</th>
                  <th className="py-3 px-4 whitespace-nowrap">Diajukan</th>
                  <th className="py-3 px-4">Alasan</th>
                  <th className="py-3 px-4 whitespace-nowrap">Bukti</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  {isAdmin && <th className="py-3 px-4 text-right whitespace-nowrap">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {items.map((c) => (
                  <tr key={c.id} className="hover:bg-lavender-50/40">
                    <td className="py-3 px-4 text-xs tabular-nums text-zinc-700 whitespace-nowrap">
                      {formatTanggalPendek(c.tanggal)}
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 font-medium text-zinc-900 whitespace-nowrap">
                        {c.guruNama}
                      </td>
                    )}
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-medium text-zinc-900">{c.programNama}</div>
                      <div className="text-xs text-lavender-700">{c.shiftNama}</div>
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold text-zinc-800 whitespace-nowrap">
                      {c.statusDiajukan}
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-600 max-w-[240px]">
                      <div className="font-medium text-zinc-800">{c.kategoriAlasan}</div>
                      <div className="truncate" title={c.alasan}>{c.alasan}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {c.bukti ? (
                        <button
                          type="button"
                          onClick={() => setPreviewProof(c.bukti)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-lavender-700 hover:underline cursor-pointer"
                        >
                          <Paperclip className="w-3.5 h-3.5" />
                          Lihat
                        </button>
                      ) : (
                        <span className="text-xs text-zinc-400">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`text-xs font-semibold ${approvalColor(c.status)}`}>
                        {approvalLabel(c.status)}
                      </span>
                      {c.catatanAdmin && (
                        <div className="text-xs text-zinc-400 truncate max-w-[160px]" title={c.catatanAdmin}>
                          {c.catatanAdmin}
                        </div>
                      )}
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {c.status === 'menunggu' ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setCatatanAdmin('');
                                setDecisionItem({ item: c, decision: 'disetujui' });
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
                                setDecisionItem({ item: c, decision: 'ditolak' });
                              }}
                              className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-medium cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                              Tolak
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-zinc-400">Selesai</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Teacher Correction Submit Modal */}
      <Modal
        open={open}
        title="Ajukan Koreksi Absensi"
        subtitle="Isi data sesi yang perlu dikoreksi beserta alasan dan bukti pendukung (opsional)."
        onClose={() => setOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && <AlertBanner type="error" message={formError} onDismiss={() => setFormError('')} />}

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
              <FieldLabel required>Sesi / Shift</FieldLabel>
              <SelectInput value={shiftId} onChange={(e) => setShiftId(e.target.value)} required>
                <option value="">-- Pilih Shift --</option>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>{s.nama}</option>
                ))}
              </SelectInput>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel required>Tanggal Absensi</FieldLabel>
              <TextInput
                type="date"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel required>Status yang Diajukan</FieldLabel>
              <SelectInput
                value={statusDiajukan}
                onChange={(e) => setStatusDiajukan(e.target.value as CorrectionRequest['statusDiajukan'])}
              >
                <option value="Hadir">Hadir</option>
                <option value="Terlambat">Terlambat</option>
                <option value="Izin">Izin</option>
                <option value="Sakit">Sakit</option>
              </SelectInput>
            </div>
          </div>

          <div>
            <FieldLabel required>Kategori Alasan</FieldLabel>
            <SelectInput
              value={kategoriAlasan}
              onChange={(e) => setKategoriAlasan(e.target.value as CorrectionRequest['kategoriAlasan'])}
            >
              <option value="Lupa melakukan scan">Lupa melakukan scan</option>
              <option value="QR Code mengalami gangguan">QR Code mengalami gangguan</option>
              <option value="Terjadi kesalahan pencatatan">Terjadi kesalahan pencatatan</option>
              <option value="Lainnya">Lainnya</option>
            </SelectInput>
          </div>

          <div>
            <FieldLabel required>Penjelasan Alasan</FieldLabel>
            <TextArea
              rows={3}
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              placeholder="Jelaskan kronologi singkat..."
              required
            />
          </div>

          <div>
            <FieldLabel>Bukti Pendukung (Foto/PDF, maks. 2 MB)</FieldLabel>
            <label className="flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-xl border border-dashed border-zinc-300 hover:border-lavender-400 bg-zinc-50 text-sm text-zinc-600 cursor-pointer transition-colors">
              <Upload className="w-4 h-4 text-lavender-700" />
              <span className="truncate">
                {bukti ? `${bukti.fileName} (${formatBytes(bukti.sizeBytes)})` : 'Pilih file foto atau PDF'}
              </span>
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.pdf"
                onChange={handleFile}
                className="sr-only"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setOpen(false)}>Batal</SecondaryButton>
            <PrimaryButton type="submit" disabled={saving}>
              {saving ? 'Mengirim...' : 'Kirim Pengajuan'}
            </PrimaryButton>
          </div>
        </form>
      </Modal>

      {/* Admin Decision Modal */}
      <Modal
        open={Boolean(decisionItem)}
        title={decisionItem?.decision === 'disetujui' ? 'Setujui Koreksi Absensi' : 'Tolak Koreksi Absensi'}
        onClose={() => setDecisionItem(null)}
      >
        <div className="space-y-4">
          <p className="text-sm text-zinc-600">
            {decisionItem?.item.guruNama} · {decisionItem?.item.programNama} ({decisionItem?.item.shiftNama}) pada{' '}
            {decisionItem ? formatTanggalPendek(decisionItem.item.tanggal) : ''} → status{' '}
            <strong>{decisionItem?.item.statusDiajukan}</strong>.
          </p>
          <div>
            <FieldLabel>Catatan Admin (Opsional)</FieldLabel>
            <TextArea
              rows={2}
              value={catatanAdmin}
              onChange={(e) => setCatatanAdmin(e.target.value)}
              placeholder="Catatan keputusan admin..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <SecondaryButton type="button" onClick={() => setDecisionItem(null)}>Batal</SecondaryButton>
            <PrimaryButton
              type="button"
              onClick={submitDecision}
              className={decisionItem?.decision === 'ditolak' ? 'bg-rose-600 hover:bg-rose-700' : ''}
            >
              {decisionItem?.decision === 'disetujui' ? 'Setujui & Catat' : 'Tolak Pengajuan'}
            </PrimaryButton>
          </div>
        </div>
      </Modal>

      {/* Proof Preview Modal */}
      <Modal
        open={Boolean(previewProof)}
        title={previewProof?.fileName || 'Bukti Pendukung'}
        subtitle={previewProof ? `${previewProof.mimeType} · ${formatBytes(previewProof.sizeBytes)}` : ''}
        onClose={() => setPreviewProof(null)}
        maxWidth="max-w-xl"
      >
        {previewProof && (
          previewProof.mimeType.startsWith('image/') ? (
            <img
              src={previewProof.dataUrl}
              alt={previewProof.fileName}
              className="w-full max-h-[65vh] object-contain rounded-xl border border-zinc-200"
            />
          ) : (
            <div className="text-center py-8 space-y-3">
              <p className="text-sm text-zinc-600">File PDF terlampir ({previewProof.fileName}).</p>
              <a
                href={previewProof.dataUrl}
                download={previewProof.fileName}
                className="inline-flex items-center justify-center min-h-[42px] px-4 rounded-xl bg-lavender-700 text-white text-sm font-medium hover:bg-lavender-800"
              >
                Unduh PDF
              </a>
            </div>
          )
        )}
      </Modal>
    </div>
  );
}
