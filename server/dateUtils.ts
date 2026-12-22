import type { DayName } from '../src/types.ts';

const WEEKDAY_MAP: Record<string, DayName> = {
  Monday: 'Senin',
  Tuesday: 'Selasa',
  Wednesday: 'Rabu',
  Thursday: 'Kamis',
  Friday: 'Jumat',
  Saturday: 'Sabtu',
  Sunday: 'Minggu',
};

const VALID_TIMEZONES = new Set(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']);

export function safeTimezone(tz?: string): string {
  if (tz && VALID_TIMEZONES.has(tz)) return tz;
  return 'Asia/Jakarta';
}

export function getNowInTimezone(tz = 'Asia/Jakarta', date = new Date()): {
  tanggal: string; // YYYY-MM-DD
  waktu: string; // HH:mm:ss
  jamMenit: string; // HH:mm
  hari: DayName;
  minutesSinceMidnight: number;
} {
  const zone = safeTimezone(tz);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'long',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const year = get('year');
  const month = get('month');
  const day = get('day');
  let hour = get('hour');
  if (hour === '24') hour = '00';
  const minute = get('minute');
  const second = get('second');
  const weekdayEn = get('weekday');

  const hari: DayName = WEEKDAY_MAP[weekdayEn] || 'Senin';
  const hourNum = Number.parseInt(hour, 10) || 0;
  const minNum = Number.parseInt(minute, 10) || 0;

  return {
    tanggal: `${year}-${month}-${day}`,
    waktu: `${hour}:${minute}:${second}`,
    jamMenit: `${hour}:${minute}`,
    hari,
    minutesSinceMidnight: hourNum * 60 + minNum,
  };
}

export function getDayNameForDateString(tanggal: string): DayName {
  const [y, m, d] = tanggal.split('-').map((v) => Number.parseInt(v, 10));
  if (!y || !m || !d) return 'Senin';
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const en = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(dt);
  return WEEKDAY_MAP[en] || 'Senin';
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((v) => Number.parseInt(v, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function evaluatePunctuality(
  jamMulai: string,
  toleransiMenit: number,
  currentMinutesSinceMidnight: number
): { status: 'Hadir' | 'Terlambat'; menitTerlambat: number } {
  const startMin = parseTimeToMinutes(jamMulai);
  const tol = Math.max(0, Number(toleransiMenit) || 0);
  const deadlineMin = startMin + tol;
  if (currentMinutesSinceMidnight > deadlineMin) {
    return {
      status: 'Terlambat',
      menitTerlambat: currentMinutesSinceMidnight - startMin,
    };
  }
  return {
    status: 'Hadir',
    menitTerlambat: 0,
  };
}

export function addDays(tanggal: string, deltaDays: number): string {
  const [y, m, d] = tanggal.split('-').map((v) => Number.parseInt(v, 10));
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatShortIdDate(tanggal: string): string {
  const [y, m, d] = tanggal.split('-').map((v) => Number.parseInt(v, 10));
  if (!y || !m || !d) return tanggal;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(dt);
}

export function getDateRangeForPeriod(
  periode: 'harian' | 'mingguan' | 'bulanan',
  refDate: string
): { startDate: string; endDate: string } {
  if (periode === 'harian') {
    return { startDate: refDate, endDate: refDate };
  }
  if (periode === 'mingguan') {
    const [y, m, d] = refDate.split('-').map((v) => Number.parseInt(v, 10));
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const dow = dt.getUTCDay(); // 0=Sun..6=Sat
    const diffToMonday = dow === 0 ? -6 : 1 - dow;
    const startDate = addDays(refDate, diffToMonday);
    const endDate = addDays(startDate, 6);
    return { startDate, endDate };
  }
  // bulanan
  const [y, m] = refDate.split('-').map((v) => Number.parseInt(v, 10));
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return {
    startDate: `${y}-${mm}-01`,
    endDate: `${y}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function enumerateDates(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  let cursor = startDate;
  let guard = 0;
  while (cursor <= endDate && guard < 370) {
    out.push(cursor);
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return out;
}
