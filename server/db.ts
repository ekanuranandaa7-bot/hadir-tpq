import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AppSettings,
  AttendanceRecord,
  AuditLog,
  BadalRequest,
  CorrectionRequest,
  Program,
  Schedule,
  Shift,
  UserPublic,
  UserRole,
} from '../src/types.ts';
import { hashPassword, maskEncryptedPassword } from './auth.ts';
import { getNowInTimezone } from './dateUtils.ts';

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

export interface StoredQrToken {
  token: string;
  issuedAt: number;
  expiresAt: number;
}

export interface DatabaseSchema {
  settings: AppSettings;
  users: StoredUser[];
  programs: Program[];
  shifts: Shift[];
  schedules: Schedule[];
  badalRequests: BadalRequest[];
  attendances: AttendanceRecord[];
  corrections: CorrectionRequest[];
  auditLogs: AuditLog[];
  activeQr: StoredQrToken | null;
  expiredQrTokens: StoredQrToken[];
  counters: {
    guruSeq: number;
    programSeq: number;
    shiftSeq: number;
  };
}

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(MODULE_DIR, '..');
const DATA_DIR = path.resolve(PROJECT_ROOT, 'data');
const DB_FILE = path.resolve(DATA_DIR, 'hadir-tpq-db.json');
const DB_BACKUP_FILE = path.resolve(DATA_DIR, 'hadir-tpq-db.backup.json');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function generateQrCodeValue(): string {
  // Easy-to-read 8-char uppercase alphanumeric code without ambiguous chars (O/0, I/1)
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let part = '';
  for (let i = 0; i < 6; i += 1) {
    part += chars[bytes[i] % chars.length];
  }
  return `HTPQ-${part}`;
}

