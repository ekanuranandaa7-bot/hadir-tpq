import { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from 'recharts';
import { QrCode, ArrowRight, RefreshCw } from 'lucide-react';
import type { AdminDashboardSummary } from '../types';
import type { NavRoute } from './AppShell';
import { apiRequest } from '../lib/api';
import { formatTanggalIndonesia, tzLabel } from '../lib/format';
import { AlertBanner, PageHeader, PrimaryButton, SecondaryButton } from './ui';

export function AdminDashboardView({
  onNavigate,
}: {
  onNavigate: (r: NavRoute) => void;
}) {
  const [data, setData] = useState<AdminDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    try {
      const res = await apiRequest<AdminDashboardSummary>('/api/dashboard/admin');
      setData(res);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat ringkasan dashboard.');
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
        title="Dashboard Administrator"
        subtitle={
          data
            ? `${formatTanggalIndonesia(data.tanggalHariIni)} · Waktu server ${data.waktuSekarang} ${tzLabel(data.timezone)}`
            : 'Memuat ringkasan kehadiran TPQ Al-Hijrah...'
        }
        actions={
          <>
            <SecondaryButton onClick={load} disabled={loading}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Muat Ulang
            </SecondaryButton>
            <PrimaryButton onClick={() => onNavigate('qr-display')}>
              <QrCode className="w-4 h-4" />
              Buka Layar QR TPQ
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
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white border border-zinc-200/80 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : data ? (
        <>
          {/* KPI Summary Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-5">
            <StatTile
              label="Total Guru Aktif"
              value={data.totalGuruAktif}
              sub="Akun aktif terdaftar"
              onClick={() => onNavigate('teachers')}
            />
            <StatTile
              label="Sesi Sudah Diabsen"
              value={data.sesiSudahDiabsenHariIni}
              sub={`dari ${data.totalSesiTerjadwalHariIni} sesi hari ini`}
              accent="lavender"
              onClick={() => onNavigate('recap')}
            />
            <StatTile
              label="Guru Sudah Hadir"
              value={data.guruSudahHadirHariIni}
              sub="Tepat waktu hari ini"
              accent="emerald"
            />
            <StatTile
              label="Guru Terlambat"
              value={data.guruTerlambatHariIni}
              sub="Melewati toleransi"
              accent="amber"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            <StatTile
              label="Guru Belum Absen"
              value={data.guruBelumAbsenHariIni}
              sub="Terjadwal hari ini, belum scan"
              onClick={() => onNavigate('schedules')}
            />
            <StatTile
              label="Badal Menunggu"
              value={data.badalMenunggu}
              sub="Menunggu persetujuan admin"
              accent={data.badalMenunggu > 0 ? 'amber' : undefined}
              onClick={() => onNavigate('badal')}
            />
            <StatTile
              label="Koreksi Menunggu"
              value={data.koreksiMenunggu}
              sub="Menunggu tinjauan admin"
              accent={data.koreksiMenunggu > 0 ? 'amber' : undefined}
              onClick={() => onNavigate('corrections')}
            />
          </div>

          {/* Chart & Quick Setup */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 mb-6 items-stretch">
            <div className="lg:col-span-8 bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-base font-semibold text-zinc-900">
                    Grafik Kehadiran 7 Hari Terakhir
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Jumlah sesi Hadir, Terlambat, Izin, dan Sakit per hari
                  </p>
                </div>
              </div>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.grafik7Hari} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f1f4" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#71717a' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#71717a' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid #e4e4e7',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.06)',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="hadir" name="Hadir" fill="#7c3aed" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="terlambat" name="Terlambat" fill="#d97706" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="izin" name="Izin" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="sakit" name="Sakit" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-4 bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6 flex flex-col justify-between">
              <div>
                <h2 className="text-base font-semibold text-zinc-900">Ringkasan Hari Ini</h2>
                <p className="text-xs text-zinc-500 mt-0.5 mb-5">Distribusi status sesi berjalan</p>
                <div className="space-y-3">
                  {data.distribusiHariIni.map((item) => {
                    const total = Math.max(
                      1,
                      data.distribusiHariIni.reduce((acc, x) => acc + x.value, 0)
                    );
                    const pct = Math.round((item.value / total) * 100);
                    return (
                      <div key={item.name}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="font-medium text-zinc-700">{item.name}</span>
                          <span className="font-mono tabular-nums text-zinc-500">
                            {item.value}
                          </span>
                        </div>
                        <div className="h-2 bg-zinc-100 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${item.value > 0 ? Math.max(6, pct) : 0}%`, backgroundColor: item.fill }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-5 mt-5 border-t border-zinc-100 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('teachers')}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium text-zinc-700 hover:bg-lavender-50 hover:text-lavender-800 transition-colors cursor-pointer"
                >
                  <span>Kelola Data Guru</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('schedules')}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium text-zinc-700 hover:bg-lavender-50 hover:text-lavender-800 transition-colors cursor-pointer"
                >
                  <span>Atur Jadwal Mengajar</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Recent Activity Log Table */}
          <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-zinc-900">Aktivitas Terbaru</h2>
                <p className="text-xs text-zinc-500 mt-0.5">Rekam jejak operasional terbaru sistem</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('audit')}
                className="text-xs font-medium text-lavender-700 hover:underline whitespace-nowrap cursor-pointer"
              >
                Lihat Semua
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-zinc-100 bg-zinc-50/70 text-xs font-medium text-zinc-500">
                    <th className="py-2.5 px-5 whitespace-nowrap">Waktu</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Pengguna</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Modul</th>
                    <th className="py-2.5 px-5">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {data.aktivitasTerbaru.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-sm text-zinc-400">
                        Belum ada aktivitas tercatat.
                      </td>
                    </tr>
                  ) : (
                    data.aktivitasTerbaru.map((log) => (
                      <tr key={log.id} className="hover:bg-lavender-50/30">
                        <td className="py-2.5 px-5 font-mono text-xs tabular-nums text-zinc-500 whitespace-nowrap">
                          {log.tanggal} · {log.waktu}
                        </td>
                        <td className="py-2.5 px-4 text-xs font-medium text-zinc-900 whitespace-nowrap">
                          {log.actorNama}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-lavender-700 whitespace-nowrap">
                          {log.entitas}
                        </td>
                        <td className="py-2.5 px-5 text-xs text-zinc-600">{log.detail}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function StatTile({
  label,
  value,
  sub,
  accent,
  onClick,
}: {
  label: string;
  value: number;
  sub: string;
  accent?: 'lavender' | 'emerald' | 'amber';
  onClick?: () => void;
}) {
  const numClass =
    accent === 'lavender'
      ? 'text-lavender-700'
      : accent === 'emerald'
      ? 'text-emerald-700'
      : accent === 'amber'
      ? 'text-amber-700'
      : 'text-zinc-900';

  const inner = (
    <>
      <div className="text-xs font-medium text-zinc-500">{label}</div>
      <div className={`text-3xl font-bold tabular-nums mt-2 tracking-tight ${numClass}`}>
        {value}
      </div>
      <div className="text-xs text-zinc-400 mt-1">{sub}</div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="text-left bg-white border border-zinc-200/80 hover:border-lavender-300 rounded-2xl p-5 transition-colors cursor-pointer"
      >
        {inner}
      </button>
    );
  }
  return (
    <div className="bg-white border border-zinc-200/80 rounded-2xl p-5">
      {inner}
    </div>
  );
}
