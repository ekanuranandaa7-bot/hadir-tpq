import type {
  ActiveQrState,
  AdminDashboardSummary,
  AppSettings,
  AttendanceKind,
  AttendanceRecord,
  AttendanceStatus,
  AuditLog,
  BadalRequest,
  CorrectionProof,
  CorrectionRequest,
  DayName,
  EligibleSession,
  Program,
  RecapDayRow,
  RecapResponse,
  RecapSessionRow,
  Schedule,
  Shift,
  TeacherDashboardSummary,
  UserPublic,
  UserRole,
} from '../types';
import {
  hashPassword,
  isSha256HashFormat,
  maskEncryptedPassword,
  randomId,
  syncQrTokenForBucket,
  verifyPassword,
} from './crypto';
import {
  addDays,
  enumerateDates,
  evaluatePunctuality,
  formatShortIdDate,
  getDateRangeForPeriod,
  getDayNameForDateString,
  getNowInTimezone,
  safeTimezone,
} from './dateUtils';

export const STORAGE_VERSION = 4;
const DB_KEY = `hadir_tpq_db_v${STORAGE_VERSION}`;
const DB_BACKUP_KEY = `hadir_tpq_db_v${STORAGE_VERSION}_backup`;
const LEGACY_DB_KEYS = [
  'hadir_tpq_db_v3',
  'hadir_tpq_db_v3_backup',
  'hadir_tpq_db_v2',
  'hadir_tpq_db_v2_backup',
  'hadir_tpq_db_v1',
  'hadir_tpq_db_v1_backup',
];

const VALID_DAYS = new Set<DayName>(['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu']);
const VALID_PROOF_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);
const MAX_PROOF_BYTES = 2 * 1024 * 1024;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const DEFAULT_ADMIN_USERNAME = 'Admin';
const DEFAULT_ADMIN_PASSWORD = 'adminTPQAlHIJRAH2017-2025';
const CURRENT_SEED_VERSION = 5;
const ALL_DAYS: DayName[] = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

interface SeedScheduleSpec {
  id: string;
  programId: string;
  programNama: string;
  shiftId: string;
  shiftNama: string;
  jamMulai: string;
  toleransiMenit: number;
}

interface SeedTeacherSpec {
  id: string;
  namaLengkap: string;
  username: string;
  password: string;
  catatan: string;
  schedules: SeedScheduleSpec[];
}

const DEFAULT_SEED_TEACHERS: SeedTeacherSpec[] = [
  {
    id: 'guru-seed-mingyu',
    namaLengkap: 'Ustadz Mingyu Beaumont',
    username: 'mingy',
    password: '26051997',
    catatan: 'Akun guru bawaan sistem (TPQ Pagi dan Sore)',
    schedules: [
      {
        id: 'sched-seed-mingyu-pagi',
        programId: 'prog-tpq-pagi-sore',
        programNama: 'TPQ Pagi dan Sore',
        shiftId: 'shift-pagi',
        shiftNama: 'Pagi',
        jamMulai: '06:30',
        toleransiMenit: 15,
      },
      {
        id: 'sched-seed-mingyu-sore',
        programId: 'prog-tpq-pagi-sore',
        programNama: 'TPQ Pagi dan Sore',
        shiftId: 'shift-sore',
        shiftNama: 'Sore',
        jamMulai: '15:30',
        toleransiMenit: 15,
      },
    ],
  },
  {
    id: 'guru-seed-keonho',
    namaLengkap: 'Ustadz Keonho Hawthorne',
    username: 'keno',
    password: '140209',
    catatan: 'Akun guru bawaan sistem (Pra SD)',
    schedules: [
      {
        id: 'sched-seed-keonho-pagi',
        programId: 'prog-pra-sd',
        programNama: 'Pra SD',
        shiftId: 'shift-pagi',
        shiftNama: 'Pagi',
        jamMulai: '10:45',
        toleransiMenit: 15,
      },
    ],
  },
  {
    id: 'guru-seed-jungkook',
    namaLengkap: 'Ustadz Jungkook Von Berg',
    username: 'koko',
    password: '06131997',
    catatan: 'Akun guru bawaan sistem (TPQ Siang)',
    schedules: [
      {
        id: 'sched-seed-jungkook-siang',
        programId: 'prog-tpq-siang',
        programNama: 'TPQ Siang',
        shiftId: 'shift-siang',
        shiftNama: 'Siang',
        jamMulai: '13:30',
        toleransiMenit: 15,
      },
    ],
  },
];

export interface StoredUser {
  id: string;
  guruCode: string;
  namaLengkap: string;
  username: string;
  passwordHash: string;
  role: UserRole;
  status: 'aktif' | 'nonaktif';
  nomorHp: string;
  catatan: string;
  tanggalPendaftaran: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredQrMeta {
  token: string;
  issuedAt: number;
  expiresAt: number;
  bucket: number;
  nonce: number;
}

export interface LocalDatabaseSchema {
  settings: AppSettings;
  users: StoredUser[];
  programs: Program[];
  shifts: Shift[];
  schedules: Schedule[];
  badalRequests: BadalRequest[];
  attendances: AttendanceRecord[];
  corrections: CorrectionRequest[];
  auditLogs: AuditLog[];
  activeQr: StoredQrMeta | null;
  expiredQrTokens: StoredQrMeta[];
  qrManualNonce: number;
  counters: {
    guruSeq: number;
    programSeq: number;
    shiftSeq: number;
  };
  storageVersion?: number;
  seedVersion?: number;
}

export class LocalStoreError extends Error {
  status: number;
  expired?: boolean;

  constructor(message: string, status = 400, expired?: boolean) {
    super(message);
    this.status = status;
    this.expired = expired;
  }
}

// Active session held in memory (maps token -> userId)
let activeSessionToken: string | null = null;
let activeSessionUserId: string | null = null;
let initPromise: Promise<LocalDatabaseSchema> | null = null;

function cleanText(value: unknown, maxLen = 200): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function extractQrToken(raw: unknown): string {
  const s = cleanText(raw, 120).toUpperCase();
  if (s.startsWith('HADIR-TPQ:')) {
    return s.slice('HADIR-TPQ:'.length).trim();
  }
  return s;
}

function normalizeDb(raw: unknown): LocalDatabaseSchema | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<LocalDatabaseSchema>;
  if (!Array.isArray(parsed.users) || parsed.users.length === 0) return null;
  if (!Array.isArray(parsed.programs)) return null;

  const settings: AppSettings = {
    namaInstansi:
      typeof parsed.settings?.namaInstansi === 'string' && parsed.settings.namaInstansi.trim()
        ? parsed.settings.namaInstansi
        : 'TPQ Al-Hijrah',
    subjudul:
      typeof parsed.settings?.subjudul === 'string' && parsed.settings.subjudul.trim()
        ? parsed.settings.subjudul
        : 'Sistem Absensi Mandiri Guru TPQ Al-Hijrah',
    timezone: safeTimezone(parsed.settings?.timezone),
    qrIntervalSeconds:
      typeof parsed.settings?.qrIntervalSeconds === 'number' && parsed.settings.qrIntervalSeconds >= 30
        ? Math.min(600, parsed.settings.qrIntervalSeconds)
        : 300,
  };

  const users = parsed.users;
  const programs = parsed.programs;
  const shifts = Array.isArray(parsed.shifts) ? parsed.shifts : [];
  const schedules = Array.isArray(parsed.schedules) ? parsed.schedules : [];
  const badalRequests = Array.isArray(parsed.badalRequests) ? parsed.badalRequests : [];
  const attendances = Array.isArray(parsed.attendances) ? parsed.attendances : [];
  const corrections = Array.isArray(parsed.corrections) ? parsed.corrections : [];
  const auditLogs = Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [];
  const expiredQrTokens = Array.isArray(parsed.expiredQrTokens) ? parsed.expiredQrTokens : [];
  const guruCount = users.filter((u) => u.role === 'guru').length;

  return {
    settings,
    users,
    programs,
    shifts,
    schedules,
    badalRequests,
    attendances,
    corrections,
    auditLogs,
    activeQr: parsed.activeQr ?? null,
    expiredQrTokens,
    qrManualNonce: Number(parsed.qrManualNonce) || 0,
    counters: {
      guruSeq: Math.max(Number(parsed.counters?.guruSeq) || 0, guruCount),
      programSeq: Math.max(Number(parsed.counters?.programSeq) || 0, programs.length),
      shiftSeq: Math.max(Number(parsed.counters?.shiftSeq) || 0, shifts.length),
    },
    storageVersion: typeof parsed.storageVersion === 'number' ? parsed.storageVersion : 1,
    seedVersion: typeof parsed.seedVersion === 'number' ? parsed.seedVersion : 1,
  };
}

