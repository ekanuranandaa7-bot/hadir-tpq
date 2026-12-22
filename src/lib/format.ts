import type { AttendanceStatus, ApprovalStatus, DayName } from '../types';

export const ALL_DAYS: DayName[] = [
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
  'Minggu',
];

export function formatTanggalIndonesia(tanggal: string): string {
  if (!tanggal) return '-';
  const [y, m, d] = tanggal.split('-').map((v) => Number.parseInt(v, 10));
  if (!y || !m || !d) return tanggal;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatTanggalPendek(tanggal: string): string {
  if (!tanggal) return '-';
  const [y, m, d] = tanggal.split('-').map((v) => Number.parseInt(v, 10));
  if (!y || !m || !d) return tanggal;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function getTodayIsoLocal(timezone = 'Asia/Jakarta'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

export function attendanceStatusColor(status: AttendanceStatus): string {
  switch (status) {
    case 'Hadir':
      return 'text-emerald-700';
    case 'Terlambat':
      return 'text-amber-700';
    case 'Izin':
      return 'text-blue-700';
    case 'Sakit':
      return 'text-sky-700';
    case 'Tidak Hadir':
      return 'text-rose-700';
    default:
      return 'text-zinc-600';
  }
}

export function approvalLabel(status: ApprovalStatus): string {
  switch (status) {
    case 'menunggu':
      return 'Menunggu Persetujuan';
    case 'disetujui':
      return 'Disetujui';
    case 'ditolak':
      return 'Ditolak';
  }
}

export function approvalColor(status: ApprovalStatus): string {
  switch (status) {
    case 'disetujui':
      return 'text-emerald-700';
    case 'ditolak':
      return 'text-rose-700';
    default:
      return 'text-amber-700';
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function tzLabel(tz: string): string {
  if (tz === 'Asia/Makassar') return 'WITA';
  if (tz === 'Asia/Jayapura') return 'WIT';
  return 'WIB';
}
