import { useEffect, useState } from 'react';
import { Search, History } from 'lucide-react';
import type { AuditLog } from '../types';
import { apiRequest } from '../lib/api';
import { EmptyState, PageHeader, TextInput } from './ui';

export function AuditLogsView() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  async function load(q = '') {
    setLoading(true);
    try {
      const qs = q.trim() ? `?search=${encodeURIComponent(q.trim())}` : '';
      const data = await apiRequest<AuditLog[]>(`/api/audit-logs${qs}`);
      setLogs(data);
    } catch {
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load('');
  }, []);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Riwayat Aktivitas (Audit Log)"
        subtitle="Catatan otomatis seluruh login, perubahan data guru, jadwal, absensi QR, badal, dan koreksi."
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load(search);
        }}
        className="relative max-w-md mb-5"
      >
        <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <TextInput
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            void load(e.target.value);
          }}
          placeholder="Cari nama pengguna, aksi, atau detail..."
          className="pl-10"
        />
      </form>

      {loading ? (
        <div className="bg-white border border-zinc-200/80 rounded-2xl p-6 space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-10 bg-zinc-100 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : logs.length === 0 ? (
        <EmptyState
          icon={<History className="w-5 h-5" />}
          title="Tidak ada riwayat aktivitas"
          description="Belum ada log aktivitas yang sesuai dengan pencarian."
        />
      ) : (
        <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-zinc-200/80 bg-zinc-50/70 text-xs font-medium text-zinc-500">
                  <th className="py-3 px-4 whitespace-nowrap">Waktu</th>
                  <th className="py-3 px-4 whitespace-nowrap">Aktor</th>
                  <th className="py-3 px-4 whitespace-nowrap">Aksi</th>
                  <th className="py-3 px-4 whitespace-nowrap">Modul</th>
                  <th className="py-3 px-4">Rincian Perubahan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {logs.map((l) => (
                  <tr key={l.id} className="hover:bg-lavender-50/30">
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-zinc-500 whitespace-nowrap">
                      {l.tanggal} · {l.waktu}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-zinc-900 whitespace-nowrap">
                      {l.actorNama}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-lavender-700 whitespace-nowrap">
                      {l.aksi}
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-600 whitespace-nowrap">
                      {l.entitas}
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-600">{l.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
