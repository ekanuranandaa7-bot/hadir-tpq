import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import type { AttendanceRecord } from '../types';
import { apiRequest } from '../lib/api';
import { attendanceStatusColor, formatTanggalPendek } from '../lib/format';
import { EmptyState, PageHeader, SelectInput } from './ui';

export function TeacherHistoryView() {
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterKind, setFilterKind] = useState<'semua' | 'Reguler' | 'Badal'>('semua');

  useEffect(() => {
    apiRequest<AttendanceRecord[]>('/api/attendance')
      .then(setRecords)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const filtered = records.filter((r) => filterKind === 'semua' || r.jenis === filterKind);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Riwayat Kehadiran"
        subtitle="Seluruh catatan absensi sesi reguler dan penugasan badal Anda."
        actions={
          <div className="w-40">
            <SelectInput
              value={filterKind}
              onChange={(e) => setFilterKind(e.target.value as 'semua' | 'Reguler' | 'Badal')}
            >
              <option value="semua">Semua Jenis</option>
              <option value="Reguler">Reguler</option>
              <option value="Badal">Badal</option>
            </SelectInput>
          </div>
        }
      />

      {loading ? (
        <div className="bg-white border border-zinc-200/80 rounded-2xl p-6 space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 bg-zinc-100 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<History className="w-5 h-5" />}
          title="Belum ada riwayat kehadiran"
          description="Catatan absensi Anda akan muncul otomatis setelah melakukan Scan QR."
        />
      ) : (
        <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-zinc-200/80 bg-zinc-50/70 text-xs font-medium text-zinc-500">
                  <th className="py-3 px-4 whitespace-nowrap">Tanggal</th>
                  <th className="py-3 px-4 whitespace-nowrap">Program &amp; Sesi</th>
                  <th className="py-3 px-4 whitespace-nowrap">Jenis</th>
                  <th className="py-3 px-4 whitespace-nowrap">Waktu Scan</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filtered.map((a) => (
                  <tr key={a.id} className="hover:bg-lavender-50/30">
                    <td className="py-3 px-4 text-xs tabular-nums text-zinc-700 whitespace-nowrap">
                      {a.hari}, {formatTanggalPendek(a.tanggal)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-medium text-zinc-900">{a.programNama}</div>
                      <div className="text-xs text-lavender-700">{a.shiftNama}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-600 whitespace-nowrap">
                      {a.jenis}
                      {a.guruDigantikanNama && (
                        <div className="text-lavender-700">ganti {a.guruDigantikanNama}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-zinc-700 whitespace-nowrap">
                      {a.waktuScan}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`text-xs font-semibold ${attendanceStatusColor(a.status)}`}>
                        {a.status}
                        {a.menitTerlambat > 0 ? ` (${a.menitTerlambat} mnt)` : ''}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-500">{a.keterangan}</td>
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
