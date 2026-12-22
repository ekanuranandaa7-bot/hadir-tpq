import { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  FileSpreadsheet,
  FileText,
  Printer,
  Plus,
  BarChart3,
} from 'lucide-react';
import type {
  AttendanceKind,
  AttendanceStatus,
  Program,
  RecapResponse,
  Shift,
  UserPublic,
} from '../types';
import { apiRequest } from '../lib/api';
import { attendanceStatusColor, formatTanggalPendek, getTodayIsoLocal } from '../lib/format';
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

export function RecapView({ timezone }: { timezone: string }) {
  const [periode, setPeriode] = useState<'harian' | 'mingguan' | 'bulanan'>('bulanan');
  const [date, setDate] = useState(getTodayIsoLocal(timezone));
  const [guruId, setGuruId] = useState('');
  const [programId, setProgramId] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [jenisTab, setJenisTab] = useState<AttendanceKind>('Reguler');
  const [modeTab, setModeTab] = useState<'sesi' | 'hari' | 'detail'>('sesi');

  const [teachers, setTeachers] = useState<UserPublic[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [recap, setRecap] = useState<RecapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Manual attendance entry modal (Izin / Sakit / Tidak Hadir / Hadir / Terlambat)
  const [manualOpen, setManualOpen] = useState(false);
  const [mGuruId, setMGuruId] = useState('');
  const [mProgramId, setMProgramId] = useState('');
  const [mShiftId, setMShiftId] = useState('');
  const [mTanggal, setMTanggal] = useState(getTodayIsoLocal(timezone));
  const [mJenis, setMJenis] = useState<AttendanceKind>('Reguler');
  const [mStatus, setMStatus] = useState<AttendanceStatus>('Izin');
  const [mKet, setMKet] = useState('');
  const [mSaving, setMSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      apiRequest<UserPublic[]>('/api/teachers'),
      apiRequest<Program[]>('/api/programs'),
      apiRequest<Shift[]>('/api/shifts'),
    ])
      .then(([t, p, s]) => {
        setTeachers(t);
        setPrograms(p);
        setShifts(s);
      })
      .catch(() => {});
  }, []);

  async function loadRecap() {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ periode, date });
      if (guruId) qs.set('guruId', guruId);
      if (programId) qs.set('programId', programId);
      if (shiftId) qs.set('shiftId', shiftId);
      if (statusFilter) qs.set('status', statusFilter);
      const data = await apiRequest<RecapResponse>(`/api/recap?${qs.toString()}`);
      setRecap(data);
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal memuat rekap.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadRecap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periode, date, guruId, programId, shiftId, statusFilter]);

  function openManual() {
    setMGuruId(teachers[0]?.id || '');
    setMProgramId(programs[0]?.id || '');
    setMShiftId(shifts[0]?.id || '');
    setMTanggal(getTodayIsoLocal(timezone));
    setMJenis('Reguler');
    setMStatus('Izin');
    setMKet('');
    setManualOpen(true);
  }

  async function saveManual(e: React.FormEvent) {
    e.preventDefault();
    setMSaving(true);
    try {
      await apiRequest('/api/attendance/manual', {
        method: 'POST',
        body: JSON.stringify({
          guruId: mGuruId,
          programId: mProgramId,
          shiftId: mShiftId,
          tanggal: mTanggal,
          jenis: mJenis,
          status: mStatus,
          keterangan: mKet,
        }),
      });
      setFeedback({ type: 'success', message: 'Status kehadiran berhasil dicatat.' });
      setManualOpen(false);
      await loadRecap();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Gagal mencatat status.' });
    } finally {
      setMSaving(false);
    }
  }

  function exportExcel(format: 'xlsx' | 'csv') {
    if (!recap) return;
    const wb = XLSX.utils.book_new();

    const makeSesiSheet = (rows: typeof recap.rekapSesiReguler) =>
      XLSX.utils.json_to_sheet(
        rows.map((r) => ({
          ID_Guru: r.guruCode,
          Nama_Guru: r.guruNama,
          Jenis: r.jenis,
          Sesi_Hadir: r.hadir,
          Sesi_Terlambat: r.terlambat,
          Sesi_Izin: r.izin,
          Sesi_Sakit: r.sakit,
          Sesi_Tidak_Hadir: r.tidakHadir,
          Total_Tercatat: r.totalSesi,
          Total_Terjadwal: r.totalTerjadwal,
        }))
      );

    const makeHariSheet = (rows: typeof recap.rekapHariReguler) =>
      XLSX.utils.json_to_sheet(
        rows.map((r) => ({
          ID_Guru: r.guruCode,
          Nama_Guru: r.guruNama,
          Jenis: r.jenis,
          Total_Hari_Masuk: r.hariTotalMasuk,
          Hari_Hadir: r.hariHadir,
          Hari_Terlambat: r.hariTerlambat,
          Hari_Izin: r.hariIzin,
          Hari_Sakit: r.hariSakit,
          Hari_Tidak_Hadir: r.hariTidakHadir,
        }))
      );

    if (format === 'csv') {
      const sheet =
        modeTab === 'sesi'
          ? makeSesiSheet(jenisTab === 'Reguler' ? recap.rekapSesiReguler : recap.rekapSesiBadal)
          : makeHariSheet(jenisTab === 'Reguler' ? recap.rekapHariReguler : recap.rekapHariBadal);
      XLSX.utils.book_append_sheet(wb, sheet, 'Rekap');
      XLSX.writeFile(wb, `rekap-absensi-${jenisTab.toLowerCase()}-${recap.startDate}.csv`, {
        bookType: 'csv',
      });
      return;
    }

    XLSX.utils.book_append_sheet(wb, makeSesiSheet(recap.rekapSesiReguler), 'Sesi Reguler');
    XLSX.utils.book_append_sheet(wb, makeHariSheet(recap.rekapHariReguler), 'Hari Reguler');
    XLSX.utils.book_append_sheet(wb, makeSesiSheet(recap.rekapSesiBadal), 'Sesi Badal');
    XLSX.utils.book_append_sheet(wb, makeHariSheet(recap.rekapHariBadal), 'Hari Badal');
    XLSX.writeFile(wb, `rekap-hadir-tpq-${recap.startDate}_sd_${recap.endDate}.xlsx`);
  }

  function exportPdf() {
    if (!recap) return;
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.setFontSize(14);
    doc.text('HADIR TPQ — Rekap Absensi Guru TPQ Al-Hijrah', 14, 15);
    doc.setFontSize(10);
    doc.text(
      `Periode: ${recap.periode.toUpperCase()} (${recap.startDate} s.d. ${recap.endDate}) · Jenis: ${jenisTab}`,
      14,
      22
    );

    if (modeTab === 'sesi') {
      const rows = jenisTab === 'Reguler' ? recap.rekapSesiReguler : recap.rekapSesiBadal;
      autoTable(doc, {
        startY: 28,
        head: [['ID', 'Nama Guru', 'Hadir', 'Terlambat', 'Izin', 'Sakit', 'Tidak Hadir', 'Total']],
        body: rows.map((r) => [
          r.guruCode,
          r.guruNama,
          r.hadir,
          r.terlambat,
          r.izin,
          r.sakit,
          r.tidakHadir,
          r.totalSesi,
        ]),
        headStyles: { fillColor: [109, 40, 217] },
      });
    } else if (modeTab === 'hari') {
      const rows = jenisTab === 'Reguler' ? recap.rekapHariReguler : recap.rekapHariBadal;
      autoTable(doc, {
        startY: 28,
        head: [['ID', 'Nama Guru', 'Total Hari Masuk', 'Hari Hadir', 'Hari Terlambat', 'Izin', 'Sakit', 'Tidak Hadir']],
        body: rows.map((r) => [
          r.guruCode,
          r.guruNama,
          r.hariTotalMasuk,
          r.hariHadir,
          r.hariTerlambat,
          r.hariIzin,
          r.hariSakit,
          r.hariTidakHadir,
        ]),
        headStyles: { fillColor: [109, 40, 217] },
      });
    } else {
      const rows = jenisTab === 'Reguler' ? recap.detailReguler : recap.detailBadal;
      autoTable(doc, {
        startY: 28,
        head: [['Tanggal', 'Nama Guru', 'Program', 'Shift', 'Jam Scan', 'Status', 'Keterangan']],
        body: rows.map((r) => [
          r.tanggal,
          r.guruNama || '-',
          r.programNama || '-',
          r.shiftNama || '-',
          r.waktuScan,
          r.status,
          r.guruDigantikanNama ? `Badal: ${r.guruDigantikanNama}` : r.keterangan,
        ]),
        headStyles: { fillColor: [109, 40, 217] },
      });
    }

    doc.save(`rekap-hadir-tpq-${jenisTab.toLowerCase()}-${recap.startDate}.pdf`);
  }

  const sesiRows = recap
    ? jenisTab === 'Reguler'
      ? recap.rekapSesiReguler
      : recap.rekapSesiBadal
    : [];
  const dayRows = recap
    ? jenisTab === 'Reguler'
      ? recap.rekapHariReguler
      : recap.rekapHariBadal
    : [];
  const detailRows = recap
    ? jenisTab === 'Reguler'
      ? recap.detailReguler
      : recap.detailBadal
    : [];

  return (
    <div className="animate-fade-in">
      <div className="print-only mb-4">
        <h1 className="text-xl font-bold">HADIR TPQ — Rekap Absensi Guru TPQ Al-Hijrah</h1>
        <p className="text-sm">
          Periode: {recap ? `${recap.startDate} s.d. ${recap.endDate}` : '-'} · Jenis: {jenisTab}
        </p>
      </div>

      <div className="no-print">
        <PageHeader
          title="Rekap Absensi"
          subtitle="Pisahkan rekap guru reguler & guru badal. Pilih mode per sesi atau per hari tanpa penggandaan hari."
          actions={
            <>
              <SecondaryButton onClick={openManual} disabled={teachers.length === 0}>
                <Plus className="w-4 h-4" />
                Catat Status Manual
              </SecondaryButton>
              <SecondaryButton onClick={() => exportExcel('csv')} disabled={!recap}>
                CSV
              </SecondaryButton>
              <SecondaryButton onClick={() => exportExcel('xlsx')} disabled={!recap}>
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                Excel
              </SecondaryButton>
              <SecondaryButton onClick={exportPdf} disabled={!recap}>
                <FileText className="w-4 h-4 text-rose-600" />
                PDF
              </SecondaryButton>
              <PrimaryButton onClick={() => window.print()}>
                <Printer className="w-4 h-4" />
                Cetak
              </PrimaryButton>
            </>
          }
        />
      </div>

      {feedback && (
        <div className="mb-5 no-print">
          <AlertBanner
            type={feedback.type}
            message={feedback.message}
            onDismiss={() => setFeedback(null)}
          />
        </div>
      )}

      {/* Filters */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl p-4 mb-5 no-print">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <SelectInput value={periode} onChange={(e) => setPeriode(e.target.value as 'harian' | 'mingguan' | 'bulanan')}>
            <option value="harian">Harian</option>
            <option value="mingguan">Mingguan</option>
            <option value="bulanan">Bulanan</option>
          </SelectInput>
          <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <SelectInput value={guruId} onChange={(e) => setGuruId(e.target.value)}>
            <option value="">Semua Guru</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>{t.namaLengkap}</option>
            ))}
          </SelectInput>
          <SelectInput value={programId} onChange={(e) => setProgramId(e.target.value)}>
            <option value="">Semua Program</option>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>{p.nama}</option>
            ))}
          </SelectInput>
          <SelectInput value={shiftId} onChange={(e) => setShiftId(e.target.value)}>
            <option value="">Semua Shift</option>
            {shifts.map((s) => (
              <option key={s.id} value={s.id}>{s.nama}</option>
            ))}
          </SelectInput>
          <SelectInput value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">Semua Status</option>
            <option value="Hadir">Hadir</option>
            <option value="Terlambat">Terlambat</option>
            <option value="Izin">Izin</option>
            <option value="Sakit">Sakit</option>
            <option value="Tidak Hadir">Tidak Hadir</option>
          </SelectInput>
        </div>
        {recap && (
          <div className="mt-3 text-xs text-zinc-500 tabular-nums">
            Rentang laporan: <span className="font-medium text-zinc-800">{formatTanggalPendek(recap.startDate)}</span> s.d.{' '}
            <span className="font-medium text-zinc-800">{formatTanggalPendek(recap.endDate)}</span>
          </div>
        )}
      </div>

      {/* Kind & Mode Switchers */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5 no-print">
        <div className="inline-flex p-1 bg-zinc-100 rounded-xl">
          {(['Reguler', 'Badal'] as AttendanceKind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setJenisTab(k)}
              className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                jenisTab === k ? 'bg-white text-lavender-800 shadow-xs' : 'text-zinc-600'
              }`}
            >
              Guru {k}
            </button>
          ))}
        </div>

        <div className="inline-flex p-1 bg-zinc-100 rounded-xl">
          <button
            type="button"
            onClick={() => setModeTab('sesi')}
            className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              modeTab === 'sesi' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
            }`}
          >
            A. Per Sesi
          </button>
          <button
            type="button"
            onClick={() => setModeTab('hari')}
            className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              modeTab === 'hari' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
            }`}
          >
            B. Per Hari
          </button>
          <button
            type="button"
            onClick={() => setModeTab('detail')}
            className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              modeTab === 'detail' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
            }`}
          >
            Rincian Log
          </button>
        </div>
      </div>

      {/* Data Tables */}
      {loading ? (
        <div className="bg-white border border-zinc-200/80 rounded-2xl p-6 space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 bg-zinc-100 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : modeTab === 'sesi' ? (
        sesiRows.length === 0 ? (
          <EmptyState
            icon={<BarChart3 className="w-5 h-5" />}
            title={`Belum ada data rekap ${jenisTab}`}
            description="Tidak ada jadwal maupun catatan kehadiran sesuai filter periode yang dipilih."
          />
        ) : (
          <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-zinc-200/80 bg-zinc-50/70 text-xs font-medium text-zinc-500">
                    <th className="py-3 px-4 whitespace-nowrap">ID</th>
                    <th className="py-3 px-4 whitespace-nowrap">Nama Guru</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Hadir</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Terlambat</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Izin</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Sakit</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Tidak Hadir</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Total Sesi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {sesiRows.map((r) => (
                    <tr key={r.guruId} className="hover:bg-lavender-50/30">
                      <td className="py-3 px-4 font-mono text-xs text-zinc-500">{r.guruCode}</td>
                      <td className="py-3 px-4 font-medium text-zinc-900">{r.guruNama}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">{r.hadir}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700 font-semibold">{r.terlambat}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-blue-700">{r.izin}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-sky-700">{r.sakit}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-rose-700">{r.tidakHadir}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-zinc-900">
                        {r.totalSesi}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : modeTab === 'hari' ? (
        dayRows.length === 0 ? (
          <EmptyState
            icon={<BarChart3 className="w-5 h-5" />}
            title={`Belum ada rekap harian ${jenisTab}`}
            description="Rekap per hari menghitung hari unik guru hadir tanpa menggandakan hari meski mengajar banyak sesi."
          />
        ) : (
          <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-zinc-200/80 bg-zinc-50/70 text-xs font-medium text-zinc-500">
                    <th className="py-3 px-4 whitespace-nowrap">ID</th>
                    <th className="py-3 px-4 whitespace-nowrap">Nama Guru</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Total Hari Masuk</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Hari Hadir</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Hari Terlambat</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Hari Izin</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Hari Sakit</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Hari Tanpa Ket.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {dayRows.map((r) => (
                    <tr key={r.guruId} className="hover:bg-lavender-50/30">
                      <td className="py-3 px-4 font-mono text-xs text-zinc-500">{r.guruCode}</td>
                      <td className="py-3 px-4 font-medium text-zinc-900">{r.guruNama}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-lavender-800">{r.hariTotalMasuk}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">{r.hariHadir}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">{r.hariTerlambat}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-blue-700">{r.hariIzin}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-sky-700">{r.hariSakit}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-rose-700">{r.hariTidakHadir}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : detailRows.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="w-5 h-5" />}
          title={`Tidak ada rincian absensi ${jenisTab}`}
          description="Belum ada log kehadiran yang sesuai dengan filter."
        />
      ) : (
        <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-zinc-200/80 bg-zinc-50/70 text-xs font-medium text-zinc-500">
                  <th className="py-3 px-4 whitespace-nowrap">Tanggal</th>
                  <th className="py-3 px-4 whitespace-nowrap">Guru</th>
                  <th className="py-3 px-4 whitespace-nowrap">Program &amp; Shift</th>
                  <th className="py-3 px-4 whitespace-nowrap">Waktu Scan</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {detailRows.map((a) => (
                  <tr key={a.id} className="hover:bg-lavender-50/30">
                    <td className="py-3 px-4 text-xs tabular-nums text-zinc-700 whitespace-nowrap">
                      {formatTanggalPendek(a.tanggal)}
                    </td>
                    <td className="py-3 px-4 font-medium text-zinc-900 whitespace-nowrap">{a.guruNama}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="text-zinc-900">{a.programNama}</div>
                      <div className="text-xs text-lavender-700">{a.shiftNama}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-zinc-600 whitespace-nowrap">
                      {a.waktuScan}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`text-xs font-semibold ${attendanceStatusColor(a.status)}`}>
                        {a.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-500">
                      {a.guruDigantikanNama ? `Menggantikan ${a.guruDigantikanNama} · ` : ''}
                      {a.keterangan}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Manual Status Entry Modal */}
      <Modal
        open={manualOpen}
        title="Catat Status Kehadiran Manual"
        subtitle="Gunakan untuk mencatat Izin, Sakit, Tidak Hadir, atau pembaruan langsung oleh admin."
        onClose={() => setManualOpen(false)}
      >
        <form onSubmit={saveManual} className="space-y-4">
          <div>
            <FieldLabel required>Guru</FieldLabel>
            <SelectInput value={mGuruId} onChange={(e) => setMGuruId(e.target.value)} required>
              <option value="">-- Pilih Guru --</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>{t.namaLengkap}</option>
              ))}
            </SelectInput>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel required>Program</FieldLabel>
              <SelectInput value={mProgramId} onChange={(e) => setMProgramId(e.target.value)} required>
                {programs.map((p) => (
                  <option key={p.id} value={p.id}>{p.nama}</option>
                ))}
              </SelectInput>
            </div>
            <div>
              <FieldLabel required>Shift / Sesi</FieldLabel>
              <SelectInput value={mShiftId} onChange={(e) => setMShiftId(e.target.value)} required>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>{s.nama}</option>
                ))}
              </SelectInput>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <FieldLabel required>Tanggal</FieldLabel>
              <TextInput type="date" value={mTanggal} onChange={(e) => setMTanggal(e.target.value)} required />
            </div>
            <div>
              <FieldLabel>Jenis</FieldLabel>
              <SelectInput value={mJenis} onChange={(e) => setMJenis(e.target.value as AttendanceKind)}>
                <option value="Reguler">Reguler</option>
                <option value="Badal">Badal</option>
              </SelectInput>
            </div>
            <div>
              <FieldLabel required>Status</FieldLabel>
              <SelectInput value={mStatus} onChange={(e) => setMStatus(e.target.value as AttendanceStatus)}>
                <option value="Hadir">Hadir</option>
                <option value="Terlambat">Terlambat</option>
                <option value="Izin">Izin</option>
                <option value="Sakit">Sakit</option>
                <option value="Tidak Hadir">Tidak Hadir</option>
              </SelectInput>
            </div>
          </div>
          <div>
            <FieldLabel>Keterangan</FieldLabel>
            <TextInput
              value={mKet}
              onChange={(e) => setMKet(e.target.value)}
              placeholder="Contoh: Surat izin diterima"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setManualOpen(false)}>Batal</SecondaryButton>
            <PrimaryButton type="submit" disabled={mSaving}>
              {mSaving ? 'Menyimpan...' : 'Simpan Status'}
            </PrimaryButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}
