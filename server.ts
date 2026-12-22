import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  AttendanceKind,
  AttendanceRecord,
  AttendanceStatus,
  BadalRequest,
  CorrectionProof,
  CorrectionRequest,
  DayName,
  EligibleSession,
  RecapDayRow,
  RecapResponse,
  RecapSessionRow,
  Schedule,
} from './src/types.ts';
import {
  createSessionToken,
  hashPassword,
  revokeSessionToken,
  verifyPassword,
  verifySessionToken,
} from './server/auth.ts';
import {
  addAuditLog,
  ensureActiveQr,
  formatNextGuruCode,
  formatNextProgramCode,
  formatNextShiftCode,
  getDb,
  getDbStats,
  replaceDbFromBackup,
  saveDb,
  toPublicUser,
} from './server/db.ts';
import type { DatabaseSchema, StoredUser } from './server/db.ts';
import {
  addDays,
  enumerateDates,
  evaluatePunctuality,
  formatShortIdDate,
  getDateRangeForPeriod,
  getDayNameForDateString,
  getNowInTimezone,
  safeTimezone,
} from './server/dateUtils.ts';

dotenv.config();

const VALID_DAYS = new Set<DayName>(['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu']);
const VALID_PROOF_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);
const MAX_PROOF_BYTES = 2 * 1024 * 1024; // 2MB
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

interface AuthenticatedRequest extends Request {
  authUser?: StoredUser;
  authToken?: string;
}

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