function writeStorage(db: LocalDatabaseSchema): void {
  try {
    const prev = localStorage.getItem(DB_KEY);
    if (prev && prev.trim()) {
      try {
        if (normalizeDb(JSON.parse(prev))) {
          localStorage.setItem(DB_BACKUP_KEY, prev);
        }
      } catch {
        // Skip overwriting backup if previous is unreadable
      }
    }
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch (err) {
    throw new LocalStoreError(
      err instanceof Error && /quota/i.test(err.message)
        ? 'Kapasitas LocalStorage browser penuh. Kurangi ukuran file bukti atau unduh & bersihkan riwayat lama.'
        : 'Gagal menyimpan data ke LocalStorage browser.',
      507
    );
  }
}

async function applyDefaultTeachersSeed(
  db: LocalDatabaseSchema,
  options: { syncPasswords?: boolean } = {}
): Promise<{ addedTeachers: number; updatedTeachers: number; addedSchedules: number }> {
  const nowIso = new Date().toISOString();
  const nowParts = getNowInTimezone(db.settings.timezone);
  let addedTeachers = 0;
  let updatedTeachers = 0;
  let addedSchedules = 0;

  // Ensure default Admin exists with a valid SHA-256 hash
  const adminUser = db.users.find(
    (u) => u.role === 'admin' && u.username.toLowerCase() === DEFAULT_ADMIN_USERNAME.toLowerCase()
  );
  if (!adminUser) {
    db.users.unshift({
      id: randomId(),
      guruCode: 'ADM-001',
      namaLengkap: 'Administrator TPQ',
      username: DEFAULT_ADMIN_USERNAME,
      passwordHash: await hashPassword(DEFAULT_ADMIN_PASSWORD),
      role: 'admin',
      status: 'aktif',
      nomorHp: '',
      catatan: 'Akun administrator bawaan sistem HADIR TPQ Al-Hijrah',
      tanggalPendaftaran: nowParts.tanggal,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  } else if (!isSha256HashFormat(adminUser.passwordHash)) {
    adminUser.passwordHash = await hashPassword(DEFAULT_ADMIN_PASSWORD);
    adminUser.status = 'aktif';
    adminUser.updatedAt = nowIso;
    updatedTeachers += 1;
  }

  for (const spec of DEFAULT_SEED_TEACHERS) {
    let user = db.users.find((u) => u.username.toLowerCase() === spec.username.toLowerCase());
    if (!user) {
      db.counters.guruSeq += 1;
      user = {
        id: spec.id,
        guruCode: `GR-${String(db.counters.guruSeq).padStart(3, '0')}`,
        namaLengkap: spec.namaLengkap,
        username: spec.username,
        passwordHash: await hashPassword(spec.password),
        role: 'guru',
        status: 'aktif',
        nomorHp: '',
        catatan: spec.catatan,
        tanggalPendaftaran: nowParts.tanggal,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.users.push(user);
      addedTeachers += 1;
    } else if (
      options.syncPasswords ||
      !isSha256HashFormat(user.passwordHash) ||
      !(await verifyPassword(spec.password, user.passwordHash))
    ) {
      user.namaLengkap = spec.namaLengkap;
      user.role = 'guru';
      user.status = 'aktif';
      user.passwordHash = await hashPassword(spec.password);
      user.updatedAt = nowIso;
      updatedTeachers += 1;
    }

    for (const sch of spec.schedules) {
      const prog =
        db.programs.find((p) => p.id === sch.programId) ||
        db.programs.find((p) => p.nama.toLowerCase() === sch.programNama.toLowerCase());
      const shift =
        db.shifts.find((sh) => sh.id === sch.shiftId) ||
        db.shifts.find((sh) => sh.nama.toLowerCase() === sch.shiftNama.toLowerCase());
      if (!prog || !shift) continue;

      const exists = db.schedules.find(
        (s) =>
          s.id === sch.id ||
          (s.guruId === user!.id &&
            s.programId === prog.id &&
            s.shiftId === shift.id &&
            s.jamMulai === sch.jamMulai)
      );
      if (!exists) {
        db.schedules.push({
          id: sch.id,
          guruId: user.id,
          programId: prog.id,
          shiftId: shift.id,
          hariBertugas: [...ALL_DAYS],
          tanggalMulai: '2025-01-01',
          tanggalAkhir: null,
          jamMulai: sch.jamMulai,
          toleransiMenit: sch.toleransiMenit,
          status: 'aktif',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        addedSchedules += 1;
      } else if (options.syncPasswords && (exists.status !== 'aktif' || exists.hariBertugas.length < ALL_DAYS.length)) {
        exists.status = 'aktif';
        exists.hariBertugas = [...ALL_DAYS];
        exists.tanggalAkhir = null;
        exists.updatedAt = nowIso;
      }
    }
  }

  db.storageVersion = STORAGE_VERSION;
  db.seedVersion = CURRENT_SEED_VERSION;
  return { addedTeachers, updatedTeachers, addedSchedules };
}

function applyDefaultBadalSeed(db: LocalDatabaseSchema): { addedBadal: number } {
  const nowIso = new Date().toISOString();
  const guruDigantikan =
    db.users.find((u) => u.id === 'guru-seed-mingyu') ||
    db.users.find((u) => u.username.toLowerCase() === 'mingy');
  const guruPengganti =
    db.users.find((u) => u.id === 'guru-seed-keonho') ||
    db.users.find((u) => u.username.toLowerCase() === 'keno');
  const adminUser =
    db.users.find((u) => u.role === 'admin' && u.status === 'aktif') ||
    db.users.find((u) => u.role === 'admin');
  const prog =
    db.programs.find((p) => p.id === 'prog-tpq-pagi-sore') ||
    db.programs.find((p) => p.nama.toLowerCase() === 'tpq pagi dan sore');
  const shift =
    db.shifts.find((sh) => sh.id === 'shift-sore') ||
    db.shifts.find((sh) => sh.nama.toLowerCase() === 'sore');

  if (!guruDigantikan || !guruPengganti || !adminUser || !prog || !shift) {
    return { addedBadal: 0 };
  }

  const seedId = 'badal-seed-keonho-mingyu-sore';
  const existing = db.badalRequests.find(
    (b) =>
      b.id === seedId ||
      (b.guruPenggantiId === guruPengganti.id &&
        b.guruDigantikanId === guruDigantikan.id &&
        b.programId === prog.id &&
        b.shiftId === shift.id &&
        b.berulangHarian)
  );
  if (existing) {
    if (existing.id === seedId) {
      existing.status = 'disetujui';
      existing.berulangHarian = true;
      existing.jamMulai = '15:30';
      existing.toleransiMenit = 15;
      existing.updatedAt = nowIso;
    }
    return { addedBadal: 0 };
  }

  const seedBadal: BadalRequest = {
    id: seedId,
    guruPenggantiId: guruPengganti.id,
    guruDigantikanId: guruDigantikan.id,
    programId: prog.id,
    shiftId: shift.id,
    tanggal: '2025-01-01',
    jamMulai: '15:30',
    toleransiMenit: 15,
    alasan: 'Penugasan guru badal bawaan untuk menggantikan sesi TPQ Sore Ustadz Mingyu Beaumont.',
    catatanAdmin: 'Disetujui otomatis sebagai contoh penugasan Guru Badal harian.',
    status: 'disetujui',
    berulangHarian: true,
    dibuatOlehId: adminUser.id,
    diprosesOlehId: adminUser.id,
    diprosesPada: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  db.badalRequests.unshift(seedBadal);
  return { addedBadal: 1 };
}

function applyDefaultAttendanceAndCorrectionSeed(
  db: LocalDatabaseSchema
): { addedAttendances: number; addedCorrections: number } {
  const nowParts = getNowInTimezone(db.settings.timezone);
  const today = nowParts.tanggal;
  const yesterday = addDays(today, -1);
  const twoDaysAgo = addDays(today, -2);
  const targetDates = [today, yesterday, twoDaysAgo];
  const nowIso = new Date().toISOString();

  const adminUser =
    db.users.find((u) => u.role === 'admin' && u.status === 'aktif') ||
    db.users.find((u) => u.role === 'admin');
  const mingy =
    db.users.find((u) => u.id === 'guru-seed-mingyu') ||
    db.users.find((u) => u.username.toLowerCase() === 'mingy');
  const keno =
    db.users.find((u) => u.id === 'guru-seed-keonho') ||
    db.users.find((u) => u.username.toLowerCase() === 'keno');
  const koko =
    db.users.find((u) => u.id === 'guru-seed-jungkook') ||
    db.users.find((u) => u.username.toLowerCase() === 'koko');

  const progPagiSore =
    db.programs.find((p) => p.id === 'prog-tpq-pagi-sore') ||
    db.programs.find((p) => p.nama.toLowerCase() === 'tpq pagi dan sore');
  const progPraSd =
    db.programs.find((p) => p.id === 'prog-pra-sd') ||
    db.programs.find((p) => p.nama.toLowerCase() === 'pra sd');
  const progSiang =
    db.programs.find((p) => p.id === 'prog-tpq-siang') ||
    db.programs.find((p) => p.nama.toLowerCase() === 'tpq siang');

  const shiftPagi =
    db.shifts.find((s) => s.id === 'shift-pagi') ||
    db.shifts.find((s) => s.nama.toLowerCase() === 'pagi');
  const shiftSiang =
    db.shifts.find((s) => s.id === 'shift-siang') ||
    db.shifts.find((s) => s.nama.toLowerCase() === 'siang');
  const shiftSore =
    db.shifts.find((s) => s.id === 'shift-sore') ||
    db.shifts.find((s) => s.nama.toLowerCase() === 'sore');

  let addedCorrections = 0;
  let addedAttendances = 0;

  // 1. Approved Correction Seed for koko (TPQ Siang - Shift Siang, yesterday)
  const seedCorrId = 'corr-seed-koko-siang';
  const corrAlasan =
    'Lupa melakukan scan QR saat jam masuk karena langsung mendampingi santri setoran hafalan';
  const corrCatatanAdmin =
    'Disetujui oleh Administrator. Kehadiran telah diverifikasi dan dicatat sebagai Hadir tepat waktu.';

  if (koko && adminUser && progSiang && shiftSiang) {
    const existingCorr = db.corrections.find((c) => c.id === seedCorrId);
    if (!existingCorr) {
      const corr: CorrectionRequest = {
        id: seedCorrId,
        guruId: koko.id,
        programId: progSiang.id,
        shiftId: shiftSiang.id,
        tanggal: yesterday,
        kategoriAlasan: 'Lupa melakukan scan',
        alasan: corrAlasan,
        statusDiajukan: 'Hadir',
        bukti: null,
        status: 'disetujui',
        catatanAdmin: corrCatatanAdmin,
        diprosesOlehId: adminUser.id,
        diprosesPada: nowIso,
        createdAt: `${yesterday}T14:10:00.000Z`,
        updatedAt: nowIso,
      };
      db.corrections.unshift(corr);
      addedCorrections += 1;

      if (!db.auditLogs.some((l) => l.entitasId === seedCorrId && l.aksi === 'AJUKAN_KOREKSI')) {
        db.auditLogs.unshift({
          id: randomId(),
          actorId: koko.id,
          actorNama: koko.namaLengkap,
          actorRole: koko.role,
          aksi: 'AJUKAN_KOREKSI',
          entitas: 'Koreksi Absensi',
          entitasId: seedCorrId,
          detail: `${koko.namaLengkap} mengajukan koreksi Hadir (${progSiang.nama} - ${shiftSiang.nama}, ${yesterday}): Lupa melakukan scan — ${corrAlasan}.`,
          timestamp: `${yesterday}T14:10:00.000Z`,
          tanggal: yesterday,
          waktu: '14:10:00',
        });
      }
      if (!db.auditLogs.some((l) => l.entitasId === seedCorrId && l.aksi === 'SETUJUI_KOREKSI')) {
        db.auditLogs.unshift({
          id: randomId(),
          actorId: adminUser.id,
          actorNama: adminUser.namaLengkap,
          actorRole: adminUser.role,
          aksi: 'SETUJUI_KOREKSI',
          entitas: 'Koreksi Absensi',
          entitasId: seedCorrId,
          detail: `Administrator menyetujui koreksi absensi ${koko.namaLengkap} (${progSiang.nama} - ${shiftSiang.nama}, ${yesterday}) menjadi Hadir. Catatan: ${corrCatatanAdmin}`,
          timestamp: `${yesterday}T15:00:00.000Z`,
          tanggal: yesterday,
          waktu: '15:00:00',
        });
      }
    }
  }

  // 2. Regular "Hadir" Attendance Seed for all 3 teachers (today, yesterday, 2 days ago)
  // NOTE: Intentionally do NOT seed keno's Badal Sore attendance today so Badal stays ready to scan QR.
  const qrTokenSeed = syncQrTokenForBucket(Math.floor(Date.now() / 300000), 0);
  const sessionSpecs = [
    mingy && progPagiSore && shiftPagi
      ? { key: 'mingy-pagi', user: mingy, prog: progPagiSore, shift: shiftPagi, schedId: 'sched-seed-mingyu-pagi', jamMulai: '06:30', scanTime: '06:24:15' }
      : null,
    mingy && progPagiSore && shiftSore
      ? { key: 'mingy-sore', user: mingy, prog: progPagiSore, shift: shiftSore, schedId: 'sched-seed-mingyu-sore', jamMulai: '15:30', scanTime: '15:25:40' }
      : null,
    keno && progPraSd && shiftPagi
      ? { key: 'keno-pagi', user: keno, prog: progPraSd, shift: shiftPagi, schedId: 'sched-seed-keonho-pagi', jamMulai: '10:45', scanTime: '10:39:12' }
      : null,
    koko && progSiang && shiftSiang
      ? { key: 'koko-siang', user: koko, prog: progSiang, shift: shiftSiang, schedId: 'sched-seed-jungkook-siang', jamMulai: '13:30', scanTime: '13:26:08' }
      : null,
  ].filter((x): x is NonNullable<typeof x> => Boolean(x));

  for (const tanggal of targetDates) {
    const hari = getDayNameForDateString(tanggal);
    for (const spec of sessionSpecs) {
      const attId = `att-seed-${spec.key}-${tanggal}`;
      const exists = db.attendances.some(
        (a) =>
          a.id === attId ||
          (a.guruId === spec.user.id &&
            a.tanggal === tanggal &&
            a.jenis === 'Reguler' &&
            a.programId === spec.prog.id &&
            a.shiftId === spec.shift.id)
      );
      if (exists) continue;

      const isKokoYesterdayCorr = spec.key === 'koko-siang' && tanggal === yesterday;
      const sched = db.schedules.find(
        (s) => s.guruId === spec.user.id && s.programId === spec.prog.id && s.shiftId === spec.shift.id
      );

      db.attendances.unshift({
        id: attId,
        guruId: spec.user.id,
        guruNama: spec.user.namaLengkap,
        guruCode: spec.user.guruCode,
        programId: spec.prog.id,
        programNama: spec.prog.nama,
        shiftId: spec.shift.id,
        shiftNama: spec.shift.nama,
        tanggal,
        hari,
        jenis: 'Reguler',
        refType: isKokoYesterdayCorr ? 'correction' : 'schedule',
        refId: isKokoYesterdayCorr ? seedCorrId : sched?.id || spec.schedId,
        jamMulaiJadwal: sched?.jamMulai || spec.jamMulai,
        toleransiMenit: sched?.toleransiMenit ?? 15,
        waktuScan: isKokoYesterdayCorr ? '13:45:00' : spec.scanTime,
        timestampScan: `${tanggal}T${isKokoYesterdayCorr ? '13:45:00' : spec.scanTime}.000Z`,
        status: 'Hadir',
        menitTerlambat: 0,
        guruDigantikanId: null,
        guruDigantikanNama: null,
        qrTokenUsed: isKokoYesterdayCorr ? null : qrTokenSeed,
        keterangan: isKokoYesterdayCorr
          ? `Dicatat melalui koreksi disetujui: Lupa melakukan scan — ${corrAlasan}`
          : 'Absensi QR mandiri tepat sesi',
        koreksiId: isKokoYesterdayCorr ? seedCorrId : null,
        createdAt: `${tanggal}T${isKokoYesterdayCorr ? '15:00:00' : spec.scanTime}.000Z`,
        updatedAt: nowIso,
      });
      addedAttendances += 1;
    }
  }

  return { addedAttendances, addedCorrections };
}

async function createInitialDb(): Promise<LocalDatabaseSchema> {
  const nowIso = new Date().toISOString();
  const tz = 'Asia/Jakarta';
  const nowParts = getNowInTimezone(tz);

  const adminUser: StoredUser = {
    id: randomId(),
    guruCode: 'ADM-001',
    namaLengkap: 'Administrator TPQ',
    username: DEFAULT_ADMIN_USERNAME,
    passwordHash: await hashPassword(DEFAULT_ADMIN_PASSWORD),
    role: 'admin',
    status: 'aktif',
    nomorHp: '',
    catatan: 'Akun administrator bawaan sistem HADIR TPQ Al-Hijrah',
    tanggalPendaftaran: nowParts.tanggal,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const shifts: Shift[] = [
    { id: 'shift-pagi', kode: 'SHF-01', nama: 'Pagi', deskripsi: 'Sesi pembelajaran pagi hari', urutan: 1, createdAt: nowIso, updatedAt: nowIso },
    { id: 'shift-siang', kode: 'SHF-02', nama: 'Siang', deskripsi: 'Sesi pembelajaran siang hari', urutan: 2, createdAt: nowIso, updatedAt: nowIso },
    { id: 'shift-sore', kode: 'SHF-03', nama: 'Sore', deskripsi: 'Sesi pembelajaran sore hari', urutan: 3, createdAt: nowIso, updatedAt: nowIso },
    { id: 'shift-malam', kode: 'SHF-04', nama: 'Malam', deskripsi: 'Sesi pembelajaran malam hari', urutan: 4, createdAt: nowIso, updatedAt: nowIso },
  ];

  const programs: Program[] = [
    { id: 'prog-tpq-pagi', kode: 'PRG-01', nama: 'TPQ Pagi', deskripsi: 'Program TPQ sesi pagi', sesiTerkait: ['Pagi'], status: 'aktif', createdAt: nowIso, updatedAt: nowIso },
    { id: 'prog-pra-sd', kode: 'PRG-02', nama: 'Pra SD', deskripsi: 'Program persiapan masuk SD sesi pagi', sesiTerkait: ['Pagi'], status: 'aktif', createdAt: nowIso, updatedAt: nowIso },
    { id: 'prog-tpq-pagi-sore', kode: 'PRG-03', nama: 'TPQ Pagi dan Sore', deskripsi: 'Program TPQ sesi pagi dan sore', sesiTerkait: ['Pagi', 'Sore'], status: 'aktif', createdAt: nowIso, updatedAt: nowIso },
    { id: 'prog-tpq-siang', kode: 'PRG-04', nama: 'TPQ Siang', deskripsi: 'Program TPQ sesi siang', sesiTerkait: ['Siang'], status: 'aktif', createdAt: nowIso, updatedAt: nowIso },
    { id: 'prog-pra-ptpt', kode: 'PRG-05', nama: 'Pra PTPT', deskripsi: 'Program Pra PTPT sesi sore', sesiTerkait: ['Sore'], status: 'aktif', createdAt: nowIso, updatedAt: nowIso },
    { id: 'prog-ptpt', kode: 'PRG-06', nama: 'PTPT', deskripsi: 'Program PTPT sesi malam', sesiTerkait: ['Malam'], status: 'aktif', createdAt: nowIso, updatedAt: nowIso },
  ];

  const initLog: AuditLog = {
    id: randomId(),
    actorId: 'system',
    actorNama: 'Sistem HADIR TPQ',
    actorRole: 'system',
    aksi: 'INISIALISASI',
    entitas: 'Sistem',
    entitasId: null,
    detail: 'Database lokal browser diinisialisasi dengan 1 akun Admin bawaan, 3 akun guru contoh beserta jadwal Senin–Minggu, 1 penugasan Guru Badal aktif (Keonho menggantikan Mingyu - Sore), riwayat Hadir 3 hari terakhir, 1 koreksi disetujui, 6 program mengajar, dan 4 kategori shift.',
    timestamp: nowIso,
    tanggal: nowParts.tanggal,
    waktu: nowParts.waktu,
  };

  const db: LocalDatabaseSchema = {
    settings: {
      namaInstansi: 'TPQ Al-Hijrah',
      subjudul: 'Sistem Absensi Mandiri Guru TPQ Al-Hijrah',
      timezone: tz,
      qrIntervalSeconds: 300,
    },
    users: [adminUser],
    programs,
    shifts,
    schedules: [],
    badalRequests: [],
    attendances: [],
    corrections: [],
    auditLogs: [initLog],
    activeQr: null,
    expiredQrTokens: [],
    qrManualNonce: 0,
    counters: {
      guruSeq: 0,
      programSeq: 6,
      shiftSeq: 4,
    },
    storageVersion: STORAGE_VERSION,
    seedVersion: CURRENT_SEED_VERSION,
  };

  await applyDefaultTeachersSeed(db, { syncPasswords: true });
  applyDefaultBadalSeed(db);
  applyDefaultAttendanceAndCorrectionSeed(db);
  return db;
}

async function ensureSeedMigration(
  db: LocalDatabaseSchema,
  options: { forceSync?: boolean; syncPasswords?: boolean } = {}
): Promise<LocalDatabaseSchema> {
  const needsUpgrade =
    options.forceSync ||
    (db.storageVersion ?? 1) < STORAGE_VERSION ||
    (db.seedVersion ?? 1) < CURRENT_SEED_VERSION;
  if (!needsUpgrade) return db;

  const shouldSyncPasswords =
    options.syncPasswords !== undefined ? options.syncPasswords : (db.storageVersion ?? 1) < 2;
  const { addedTeachers, updatedTeachers, addedSchedules } = await applyDefaultTeachersSeed(db, {
    syncPasswords: shouldSyncPasswords,
  });
  const { addedBadal } = applyDefaultBadalSeed(db);
  const { addedAttendances, addedCorrections } = applyDefaultAttendanceAndCorrectionSeed(db);
  if (addedTeachers > 0 || updatedTeachers > 0 || addedSchedules > 0 || addedBadal > 0 || addedAttendances > 0 || addedCorrections > 0) {
    addAuditLog(
      db,
      { id: 'system', namaLengkap: 'Sistem HADIR TPQ', role: 'system' },
      'MIGRASI_STORAGE',
      'Sistem',
      `Pembaruan penyimpanan ke v${STORAGE_VERSION}: ${addedTeachers} guru baru, ${updatedTeachers} akun disinkronkan, ${addedSchedules} jadwal, ${addedBadal} badal aktif, ${addedAttendances} absensi Hadir, ${addedCorrections} koreksi disetujui.`
    );
  }
  writeStorage(db);
  return db;
}

function tryReadNormalizedKey(key: string): LocalDatabaseSchema | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return normalizeDb(JSON.parse(raw));
  } catch {
    return null;
  }
}

async function getDb(): Promise<LocalDatabaseSchema> {
  // 1. Read latest versioned LocalStorage (v3)
  const current = tryReadNormalizedKey(DB_KEY);
  if (current) {
    return await ensureSeedMigration(current);
  }

  // 2. Recover from v3 backup if primary v3 was corrupted
  const currentBackup = tryReadNormalizedKey(DB_BACKUP_KEY);
  if (currentBackup) {
    return await ensureSeedMigration(currentBackup, { forceSync: true, syncPasswords: false });
  }

  // 3. Migrate from legacy storage (v2 -> v3 preserves user passwords; v1 -> v3 syncs default seed passwords)
  for (const legacyKey of LEGACY_DB_KEYS) {
    const legacy = tryReadNormalizedKey(legacyKey);
    if (legacy) {
      const fromV1 = legacyKey.includes('_v1');
      return await ensureSeedMigration(legacy, { forceSync: true, syncPasswords: fromV1 });
    }
  }

  // 4. Fresh initialization for new devices
  if (!initPromise) {
    initPromise = createInitialDb()
      .then((fresh) => {
        writeStorage(fresh);
        return fresh;
      })
      .finally(() => {
        initPromise = null;
      });
  }
  return await initPromise;
}

function toPublicUser(u: StoredUser): UserPublic {
  return {
    id: u.id,
    guruCode: u.guruCode,
    namaLengkap: u.namaLengkap,
    username: u.username,
    role: u.role,
    status: u.status,
    nomorHp: u.nomorHp || '',
    catatan: u.catatan || '',
    tanggalPendaftaran: u.tanggalPendaftaran,
    encryptedPasswordMask: maskEncryptedPassword(u.passwordHash),
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function addAuditLog(
  db: LocalDatabaseSchema,
  actor: { id: string; namaLengkap: string; role: UserRole | 'system' },
  aksi: string,
  entitas: string,
  detail: string,
  entitasId?: string | null
): AuditLog {
  const nowParts = getNowInTimezone(db.settings.timezone);
  const entry: AuditLog = {
    id: randomId(),
    actorId: actor.id,
    actorNama: actor.namaLengkap,
    actorRole: actor.role,
    aksi,
    entitas,
    entitasId: entitasId ?? null,
    detail,
    timestamp: new Date().toISOString(),
    tanggal: nowParts.tanggal,
    waktu: nowParts.waktu,
  };
  db.auditLogs.unshift(entry);
  if (db.auditLogs.length > 500) {
    db.auditLogs = db.auditLogs.slice(0, 500);
  }
  return entry;
}

// Dynamic QR synced to 5-minute (300s) time bucket so even across devices it matches!
function ensureActiveQr(db: LocalDatabaseSchema, forceRotate = false): StoredQrMeta {
  const now = Date.now();
  const intervalSec = Math.max(30, Math.min(600, db.settings.qrIntervalSeconds || 300));
  const intervalMs = intervalSec * 1000;
  const currentBucket = Math.floor(now / intervalMs);

  if (forceRotate) {
    db.qrManualNonce = (db.qrManualNonce || 0) + 1;
    if (db.activeQr) {
      db.expiredQrTokens.unshift(db.activeQr);
      if (db.expiredQrTokens.length > 100) {
        db.expiredQrTokens = db.expiredQrTokens.slice(0, 100);
      }
    }
    const rotated: StoredQrMeta = {
      token: syncQrTokenForBucket(currentBucket, db.qrManualNonce),
      issuedAt: now,
      expiresAt: (currentBucket + 1) * intervalMs,
      bucket: currentBucket,
      nonce: db.qrManualNonce,
    };
    db.activeQr = rotated;
    writeStorage(db);
    return rotated;
  }

  // If already in the current valid bucket and not expired
  if (db.activeQr && db.activeQr.bucket === currentBucket && now < db.activeQr.expiresAt) {
    return db.activeQr;
  }

  // Rotate to new time bucket cleanly
  if (db.activeQr) {
    db.expiredQrTokens.unshift(db.activeQr);
    if (db.expiredQrTokens.length > 100) {
      db.expiredQrTokens = db.expiredQrTokens.slice(0, 100);
    }
  }
  db.qrManualNonce = 0;
  const nextQr: StoredQrMeta = {
    token: syncQrTokenForBucket(currentBucket, 0),
    issuedAt: currentBucket * intervalMs,
    expiresAt: (currentBucket + 1) * intervalMs,
    bucket: currentBucket,
    nonce: 0,
  };
  db.activeQr = nextQr;
  writeStorage(db);
  return nextQr;
}

function buildActiveQrState(db: LocalDatabaseSchema, active: StoredQrMeta): ActiveQrState {
  const now = Date.now();
  const nowParts = getNowInTimezone(db.settings.timezone);
  return {
    token: active.token,
    payload: `HADIR-TPQ:${active.token}`,
    issuedAt: active.issuedAt,
    expiresAt: active.expiresAt,
    durationSeconds: Math.max(1, Math.round((active.expiresAt - active.issuedAt) / 1000)),
    remainingSeconds: Math.max(0, Math.ceil((active.expiresAt - now) / 1000)),
    serverNow: now,
    tanggalHariIni: nowParts.tanggal,
    waktuSekarang: nowParts.waktu,
    hariIni: nowParts.hari,
    timezone: db.settings.timezone,
  };
}

function validateQrTokenStatus(
  db: LocalDatabaseSchema,
  rawToken: string
): { valid: true; token: string } | { valid: false; reason: string; expired: boolean } {
  const token = extractQrToken(rawToken);
  if (!token) {
    return { valid: false, reason: 'Kode token QR tidak boleh kosong.', expired: false };
  }
  const active = ensureActiveQr(db, false);
  const now = Date.now();

  if (token === active.token) {
    if (now > active.expiresAt) {
      return {
        valid: false,
        reason: 'QR Code sudah kedaluwarsa. Silakan pindai QR Code terbaru di layar TPQ.',
        expired: true,
      };
    }
    return { valid: true, token };
  }

  // Also check if token matches the base bucket token when scanned from a second device
  const intervalMs = Math.max(30, Math.min(600, db.settings.qrIntervalSeconds || 300)) * 1000;
  const currentBucket = Math.floor(now / intervalMs);
  if (db.qrManualNonce === 0 && token === syncQrTokenForBucket(currentBucket, 0)) {
    return { valid: true, token };
  }

  // Check if token belonged to a recently expired bucket (within last 24 windows)
  const wasExpiredStored = db.expiredQrTokens.some((t) => t.token === token);
  let wasExpiredBucket = false;
  for (let i = 1; i <= 24; i += 1) {
    if (token === syncQrTokenForBucket(currentBucket - i, 0)) {
      wasExpiredBucket = true;
      break;
    }
  }
  if (wasExpiredStored || wasExpiredBucket) {
    return {
      valid: false,
      reason: 'QR Code sudah kedaluwarsa. Silakan pindai QR Code terbaru di layar TPQ.',
      expired: true,
    };
  }

  return {
    valid: false,
    reason: 'Kode QR tidak valid atau tidak dikenali oleh sistem HADIR TPQ.',
    expired: false,
  };
}

function enrichSchedule(db: LocalDatabaseSchema, s: Schedule): Schedule {
  const guru = db.users.find((u) => u.id === s.guruId);
  const prog = db.programs.find((p) => p.id === s.programId);
  const shift = db.shifts.find((sh) => sh.id === s.shiftId);
  return {
    ...s,
    guruNama: guru?.namaLengkap || 'Guru Tidak Ditemukan',
    guruCode: guru?.guruCode || '-',
    programNama: prog?.nama || 'Program Dihapus',
    shiftNama: shift?.nama || 'Shift Dihapus',
  };
}

function enrichBadal(db: LocalDatabaseSchema, b: BadalRequest): BadalRequest {
  const pengganti = db.users.find((u) => u.id === b.guruPenggantiId);
  const digantikan = db.users.find((u) => u.id === b.guruDigantikanId);
  const prog = db.programs.find((p) => p.id === b.programId);
  const shift = db.shifts.find((sh) => sh.id === b.shiftId);
  const pembuat = db.users.find((u) => u.id === b.dibuatOlehId);
  const pemroses = b.diprosesOlehId ? db.users.find((u) => u.id === b.diprosesOlehId) : null;
  return {
    ...b,
    guruPenggantiNama: pengganti?.namaLengkap || 'Guru Tidak Ditemukan',
    guruDigantikanNama: digantikan?.namaLengkap || 'Guru Tidak Ditemukan',
    programNama: prog?.nama || 'Program Dihapus',
    shiftNama: shift?.nama || 'Shift Dihapus',
    dibuatOlehNama: pembuat?.namaLengkap || 'Pengguna',
    diprosesOlehNama: pemroses?.namaLengkap || null,
  };
}

function enrichAttendance(db: LocalDatabaseSchema, a: AttendanceRecord): AttendanceRecord {
  const guru = db.users.find((u) => u.id === a.guruId);
  const digantikan = a.guruDigantikanId ? db.users.find((u) => u.id === a.guruDigantikanId) : null;
  const prog = db.programs.find((p) => p.id === a.programId);
  const shift = db.shifts.find((sh) => sh.id === a.shiftId);
  return {
    ...a,
    guruNama: guru?.namaLengkap || a.guruNama || 'Guru',
    guruCode: guru?.guruCode || a.guruCode || '-',
    programNama: prog?.nama || a.programNama || 'Program',
    shiftNama: shift?.nama || a.shiftNama || 'Shift',
    guruDigantikanNama: digantikan?.namaLengkap || a.guruDigantikanNama || null,
  };
}

function enrichCorrection(db: LocalDatabaseSchema, c: CorrectionRequest): CorrectionRequest {
  const guru = db.users.find((u) => u.id === c.guruId);
  const prog = db.programs.find((p) => p.id === c.programId);
  const shift = db.shifts.find((sh) => sh.id === c.shiftId);
  const pemroses = c.diprosesOlehId ? db.users.find((u) => u.id === c.diprosesOlehId) : null;
  return {
    ...c,
    guruNama: guru?.namaLengkap || 'Guru',
    guruCode: guru?.guruCode || '-',
    programNama: prog?.nama || 'Program',
    shiftNama: shift?.nama || 'Shift',
    diprosesOlehNama: pemroses?.namaLengkap || null,
  };
}

function scheduleAppliesOnDate(s: Schedule, tanggal: string, hari: DayName): boolean {
  if (s.status !== 'aktif') return false;
  if (!s.hariBertugas.includes(hari)) return false;
  if (tanggal < s.tanggalMulai) return false;
  if (s.tanggalAkhir && tanggal > s.tanggalAkhir) return false;
  return true;
}

function getEligibleSessionsForUser(
  db: LocalDatabaseSchema,
  userId: string,
  tanggal: string,
  hari: DayName
): EligibleSession[] {
  const sessions: EligibleSession[] = [];

  const regularSchedules = db.schedules.filter(
    (s) => s.guruId === userId && scheduleAppliesOnDate(s, tanggal, hari)
  );
  for (const s of regularSchedules) {
    const prog = db.programs.find((p) => p.id === s.programId);
    const shift = db.shifts.find((sh) => sh.id === s.shiftId);
    const att =
      db.attendances.find(
        (a) =>
          a.guruId === userId &&
          a.tanggal === tanggal &&
          a.jenis === 'Reguler' &&
          (a.refId === s.id || (a.programId === s.programId && a.shiftId === s.shiftId))
      ) || null;
    sessions.push({
      refType: 'schedule',
      refId: s.id,
      jenis: 'Reguler',
      programId: s.programId,
      programNama: prog?.nama || 'Program',
      shiftId: s.shiftId,
      shiftNama: shift?.nama || 'Shift',
      tanggal,
      jamMulai: s.jamMulai,
      toleransiMenit: s.toleransiMenit,
      guruDigantikanId: null,
      guruDigantikanNama: null,
      sudahAbsen: Boolean(att),
      attendance: att ? enrichAttendance(db, att) : null,
    });
  }

  const badals = db.badalRequests.filter(
    (b) =>
      b.guruPenggantiId === userId &&
      b.status === 'disetujui' &&
      (b.berulangHarian ? tanggal >= b.tanggal : b.tanggal === tanggal)
  );
  for (const b of badals) {
    const prog = db.programs.find((p) => p.id === b.programId);
    const shift = db.shifts.find((sh) => sh.id === b.shiftId);
    const digantikan = db.users.find((u) => u.id === b.guruDigantikanId);
    const att =
      db.attendances.find(
        (a) =>
          a.guruId === userId &&
          a.tanggal === tanggal &&
          a.jenis === 'Badal' &&
          a.refId === b.id
      ) || null;
    sessions.push({
      refType: 'badal',
      refId: b.id,
      jenis: 'Badal',
      programId: b.programId,
      programNama: prog?.nama || 'Program',
      shiftId: b.shiftId,
      shiftNama: shift?.nama || 'Shift',
      tanggal,
      jamMulai: b.jamMulai,
      toleransiMenit: b.toleransiMenit,
      guruDigantikanId: b.guruDigantikanId,
      guruDigantikanNama: digantikan?.namaLengkap || 'Guru',
      sudahAbsen: Boolean(att),
      attendance: att ? enrichAttendance(db, att) : null,
    });
  }

  sessions.sort((a, b) => a.jamMulai.localeCompare(b.jamMulai));
  return sessions;
}

function validateProofFile(raw: unknown): CorrectionProof | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const fileName = cleanText(obj.fileName, 140).replace(/[/\\<>:"|?*]/g, '_');
  const mimeType = cleanText(obj.mimeType, 80);
  const dataUrl = typeof obj.dataUrl === 'string' ? obj.dataUrl : '';
  const sizeBytes = Number(obj.sizeBytes) || 0;
  if (!fileName || !VALID_PROOF_MIMES.has(mimeType)) return null;
  if (sizeBytes <= 0 || sizeBytes > MAX_PROOF_BYTES) return null;
  if (!dataUrl.startsWith(`data:${mimeType};base64,`)) return null;
  return { fileName, mimeType, sizeBytes, dataUrl };
}

function getDbStats(db: LocalDatabaseSchema) {
  return {
    storageFile: `LocalStorage browser (${DB_KEY})`,
    hasBackup: Boolean(localStorage.getItem(DB_BACKUP_KEY)),
    totalUsers: db.users.length,
    totalTeachers: db.users.filter((u) => u.role === 'guru').length,
    totalPrograms: db.programs.length,
    totalShifts: db.shifts.length,
    totalSchedules: db.schedules.length,
    totalAttendances: db.attendances.length,
    totalBadal: db.badalRequests.length,
    totalCorrections: db.corrections.length,
    totalAuditLogs: db.auditLogs.length,
  };
}

function requireUser(db: LocalDatabaseSchema, bearerToken: string | null): StoredUser {
  if (!bearerToken || bearerToken !== activeSessionToken || !activeSessionUserId) {
    throw new LocalStoreError('Sesi login diperlukan. Silakan masuk terlebih dahulu.', 401);
  }
  const user = db.users.find((u) => u.id === activeSessionUserId);
  if (!user) {
    throw new LocalStoreError('Akun tidak ditemukan.', 401);
  }
  if (user.status !== 'aktif') {
    throw new LocalStoreError('Akun Anda sedang dinonaktifkan oleh administrator.', 403);
  }
  return user;
}

function requireAdmin(user: StoredUser): void {
  if (user.role !== 'admin') {
    throw new LocalStoreError('Akses ditolak. Fitur ini khusus administrator.', 403);
  }
}

export function setLocalSessionToken(token: string | null): void {
  activeSessionToken = token;
  if (!token) activeSessionUserId = null;
}

export function getLocalSessionToken(): string | null {
  return activeSessionToken;
}

export async function exportLocalBackupJson(): Promise<{ filename: string; content: string }> {
  const db = await getDb();
  const user = requireUser(db, activeSessionToken);
  requireAdmin(user);
  addAuditLog(db, user, 'BACKUP_DATABASE', 'Sistem', 'Administrator mengunduh cadangan database lokal (JSON).');
  writeStorage(db);
  const tanggal = getNowInTimezone(db.settings.timezone).tanggal;
  return {
    filename: `backup-hadir-tpq-${tanggal}.json`,
    content: JSON.stringify(db, null, 2),
  };
}

// Pre-warm database on module load so default Admin, 6 programs & 4 shifts exist immediately
export async function ensureLocalDatabaseReady(): Promise<void> {
  await getDb();
}

export async function dispatchLocalRequest<T>(
  rawPath: string,
  options: RequestInit = {},
  bearerToken: string | null = activeSessionToken
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const [pathname, queryStr = ''] = rawPath.split('?');
  const params = new URLSearchParams(queryStr);
  const body =
    typeof options.body === 'string' && options.body.trim()
      ? (JSON.parse(options.body) as Record<string, unknown>)
      : {};

  const db = await getDb();

  // ==================== AUTH ====================
  if (method === 'POST' && pathname === '/api/auth/login') {
    const username = cleanText(body.username, 80).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password) {
      throw new LocalStoreError('Username dan password wajib diisi.', 400);
    }
    const user = db.users.find((u) => u.username.toLowerCase() === username);
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      throw new LocalStoreError('Username atau password salah.', 401);
    }
    if (user.status !== 'aktif') {
      throw new LocalStoreError('Akun Anda nonaktif. Hubungi administrator TPQ.', 403);
    }
    const token = `local-${randomId()}`;
    activeSessionToken = token;
    activeSessionUserId = user.id;
    addAuditLog(db, user, 'LOGIN', 'Autentikasi', `${user.namaLengkap} (${user.role}) masuk ke sistem.`, user.id);
    writeStorage(db);
    return { token, user: toPublicUser(user), settings: db.settings } as T;
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    if (activeSessionUserId) {
      const u = db.users.find((x) => x.id === activeSessionUserId);
      if (u) {
        addAuditLog(db, u, 'LOGOUT', 'Autentikasi', `${u.namaLengkap} keluar dari sistem.`, u.id);
        writeStorage(db);
      }
    }
    activeSessionToken = null;
    activeSessionUserId = null;
    return { ok: true } as T;
  }

  const authUser = requireUser(db, bearerToken);

  if (method === 'GET' && pathname === '/api/auth/me') {
    return { user: toPublicUser(authUser), settings: db.settings } as T;
  }

  if (method === 'POST' && pathname === '/api/auth/change-password') {
    const oldPassword = typeof body.oldPassword === 'string' ? body.oldPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!oldPassword || newPassword.length < 6) {
      throw new LocalStoreError('Password lama wajib diisi dan password baru minimal 6 karakter.', 400);
    }
    if (!(await verifyPassword(oldPassword, authUser.passwordHash))) {
      throw new LocalStoreError('Password lama tidak sesuai.', 400);
    }
    authUser.passwordHash = await hashPassword(newPassword);
    authUser.updatedAt = new Date().toISOString();
    addAuditLog(db, authUser, 'UBAH_PASSWORD', 'Akun', `${authUser.namaLengkap} memperbarui password akun.`, authUser.id);
    writeStorage(db);
    return { ok: true, message: 'Password berhasil diperbarui.' } as T;
  }

  // ==================== SETTINGS ====================
  if (method === 'GET' && pathname === '/api/settings') {
    return db.settings as T;
  }

  if (method === 'PUT' && pathname === '/api/settings') {
    requireAdmin(authUser);
    const namaInstansi = cleanText(body.namaInstansi, 100) || db.settings.namaInstansi;
    const subjudul = cleanText(body.subjudul, 160) || db.settings.subjudul;
    const timezone = safeTimezone(cleanText(body.timezone, 40));
    const qrIntervalSeconds = Math.min(600, Math.max(30, Number(body.qrIntervalSeconds) || 300));
    db.settings = { namaInstansi, subjudul, timezone, qrIntervalSeconds };
    addAuditLog(
      db,
      authUser,
      'UBAH_PENGATURAN',
      'Pengaturan',
      `Memperbarui pengaturan sistem (zona waktu: ${timezone}, interval QR: ${qrIntervalSeconds} detik).`
    );
    writeStorage(db);
    return db.settings as T;
  }

  // ==================== TEACHERS ====================
  if (method === 'GET' && pathname === '/api/teachers') {
    const isAdmin = authUser.role === 'admin';
    const search = cleanText(params.get('search'), 100).toLowerCase();
    const statusFilter = cleanText(params.get('status'), 20);
    let list = db.users.filter((u) => u.role === 'guru');
    if (!isAdmin) {
      list = list.filter((u) => u.status === 'aktif');
    } else if (statusFilter === 'aktif' || statusFilter === 'nonaktif') {
      list = list.filter((u) => u.status === statusFilter);
    }
    if (search) {
      list = list.filter(
        (u) =>
          u.namaLengkap.toLowerCase().includes(search) ||
          u.username.toLowerCase().includes(search) ||
          u.guruCode.toLowerCase().includes(search)
      );
    }
    list.sort((a, b) => a.namaLengkap.localeCompare(b.namaLengkap));
    if (!isAdmin) {
      return list.map((u) => ({
        id: u.id,
        guruCode: u.guruCode,
        namaLengkap: u.namaLengkap,
        status: u.status,
      })) as T;
    }
    return list.map(toPublicUser) as T;
  }

  const teacherStatusMatch = pathname.match(/^\/api\/teachers\/([^/]+)\/status$/);
  if (method === 'PATCH' && teacherStatusMatch) {
    requireAdmin(authUser);
    const id = teacherStatusMatch[1];
    const user = db.users.find((u) => u.id === id && u.role === 'guru');
    if (!user) throw new LocalStoreError('Data guru tidak ditemukan.', 404);
    const nextStatus = body.status === 'nonaktif' ? 'nonaktif' : 'aktif';
    user.status = nextStatus;
    user.updatedAt = new Date().toISOString();
    addAuditLog(
      db,
      authUser,
      nextStatus === 'aktif' ? 'AKTIFKAN_GURU' : 'NONAKTIFKAN_GURU',
      'Data Guru',
      `${nextStatus === 'aktif' ? 'Mengaktifkan kembali' : 'Menonaktifkan'} akun guru: ${user.namaLengkap} (${user.guruCode}).`,
      user.id
    );
    writeStorage(db);
    return toPublicUser(user) as T;
  }

  if (method === 'POST' && pathname === '/api/teachers/import') {
    requireAdmin(authUser);
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (rows.length === 0) throw new LocalStoreError('Tidak ada data guru untuk diimpor.', 400);
    if (rows.length > 300) throw new LocalStoreError('Maksimal 300 data guru per sekali impor.', 400);

    const nowIso = new Date().toISOString();
    const nowParts = getNowInTimezone(db.settings.timezone);
    const added: StoredUser[] = [];
    const skipped: { row: number; reason: string; nama?: string }[] = [];

    for (let idx = 0; idx < rows.length; idx += 1) {
      const raw = rows[idx];
      if (!raw || typeof raw !== 'object') {
        skipped.push({ row: idx + 1, reason: 'Format baris tidak valid.' });
        continue;
      }
      const r = raw as Record<string, unknown>;
      const namaLengkap = cleanText(r.namaLengkap, 120);
      const username = cleanText(r.username, 60).toLowerCase().replace(/\s+/g, '');
      const password = typeof r.password === 'string' ? r.password.trim() : '';
      const nomorHp = cleanText(r.nomorHp, 30);
      const catatan = cleanText(r.catatan, 240);

      if (!namaLengkap) {
        skipped.push({ row: idx + 1, reason: 'Nama lengkap kosong.' });
        continue;
      }
      if (!username || username.length < 3) {
        skipped.push({ row: idx + 1, nama: namaLengkap, reason: 'Username minimal 3 karakter.' });
        continue;
      }
      if (password.length < 6) {
        skipped.push({ row: idx + 1, nama: namaLengkap, reason: 'Password minimal 6 karakter.' });
        continue;
      }
      if (db.users.some((u) => u.username.toLowerCase() === username)) {
        skipped.push({ row: idx + 1, nama: namaLengkap, reason: `Username "${username}" sudah ada.` });
        continue;
      }

      db.counters.guruSeq += 1;
      const guru: StoredUser = {
        id: randomId(),
        guruCode: `GR-${String(db.counters.guruSeq).padStart(3, '0')}`,
        namaLengkap,
        username,
        passwordHash: await hashPassword(password),
        role: 'guru',
        status: 'aktif',
        nomorHp,
        catatan,
        tanggalPendaftaran: nowParts.tanggal,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.users.push(guru);
      added.push(guru);
    }

    if (added.length > 0) {
      addAuditLog(db, authUser, 'IMPOR_GURU', 'Data Guru', `Mengimpor ${added.length} guru dari file Excel/CSV (${skipped.length} dilewati).`);
      writeStorage(db);
    }
    return {
      importedCount: added.length,
      skippedCount: skipped.length,
      imported: added.map(toPublicUser),
      skipped,
    } as T;
  }

  const teacherIdMatch = pathname.match(/^\/api\/teachers\/([^/]+)$/);
  if (teacherIdMatch) {
    const id = teacherIdMatch[1];
    if (method === 'GET') {
      if (authUser.role !== 'admin' && authUser.id !== id) {
        throw new LocalStoreError('Akses ditolak.', 403);
      }
      const user = db.users.find((u) => u.id === id);
      if (!user) throw new LocalStoreError('Data guru tidak ditemukan.', 404);
      const schedules = db.schedules.filter((s) => s.guruId === id).map((s) => enrichSchedule(db, s));
      const attendances = db.attendances
        .filter((a) => a.guruId === id)
        .sort((a, b) => b.timestampScan.localeCompare(a.timestampScan))
        .slice(0, 50)
        .map((a) => enrichAttendance(db, a));
      const badals = db.badalRequests
        .filter((b) => b.guruPenggantiId === id || b.guruDigantikanId === id)
        .sort((a, b) => b.tanggal.localeCompare(a.tanggal))
        .slice(0, 30)
        .map((b) => enrichBadal(db, b));
      return { guru: toPublicUser(user), schedules, attendances, badals } as T;
    }

    if (method === 'PUT') {
      requireAdmin(authUser);
      const user = db.users.find((u) => u.id === id && u.role === 'guru');
      if (!user) throw new LocalStoreError('Data guru tidak ditemukan.', 404);
      const namaLengkap = cleanText(body.namaLengkap, 120);
      const username = cleanText(body.username, 60).toLowerCase().replace(/\s+/g, '');
      const newPassword = typeof body.password === 'string' ? body.password : '';
      const nomorHp = cleanText(body.nomorHp, 30);
      const catatan = cleanText(body.catatan, 240);

      if (!namaLengkap) throw new LocalStoreError('Nama lengkap guru wajib diisi.', 400);
      if (!username || username.length < 3) throw new LocalStoreError('Username minimal 3 karakter.', 400);
      if (db.users.some((u) => u.id !== user.id && u.username.toLowerCase() === username)) {
        throw new LocalStoreError(`Username "${username}" sudah digunakan.`, 409);
      }
      if (newPassword && newPassword.length < 6) {
        throw new LocalStoreError('Password baru minimal 6 karakter.', 400);
      }

      user.namaLengkap = namaLengkap;
      user.username = username;
      user.nomorHp = nomorHp;
      user.catatan = catatan;
      if (newPassword) {
        user.passwordHash = await hashPassword(newPassword);
      }
      user.updatedAt = new Date().toISOString();
      addAuditLog(
        db,
        authUser,
        'EDIT_GURU',
        'Data Guru',
        `Memperbarui data guru: ${user.namaLengkap} (${user.guruCode})${newPassword ? ' termasuk reset password' : ''}.`,
        user.id
      );
      writeStorage(db);
      return toPublicUser(user) as T;
    }
  }

  if (method === 'POST' && pathname === '/api/teachers') {
    requireAdmin(authUser);
    const namaLengkap = cleanText(body.namaLengkap, 120);
    const username = cleanText(body.username, 60).toLowerCase().replace(/\s+/g, '');
    const password = typeof body.password === 'string' ? body.password : '';
    const nomorHp = cleanText(body.nomorHp, 30);
    const catatan = cleanText(body.catatan, 240);

    if (!namaLengkap) throw new LocalStoreError('Nama lengkap guru wajib diisi.', 400);
    if (!username || username.length < 3) throw new LocalStoreError('Username minimal 3 karakter tanpa spasi.', 400);
    if (password.length < 6) throw new LocalStoreError('Password minimal 6 karakter.', 400);
    if (db.users.some((u) => u.username.toLowerCase() === username)) {
      throw new LocalStoreError(`Username "${username}" sudah digunakan.`, 409);
    }

    const nowIso = new Date().toISOString();
    const nowParts = getNowInTimezone(db.settings.timezone);
    db.counters.guruSeq += 1;
    const guru: StoredUser = {
      id: randomId(),
      guruCode: `GR-${String(db.counters.guruSeq).padStart(3, '0')}`,
      namaLengkap,
      username,
      passwordHash: await hashPassword(password),
      role: 'guru',
      status: 'aktif',
      nomorHp,
      catatan,
      tanggalPendaftaran: nowParts.tanggal,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.users.push(guru);
    addAuditLog(
      db,
      authUser,
      'TAMBAH_GURU',
      'Data Guru',
      `Menambahkan guru baru: ${guru.namaLengkap} (${guru.guruCode}, username: ${guru.username}).`,
      guru.id
    );
    writeStorage(db);
    return toPublicUser(guru) as T;
  }

  // ==================== PROGRAMS ====================
  if (method === 'GET' && pathname === '/api/programs') {
    return db.programs as T;
  }
  if (method === 'POST' && pathname === '/api/programs') {
    requireAdmin(authUser);
    const nama = cleanText(body.nama, 100);
    const deskripsi = cleanText(body.deskripsi, 240);
    const sesiTerkait = Array.isArray(body.sesiTerkait)
      ? body.sesiTerkait.map((s: unknown) => cleanText(s, 40)).filter(Boolean)
      : [];
    if (!nama) throw new LocalStoreError('Nama program wajib diisi.', 400);
    const nowIso = new Date().toISOString();
    db.counters.programSeq += 1;
    const prog: Program = {
      id: randomId(),
      kode: `PRG-${String(db.counters.programSeq).padStart(2, '0')}`,
      nama,
      deskripsi,
      sesiTerkait,
      status: 'aktif',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.programs.push(prog);
    addAuditLog(db, authUser, 'TAMBAH_PROGRAM', 'Program Mengajar', `Menambahkan program: ${prog.nama} (${prog.kode}).`, prog.id);
    writeStorage(db);
    return prog as T;
  }
  const progIdMatch = pathname.match(/^\/api\/programs\/([^/]+)$/);
  if (progIdMatch) {
    requireAdmin(authUser);
    const id = progIdMatch[1];
    if (method === 'PUT') {
      const prog = db.programs.find((p) => p.id === id);
      if (!prog) throw new LocalStoreError('Program tidak ditemukan.', 404);
      const nama = cleanText(body.nama, 100);
      if (!nama) throw new LocalStoreError('Nama program wajib diisi.', 400);
      prog.nama = nama;
      prog.deskripsi = cleanText(body.deskripsi, 240);
      prog.sesiTerkait = Array.isArray(body.sesiTerkait)
        ? body.sesiTerkait.map((s: unknown) => cleanText(s, 40)).filter(Boolean)
        : prog.sesiTerkait;
      prog.status = body.status === 'nonaktif' ? 'nonaktif' : 'aktif';
      prog.updatedAt = new Date().toISOString();
      addAuditLog(db, authUser, 'EDIT_PROGRAM', 'Program Mengajar', `Memperbarui program: ${prog.nama} (${prog.kode}).`, prog.id);
      writeStorage(db);
      return prog as T;
    }
    if (method === 'DELETE') {
      const idx = db.programs.findIndex((p) => p.id === id);
      if (idx === -1) throw new LocalStoreError('Program tidak ditemukan.', 404);
      if (db.schedules.some((s) => s.programId === id)) {
        throw new LocalStoreError('Program masih digunakan pada jadwal guru. Nonaktifkan program atau hapus jadwal terkait terlebih dahulu.', 409);
      }
      const [removed] = db.programs.splice(idx, 1);
      addAuditLog(db, authUser, 'HAPUS_PROGRAM', 'Program Mengajar', `Menghapus program: ${removed.nama} (${removed.kode}).`, removed.id);
      writeStorage(db);
      return { ok: true } as T;
    }
  }

  // ==================== SHIFTS ====================
  if (method === 'GET' && pathname === '/api/shifts') {
    return [...db.shifts].sort((a, b) => a.urutan - b.urutan) as T;
  }
  if (method === 'POST' && pathname === '/api/shifts') {
    requireAdmin(authUser);
    const nama = cleanText(body.nama, 60);
    const deskripsi = cleanText(body.deskripsi, 200);
    if (!nama) throw new LocalStoreError('Nama shift wajib diisi.', 400);
    const nowIso = new Date().toISOString();
    db.counters.shiftSeq += 1;
    const shift: Shift = {
      id: randomId(),
      kode: `SHF-${String(db.counters.shiftSeq).padStart(2, '0')}`,
      nama,
      deskripsi,
      urutan: Number(body.urutan) || db.shifts.length + 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.shifts.push(shift);
    addAuditLog(db, authUser, 'TAMBAH_SHIFT', 'Data Shift', `Menambahkan kategori shift: ${shift.nama}.`, shift.id);
    writeStorage(db);
    return shift as T;
  }
  const shiftIdMatch = pathname.match(/^\/api\/shifts\/([^/]+)$/);
  if (shiftIdMatch) {
    requireAdmin(authUser);
    const id = shiftIdMatch[1];
    if (method === 'PUT') {
      const shift = db.shifts.find((s) => s.id === id);
      if (!shift) throw new LocalStoreError('Shift tidak ditemukan.', 404);
      const nama = cleanText(body.nama, 60);
      if (!nama) throw new LocalStoreError('Nama shift wajib diisi.', 400);
      shift.nama = nama;
      shift.deskripsi = cleanText(body.deskripsi, 200);
      shift.urutan = Number(body.urutan) || shift.urutan;
      shift.updatedAt = new Date().toISOString();
      addAuditLog(db, authUser, 'EDIT_SHIFT', 'Data Shift', `Memperbarui kategori shift: ${shift.nama}.`, shift.id);
      writeStorage(db);
      return shift as T;
    }
    if (method === 'DELETE') {
      const idx = db.shifts.findIndex((s) => s.id === id);
      if (idx === -1) throw new LocalStoreError('Shift tidak ditemukan.', 404);
      if (db.schedules.some((s) => s.shiftId === id)) {
        throw new LocalStoreError('Shift masih digunakan pada jadwal guru.', 409);
      }
      const [removed] = db.shifts.splice(idx, 1);
      addAuditLog(db, authUser, 'HAPUS_SHIFT', 'Data Shift', `Menghapus kategori shift: ${removed.nama}.`, removed.id);
      writeStorage(db);
      return { ok: true } as T;
    }
  }

  // ==================== SCHEDULES ====================
  if (method === 'GET' && pathname === '/api/schedules') {
    const guruIdFilter = cleanText(params.get('guruId'), 100);
    let list = db.schedules;
    if (authUser.role !== 'admin') {
      list = list.filter((s) => s.guruId === authUser.id);
    } else if (guruIdFilter) {
      list = list.filter((s) => s.guruId === guruIdFilter);
    }
    return list
      .map((s) => enrichSchedule(db, s))
      .sort((a, b) => (a.guruNama || '').localeCompare(b.guruNama || '') || a.jamMulai.localeCompare(b.jamMulai)) as T;
  }
  if (method === 'POST' && pathname === '/api/schedules') {
    requireAdmin(authUser);
    const guruId = cleanText(body.guruId, 100);
    const programId = cleanText(body.programId, 100);
    const shiftId = cleanText(body.shiftId, 100);
    const hariBertugas: DayName[] = Array.isArray(body.hariBertugas)
      ? body.hariBertugas.filter((d: unknown): d is DayName => VALID_DAYS.has(d as DayName))
      : [];
    const tanggalMulai = cleanText(body.tanggalMulai, 20);
    const tanggalAkhirRaw = cleanText(body.tanggalAkhir, 20);
    const tanggalAkhir = tanggalAkhirRaw || null;
    const jamMulai = cleanText(body.jamMulai, 10);
    const toleransiMenit = Math.max(0, Math.min(180, Number(body.toleransiMenit) || 0));
    const status = body.status === 'nonaktif' ? 'nonaktif' : 'aktif';

    const guru = db.users.find((u) => u.id === guruId && u.role === 'guru');
    const prog = db.programs.find((p) => p.id === programId);
    const shift = db.shifts.find((s) => s.id === shiftId);
    if (!guru || !prog || !shift) throw new LocalStoreError('Guru, program mengajar, dan shift wajib dipilih dengan benar.', 400);
    if (hariBertugas.length === 0) throw new LocalStoreError('Pilih minimal satu hari bertugas.', 400);
    if (!DATE_RE.test(tanggalMulai) || (tanggalAkhir && !DATE_RE.test(tanggalAkhir))) {
      throw new LocalStoreError('Format tanggal tidak valid (gunakan YYYY-MM-DD).', 400);
    }
    if (tanggalAkhir && tanggalAkhir < tanggalMulai) {
      throw new LocalStoreError('Tanggal akhir tidak boleh lebih awal dari tanggal mulai.', 400);
    }
    if (!TIME_RE.test(jamMulai)) throw new LocalStoreError('Format jam mulai tidak valid (gunakan HH:mm).', 400);

    const nowIso = new Date().toISOString();
    const schedule: Schedule = {
      id: randomId(),
      guruId,
      programId,
      shiftId,
      hariBertugas,
      tanggalMulai,
      tanggalAkhir,
      jamMulai,
      toleransiMenit,
      status,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.schedules.push(schedule);
    addAuditLog(db, authUser, 'TAMBAH_JADWAL', 'Jadwal Guru', `Menambahkan jadwal ${guru.namaLengkap}: ${prog.nama} (${shift.nama}), jam ${jamMulai}, toleransi ${toleransiMenit} menit.`, schedule.id);
    writeStorage(db);
    return enrichSchedule(db, schedule) as T;
  }
  const schedIdMatch = pathname.match(/^\/api\/schedules\/([^/]+)$/);
  if (schedIdMatch) {
    requireAdmin(authUser);
    const id = schedIdMatch[1];
    if (method === 'PUT') {
      const schedule = db.schedules.find((s) => s.id === id);
      if (!schedule) throw new LocalStoreError('Jadwal tidak ditemukan.', 404);
      const guruId = cleanText(body.guruId, 100);
      const programId = cleanText(body.programId, 100);
      const shiftId = cleanText(body.shiftId, 100);
      const hariBertugas: DayName[] = Array.isArray(body.hariBertugas)
        ? body.hariBertugas.filter((d: unknown): d is DayName => VALID_DAYS.has(d as DayName))
        : [];
      const tanggalMulai = cleanText(body.tanggalMulai, 20);
      const tanggalAkhirRaw = cleanText(body.tanggalAkhir, 20);
      const tanggalAkhir = tanggalAkhirRaw || null;
      const jamMulai = cleanText(body.jamMulai, 10);
      const toleransiMenit = Math.max(0, Math.min(180, Number(body.toleransiMenit) || 0));
      const status = body.status === 'nonaktif' ? 'nonaktif' : 'aktif';

      const guru = db.users.find((u) => u.id === guruId && u.role === 'guru');
      const prog = db.programs.find((p) => p.id === programId);
      const shift = db.shifts.find((s) => s.id === shiftId);
      if (!guru || !prog || !shift || hariBertugas.length === 0 || !DATE_RE.test(tanggalMulai) || !TIME_RE.test(jamMulai)) {
        throw new LocalStoreError('Data jadwal tidak lengkap atau tidak valid.', 400);
      }
      if (tanggalAkhir && (!DATE_RE.test(tanggalAkhir) || tanggalAkhir < tanggalMulai)) {
        throw new LocalStoreError('Tanggal akhir jadwal tidak valid.', 400);
      }

      schedule.guruId = guruId;
      schedule.programId = programId;
      schedule.shiftId = shiftId;
      schedule.hariBertugas = hariBertugas;
      schedule.tanggalMulai = tanggalMulai;
      schedule.tanggalAkhir = tanggalAkhir;
      schedule.jamMulai = jamMulai;
      schedule.toleransiMenit = toleransiMenit;
      schedule.status = status;
      schedule.updatedAt = new Date().toISOString();
      addAuditLog(db, authUser, 'EDIT_JADWAL', 'Jadwal Guru', `Memperbarui jadwal ${guru.namaLengkap}: ${prog.nama} (${shift.nama}), jam ${jamMulai}, toleransi ${toleransiMenit} menit.`, schedule.id);
      writeStorage(db);
      return enrichSchedule(db, schedule) as T;
    }
    if (method === 'DELETE') {
      const idx = db.schedules.findIndex((s) => s.id === id);
      if (idx === -1) throw new LocalStoreError('Jadwal tidak ditemukan.', 404);
      const [removed] = db.schedules.splice(idx, 1);
      const guru = db.users.find((u) => u.id === removed.guruId);
      addAuditLog(db, authUser, 'HAPUS_JADWAL', 'Jadwal Guru', `Menghapus jadwal milik ${guru?.namaLengkap || 'Guru'}.`, removed.id);
      writeStorage(db);
      return { ok: true } as T;
    }
  }

  // ==================== QR CODE ====================
  if (method === 'GET' && pathname === '/api/qr/active') {
    requireAdmin(authUser);
    const active = ensureActiveQr(db, false);
    return buildActiveQrState(db, active) as T;
  }

  if (method === 'POST' && pathname === '/api/qr/rotate') {
    requireAdmin(authUser);
    const active = ensureActiveQr(db, true);
    addAuditLog(db, authUser, 'ROTASI_QR', 'QR Code', `Administrator memperbarui QR Code dinamis secara manual (${active.token}).`);
    writeStorage(db);
    return buildActiveQrState(db, active) as T;
  }

  if (method === 'POST' && pathname === '/api/qr/validate') {
    const validation = validateQrTokenStatus(db, String(body.token || ''));
    if (!validation.valid) {
      throw new LocalStoreError(validation.reason, 400, validation.expired);
    }
    const nowParts = getNowInTimezone(db.settings.timezone);
    const sessions = getEligibleSessionsForUser(db, authUser.id, nowParts.tanggal, nowParts.hari);
    const active = ensureActiveQr(db, false);
    return {
      valid: true,
      token: validation.token,
      expiresAt: active.expiresAt,
      remainingSeconds: Math.max(0, Math.ceil((active.expiresAt - Date.now()) / 1000)),
      tanggalHariIni: nowParts.tanggal,
      hariIni: nowParts.hari,
      waktuSekarang: nowParts.waktu,
      sessions,
    } as T;
  }

  // ==================== ATTENDANCE ====================
  if (method === 'POST' && pathname === '/api/attendance/checkin') {
    const qrCheck = validateQrTokenStatus(db, String(body.token || ''));
    if (!qrCheck.valid) {
      throw new LocalStoreError(qrCheck.reason, 400, qrCheck.expired);
    }
    const refType = body.refType === 'badal' ? 'badal' : 'schedule';
    const refId = cleanText(body.refId, 120);
    if (!refId) throw new LocalStoreError('Pilih program dan sesi mengajar terlebih dahulu.', 400);

    const nowParts = getNowInTimezone(db.settings.timezone);
    const eligible = getEligibleSessionsForUser(db, authUser.id, nowParts.tanggal, nowParts.hari);
    const session = eligible.find((s) => s.refType === refType && s.refId === refId);
    if (!session) {
      throw new LocalStoreError('Sesi tersebut tidak termasuk jadwal aktif Anda atau penugasan badal yang telah disetujui hari ini.', 403);
    }
    if (session.sudahAbsen) {
      throw new LocalStoreError('Anda sudah melakukan absensi untuk program dan sesi ini pada hari ini.', 409);
    }

    const punctuality = evaluatePunctuality(session.jamMulai, session.toleransiMenit, nowParts.minutesSinceMidnight);
    const nowIso = new Date().toISOString();
    const record: AttendanceRecord = {
      id: randomId(),
      guruId: authUser.id,
      guruNama: authUser.namaLengkap,
      guruCode: authUser.guruCode,
      programId: session.programId,
      programNama: session.programNama,
      shiftId: session.shiftId,
      shiftNama: session.shiftNama,
      tanggal: nowParts.tanggal,
      hari: nowParts.hari,
      jenis: session.jenis,
      refType,
      refId,
      jamMulaiJadwal: session.jamMulai,
      toleransiMenit: session.toleransiMenit,
      waktuScan: nowParts.waktu,
      timestampScan: nowIso,
      status: punctuality.status,
      menitTerlambat: punctuality.menitTerlambat,
      guruDigantikanId: session.guruDigantikanId || null,
      guruDigantikanNama: session.guruDigantikanNama || null,
      qrTokenUsed: qrCheck.token,
      keterangan:
        session.jenis === 'Badal'
          ? `Absensi Badal menggantikan ${session.guruDigantikanNama || 'Guru'}`
          : 'Absensi QR mandiri tepat sesi',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.attendances.unshift(record);
    addAuditLog(
      db,
      authUser,
      'ABSENSI_QR',
      'Absensi',
      `${authUser.namaLengkap} melakukan absensi ${session.jenis} (${session.programNama} - ${session.shiftNama}) status ${record.status}${record.menitTerlambat > 0 ? ` (${record.menitTerlambat} menit dari jam mulai)` : ''}.`,
      record.id
    );
    writeStorage(db);
    return enrichAttendance(db, record) as T;
  }

  if (method === 'POST' && pathname === '/api/attendance/manual') {
    requireAdmin(authUser);
    const guruId = cleanText(body.guruId, 100);
    const programId = cleanText(body.programId, 100);
    const shiftId = cleanText(body.shiftId, 100);
    const tanggal = cleanText(body.tanggal, 20);
    const jenis: AttendanceKind = body.jenis === 'Badal' ? 'Badal' : 'Reguler';
    const status = cleanText(body.status, 30) as AttendanceStatus;
    const keterangan = cleanText(body.keterangan, 240);
    const guruDigantikanId = cleanText(body.guruDigantikanId, 100) || null;

    const validStatuses = new Set<AttendanceStatus>(['Hadir', 'Terlambat', 'Izin', 'Sakit', 'Tidak Hadir']);
    if (!validStatuses.has(status) || !DATE_RE.test(tanggal)) {
      throw new LocalStoreError('Tanggal atau status kehadiran tidak valid.', 400);
    }
    const guru = db.users.find((u) => u.id === guruId && u.role === 'guru');
    const prog = db.programs.find((p) => p.id === programId);
    const shift = db.shifts.find((s) => s.id === shiftId);
    if (!guru || !prog || !shift) throw new LocalStoreError('Guru, program, dan shift wajib dipilih.', 400);

    const existing = db.attendances.find(
      (a) =>
        a.guruId === guruId &&
        a.tanggal === tanggal &&
        a.programId === programId &&
        a.shiftId === shiftId &&
        a.jenis === jenis
    );
    const nowIso = new Date().toISOString();
    const nowParts = getNowInTimezone(db.settings.timezone);
    const digantikan = guruDigantikanId ? db.users.find((u) => u.id === guruDigantikanId) : null;

    if (existing) {
      const prevStatus = existing.status;
      existing.status = status;
      existing.keterangan = keterangan || `Diubah manual oleh admin (${authUser.namaLengkap})`;
      existing.updatedAt = nowIso;
      addAuditLog(db, authUser, 'UBAH_ABSENSI', 'Absensi', `Mengubah status absensi ${guru.namaLengkap} (${prog.nama} - ${shift.nama}, ${tanggal}) dari ${prevStatus} menjadi ${status}.`, existing.id);
      writeStorage(db);
      return enrichAttendance(db, existing) as T;
    }

    const record: AttendanceRecord = {
      id: randomId(),
      guruId,
      guruNama: guru.namaLengkap,
      guruCode: guru.guruCode,
      programId,
      programNama: prog.nama,
      shiftId,
      shiftNama: shift.nama,
      tanggal,
      hari: getDayNameForDateString(tanggal),
      jenis,
      refType: 'manual',
      refId: `manual-${randomId().slice(0, 8)}`,
      jamMulaiJadwal: '00:00',
      toleransiMenit: 0,
      waktuScan: nowParts.waktu,
      timestampScan: nowIso,
      status,
      menitTerlambat: 0,
      guruDigantikanId,
      guruDigantikanNama: digantikan?.namaLengkap || null,
      qrTokenUsed: null,
      keterangan: keterangan || `Pencatatan manual oleh admin (${authUser.namaLengkap})`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.attendances.unshift(record);
    addAuditLog(db, authUser, 'CATAT_ABSENSI_MANUAL', 'Absensi', `Mencatat status ${status} manual untuk ${guru.namaLengkap} (${prog.nama} - ${shift.nama}, ${tanggal}).`, record.id);
    writeStorage(db);
    return enrichAttendance(db, record) as T;
  }

  if (method === 'GET' && pathname === '/api/attendance') {
    let list = db.attendances;
    if (authUser.role !== 'admin') {
      list = list.filter((a) => a.guruId === authUser.id);
    } else {
      const guruId = cleanText(params.get('guruId'), 100);
      if (guruId) list = list.filter((a) => a.guruId === guruId);
    }
    const tanggal = cleanText(params.get('tanggal'), 20);
    if (tanggal && DATE_RE.test(tanggal)) list = list.filter((a) => a.tanggal === tanggal);
    return list
      .map((a) => enrichAttendance(db, a))
      .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.waktuScan.localeCompare(a.waktuScan)) as T;
  }

  // ==================== BADAL ====================
  if (method === 'GET' && pathname === '/api/badal') {
    let list = db.badalRequests;
    if (authUser.role !== 'admin') {
      list = list.filter(
        (b) => b.guruPenggantiId === authUser.id || b.guruDigantikanId === authUser.id || b.dibuatOlehId === authUser.id
      );
    }
    return list
      .map((b) => enrichBadal(db, b))
      .sort((a, b) => {
        if (Boolean(a.berulangHarian) !== Boolean(b.berulangHarian)) {
          return a.berulangHarian ? -1 : 1;
        }
        return b.tanggal.localeCompare(a.tanggal) || b.createdAt.localeCompare(a.createdAt);
      }) as T;
  }

  if (method === 'POST' && pathname === '/api/badal') {
    const isAdmin = authUser.role === 'admin';
    const guruPenggantiId = cleanText(body.guruPenggantiId, 100) || (isAdmin ? '' : authUser.id);
    const guruDigantikanId = cleanText(body.guruDigantikanId, 100);
    const programId = cleanText(body.programId, 100);
    const shiftId = cleanText(body.shiftId, 100);
    const tanggal = cleanText(body.tanggal, 20);
    const jamMulai = cleanText(body.jamMulai, 10);
    const toleransiMenit = Math.max(0, Math.min(180, Number(body.toleransiMenit) || 15));
    const alasan = cleanText(body.alasan, 300);

    if (!guruPenggantiId || !guruDigantikanId || !programId || !shiftId) {
      throw new LocalStoreError('Guru pengganti, guru yang digantikan, program, dan shift wajib dipilih.', 400);
    }
    if (guruPenggantiId === guruDigantikanId) {
      throw new LocalStoreError('Guru pengganti dan guru yang digantikan tidak boleh sama.', 400);
    }
    if (!DATE_RE.test(tanggal) || !TIME_RE.test(jamMulai)) {
      throw new LocalStoreError('Format tanggal atau jam mulai tidak valid.', 400);
    }
    const pengganti = db.users.find((u) => u.id === guruPenggantiId && u.role === 'guru');
    const digantikan = db.users.find((u) => u.id === guruDigantikanId && u.role === 'guru');
    const prog = db.programs.find((p) => p.id === programId);
    const shift = db.shifts.find((s) => s.id === shiftId);
    if (!pengganti || !digantikan || !prog || !shift) {
      throw new LocalStoreError('Data guru, program, atau shift tidak valid.', 400);
    }

    const nowIso = new Date().toISOString();
    const status = isAdmin && body.langsungSetujui !== false ? 'disetujui' : 'menunggu';
    const item: BadalRequest = {
      id: randomId(),
      guruPenggantiId,
      guruDigantikanId,
      programId,
      shiftId,
      tanggal,
      jamMulai,
      toleransiMenit,
      alasan,
      catatanAdmin: isAdmin && status === 'disetujui' ? 'Ditugaskan langsung oleh administrator.' : '',
      status,
      dibuatOlehId: authUser.id,
      diprosesOlehId: isAdmin && status === 'disetujui' ? authUser.id : null,
      diprosesPada: isAdmin && status === 'disetujui' ? nowIso : null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.badalRequests.unshift(item);
    addAuditLog(
      db,
      authUser,
      status === 'disetujui' ? 'TUGASKAN_BADAL' : 'AJUKAN_BADAL',
      'Guru Badal',
      `${pengganti.namaLengkap} menggantikan ${digantikan.namaLengkap} pada ${prog.nama} (${shift.nama}), ${tanggal} — status: ${status}.`,
      item.id
    );
    writeStorage(db);
    return enrichBadal(db, item) as T;
  }

  const badalDecisionMatch = pathname.match(/^\/api\/badal\/([^/]+)\/decision$/);
  if (method === 'PATCH' && badalDecisionMatch) {
    requireAdmin(authUser);
    const id = badalDecisionMatch[1];
    const item = db.badalRequests.find((b) => b.id === id);
    if (!item) throw new LocalStoreError('Data badal tidak ditemukan.', 404);
    const decision = body.status === 'disetujui' ? 'disetujui' : body.status === 'ditolak' ? 'ditolak' : null;
    if (!decision) throw new LocalStoreError('Keputusan harus disetujui atau ditolak.', 400);

    item.status = decision;
    item.catatanAdmin = cleanText(body.catatanAdmin, 240);
    item.diprosesOlehId = authUser.id;
    item.diprosesPada = new Date().toISOString();
    item.updatedAt = item.diprosesPada;
    const enriched = enrichBadal(db, item);
    addAuditLog(
      db,
      authUser,
      decision === 'disetujui' ? 'SETUJUI_BADAL' : 'TOLAK_BADAL',
      'Guru Badal',
      `${decision === 'disetujui' ? 'Menyetujui' : 'Menolak'} penugasan badal ${enriched.guruPenggantiNama} menggantikan ${enriched.guruDigantikanNama} (${enriched.tanggal}).`,
      item.id
    );
    writeStorage(db);
    return enriched as T;
  }

  const badalIdMatch = pathname.match(/^\/api\/badal\/([^/]+)$/);
  if (method === 'DELETE' && badalIdMatch) {
    requireAdmin(authUser);
    const idx = db.badalRequests.findIndex((b) => b.id === badalIdMatch[1]);
    if (idx === -1) throw new LocalStoreError('Data badal tidak ditemukan.', 404);
    const [removed] = db.badalRequests.splice(idx, 1);
    addAuditLog(db, authUser, 'HAPUS_BADAL', 'Guru Badal', `Menghapus data badal tanggal ${removed.tanggal}.`, removed.id);
    writeStorage(db);
    return { ok: true } as T;
  }

  // ==================== CORRECTIONS ====================
  if (method === 'GET' && pathname === '/api/corrections') {
    let list = db.corrections;
    if (authUser.role !== 'admin') {
      list = list.filter((c) => c.guruId === authUser.id);
    }
    return list
      .map((c) => enrichCorrection(db, c))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)) as T;
  }

  if (method === 'POST' && pathname === '/api/corrections') {
    const programId = cleanText(body.programId, 100);
    const shiftId = cleanText(body.shiftId, 100);
    const tanggal = cleanText(body.tanggal, 20);
    const alasan = cleanText(body.alasan, 400);
    const validKategori = new Set([
      'Lupa melakukan scan',
      'QR Code mengalami gangguan',
      'Terjadi kesalahan pencatatan',
      'Lainnya',
    ]);
    const kategoriRaw = cleanText(body.kategoriAlasan, 80);
    const kategoriAlasan = (validKategori.has(kategoriRaw)
      ? kategoriRaw
      : 'Lupa melakukan scan') as CorrectionRequest['kategoriAlasan'];
    const validStatus = new Set(['Hadir', 'Terlambat', 'Izin', 'Sakit']);
    const statusRaw = cleanText(body.statusDiajukan, 20);
    const statusDiajukan = (validStatus.has(statusRaw)
      ? statusRaw
      : 'Hadir') as CorrectionRequest['statusDiajukan'];

    const prog = db.programs.find((p) => p.id === programId);
    const shift = db.shifts.find((s) => s.id === shiftId);
    if (!prog || !shift || !DATE_RE.test(tanggal) || !alasan) {
      throw new LocalStoreError('Program, sesi, tanggal, dan alasan wajib diisi.', 400);
    }

    const bukti = validateProofFile(body.bukti);
    const nowIso = new Date().toISOString();
    const item: CorrectionRequest = {
      id: randomId(),
      guruId: authUser.id,
      programId,
      shiftId,
      tanggal,
      kategoriAlasan,
      alasan,
      statusDiajukan,
      bukti,
      status: 'menunggu',
      catatanAdmin: '',
      diprosesOlehId: null,
      diprosesPada: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.corrections.unshift(item);
    addAuditLog(db, authUser, 'AJUKAN_KOREKSI', 'Koreksi Absensi', `${authUser.namaLengkap} mengajukan koreksi ${statusDiajukan} (${prog.nama} - ${shift.nama}, ${tanggal}): ${kategoriAlasan}.`, item.id);
    writeStorage(db);
    return enrichCorrection(db, item) as T;
  }

  const corrDecisionMatch = pathname.match(/^\/api\/corrections\/([^/]+)\/decision$/);
  if (method === 'PATCH' && corrDecisionMatch) {
    requireAdmin(authUser);
    const item = db.corrections.find((c) => c.id === corrDecisionMatch[1]);
    if (!item) throw new LocalStoreError('Pengajuan koreksi tidak ditemukan.', 404);
    if (item.status !== 'menunggu') throw new LocalStoreError('Pengajuan koreksi ini sudah diproses sebelumnya.', 409);
    const decision = body.status === 'disetujui' ? 'disetujui' : body.status === 'ditolak' ? 'ditolak' : null;
    if (!decision) throw new LocalStoreError('Keputusan harus disetujui atau ditolak.', 400);

    const nowIso = new Date().toISOString();
    item.status = decision;
    item.catatanAdmin = cleanText(body.catatanAdmin, 240);
    item.diprosesOlehId = authUser.id;
    item.diprosesPada = nowIso;
    item.updatedAt = nowIso;

    const guru = db.users.find((u) => u.id === item.guruId);
    const prog = db.programs.find((p) => p.id === item.programId);
    const shift = db.shifts.find((s) => s.id === item.shiftId);

    if (decision === 'disetujui' && guru && prog && shift) {
      const existingAtt = db.attendances.find(
        (a) =>
          a.guruId === item.guruId &&
          a.tanggal === item.tanggal &&
          a.programId === item.programId &&
          a.shiftId === item.shiftId &&
          a.jenis === 'Reguler'
      );
      if (existingAtt) {
        existingAtt.status = item.statusDiajukan;
        existingAtt.koreksiId = item.id;
        existingAtt.keterangan = `Diperbarui melalui koreksi disetujui: ${item.kategoriAlasan}`;
        existingAtt.updatedAt = nowIso;
      } else {
        const nowParts = getNowInTimezone(db.settings.timezone);
        db.attendances.unshift({
          id: randomId(),
          guruId: guru.id,
          guruNama: guru.namaLengkap,
          guruCode: guru.guruCode,
          programId: prog.id,
          programNama: prog.nama,
          shiftId: shift.id,
          shiftNama: shift.nama,
          tanggal: item.tanggal,
          hari: getDayNameForDateString(item.tanggal),
          jenis: 'Reguler',
          refType: 'correction',
          refId: item.id,
          jamMulaiJadwal: '00:00',
          toleransiMenit: 0,
          waktuScan: nowParts.waktu,
          timestampScan: nowIso,
          status: item.statusDiajukan,
          menitTerlambat: 0,
          guruDigantikanId: null,
          guruDigantikanNama: null,
          qrTokenUsed: null,
          keterangan: `Dicatat melalui koreksi disetujui: ${item.kategoriAlasan} — ${item.alasan}`,
          koreksiId: item.id,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }

    addAuditLog(
      db,
      authUser,
      decision === 'disetujui' ? 'SETUJUI_KOREKSI' : 'TOLAK_KOREKSI',
      'Koreksi Absensi',
      `${decision === 'disetujui' ? 'Menyetujui' : 'Menolak'} koreksi milik ${guru?.namaLengkap || 'Guru'} (${prog?.nama || ''} - ${shift?.nama || ''}, ${item.tanggal}) menjadi ${item.statusDiajukan}.`,
      item.id
    );
    writeStorage(db);
    return enrichCorrection(db, item) as T;
  }

  // ==================== DASHBOARDS ====================
  if (method === 'GET' && pathname === '/api/dashboard/admin') {
    requireAdmin(authUser);
    const nowParts = getNowInTimezone(db.settings.timezone);
    const today = nowParts.tanggal;
    const todayDay = nowParts.hari;
    const activeTeachers = db.users.filter((u) => u.role === 'guru' && u.status === 'aktif');

    let totalSesiTerjadwalHariIni = 0;
    const scheduledGuruIdsToday = new Set<string>();
    const attendedGuruIdsToday = new Set<string>();
    const lateGuruIdsToday = new Set<string>();

    for (const g of activeTeachers) {
      const eligible = getEligibleSessionsForUser(db, g.id, today, todayDay);
      if (eligible.length > 0) {
        scheduledGuruIdsToday.add(g.id);
        totalSesiTerjadwalHariIni += eligible.length;
      }
    }

    const todayAttendances = db.attendances.filter((a) => a.tanggal === today);
    for (const a of todayAttendances) {
      if (a.status === 'Hadir') attendedGuruIdsToday.add(a.guruId);
      if (a.status === 'Terlambat') lateGuruIdsToday.add(a.guruId);
    }

    let guruBelumAbsenHariIni = 0;
    for (const gid of scheduledGuruIdsToday) {
      if (!attendedGuruIdsToday.has(gid) && !lateGuruIdsToday.has(gid)) {
        guruBelumAbsenHariIni += 1;
      }
    }

    const grafik7Hari = [];
    for (let i = -6; i <= 0; i += 1) {
      const d = addDays(today, i);
      const dayAtt = db.attendances.filter((a) => a.tanggal === d);
      grafik7Hari.push({
        tanggal: d,
        label: formatShortIdDate(d),
        hadir: dayAtt.filter((a) => a.status === 'Hadir').length,
        terlambat: dayAtt.filter((a) => a.status === 'Terlambat').length,
        izin: dayAtt.filter((a) => a.status === 'Izin').length,
        sakit: dayAtt.filter((a) => a.status === 'Sakit').length,
        tidakHadir: dayAtt.filter((a) => a.status === 'Tidak Hadir').length,
      });
    }

    const summary: AdminDashboardSummary = {
      tanggalHariIni: today,
      hariIni: todayDay,
      waktuSekarang: nowParts.waktu,
      timezone: db.settings.timezone,
      totalGuruAktif: activeTeachers.length,
      totalSesiTerjadwalHariIni,
      sesiSudahDiabsenHariIni: todayAttendances.length,
      guruSudahHadirHariIni: attendedGuruIdsToday.size,
      guruTerlambatHariIni: lateGuruIdsToday.size,
      guruBelumAbsenHariIni,
      badalMenunggu: db.badalRequests.filter((b) => b.status === 'menunggu').length,
      koreksiMenunggu: db.corrections.filter((c) => c.status === 'menunggu').length,
      grafik7Hari,
      distribusiHariIni: [
        { name: 'Hadir', value: todayAttendances.filter((a) => a.status === 'Hadir').length, fill: '#7c3aed' },
        { name: 'Terlambat', value: todayAttendances.filter((a) => a.status === 'Terlambat').length, fill: '#d97706' },
        { name: 'Izin', value: todayAttendances.filter((a) => a.status === 'Izin').length, fill: '#3b82f6' },
        { name: 'Sakit', value: todayAttendances.filter((a) => a.status === 'Sakit').length, fill: '#0ea5e9' },
        { name: 'Belum Absen', value: guruBelumAbsenHariIni, fill: '#e4e4e7' },
      ],
      aktivitasTerbaru: db.auditLogs.slice(0, 12),
    };
    return summary as T;
  }

  if (method === 'GET' && pathname === '/api/dashboard/teacher') {
    const nowParts = getNowInTimezone(db.settings.timezone);
    const summary: TeacherDashboardSummary = {
      guru: toPublicUser(authUser),
      tanggalHariIni: nowParts.tanggal,
      hariIni: nowParts.hari,
      waktuSekarang: nowParts.waktu,
      timezone: db.settings.timezone,
      sesiHariIni: getEligibleSessionsForUser(db, authUser.id, nowParts.tanggal, nowParts.hari),
      riwayatTerbaru: db.attendances
        .filter((a) => a.guruId === authUser.id)
        .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.waktuScan.localeCompare(a.waktuScan))
        .slice(0, 20)
        .map((a) => enrichAttendance(db, a)),
      koreksiTerbaru: db.corrections
        .filter((c) => c.guruId === authUser.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 10)
        .map((c) => enrichCorrection(db, c)),
      badalAktif: db.badalRequests
        .filter(
          (b) =>
            (b.guruPenggantiId === authUser.id || b.guruDigantikanId === authUser.id) &&
            (Boolean(b.berulangHarian) || b.tanggal >= addDays(nowParts.tanggal, -7))
        )
        .sort((a, b) => {
          if (Boolean(a.berulangHarian) !== Boolean(b.berulangHarian)) {
            return a.berulangHarian ? -1 : 1;
          }
          return b.tanggal.localeCompare(a.tanggal);
        })
        .slice(0, 15)
        .map((b) => enrichBadal(db, b)),
    };
    return summary as T;
  }

  // ==================== RECAP ====================
  if (method === 'GET' && pathname === '/api/recap') {
    requireAdmin(authUser);
    const nowParts = getNowInTimezone(db.settings.timezone);
    const periodeRaw = cleanText(params.get('periode'), 20);
    const periode: 'harian' | 'mingguan' | 'bulanan' =
      periodeRaw === 'mingguan' ? 'mingguan' : periodeRaw === 'bulanan' ? 'bulanan' : 'harian';
    const refDateRaw = cleanText(params.get('date'), 20);
    const refDate = DATE_RE.test(refDateRaw) ? refDateRaw : nowParts.tanggal;

    const guruFilter = cleanText(params.get('guruId'), 100);
    const programFilter = cleanText(params.get('programId'), 100);
    const shiftFilter = cleanText(params.get('shiftId'), 100);
    const statusFilter = cleanText(params.get('status'), 30);

    const { startDate, endDate } = getDateRangeForPeriod(periode, refDate);
    const allDates = enumerateDates(startDate, endDate);

    const rawAttendances = db.attendances.filter((a) => {
      if (a.tanggal < startDate || a.tanggal > endDate) return false;
      if (guruFilter && a.guruId !== guruFilter) return false;
      if (programFilter && a.programId !== programFilter) return false;
      if (shiftFilter && a.shiftId !== shiftFilter) return false;
      if (statusFilter && a.status !== statusFilter) return false;
      return true;
    });

    const teachers = db.users
      .filter((u) => u.role === 'guru' && (!guruFilter || u.id === guruFilter))
      .sort((a, b) => a.namaLengkap.localeCompare(b.namaLengkap));

    const buildRecapForKind = (jenis: AttendanceKind) => {
      const detail = rawAttendances
        .filter((a) => a.jenis === jenis)
        .map((a) => enrichAttendance(db, a))
        .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.waktuScan.localeCompare(a.waktuScan));

      const sesiRows: RecapSessionRow[] = [];
      const dayRows: RecapDayRow[] = [];

      for (const t of teachers) {
        const tAtt = detail.filter((a) => a.guruId === t.id);
        let scheduledCount = 0;
        const scheduledAbsentDays = new Set<string>();

        if (jenis === 'Reguler') {
          for (const d of allDates) {
            const hari = getDayNameForDateString(d);
            const matchingScheds = db.schedules.filter((s) => {
              if (s.guruId !== t.id) return false;
              if (!scheduleAppliesOnDate(s, d, hari)) return false;
              if (programFilter && s.programId !== programFilter) return false;
              if (shiftFilter && s.shiftId !== shiftFilter) return false;
              return true;
            });
            scheduledCount += matchingScheds.length;
            if (d <= nowParts.tanggal && matchingScheds.length > 0 && !statusFilter) {
              const hasAnyAttDay = db.attendances.some(
                (a) => a.guruId === t.id && a.tanggal === d && a.jenis === 'Reguler'
              );
              if (!hasAnyAttDay) scheduledAbsentDays.add(d);
            }
          }
        } else {
          for (const d of allDates) {
            scheduledCount += db.badalRequests.filter((b) => {
              if (b.guruPenggantiId !== t.id || b.status !== 'disetujui') return false;
              if (programFilter && b.programId !== programFilter) return false;
              if (shiftFilter && b.shiftId !== shiftFilter) return false;
              return b.berulangHarian ? d >= b.tanggal : b.tanggal === d;
            }).length;
          }
        }

        if (tAtt.length === 0 && (jenis === 'Badal' ? scheduledCount === 0 : !guruFilter && scheduledCount === 0)) {
          continue;
        }

        const hadir = tAtt.filter((a) => a.status === 'Hadir').length;
        const terlambat = tAtt.filter((a) => a.status === 'Terlambat').length;
        const izin = tAtt.filter((a) => a.status === 'Izin').length;
        const sakit = tAtt.filter((a) => a.status === 'Sakit').length;
        const tidakHadir = tAtt.filter((a) => a.status === 'Tidak Hadir').length;

        sesiRows.push({
          guruId: t.id,
          guruCode: t.guruCode,
          guruNama: t.namaLengkap,
          jenis,
          hadir,
          terlambat,
          izin,
          sakit,
          tidakHadir,
          totalSesi: hadir + terlambat + izin + sakit + tidakHadir,
          totalTerjadwal: scheduledCount,
        });

        const daysHadir = new Set<string>();
        const daysTerlambat = new Set<string>();
        const daysMasuk = new Set<string>();
        const daysIzin = new Set<string>();
        const daysSakit = new Set<string>();
        const daysTidakHadir = new Set<string>(scheduledAbsentDays);

        for (const a of tAtt) {
          if (a.status === 'Hadir') {
            daysHadir.add(a.tanggal);
            daysMasuk.add(a.tanggal);
          } else if (a.status === 'Terlambat') {
            daysTerlambat.add(a.tanggal);
            daysMasuk.add(a.tanggal);
          } else if (a.status === 'Izin') {
            daysIzin.add(a.tanggal);
          } else if (a.status === 'Sakit') {
            daysSakit.add(a.tanggal);
          } else if (a.status === 'Tidak Hadir') {
            daysTidakHadir.add(a.tanggal);
          }
        }

        dayRows.push({
          guruId: t.id,
          guruCode: t.guruCode,
          guruNama: t.namaLengkap,
          jenis,
          hariHadir: daysHadir.size,
          hariTerlambat: daysTerlambat.size,
          hariTotalMasuk: daysMasuk.size,
          hariIzin: daysIzin.size,
          hariSakit: daysSakit.size,
          hariTidakHadir: daysTidakHadir.size,
        });
      }

      return { sesiRows, dayRows, detail };
    };

    const reguler = buildRecapForKind('Reguler');
    const badal = buildRecapForKind('Badal');
    const payload: RecapResponse = {
      periode,
      startDate,
      endDate,
      rekapSesiReguler: reguler.sesiRows,
      rekapSesiBadal: badal.sesiRows,
      rekapHariReguler: reguler.dayRows,
      rekapHariBadal: badal.dayRows,
      detailReguler: reguler.detail,
      detailBadal: badal.detail,
    };
    return payload as T;
  }

  // ==================== AUDIT LOGS ====================
  if (method === 'GET' && pathname === '/api/audit-logs') {
    requireAdmin(authUser);
    const search = cleanText(params.get('search'), 100).toLowerCase();
    let logs = db.auditLogs;
    if (search) {
      logs = logs.filter(
        (l) =>
          l.actorNama.toLowerCase().includes(search) ||
          l.aksi.toLowerCase().includes(search) ||
          l.entitas.toLowerCase().includes(search) ||
          l.detail.toLowerCase().includes(search)
      );
    }
    return logs.slice(0, 200) as T;
  }

  // ==================== BACKUP & RESTORE ====================
  if (method === 'GET' && pathname === '/api/backup/status') {
    requireAdmin(authUser);
    return getDbStats(db) as T;
  }

  if (method === 'POST' && pathname === '/api/backup/restore') {
    requireAdmin(authUser);
    const normalized = normalizeDb(body.data);
    if (!normalized) {
      throw new LocalStoreError('Format file backup tidak valid atau tidak memiliki data akun.', 400);
    }
    if (!normalized.users.some((u) => u.role === 'admin' && u.status === 'aktif')) {
      throw new LocalStoreError('Backup harus memuat minimal satu akun Administrator aktif.', 400);
    }
    addAuditLog(
      normalized,
      authUser,
      'PULIHKAN_DATABASE',
      'Sistem',
      `Administrator memulihkan database dari file cadangan (${normalized.users.length} akun, ${normalized.schedules.length} jadwal, ${normalized.attendances.length} absensi).`
    );
    writeStorage(normalized);
    return {
      ok: true,
      stats: getDbStats(normalized),
      settings: normalized.settings,
    } as T;
  }

  throw new LocalStoreError(`Operasi tidak ditemukan: ${method} ${pathname}`, 404);
}