function createInitialDatabase(): DatabaseSchema {
  const nowIso = new Date().toISOString();
  const tz = 'Asia/Jakarta';
  const nowParts = getNowInTimezone(tz);
  const initialAdminPassword = 'adminTPQAlHIJRAH2017-2025';

  const adminUser: StoredUser = {
    id: crypto.randomUUID(),
    guruCode: 'ADM-001',
    namaLengkap: 'Administrator TPQ',
    username: 'Admin',
    passwordHash: hashPassword(initialAdminPassword),
    role: 'admin',
    status: 'aktif',
    nomorHp: '',
    catatan: 'Akun administrator bawaan sistem HADIR TPQ Al-Hijrah',
    tanggalPendaftaran: nowParts.tanggal,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  // Exact 4 shifts required by prompt
  const shifts: Shift[] = [
    {
      id: 'shift-pagi',
      kode: 'SHF-01',
      nama: 'Pagi',
      deskripsi: 'Sesi pembelajaran pagi hari',
      urutan: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'shift-siang',
      kode: 'SHF-02',
      nama: 'Siang',
      deskripsi: 'Sesi pembelajaran siang hari',
      urutan: 2,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'shift-sore',
      kode: 'SHF-03',
      nama: 'Sore',
      deskripsi: 'Sesi pembelajaran sore hari',
      urutan: 3,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'shift-malam',
      kode: 'SHF-04',
      nama: 'Malam',
      deskripsi: 'Sesi pembelajaran malam hari',
      urutan: 4,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // Exact 6 teaching programs required by prompt
  const programs: Program[] = [
    {
      id: 'prog-tpq-pagi',
      kode: 'PRG-01',
      nama: 'TPQ Pagi',
      deskripsi: 'Program TPQ sesi pagi',
      sesiTerkait: ['Pagi'],
      status: 'aktif',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prog-pra-sd',
      kode: 'PRG-02',
      nama: 'Pra SD',
      deskripsi: 'Program persiapan masuk SD sesi pagi',
      sesiTerkait: ['Pagi'],
      status: 'aktif',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prog-tpq-pagi-sore',
      kode: 'PRG-03',
      nama: 'TPQ Pagi dan Sore',
      deskripsi: 'Program TPQ sesi pagi dan sore',
      sesiTerkait: ['Pagi', 'Sore'],
      status: 'aktif',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prog-tpq-siang',
      kode: 'PRG-04',
      nama: 'TPQ Siang',
      deskripsi: 'Program TPQ sesi siang',
      sesiTerkait: ['Siang'],
      status: 'aktif',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prog-pra-ptpt',
      kode: 'PRG-05',
      nama: 'Pra PTPT',
      deskripsi: 'Program Pra PTPT sesi sore',
      sesiTerkait: ['Sore'],
      status: 'aktif',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prog-ptpt',
      kode: 'PRG-06',
      nama: 'PTPT',
      deskripsi: 'Program PTPT sesi malam',
      sesiTerkait: ['Malam'],
      status: 'aktif',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const initLog: AuditLog = {
    id: crypto.randomUUID(),
    actorId: 'system',
    actorNama: 'Sistem HADIR TPQ',
    actorRole: 'system',
    aksi: 'INISIALISASI',
    entitas: 'Sistem',
    entitasId: null,
    detail: 'Database diinisialisasi dengan 1 akun admin bawaan, 6 program mengajar, dan 4 kategori shift.',
    timestamp: nowIso,
    tanggal: nowParts.tanggal,
    waktu: nowParts.waktu,
  };

  return {
    settings: {
      namaInstansi: 'TPQ Al-Hijrah',
      subjudul: 'Sistem Absensi Mandiri Guru TPQ Al-Hijrah',
      timezone: tz,
      qrIntervalSeconds: 300,
    },
    users: [adminUser], // NO dummy teachers!
    programs,
    shifts,
    schedules: [],
    badalRequests: [],
    attendances: [],
    corrections: [],
    auditLogs: [initLog],
    activeQr: null,
    expiredQrTokens: [],
    counters: {
      guruSeq: 0,
      programSeq: 6,
      shiftSeq: 4,
    },
  };
}

let dbCache: DatabaseSchema | null = null;
let lastLoadedMtimeMs = 0;

function normalizeDatabase(raw: unknown): DatabaseSchema | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<DatabaseSchema>;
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
    timezone:
      typeof parsed.settings?.timezone === 'string' && parsed.settings.timezone.trim()
        ? parsed.settings.timezone
        : 'Asia/Jakarta',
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
    counters: {
      guruSeq: Math.max(Number(parsed.counters?.guruSeq) || 0, guruCount),
      programSeq: Math.max(Number(parsed.counters?.programSeq) || 0, programs.length),
      shiftSeq: Math.max(Number(parsed.counters?.shiftSeq) || 0, shifts.length),
    },
  };
}

function readDbFromFile(filePath: string): DatabaseSchema | null {
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf8');
  if (!raw.trim()) return null;
  return normalizeDatabase(JSON.parse(raw));
}

function writeFileDurable(targetPath: string, content: string): void {
  const tmpFile = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  const fd = fs.openSync(tmpFile, 'w');
  try {
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpFile, targetPath);
}

export function getDb(): DatabaseSchema {
  ensureDataDir();

  // Reload if disk file exists and changed externally since last cache read
  if (dbCache && fs.existsSync(DB_FILE)) {
    try {
      const st = fs.statSync(DB_FILE);
      if (st.mtimeMs === lastLoadedMtimeMs) {
        return dbCache;
      }
      const reloaded = readDbFromFile(DB_FILE);
      if (reloaded) {
        dbCache = reloaded;
        lastLoadedMtimeMs = st.mtimeMs;
        return dbCache;
      }
    } catch {
      return dbCache;
    }
  } else if (dbCache) {
    return dbCache;
  }

  // Primary load from disk
  if (fs.existsSync(DB_FILE)) {
    try {
      const loaded = readDbFromFile(DB_FILE);
      if (loaded) {
        dbCache = loaded;
        lastLoadedMtimeMs = fs.statSync(DB_FILE).mtimeMs;
        return dbCache;
      }
    } catch {
      // Preserve unreadable primary file for inspection instead of silently wiping
      const quarantine = path.resolve(DATA_DIR, `hadir-tpq-db.corrupt.${Date.now()}.json`);
      try {
        fs.copyFileSync(DB_FILE, quarantine);
      } catch {
        // Ignore copy errors
      }
    }
  }

  // Recover from automatic backup before ever creating a new initial DB
  if (fs.existsSync(DB_BACKUP_FILE)) {
    try {
      const recovered = readDbFromFile(DB_BACKUP_FILE);
      if (recovered) {
        dbCache = recovered;
        saveDb(recovered);
        return dbCache;
      }
    } catch {
      // Continue below
    }
  }

  const initial = createInitialDatabase();
  dbCache = initial;
  saveDb(initial);
  return initial;
}

export function saveDb(db: DatabaseSchema): void {
  ensureDataDir();
  const serialized = JSON.stringify(db, null, 2);

  // Preserve previous valid primary file as rolling backup before replacing
  if (fs.existsSync(DB_FILE)) {
    try {
      const currentRaw = fs.readFileSync(DB_FILE, 'utf8');
      if (currentRaw.trim() && normalizeDatabase(JSON.parse(currentRaw))) {
        writeFileDurable(DB_BACKUP_FILE, currentRaw);
      }
    } catch {
      // Do not overwrite backup if current primary is unreadable
    }
  }

  writeFileDurable(DB_FILE, serialized);
  dbCache = db;
  try {
    lastLoadedMtimeMs = fs.statSync(DB_FILE).mtimeMs;
  } catch {
    lastLoadedMtimeMs = Date.now();
  }
}

export function getDbStats(db: DatabaseSchema) {
  return {
    storageFile: 'data/hadir-tpq-db.json',
    hasBackup: fs.existsSync(DB_BACKUP_FILE),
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

export function replaceDbFromBackup(raw: unknown): DatabaseSchema {
  const normalized = normalizeDatabase(raw);
  if (!normalized) {
    throw new Error('Format file backup tidak valid atau tidak memiliki data akun.');
  }
  const hasAdmin = normalized.users.some((u) => u.role === 'admin' && u.status === 'aktif');
  if (!hasAdmin) {
    throw new Error('Backup harus memuat minimal satu akun Administrator aktif.');
  }
  saveDb(normalized);
  return normalized;
}

export function toPublicUser(u: StoredUser): UserPublic {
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

export function addAuditLog(
  db: DatabaseSchema,
  actor: { id: string; namaLengkap: string; role: UserRole | 'system' },
  aksi: string,
  entitas: string,
  detail: string,
  entitasId?: string | null
): AuditLog {
  const nowParts = getNowInTimezone(db.settings.timezone);
  const entry: AuditLog = {
    id: crypto.randomUUID(),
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

export function ensureActiveQr(db: DatabaseSchema, forceRotate = false): StoredQrToken {
  const now = Date.now();
  const durationMs = (db.settings.qrIntervalSeconds || 300) * 1000;

  if (!forceRotate && db.activeQr && now < db.activeQr.expiresAt) {
    return db.activeQr;
  }

  if (db.activeQr) {
    db.expiredQrTokens.unshift(db.activeQr);
    if (db.expiredQrTokens.length > 100) {
      db.expiredQrTokens = db.expiredQrTokens.slice(0, 100);
    }
  }

  const nextToken: StoredQrToken = {
    token: generateQrCodeValue(),
    issuedAt: now,
    expiresAt: now + durationMs,
  };
  db.activeQr = nextToken;
  saveDb(db);
  return nextToken;
}

export function formatNextGuruCode(db: DatabaseSchema): string {
  db.counters.guruSeq += 1;
  return `GR-${String(db.counters.guruSeq).padStart(3, '0')}`;
}

export function formatNextProgramCode(db: DatabaseSchema): string {
  db.counters.programSeq += 1;
  return `PRG-${String(db.counters.programSeq).padStart(2, '0')}`;
}

export function formatNextShiftCode(db: DatabaseSchema): string {
  db.counters.shiftSeq += 1;
  return `SHF-${String(db.counters.shiftSeq).padStart(2, '0')}`;
}
