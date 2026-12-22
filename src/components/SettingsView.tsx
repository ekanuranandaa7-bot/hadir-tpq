import { useEffect, useRef, useState } from 'react';
import { Save, Download, Upload, Database } from 'lucide-react';
import type { AppSettings } from '../types';
import { apiRequest, getAuthToken } from '../lib/api';
import { AlertBanner, FieldLabel, PageHeader, PrimaryButton, SecondaryButton, SelectInput, TextInput } from './ui';

interface DbStats {
  storageFile: string;
  hasBackup: boolean;
  totalUsers: number;
  totalTeachers: number;
  totalPrograms: number;
  totalShifts: number;
  totalSchedules: number;
  totalAttendances: number;
  totalBadal: number;
  totalCorrections: number;
  totalAuditLogs: number;
}

export function SettingsView({
  settings,
  onUpdated,
}: {
  settings: AppSettings;
  onUpdated: (s: AppSettings) => void;
}) {
  const [namaInstansi, setNamaInstansi] = useState(settings.namaInstansi);
  const [subjudul, setSubjudul] = useState(settings.subjudul);
  const [timezone, setTimezone] = useState(settings.timezone);
  const [qrIntervalSeconds, setQrIntervalSeconds] = useState(settings.qrIntervalSeconds);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [stats, setStats] = useState<DbStats | null>(null);
  const [restoring, setRestoring] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  async function loadStats() {
    try {
      const s = await apiRequest<DbStats>('/api/backup/status');
      setStats(s);
    } catch {
      // Ignore silent stat fetch error
    }
  }

  useEffect(() => {
    void loadStats();
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await apiRequest<AppSettings>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          namaInstansi,
          subjudul,
          timezone,
          qrIntervalSeconds: Number(qrIntervalSeconds) || 300,
        }),
      });
      onUpdated(updated);
      setFeedback({ type: 'success', message: 'Pengaturan sistem berhasil disimpan.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleExportBackup() {
    setFeedback(null);
    try {
      const token = getAuthToken();
      const res = await fetch('/api/backup/export', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        throw new Error('Gagal mengunduh cadangan database.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const disposition = res.headers.get('content-disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/);
      a.download = match ? match[1] : 'backup-hadir-tpq.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedback({ type: 'success', message: 'File cadangan database berhasil diunduh.' });
      await loadStats();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal mengunduh cadangan.' });
    }
  }

  function handleRestoreFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    const reader = new FileReader();
    reader.onload = async () => {
      setRestoring(true);
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const res = await apiRequest<{ ok: boolean; stats: DbStats; settings: AppSettings }>(
          '/api/backup/restore',
          {
            method: 'POST',
            body: JSON.stringify({ data: parsed }),
          }
        );
        setStats(res.stats);
        onUpdated(res.settings);
        setNamaInstansi(res.settings.namaInstansi);
        setSubjudul(res.settings.subjudul);
        setTimezone(res.settings.timezone);
        setQrIntervalSeconds(res.settings.qrIntervalSeconds);
        setFeedback({ type: 'success', message: 'Database berhasil dipulihkan dari file cadangan.' });
      } catch (err) {
        setFeedback({
          type: 'error',
          message: err instanceof Error ? err.message : 'File cadangan JSON tidak valid.',
        });
      } finally {
        setRestoring(false);
        if (fileRef.current) fileRef.current.value = '';
      }
    };
    reader.readAsText(file);
  }

  return (
    <div className="animate-fade-in max-w-2xl space-y-6">
      <PageHeader
        title="Pengaturan Sistem"
        subtitle="Sesuaikan zona waktu operasional TPQ, durasi pergantian QR Code, serta cadangan database permanen."
      />

      {feedback && (
        <AlertBanner
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      <form onSubmit={handleSave} className="bg-white border border-zinc-200/80 rounded-2xl p-6 space-y-5">
        <div>
          <FieldLabel required>Nama Instansi</FieldLabel>
          <TextInput
            value={namaInstansi}
            onChange={(e) => setNamaInstansi(e.target.value)}
            required
          />
        </div>
        <div>
          <FieldLabel required>Subjudul Aplikasi</FieldLabel>
          <TextInput
            value={subjudul}
            onChange={(e) => setSubjudul(e.target.value)}
            required
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <FieldLabel required>Zona Waktu Absensi</FieldLabel>
            <SelectInput value={timezone} onChange={(e) => setTimezone(e.target.value)}>
              <option value="Asia/Jakarta">WIB — Asia/Jakarta</option>
              <option value="Asia/Makassar">WITA — Asia/Makassar</option>
              <option value="Asia/Jayapura">WIT — Asia/Jayapura</option>
            </SelectInput>
          </div>
          <div>
            <FieldLabel required>Interval Pergantian QR (Detik)</FieldLabel>
            <TextInput
              type="number"
              min={30}
              max={600}
              value={qrIntervalSeconds}
              onChange={(e) => setQrIntervalSeconds(Number(e.target.value) || 300)}
              required
            />
            <p className="text-xs text-zinc-400 mt-1">Default: 300 detik / 5 menit (rentang 30–600 detik).</p>
          </div>
        </div>
        <div className="pt-2 flex justify-end">
          <PrimaryButton type="submit" disabled={saving}>
            <Save className="w-4 h-4" />
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </PrimaryButton>
        </div>
      </form>

      {/* Database Persistence & Backup Card */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-lavender-50 text-lavender-700 flex items-center justify-center shrink-0">
            <Database className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-zinc-900">Penyimpanan &amp; Cadangan Database</h2>
            <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
              Seluruh data user, guru, jadwal, absensi, badal, dan koreksi disimpan permanen di disk server dengan penulisan atomik serta cadangan otomatis sebelum setiap perubahan.
            </p>
          </div>
        </div>

        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-zinc-100">
            <div>
              <div className="text-xs text-zinc-500">Guru</div>
              <div className="text-lg font-bold tabular-nums text-zinc-900">{stats.totalTeachers}</div>
            </div>
            <div>
              <div className="text-xs text-zinc-500">Jadwal</div>
              <div className="text-lg font-bold tabular-nums text-zinc-900">{stats.totalSchedules}</div>
            </div>
            <div>
              <div className="text-xs text-zinc-500">Absensi</div>
              <div className="text-lg font-bold tabular-nums text-zinc-900">{stats.totalAttendances}</div>
            </div>
            <div>
              <div className="text-xs text-zinc-500">Cadangan Otomatis</div>
              <div className={`text-sm font-semibold mt-1 ${stats.hasBackup ? 'text-emerald-700' : 'text-zinc-500'}`}>
                {stats.hasBackup ? 'Tersedia' : 'Siap saat ubah data'}
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <SecondaryButton type="button" onClick={handleExportBackup}>
            <Download className="w-4 h-4" />
            Unduh Backup JSON
          </SecondaryButton>
          <label className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-white hover:bg-zinc-50 text-zinc-700 border border-zinc-200 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap">
            <Upload className="w-4 h-4" />
            <span>{restoring ? 'Memulihkan...' : 'Pulihkan dari Backup'}</span>
            <input
              ref={fileRef}
              type="file"
              accept=".json"
              onChange={handleRestoreFile}
              disabled={restoring}
              className="sr-only"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
