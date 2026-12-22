import { useEffect, useState } from 'react';
import {
  ScanLine,
  Clock,
  CheckCircle2,
  UserCheck,
  CalendarClock,
  RefreshCw,
  FilePenLine,
  History,
} from 'lucide-react';
import type { TeacherDashboardSummary } from '../types';
import type { NavRoute } from './AppShell';
import { apiRequest } from '../lib/api';
import {
  approvalColor,
  approvalLabel,
  attendanceStatusColor,
  formatTanggalIndonesia,
  formatTanggalPendek,
  tzLabel,
} from '../lib/format';
import { AlertBanner, EmptyState, PageHeader, PrimaryButton, SecondaryButton } from './ui';

export function TeacherDashboardView({
  onNavigate,
}: {
  onNavigate: (r: NavRoute) => void;
}) {
  const [data, setData] = useState<TeacherDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    try {
      const res = await apiRequest<TeacherDashboardSummary>('/api/dashboard/teacher');
      setData(res);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat dashboard guru.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title={data ? `Assalamu'alaikum, ${data.guru.namaLengkap}` : 'Dashboard Guru'}
        subtitle={
          data
            ? `${formatTanggalIndonesia(data.tanggalHariIni)} · ${data.waktuSekarang} ${tzLabel(data.timezone)}`
            : 'Memuat jadwal mengajar hari ini...'
        }
        actions={
          <>
            <SecondaryButton onClick={load} disabled={loading}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Segarkan
            </SecondaryButton>
            <PrimaryButton onClick={() => onNavigate('qr-scan')}>
              <ScanLine className="w-4 h-4" />
              Scan QR Absensi
            </PrimaryButton>
          </>
        }
      />

      {error && (
        <div className="mb-5">
          <AlertBanner type="error" message={error} onDismiss={() => setError('')} />
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-40 bg-white border border-zinc-200/80 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : data ? (
        <div className="space-y-8">
          {/* Today's Sessions as Separate Cards */}
          <section>
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-lg font-bold text-zinc-900">Jadwal Mengajar Hari Ini</h2>
                <p className="text-xs text-zinc-500 mt-0.5 tabular-nums">
                  {data.sesiHariIni.filter((s) => s.sudahAbsen).length} dari {data.sesiHariIni.length} sesi telah diabsen
                </p>
              </div>
            </div>

            {data.sesiHariIni.length === 0 ? (
              <EmptyState
                icon={<CalendarClock className="w-5 h-5" />}
                title="Tidak ada jadwal mengajar hari ini"
                description="Hubungi administrator TPQ jika jadwal Anda belum diatur atau terdapat penugasan badal."
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {data.sesiHariIni.map((s) => {
                  const att = s.attendance;
                  return (
                    <div
                      key={`${s.refType}:${s.refId}`}
                      className={`bg-white border rounded-2xl p-5 flex flex-col justify-between gap-4 ${
                        s.sudahAbsen ? 'border-emerald-200/80' : 'border-zinc-200/80'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs mb-2">
                          <span className={`font-medium ${s.jenis === 'Badal' ? 'text-lavender-700' : 'text-zinc-500'}`}>
                            {s.jenis === 'Badal' ? 'Penugasan Badal' : 'Reguler'}
                          </span>
                          <span className={`font-semibold ${s.sudahAbsen && att ? attendanceStatusColor(att.status) : 'text-amber-700'}`}>
                            {s.sudahAbsen && att ? att.status : 'Belum Absen'}
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-zinc-900">{s.programNama}</h3>
                        <div className="text-sm text-zinc-600 mt-0.5">Shift {s.shiftNama}</div>

                        <div className="mt-3 pt-3 border-t border-zinc-100 text-xs text-zinc-500 space-y-1">
                          <div className="flex items-center gap-1.5 font-mono tabular-nums">
                            <Clock className="w-3.5 h-3.5 text-zinc-400" />
                            <span>Mulai {s.jamMulai} · Toleransi {s.toleransiMenit} mnt</span>
                          </div>
                          {s.jenis === 'Badal' && s.guruDigantikanNama && (
                            <div className="flex items-center gap-1.5 text-lavender-700 font-medium">
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Menggantikan {s.guruDigantikanNama}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {s.sudahAbsen && att ? (
                        <div className="flex items-center gap-2 text-xs text-emerald-700 font-medium">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span className="tabular-nums">Tercatat pukul {att.waktuScan}</span>
                        </div>
                      ) : (
                        <PrimaryButton
                          onClick={() => onNavigate('qr-scan')}
                          className="w-full min-h-[40px] text-xs"
                        >
                          <ScanLine className="w-3.5 h-3.5" />
                          Scan QR Sesi Ini
                        </PrimaryButton>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Lower 3-column summary: History, Corrections, Badal */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Recent Attendance */}
            <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                  <History className="w-4 h-4 text-lavender-700" />
                  <span>Riwayat Terbaru</span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('history')}
                  className="text-xs font-medium text-lavender-700 hover:underline cursor-pointer"
                >
                  Semua
                </button>
              </div>
              {data.riwayatTerbaru.length === 0 ? (
                <p className="text-xs text-zinc-400 py-4">Belum ada riwayat absensi.</p>
              ) : (
                <div className="divide-y divide-zinc-100">
                  {data.riwayatTerbaru.slice(0, 5).map((a) => (
                    <div key={a.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-900 truncate">
                          {a.programNama} · {a.shiftNama}
                        </div>
                        <div className="text-zinc-500 tabular-nums mt-0.5">
                          {formatTanggalPendek(a.tanggal)} · {a.waktuScan} ({a.jenis})
                        </div>
                      </div>
                      <span className={`font-semibold shrink-0 ${attendanceStatusColor(a.status)}`}>
                        {a.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recent Corrections */}
            <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                  <FilePenLine className="w-4 h-4 text-lavender-700" />
                  <span>Pengajuan Koreksi</span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('corrections')}
                  className="text-xs font-medium text-lavender-700 hover:underline cursor-pointer"
                >
                  Kelola
                </button>
              </div>
              {data.koreksiTerbaru.length === 0 ? (
                <p className="text-xs text-zinc-400 py-4">Belum ada pengajuan koreksi.</p>
              ) : (
                <div className="divide-y divide-zinc-100">
                  {data.koreksiTerbaru.slice(0, 5).map((c) => (
                    <div key={c.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-900 truncate">
                          {c.programNama} · {c.shiftNama}
                        </div>
                        <div className="text-zinc-500 tabular-nums mt-0.5">
                          {formatTanggalPendek(c.tanggal)} · {c.statusDiajukan}
                        </div>
                      </div>
                      <span className={`font-semibold shrink-0 ${approvalColor(c.status)}`}>
                        {approvalLabel(c.status)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Badal Info */}
            <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                  <UserCheck className="w-4 h-4 text-lavender-700" />
                  <span>Penugasan Badal</span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('badal')}
                  className="text-xs font-medium text-lavender-700 hover:underline cursor-pointer"
                >
                  Detail
                </button>
              </div>
              {data.badalAktif.length === 0 ? (
                <p className="text-xs text-zinc-400 py-4">Tidak ada penugasan badal aktif.</p>
              ) : (
                <div className="divide-y divide-zinc-100">
                  {data.badalAktif.slice(0, 5).map((b) => (
                    <div key={b.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-900 truncate">
                          {b.programNama} · {b.shiftNama}
                        </div>
                        <div className="text-zinc-500 mt-0.5 truncate">
                          {b.berulangHarian ? 'Setiap Hari' : formatTanggalPendek(b.tanggal)} · ganti {b.guruDigantikanNama}
                        </div>
                      </div>
                      <span className={`font-semibold shrink-0 ${approvalColor(b.status)}`}>
                        {approvalLabel(b.status)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