function enrichSchedule(db: DatabaseSchema, s: Schedule): Schedule {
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

function enrichBadal(db: DatabaseSchema, b: BadalRequest): BadalRequest {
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

function enrichAttendance(db: DatabaseSchema, a: AttendanceRecord): AttendanceRecord {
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

function enrichCorrection(db: DatabaseSchema, c: CorrectionRequest): CorrectionRequest {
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
  db: DatabaseSchema,
  userId: string,
  tanggal: string,
  hari: DayName
): EligibleSession[] {
  const sessions: EligibleSession[] = [];

  // 1. Regular schedules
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

  // 2. Approved badal assignments where this teacher is substitute
  const badals = db.badalRequests.filter(
    (b) => b.guruPenggantiId === userId && b.tanggal === tanggal && b.status === 'disetujui'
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

function validateQrTokenStatus(
  db: DatabaseSchema,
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
  const wasExpired = db.expiredQrTokens.some((t) => t.token === token);
  if (wasExpired) {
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

function validateProofFile(raw: unknown): CorrectionProof | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const fileName = cleanText(obj.fileName, 140).replace(/[/\\<>:"|?*]/g, '_');
  const mimeType = cleanText(obj.mimeType, 80);
  const dataUrl = typeof obj.dataUrl === 'string' ? obj.dataUrl : '';
  const sizeBytes = Number(obj.sizeBytes) || 0;
  if (!fileName || !VALID_PROOF_MIMES.has(mimeType)) return null;
  if (sizeBytes <= 0 || sizeBytes > MAX_PROOF_BYTES) return null;
  const expectedPrefix = `data:${mimeType};base64,`;
  if (!dataUrl.startsWith(expectedPrefix)) return null;
  if (dataUrl.length > MAX_PROOF_BYTES * 1.5) return null;
  return { fileName, mimeType, sizeBytes, dataUrl };
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi login diperlukan. Silakan masuk terlebih dahulu.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sesi Anda telah berakhir. Silakan login kembali.' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === payload.userId);
  if (!user) {
    res.status(401).json({ error: 'Akun tidak ditemukan.' });
    return;
  }
  if (user.status !== 'aktif') {
    res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh administrator.' });
    return;
  }
  req.authUser = user;
  req.authToken = token;
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Akses ditolak. Fitur ini khusus administrator.' });
    return;
  }
  next();
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Ensure DB initialized on startup
  const initialDb = getDb();
  ensureActiveQr(initialDb, false);

  // Security headers (no X-Frame-Options to remain iframe-friendly)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', app: 'HADIR TPQ' });
  });

  // ==================== AUTH ====================
  app.post('/api/auth/login', (req, res) => {
    const username = cleanText(req.body?.username, 80).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!username || !password) {
      res.status(400).json({ error: 'Username dan password wajib diisi.' });
      return;
    }

    const db = getDb();
    const user = db.users.find((u) => u.username.toLowerCase() === username);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Username atau password salah.' });
      return;
    }
    if (user.status !== 'aktif') {
      res.status(403).json({ error: 'Akun Anda nonaktif. Hubungi administrator TPQ.' });
      return;
    }

    const token = createSessionToken(user.id, user.role);
    addAuditLog(db, user, 'LOGIN', 'Autentikasi', `${user.namaLengkap} (${user.role}) masuk ke sistem.`, user.id);
    saveDb(db);

    res.json({
      token,
      user: toPublicUser(user),
      settings: db.settings,
    });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authToken) revokeSessionToken(req.authToken);
    const db = getDb();
    if (req.authUser) {
      addAuditLog(db, req.authUser, 'LOGOUT', 'Autentikasi', `${req.authUser.namaLengkap} keluar dari sistem.`, req.authUser.id);
      saveDb(db);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    res.json({
      user: toPublicUser(req.authUser!),
      settings: db.settings,
    });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
    const oldPassword = typeof req.body?.oldPassword === 'string' ? req.body.oldPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!oldPassword || newPassword.length < 6) {
      res.status(400).json({ error: 'Password lama wajib diisi dan password baru minimal 6 karakter.' });
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user || !verifyPassword(oldPassword, user.passwordHash)) {
      res.status(400).json({ error: 'Password lama tidak sesuai.' });
      return;
    }
    user.passwordHash = hashPassword(newPassword);
    user.updatedAt = new Date().toISOString();
    addAuditLog(db, user, 'UBAH_PASSWORD', 'Akun', `${user.namaLengkap} memperbarui password akun.`, user.id);
    saveDb(db);
    res.json({ ok: true, message: 'Password berhasil diperbarui.' });
  });

  // ==================== SETTINGS ====================
  app.get('/api/settings', requireAuth, (_req, res) => {
    const db = getDb();
    res.json(db.settings);
  });

  app.put('/api/settings', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const namaInstansi = cleanText(req.body?.namaInstansi, 100) || db.settings.namaInstansi;
    const subjudul = cleanText(req.body?.subjudul, 160) || db.settings.subjudul;
    const timezone = safeTimezone(cleanText(req.body?.timezone, 40));
    const qrIntervalSeconds = Math.min(600, Math.max(30, Number(req.body?.qrIntervalSeconds) || 300));

    db.settings = { namaInstansi, subjudul, timezone, qrIntervalSeconds };
    addAuditLog(db, req.authUser!, 'UBAH_PENGATURAN', 'Pengaturan', `Memperbarui pengaturan sistem (zona waktu: ${timezone}, interval QR: ${qrIntervalSeconds} detik).`);
    saveDb(db);
    res.json(db.settings);
  });

  // ==================== TEACHERS (DATA GURU) ====================
  app.get('/api/teachers', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const isAdmin = req.authUser!.role === 'admin';
    const search = cleanText(req.query.search, 100).toLowerCase();
    const statusFilter = cleanText(req.query.status, 20);

    let list = db.users.filter((u) => u.role === 'guru');
    if (!isAdmin) {
      // Teachers only see minimal active list for selecting who they substitute in Badal requests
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
      res.json(
        list.map((u) => ({
          id: u.id,
          guruCode: u.guruCode,
          namaLengkap: u.namaLengkap,
          status: u.status,
        }))
      );
      return;
    }

    res.json(list.map(toPublicUser));
  });

  app.get('/api/teachers/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = req.params.id;
    if (req.authUser!.role !== 'admin' && req.authUser!.id !== id) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }
    const user = db.users.find((u) => u.id === id);
    if (!user) {
      res.status(404).json({ error: 'Data guru tidak ditemukan.' });
      return;
    }
    const schedules = db.schedules
      .filter((s) => s.guruId === id)
      .map((s) => enrichSchedule(db, s));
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

    res.json({
      guru: toPublicUser(user),
      schedules,
      attendances,
      badals,
    });
  });

  app.post('/api/teachers', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const namaLengkap = cleanText(req.body?.namaLengkap, 120);
    const username = cleanText(req.body?.username, 60).toLowerCase().replace(/\s+/g, '');
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const nomorHp = cleanText(req.body?.nomorHp, 30);
    const catatan = cleanText(req.body?.catatan, 240);

    if (!namaLengkap) {
      res.status(400).json({ error: 'Nama lengkap guru wajib diisi.' });
      return;
    }
    if (!username || username.length < 3) {
      res.status(400).json({ error: 'Username minimal 3 karakter tanpa spasi.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password minimal 6 karakter.' });
      return;
    }
    if (db.users.some((u) => u.username.toLowerCase() === username)) {
      res.status(409).json({ error: `Username "${username}" sudah digunakan.` });
      return;
    }

    const nowIso = new Date().toISOString();
    const nowParts = getNowInTimezone(db.settings.timezone);
    const guru: StoredUser = {
      id: crypto.randomUUID(),
      guruCode: formatNextGuruCode(db),
      namaLengkap,
      username,
      passwordHash: hashPassword(password),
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
      req.authUser!,
      'TAMBAH_GURU',
      'Data Guru',
      `Menambahkan guru baru: ${guru.namaLengkap} (${guru.guruCode}, username: ${guru.username}).`,
      guru.id
    );
    saveDb(db);
    res.status(201).json(toPublicUser(guru));
  });

  app.post('/api/teachers/import', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      res.status(400).json({ error: 'Tidak ada data guru untuk diimpor.' });
      return;
    }
    if (rows.length > 300) {
      res.status(400).json({ error: 'Maksimal 300 data guru per sekali impor.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const nowParts = getNowInTimezone(db.settings.timezone);
    const added: StoredUser[] = [];
    const skipped: { row: number; reason: string; nama?: string }[] = [];

    rows.forEach((raw: unknown, idx: number) => {
      if (!raw || typeof raw !== 'object') {
        skipped.push({ row: idx + 1, reason: 'Format baris tidak valid.' });
        return;
      }
      const r = raw as Record<string, unknown>;
      const namaLengkap = cleanText(r.namaLengkap, 120);
      const username = cleanText(r.username, 60).toLowerCase().replace(/\s+/g, '');
      const password = typeof r.password === 'string' ? r.password.trim() : '';
      const nomorHp = cleanText(r.nomorHp, 30);
      const catatan = cleanText(r.catatan, 240);

      if (!namaLengkap) {
        skipped.push({ row: idx + 1, reason: 'Nama lengkap kosong.' });
        return;
      }
      if (!username || username.length < 3) {
        skipped.push({ row: idx + 1, nama: namaLengkap, reason: 'Username minimal 3 karakter.' });
        return;
      }
      if (password.length < 6) {
        skipped.push({ row: idx + 1, nama: namaLengkap, reason: 'Password minimal 6 karakter.' });
        return;
      }
      if (db.users.some((u) => u.username.toLowerCase() === username)) {
        skipped.push({ row: idx + 1, nama: namaLengkap, reason: `Username "${username}" sudah ada.` });
        return;
      }

      const guru: StoredUser = {
        id: crypto.randomUUID(),
        guruCode: formatNextGuruCode(db),
        namaLengkap,
        username,
        passwordHash: hashPassword(password),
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
    });

    if (added.length > 0) {
      addAuditLog(
        db,
        req.authUser!,
        'IMPOR_GURU',
        'Data Guru',
        `Mengimpor ${added.length} guru dari file Excel/CSV (${skipped.length} dilewati).`
      );
      saveDb(db);
    }

    res.status(201).json({
      importedCount: added.length,
      skippedCount: skipped.length,
      imported: added.map(toPublicUser),
      skipped,
    });
  });

  app.put('/api/teachers/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.params.id && u.role === 'guru');
    if (!user) {
      res.status(404).json({ error: 'Data guru tidak ditemukan.' });
      return;
    }

    const namaLengkap = cleanText(req.body?.namaLengkap, 120);
    const username = cleanText(req.body?.username, 60).toLowerCase().replace(/\s+/g, '');
    const newPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    const nomorHp = cleanText(req.body?.nomorHp, 30);
    const catatan = cleanText(req.body?.catatan, 240);

    if (!namaLengkap) {
      res.status(400).json({ error: 'Nama lengkap guru wajib diisi.' });
      return;
    }
    if (!username || username.length < 3) {
      res.status(400).json({ error: 'Username minimal 3 karakter.' });
      return;
    }
    if (db.users.some((u) => u.id !== user.id && u.username.toLowerCase() === username)) {
      res.status(409).json({ error: `Username "${username}" sudah digunakan.` });
      return;
    }
    if (newPassword && newPassword.length < 6) {
      res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
      return;
    }

    user.namaLengkap = namaLengkap;
    user.username = username;
    user.nomorHp = nomorHp;
    user.catatan = catatan;
    if (newPassword) {
      user.passwordHash = hashPassword(newPassword);
    }
    user.updatedAt = new Date().toISOString();

    addAuditLog(
      db,
      req.authUser!,
      'EDIT_GURU',
      'Data Guru',
      `Memperbarui data guru: ${user.namaLengkap} (${user.guruCode})${newPassword ? ' termasuk reset password' : ''}.`,
      user.id
    );
    saveDb(db);
    res.json(toPublicUser(user));
  });

  app.patch('/api/teachers/:id/status', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.params.id && u.role === 'guru');
    if (!user) {
      res.status(404).json({ error: 'Data guru tidak ditemukan.' });
      return;
    }
    const nextStatus = req.body?.status === 'nonaktif' ? 'nonaktif' : 'aktif';
    user.status = nextStatus;
    user.updatedAt = new Date().toISOString();

    addAuditLog(
      db,
      req.authUser!,
      nextStatus === 'aktif' ? 'AKTIFKAN_GURU' : 'NONAKTIFKAN_GURU',
      'Data Guru',
      `${nextStatus === 'aktif' ? 'Mengaktifkan kembali' : 'Menonaktifkan'} akun guru: ${user.namaLengkap} (${user.guruCode}).`,
      user.id
    );
    saveDb(db);
    res.json(toPublicUser(user));
  });

  // ==================== PROGRAMS ====================
  app.get('/api/programs', requireAuth, (_req, res) => {
    const db = getDb();
    res.json(db.programs);
  });

  app.post('/api/programs', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const nama = cleanText(req.body?.nama, 100);
    const deskripsi = cleanText(req.body?.deskripsi, 240);
    const sesiTerkait = Array.isArray(req.body?.sesiTerkait)
      ? req.body.sesiTerkait.map((s: unknown) => cleanText(s, 40)).filter(Boolean)
      : [];
    if (!nama) {
      res.status(400).json({ error: 'Nama program wajib diisi.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const prog = {
      id: crypto.randomUUID(),
      kode: formatNextProgramCode(db),
      nama,
      deskripsi,
      sesiTerkait,
      status: 'aktif' as const,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.programs.push(prog);
    addAuditLog(db, req.authUser!, 'TAMBAH_PROGRAM', 'Program Mengajar', `Menambahkan program: ${prog.nama} (${prog.kode}).`, prog.id);
    saveDb(db);
    res.status(201).json(prog);
  });

  app.put('/api/programs/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const prog = db.programs.find((p) => p.id === req.params.id);
    if (!prog) {
      res.status(404).json({ error: 'Program tidak ditemukan.' });
      return;
    }
    const nama = cleanText(req.body?.nama, 100);
    if (!nama) {
      res.status(400).json({ error: 'Nama program wajib diisi.' });
      return;
    }
    prog.nama = nama;
    prog.deskripsi = cleanText(req.body?.deskripsi, 240);
    prog.sesiTerkait = Array.isArray(req.body?.sesiTerkait)
      ? req.body.sesiTerkait.map((s: unknown) => cleanText(s, 40)).filter(Boolean)
      : prog.sesiTerkait;
    prog.status = req.body?.status === 'nonaktif' ? 'nonaktif' : 'aktif';
    prog.updatedAt = new Date().toISOString();
    addAuditLog(db, req.authUser!, 'EDIT_PROGRAM', 'Program Mengajar', `Memperbarui program: ${prog.nama} (${prog.kode}).`, prog.id);
    saveDb(db);
    res.json(prog);
  });

  app.delete('/api/programs/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const idx = db.programs.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Program tidak ditemukan.' });
      return;
    }
    const usedInSchedule = db.schedules.some((s) => s.programId === req.params.id);
    if (usedInSchedule) {
      res.status(409).json({ error: 'Program masih digunakan pada jadwal guru. Nonaktifkan program atau hapus jadwal terkait terlebih dahulu.' });
      return;
    }
    const [removed] = db.programs.splice(idx, 1);
    addAuditLog(db, req.authUser!, 'HAPUS_PROGRAM', 'Program Mengajar', `Menghapus program: ${removed.nama} (${removed.kode}).`, removed.id);
    saveDb(db);
    res.json({ ok: true });
  });

  // ==================== SHIFTS ====================
  app.get('/api/shifts', requireAuth, (_req, res) => {
    const db = getDb();
    res.json([...db.shifts].sort((a, b) => a.urutan - b.urutan));
  });

  app.post('/api/shifts', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const nama = cleanText(req.body?.nama, 60);
    const deskripsi = cleanText(req.body?.deskripsi, 200);
    if (!nama) {
      res.status(400).json({ error: 'Nama shift wajib diisi.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const shift = {
      id: crypto.randomUUID(),
      kode: formatNextShiftCode(db),
      nama,
      deskripsi,
      urutan: Number(req.body?.urutan) || db.shifts.length + 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.shifts.push(shift);
    addAuditLog(db, req.authUser!, 'TAMBAH_SHIFT', 'Data Shift', `Menambahkan kategori shift: ${shift.nama}.`, shift.id);
    saveDb(db);
    res.status(201).json(shift);
  });

  app.put('/api/shifts/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const shift = db.shifts.find((s) => s.id === req.params.id);
    if (!shift) {
      res.status(404).json({ error: 'Shift tidak ditemukan.' });
      return;
    }
    const nama = cleanText(req.body?.nama, 60);
    if (!nama) {
      res.status(400).json({ error: 'Nama shift wajib diisi.' });
      return;
    }
    shift.nama = nama;
    shift.deskripsi = cleanText(req.body?.deskripsi, 200);
    shift.urutan = Number(req.body?.urutan) || shift.urutan;
    shift.updatedAt = new Date().toISOString();
    addAuditLog(db, req.authUser!, 'EDIT_SHIFT', 'Data Shift', `Memperbarui kategori shift: ${shift.nama}.`, shift.id);
    saveDb(db);
    res.json(shift);
  });

  app.delete('/api/shifts/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const idx = db.shifts.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Shift tidak ditemukan.' });
      return;
    }
    if (db.schedules.some((s) => s.shiftId === req.params.id)) {
      res.status(409).json({ error: 'Shift masih digunakan pada jadwal guru.' });
      return;
    }
    const [removed] = db.shifts.splice(idx, 1);
    addAuditLog(db, req.authUser!, 'HAPUS_SHIFT', 'Data Shift', `Menghapus kategori shift: ${removed.nama}.`, removed.id);
    saveDb(db);
    res.json({ ok: true });
  });

  // ==================== SCHEDULES ====================
  app.get('/api/schedules', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const guruIdFilter = cleanText(req.query.guruId, 100);
    let list = db.schedules;
    if (req.authUser!.role !== 'admin') {
      list = list.filter((s) => s.guruId === req.authUser!.id);
    } else if (guruIdFilter) {
      list = list.filter((s) => s.guruId === guruIdFilter);
    }
    res.json(
      list
        .map((s) => enrichSchedule(db, s))
        .sort((a, b) => (a.guruNama || '').localeCompare(b.guruNama || '') || a.jamMulai.localeCompare(b.jamMulai))
    );
  });

  app.post('/api/schedules', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const guruId = cleanText(req.body?.guruId, 100);
    const programId = cleanText(req.body?.programId, 100);
    const shiftId = cleanText(req.body?.shiftId, 100);
    const hariBertugas: DayName[] = Array.isArray(req.body?.hariBertugas)
      ? req.body.hariBertugas.filter((d: unknown): d is DayName => VALID_DAYS.has(d as DayName))
      : [];
    const tanggalMulai = cleanText(req.body?.tanggalMulai, 20);
    const tanggalAkhirRaw = cleanText(req.body?.tanggalAkhir, 20);
    const tanggalAkhir = tanggalAkhirRaw ? tanggalAkhirRaw : null;
    const jamMulai = cleanText(req.body?.jamMulai, 10);
    const toleransiMenit = Math.max(0, Math.min(180, Number(req.body?.toleransiMenit) || 0));
    const status = req.body?.status === 'nonaktif' ? 'nonaktif' : 'aktif';

    const guru = db.users.find((u) => u.id === guruId && u.role === 'guru');
    const prog = db.programs.find((p) => p.id === programId);
    const shift = db.shifts.find((s) => s.id === shiftId);

    if (!guru || !prog || !shift) {
      res.status(400).json({ error: 'Guru, program mengajar, dan shift wajib dipilih dengan benar.' });
      return;
    }
    if (hariBertugas.length === 0) {
      res.status(400).json({ error: 'Pilih minimal satu hari bertugas.' });
      return;
    }
    if (!DATE_RE.test(tanggalMulai) || (tanggalAkhir && !DATE_RE.test(tanggalAkhir))) {
      res.status(400).json({ error: 'Format tanggal tidak valid (gunakan YYYY-MM-DD).' });
      return;
    }
    if (tanggalAkhir && tanggalAkhir < tanggalMulai) {
      res.status(400).json({ error: 'Tanggal akhir tidak boleh lebih awal dari tanggal mulai.' });
      return;
    }
    if (!TIME_RE.test(jamMulai)) {
      res.status(400).json({ error: 'Format jam mulai tidak valid (gunakan HH:mm).' });
      return;
    }

    const nowIso = new Date().toISOString();
    const schedule: Schedule = {
      id: crypto.randomUUID(),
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
    addAuditLog(
      db,
      req.authUser!,
      'TAMBAH_JADWAL',
      'Jadwal Guru',
      `Menambahkan jadwal ${guru.namaLengkap}: ${prog.nama} (${shift.nama}), jam ${jamMulai}, toleransi ${toleransiMenit} menit.`,
      schedule.id
    );
    saveDb(db);
    res.status(201).json(enrichSchedule(db, schedule));
  });

  app.put('/api/schedules/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const schedule = db.schedules.find((s) => s.id === req.params.id);
    if (!schedule) {
      res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
      return;
    }
    const guruId = cleanText(req.body?.guruId, 100);
    const programId = cleanText(req.body?.programId, 100);
    const shiftId = cleanText(req.body?.shiftId, 100);
    const hariBertugas: DayName[] = Array.isArray(req.body?.hariBertugas)
      ? req.body.hariBertugas.filter((d: unknown): d is DayName => VALID_DAYS.has(d as DayName))
      : [];
    const tanggalMulai = cleanText(req.body?.tanggalMulai, 20);
    const tanggalAkhirRaw = cleanText(req.body?.tanggalAkhir, 20);
    const tanggalAkhir = tanggalAkhirRaw ? tanggalAkhirRaw : null;
    const jamMulai = cleanText(req.body?.jamMulai, 10);
    const toleransiMenit = Math.max(0, Math.min(180, Number(req.body?.toleransiMenit) || 0));
    const status = req.body?.status === 'nonaktif' ? 'nonaktif' : 'aktif';

    const guru = db.users.find((u) => u.id === guruId && u.role === 'guru');
    const prog = db.programs.find((p) => p.id === programId);
    const shift = db.shifts.find((s) => s.id === shiftId);
    if (!guru || !prog || !shift || hariBertugas.length === 0 || !DATE_RE.test(tanggalMulai) || !TIME_RE.test(jamMulai)) {
      res.status(400).json({ error: 'Data jadwal tidak lengkap atau tidak valid.' });
      return;
    }
    if (tanggalAkhir && (!DATE_RE.test(tanggalAkhir) || tanggalAkhir < tanggalMulai)) {
      res.status(400).json({ error: 'Tanggal akhir jadwal tidak valid.' });
      return;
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

    addAuditLog(
      db,
      req.authUser!,
      'EDIT_JADWAL',
      'Jadwal Guru',
      `Memperbarui jadwal ${guru.namaLengkap}: ${prog.nama} (${shift.nama}), jam ${jamMulai}, toleransi ${toleransiMenit} menit.`,
      schedule.id
    );
    saveDb(db);
    res.json(enrichSchedule(db, schedule));
  });

  app.delete('/api/schedules/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const idx = db.schedules.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
      return;
    }
    const [removed] = db.schedules.splice(idx, 1);
    const guru = db.users.find((u) => u.id === removed.guruId);
    addAuditLog(
      db,
      req.authUser!,
      'HAPUS_JADWAL',
      'Jadwal Guru',
      `Menghapus jadwal milik ${guru?.namaLengkap || 'Guru'}.`,
      removed.id
    );
    saveDb(db);
    res.json({ ok: true });
  });

  // ==================== QR CODE ====================
  app.get('/api/qr/active', requireAuth, requireAdmin, (_req, res) => {
    const db = getDb();
    const active = ensureActiveQr(db, false);
    const now = Date.now();
    const nowParts = getNowInTimezone(db.settings.timezone);
    res.json({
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
    });
  });

  app.post('/api/qr/rotate', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const active = ensureActiveQr(db, true);
    const now = Date.now();
    const nowParts = getNowInTimezone(db.settings.timezone);
    addAuditLog(db, req.authUser!, 'ROTASI_QR', 'QR Code', `Administrator memperbarui QR Code dinamis secara manual (${active.token}).`);
    saveDb(db);
    res.json({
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
    });
  });

  app.post('/api/qr/validate', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const validation = validateQrTokenStatus(db, req.body?.token);
    if (!validation.valid) {
      res.status(400).json({ error: validation.reason, expired: validation.expired });
      return;
    }

    const nowParts = getNowInTimezone(db.settings.timezone);
    const sessions = getEligibleSessionsForUser(db, req.authUser!.id, nowParts.tanggal, nowParts.hari);
    const active = ensureActiveQr(db, false);

    res.json({
      valid: true,
      token: validation.token,
      expiresAt: active.expiresAt,
      remainingSeconds: Math.max(0, Math.ceil((active.expiresAt - Date.now()) / 1000)),
      tanggalHariIni: nowParts.tanggal,
      hariIni: nowParts.hari,
      waktuSekarang: nowParts.waktu,
      sessions,
    });
  });

  // ==================== ATTENDANCE ====================
  app.post('/api/attendance/checkin', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const qrCheck = validateQrTokenStatus(db, req.body?.token);
    if (!qrCheck.valid) {
      res.status(400).json({ error: qrCheck.reason, expired: qrCheck.expired });
      return;
    }

    const refType = req.body?.refType === 'badal' ? 'badal' : 'schedule';
    const refId = cleanText(req.body?.refId, 120);
    if (!refId) {
      res.status(400).json({ error: 'Pilih program dan sesi mengajar terlebih dahulu.' });
      return;
    }

    const nowParts = getNowInTimezone(db.settings.timezone);
    const eligible = getEligibleSessionsForUser(db, user.id, nowParts.tanggal, nowParts.hari);
    const session = eligible.find((s) => s.refType === refType && s.refId === refId);
    if (!session) {
      res.status(403).json({
        error: 'Sesi tersebut tidak termasuk jadwal aktif Anda atau penugasan badal yang telah disetujui hari ini.',
      });
      return;
    }
    if (session.sudahAbsen) {
      res.status(409).json({
        error: 'Anda sudah melakukan absensi untuk program dan sesi ini pada hari ini.',
      });
      return;
    }

    const punctuality = evaluatePunctuality(
      session.jamMulai,
      session.toleransiMenit,
      nowParts.minutesSinceMidnight
    );
    const nowIso = new Date().toISOString();

    const record: AttendanceRecord = {
      id: crypto.randomUUID(),
      guruId: user.id,
      guruNama: user.namaLengkap,
      guruCode: user.guruCode,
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
      user,
      'ABSENSI_QR',
      'Absensi',
      `${user.namaLengkap} melakukan absensi ${session.jenis} (${session.programNama} - ${session.shiftNama}) status ${record.status}${record.menitTerlambat > 0 ? ` (${record.menitTerlambat} menit dari jam mulai)` : ''}.`,
      record.id
    );
    saveDb(db);

    res.status(201).json(enrichAttendance(db, record));
  });

  app.post('/api/attendance/manual', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const guruId = cleanText(req.body?.guruId, 100);
    const programId = cleanText(req.body?.programId, 100);
    const shiftId = cleanText(req.body?.shiftId, 100);
    const tanggal = cleanText(req.body?.tanggal, 20);
    const jenis: AttendanceKind = req.body?.jenis === 'Badal' ? 'Badal' : 'Reguler';
    const status = cleanText(req.body?.status, 30) as AttendanceStatus;
    const keterangan = cleanText(req.body?.keterangan, 240);
    const guruDigantikanId = cleanText(req.body?.guruDigantikanId, 100) || null;

    const validStatuses = new Set<AttendanceStatus>(['Hadir', 'Terlambat', 'Izin', 'Sakit', 'Tidak Hadir']);
    if (!validStatuses.has(status) || !DATE_RE.test(tanggal)) {
      res.status(400).json({ error: 'Tanggal atau status kehadiran tidak valid.' });
      return;
    }
    const guru = db.users.find((u) => u.id === guruId && u.role === 'guru');
    const prog = db.programs.find((p) => p.id === programId);
    const shift = db.shifts.find((s) => s.id === shiftId);
    if (!guru || !prog || !shift) {
      res.status(400).json({ error: 'Guru, program, dan shift wajib dipilih.' });
      return;
    }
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
      existing.keterangan = keterangan || `Diubah manual oleh admin (${req.authUser!.namaLengkap})`;
      existing.updatedAt = nowIso;
      addAuditLog(
        db,
        req.authUser!,
        'UBAH_ABSENSI',
        'Absensi',
        `Mengubah status absensi ${guru.namaLengkap} (${prog.nama} - ${shift.nama}, ${tanggal}) dari ${prevStatus} menjadi ${status}.`,
        existing.id
      );
      saveDb(db);
      res.json(enrichAttendance(db, existing));
      return;
    }

    const record: AttendanceRecord = {
      id: crypto.randomUUID(),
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
      refId: `manual-${crypto.randomUUID().slice(0, 8)}`,
      jamMulaiJadwal: '00:00',
      toleransiMenit: 0,
      waktuScan: nowParts.waktu,
      timestampScan: nowIso,
      status,
      menitTerlambat: 0,
      guruDigantikanId,
      guruDigantikanNama: digantikan?.namaLengkap || null,
      qrTokenUsed: null,
      keterangan: keterangan || `Pencatatan manual oleh admin (${req.authUser!.namaLengkap})`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.attendances.unshift(record);
    addAuditLog(
      db,
      req.authUser!,
      'CATAT_ABSENSI_MANUAL',
      'Absensi',
      `Mencatat status ${status} manual untuk ${guru.namaLengkap} (${prog.nama} - ${shift.nama}, ${tanggal}).`,
      record.id
    );
    saveDb(db);
    res.status(201).json(enrichAttendance(db, record));
  });

  app.get('/api/attendance', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    let list = db.attendances;
    if (req.authUser!.role !== 'admin') {
      list = list.filter((a) => a.guruId === req.authUser!.id);
    } else {
      const guruId = cleanText(req.query.guruId, 100);
      if (guruId) list = list.filter((a) => a.guruId === guruId);
    }
    const tanggal = cleanText(req.query.tanggal, 20);
    if (tanggal && DATE_RE.test(tanggal)) list = list.filter((a) => a.tanggal === tanggal);

    res.json(
      list
        .map((a) => enrichAttendance(db, a))
        .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.waktuScan.localeCompare(a.waktuScan))
    );
  });

  // ==================== BADAL ====================
  app.get('/api/badal', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    let list = db.badalRequests;
    if (req.authUser!.role !== 'admin') {
      list = list.filter(
        (b) =>
          b.guruPenggantiId === req.authUser!.id ||
          b.guruDigantikanId === req.authUser!.id ||
          b.dibuatOlehId === req.authUser!.id
      );
    }
    res.json(
      list
        .map((b) => enrichBadal(db, b))
        .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.createdAt.localeCompare(a.createdAt))
    );
  });

  app.post('/api/badal', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const isAdmin = req.authUser!.role === 'admin';
    const guruPenggantiId = cleanText(req.body?.guruPenggantiId, 100) || (isAdmin ? '' : req.authUser!.id);
    const guruDigantikanId = cleanText(req.body?.guruDigantikanId, 100);
    const programId = cleanText(req.body?.programId, 100);
    const shiftId = cleanText(req.body?.shiftId, 100);
    const tanggal = cleanText(req.body?.tanggal, 20);
    const jamMulai = cleanText(req.body?.jamMulai, 10);
    const toleransiMenit = Math.max(0, Math.min(180, Number(req.body?.toleransiMenit) || 15));
    const alasan = cleanText(req.body?.alasan, 300);

    if (!guruPenggantiId || !guruDigantikanId || !programId || !shiftId) {
      res.status(400).json({ error: 'Guru pengganti, guru yang digantikan, program, dan shift wajib dipilih.' });
      return;
    }
    if (guruPenggantiId === guruDigantikanId) {
      res.status(400).json({ error: 'Guru pengganti dan guru yang digantikan tidak boleh sama.' });
      return;
    }
    if (!DATE_RE.test(tanggal) || !TIME_RE.test(jamMulai)) {
      res.status(400).json({ error: 'Format tanggal atau jam mulai tidak valid.' });
      return;
    }

    const pengganti = db.users.find((u) => u.id === guruPenggantiId && u.role === 'guru');
    const digantikan = db.users.find((u) => u.id === guruDigantikanId && u.role === 'guru');
    const prog = db.programs.find((p) => p.id === programId);
    const shift = db.shifts.find((s) => s.id === shiftId);
    if (!pengganti || !digantikan || !prog || !shift) {
      res.status(400).json({ error: 'Data guru, program, atau shift tidak valid.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const status = isAdmin && req.body?.langsungSetujui !== false ? 'disetujui' : 'menunggu';
    const item: BadalRequest = {
      id: crypto.randomUUID(),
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
      dibuatOlehId: req.authUser!.id,
      diprosesOlehId: isAdmin && status === 'disetujui' ? req.authUser!.id : null,
      diprosesPada: isAdmin && status === 'disetujui' ? nowIso : null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.badalRequests.unshift(item);
    addAuditLog(
      db,
      req.authUser!,
      status === 'disetujui' ? 'TUGASKAN_BADAL' : 'AJUKAN_BADAL',
      'Guru Badal',
      `${pengganti.namaLengkap} menggantikan ${digantikan.namaLengkap} pada ${prog.nama} (${shift.nama}), ${tanggal} — status: ${status}.`,
      item.id
    );
    saveDb(db);
    res.status(201).json(enrichBadal(db, item));
  });

  app.patch('/api/badal/:id/decision', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const item = db.badalRequests.find((b) => b.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Data badal tidak ditemukan.' });
      return;
    }
    const decision = req.body?.status === 'disetujui' ? 'disetujui' : req.body?.status === 'ditolak' ? 'ditolak' : null;
    if (!decision) {
      res.status(400).json({ error: 'Keputusan harus disetujui atau ditolak.' });
      return;
    }
    item.status = decision;
    item.catatanAdmin = cleanText(req.body?.catatanAdmin, 240);
    item.diprosesOlehId = req.authUser!.id;
    item.diprosesPada = new Date().toISOString();
    item.updatedAt = item.diprosesPada;

    const enriched = enrichBadal(db, item);
    addAuditLog(
      db,
      req.authUser!,
      decision === 'disetujui' ? 'SETUJUI_BADAL' : 'TOLAK_BADAL',
      'Guru Badal',
      `${decision === 'disetujui' ? 'Menyetujui' : 'Menolak'} penugasan badal ${enriched.guruPenggantiNama} menggantikan ${enriched.guruDigantikanNama} (${enriched.tanggal}).`,
      item.id
    );
    saveDb(db);
    res.json(enriched);
  });

  app.delete('/api/badal/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const idx = db.badalRequests.findIndex((b) => b.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Data badal tidak ditemukan.' });
      return;
    }
    const [removed] = db.badalRequests.splice(idx, 1);
    addAuditLog(db, req.authUser!, 'HAPUS_BADAL', 'Guru Badal', `Menghapus data badal tanggal ${removed.tanggal}.`, removed.id);
    saveDb(db);
    res.json({ ok: true });
  });

  // ==================== CORRECTIONS ====================
  app.get('/api/corrections', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    let list = db.corrections;
    if (req.authUser!.role !== 'admin') {
      list = list.filter((c) => c.guruId === req.authUser!.id);
    }
    res.json(
      list
        .map((c) => enrichCorrection(db, c))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    );
  });

  app.post('/api/corrections', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const programId = cleanText(req.body?.programId, 100);
    const shiftId = cleanText(req.body?.shiftId, 100);
    const tanggal = cleanText(req.body?.tanggal, 20);
    const alasan = cleanText(req.body?.alasan, 400);
    const validKategori = new Set([
      'Lupa melakukan scan',
      'QR Code mengalami gangguan',
      'Terjadi kesalahan pencatatan',
      'Lainnya',
    ]);
    const kategoriRaw = cleanText(req.body?.kategoriAlasan, 80);
    const kategoriAlasan = (validKategori.has(kategoriRaw)
      ? kategoriRaw
      : 'Lupa melakukan scan') as CorrectionRequest['kategoriAlasan'];
    const validStatusDiajukan = new Set(['Hadir', 'Terlambat', 'Izin', 'Sakit']);
    const statusRaw = cleanText(req.body?.statusDiajukan, 20);
    const statusDiajukan = (validStatusDiajukan.has(statusRaw)
      ? statusRaw
      : 'Hadir') as CorrectionRequest['statusDiajukan'];

    const prog = db.programs.find((p) => p.id === programId);
    const shift = db.shifts.find((s) => s.id === shiftId);
    if (!prog || !shift || !DATE_RE.test(tanggal) || !alasan) {
      res.status(400).json({ error: 'Program, sesi, tanggal, dan alasan wajib diisi.' });
      return;
    }

    const bukti = validateProofFile(req.body?.bukti);
    const nowIso = new Date().toISOString();
    const item: CorrectionRequest = {
      id: crypto.randomUUID(),
      guruId: req.authUser!.id,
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
    addAuditLog(
      db,
      req.authUser!,
      'AJUKAN_KOREKSI',
      'Koreksi Absensi',
      `${req.authUser!.namaLengkap} mengajukan koreksi ${statusDiajukan} (${prog.nama} - ${shift.nama}, ${tanggal}): ${kategoriAlasan}.`,
      item.id
    );
    saveDb(db);
    res.status(201).json(enrichCorrection(db, item));
  });

  app.patch('/api/corrections/:id/decision', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const item = db.corrections.find((c) => c.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Pengajuan koreksi tidak ditemukan.' });
      return;
    }
    if (item.status !== 'menunggu') {
      res.status(409).json({ error: 'Pengajuan koreksi ini sudah diproses sebelumnya.' });
      return;
    }
    const decision = req.body?.status === 'disetujui' ? 'disetujui' : req.body?.status === 'ditolak' ? 'ditolak' : null;
    if (!decision) {
      res.status(400).json({ error: 'Keputusan harus disetujui atau ditolak.' });
      return;
    }

    const nowIso = new Date().toISOString();
    item.status = decision;
    item.catatanAdmin = cleanText(req.body?.catatanAdmin, 240);
    item.diprosesOlehId = req.authUser!.id;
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
          id: crypto.randomUUID(),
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
      req.authUser!,
      decision === 'disetujui' ? 'SETUJUI_KOREKSI' : 'TOLAK_KOREKSI',
      'Koreksi Absensi',
      `${decision === 'disetujui' ? 'Menyetujui' : 'Menolak'} koreksi milik ${guru?.namaLengkap || 'Guru'} (${prog?.nama || ''} - ${shift?.nama || ''}, ${item.tanggal}) menjadi ${item.statusDiajukan}.`,
      item.id
    );
    saveDb(db);
    res.json(enrichCorrection(db, item));
  });

  // ==================== DASHBOARDS ====================
  app.get('/api/dashboard/admin', requireAuth, requireAdmin, (_req, res) => {
    const db = getDb();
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
    const sesiSudahDiabsenHariIni = todayAttendances.length;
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

    const badalMenunggu = db.badalRequests.filter((b) => b.status === 'menunggu').length;
    const koreksiMenunggu = db.corrections.filter((c) => c.status === 'menunggu').length;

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

    const distribusiHariIni = [
      { name: 'Hadir', value: todayAttendances.filter((a) => a.status === 'Hadir').length, fill: '#7c3aed' },
      { name: 'Terlambat', value: todayAttendances.filter((a) => a.status === 'Terlambat').length, fill: '#d97706' },
      { name: 'Izin', value: todayAttendances.filter((a) => a.status === 'Izin').length, fill: '#3b82f6' },
      { name: 'Sakit', value: todayAttendances.filter((a) => a.status === 'Sakit').length, fill: '#0ea5e9' },
      { name: 'Belum Absen', value: guruBelumAbsenHariIni, fill: '#e4e4e7' },
    ];

    res.json({
      tanggalHariIni: today,
      hariIni: todayDay,
      waktuSekarang: nowParts.waktu,
      timezone: db.settings.timezone,
      totalGuruAktif: activeTeachers.length,
      totalSesiTerjadwalHariIni,
      sesiSudahDiabsenHariIni,
      guruSudahHadirHariIni: attendedGuruIdsToday.size,
      guruTerlambatHariIni: lateGuruIdsToday.size,
      guruBelumAbsenHariIni,
      badalMenunggu,
      koreksiMenunggu,
      grafik7Hari,
      distribusiHariIni,
      aktivitasTerbaru: db.auditLogs.slice(0, 12),
    });
  });

  app.get('/api/dashboard/teacher', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const nowParts = getNowInTimezone(db.settings.timezone);
    const sesiHariIni = getEligibleSessionsForUser(db, user.id, nowParts.tanggal, nowParts.hari);

    const riwayatTerbaru = db.attendances
      .filter((a) => a.guruId === user.id)
      .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.waktuScan.localeCompare(a.waktuScan))
      .slice(0, 20)
      .map((a) => enrichAttendance(db, a));

    const koreksiTerbaru = db.corrections
      .filter((c) => c.guruId === user.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 10)
      .map((c) => enrichCorrection(db, c));

    const badalAktif = db.badalRequests
      .filter((b) => (b.guruPenggantiId === user.id || b.guruDigantikanId === user.id) && b.tanggal >= addDays(nowParts.tanggal, -7))
      .sort((a, b) => b.tanggal.localeCompare(a.tanggal))
      .slice(0, 15)
      .map((b) => enrichBadal(db, b));

    res.json({
      guru: toPublicUser(user),
      tanggalHariIni: nowParts.tanggal,
      hariIni: nowParts.hari,
      waktuSekarang: nowParts.waktu,
      timezone: db.settings.timezone,
      sesiHariIni,
      riwayatTerbaru,
      koreksiTerbaru,
      badalAktif,
    });
  });

  // ==================== RECAP REPORTS ====================
  app.get('/api/recap', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const nowParts = getNowInTimezone(db.settings.timezone);
    const periodeRaw = cleanText(req.query.periode, 20);
    const periode: 'harian' | 'mingguan' | 'bulanan' =
      periodeRaw === 'mingguan' ? 'mingguan' : periodeRaw === 'bulanan' ? 'bulanan' : 'harian';
    const refDateRaw = cleanText(req.query.date, 20);
    const refDate = DATE_RE.test(refDateRaw) ? refDateRaw : nowParts.tanggal;

    const guruFilter = cleanText(req.query.guruId, 100);
    const programFilter = cleanText(req.query.programId, 100);
    const shiftFilter = cleanText(req.query.shiftId, 100);
    const statusFilter = cleanText(req.query.status, 30);

    const { startDate, endDate } = getDateRangeForPeriod(periode, refDate);
    const allDates = enumerateDates(startDate, endDate);

    // Filter attendances in range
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

    function buildRecapForKind(jenis: AttendanceKind): {
      sesiRows: RecapSessionRow[];
      dayRows: RecapDayRow[];
      detail: AttendanceRecord[];
    } {
      const detail = rawAttendances
        .filter((a) => a.jenis === jenis)
        .map((a) => enrichAttendance(db, a))
        .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.waktuScan.localeCompare(a.waktuScan));

      const sesiRows: RecapSessionRow[] = [];
      const dayRows: RecapDayRow[] = [];

      for (const t of teachers) {
        const tAtt = detail.filter((a) => a.guruId === t.id);

        // Calculate scheduled slots in range (only up to today for Tidak Hadir inference)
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
          // For Badal, scheduled count is approved badal assignments in range
          const badalList = db.badalRequests.filter((b) => {
            if (b.guruPenggantiId !== t.id || b.status !== 'disetujui') return false;
            if (b.tanggal < startDate || b.tanggal > endDate) return false;
            if (programFilter && b.programId !== programFilter) return false;
            if (shiftFilter && b.shiftId !== shiftFilter) return false;
            return true;
          });
          scheduledCount = badalList.length;
        }

        // Only include teachers who have attendance or scheduled slots in this kind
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

        // Distinct day counts (never double-count multiple sessions on the same day!)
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
    }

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

    res.json(payload);
  });

  // ==================== AUDIT LOGS ====================
  app.get('/api/audit-logs', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const search = cleanText(req.query.search, 100).toLowerCase();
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
    res.json(logs.slice(0, 200));
  });

  // ==================== DATABASE BACKUP & RESTORE ====================
  app.get('/api/backup/status', requireAuth, requireAdmin, (_req, res) => {
    const db = getDb();
    res.json(getDbStats(db));
  });

  app.get('/api/backup/export', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    addAuditLog(
      db,
      req.authUser!,
      'BACKUP_DATABASE',
      'Sistem',
      'Administrator mengunduh cadangan database lengkap (JSON).'
    );
    saveDb(db);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="backup-hadir-tpq-${getNowInTimezone(db.settings.timezone).tanggal}.json"`
    );
    res.send(JSON.stringify(db, null, 2));
  });

  app.post('/api/backup/restore', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const restored = replaceDbFromBackup(req.body?.data);
      addAuditLog(
        restored,
        req.authUser!,
        'PULIHKAN_DATABASE',
        'Sistem',
        `Administrator memulihkan database dari file cadangan (${restored.users.length} akun, ${restored.schedules.length} jadwal, ${restored.attendances.length} absensi).`
      );
      saveDb(restored);
      res.json({
        ok: true,
        stats: getDbStats(restored),
        settings: restored.settings,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal memulihkan file cadangan.',
      });
    }
  });

  // ==================== VITE / STATIC ====================
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build belum tersedia.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`HADIR TPQ server berjalan di http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal menjalankan server HADIR TPQ:', err);
  process.exit(1);
});
