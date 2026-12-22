export type UserRole = 'admin' | 'guru';
export type AccountStatus = 'aktif' | 'nonaktif';
export type DayName = 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat' | 'Sabtu' | 'Minggu';
export type AttendanceStatus = 'Hadir' | 'Terlambat' | 'Izin' | 'Sakit' | 'Tidak Hadir';
export type AttendanceKind = 'Reguler' | 'Badal';
export type ApprovalStatus = 'menunggu' | 'disetujui' | 'ditolak';

export interface UserPublic {
  id: string;
  guruCode: string; // e.g. ADM-001, GR-001
  namaLengkap: string;
  username: string;
  role: UserRole;
  status: AccountStatus;
  nomorHp: string;
  catatan: string;
  tanggalPendaftaran: string; // YYYY-MM-DD
  encryptedPasswordMask: string; // Display-only masked hash indicator
  createdAt: string;
  updatedAt: string;
}

export interface Program {
  id: string;
  kode: string;
  nama: string;
  deskripsi: string;
  sesiTerkait: string[]; // Shift names, e.g. ['Pagi', 'Sore']
  status: 'aktif' | 'nonaktif';
  createdAt: string;
  updatedAt: string;
}

export interface Shift {
  id: string;
  kode: string;
  nama: string;
  deskripsi: string;
  urutan: number;
  createdAt: string;
  updatedAt: string;
}

export interface Schedule {
  id: string;
  guruId: string;
  guruNama?: string;
  guruCode?: string;
  programId: string;
  programNama?: string;
  shiftId: string;
  shiftNama?: string;
  hariBertugas: DayName[];
  tanggalMulai: string; // YYYY-MM-DD
  tanggalAkhir: string | null; // YYYY-MM-DD or null
  jamMulai: string; // HH:mm
  toleransiMenit: number;
  status: 'aktif' | 'nonaktif';
  createdAt: string;
  updatedAt: string;
}

export interface BadalRequest {
  id: string;
  guruPenggantiId: string;
  guruPenggantiNama?: string;
  guruDigantikanId: string;
  guruDigantikanNama?: string;
  programId: string;
  programNama?: string;
  shiftId: string;
  shiftNama?: string;
  tanggal: string; // YYYY-MM-DD
  jamMulai: string; // HH:mm
  toleransiMenit: number;
  alasan: string;
  catatanAdmin: string;
  status: ApprovalStatus;
  berulangHarian?: boolean;
  dibuatOlehId: string;
  dibuatOlehNama?: string;
  diprosesOlehId?: string | null;
  diprosesOlehNama?: string | null;
  diprosesPada?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: string;
  guruId: string;
  guruNama?: string;
  guruCode?: string;
  programId: string;
  programNama?: string;
  shiftId: string;
  shiftNama?: string;
  tanggal: string; // YYYY-MM-DD
  hari: DayName;
  jenis: AttendanceKind;
  refType: 'schedule' | 'badal' | 'correction' | 'manual';
  refId: string;
  jamMulaiJadwal: string; // HH:mm
  toleransiMenit: number;
  waktuScan: string; // HH:mm:ss
  timestampScan: string; // ISO string
  status: AttendanceStatus;
  menitTerlambat: number;
  guruDigantikanId?: string | null;
  guruDigantikanNama?: string | null;
  qrTokenUsed?: string | null;
  keterangan: string;
  koreksiId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CorrectionProof {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
}

export interface CorrectionRequest {
  id: string;
  guruId: string;
  guruNama?: string;
  guruCode?: string;
  programId: string;
  programNama?: string;
  shiftId: string;
  shiftNama?: string;
  tanggal: string; // YYYY-MM-DD
  kategoriAlasan: 'Lupa melakukan scan' | 'QR Code mengalami gangguan' | 'Terjadi kesalahan pencatatan' | 'Lainnya';
  alasan: string;
  statusDiajukan: 'Hadir' | 'Terlambat' | 'Izin' | 'Sakit';
  bukti: CorrectionProof | null;
  status: ApprovalStatus;
  catatanAdmin: string;
  diprosesOlehId?: string | null;
  diprosesOlehNama?: string | null;
  diprosesPada?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorNama: string;
  actorRole: UserRole | 'system';
  aksi: string;
  entitas: string;
  entitasId?: string | null;
  detail: string;
  timestamp: string;
  tanggal: string;
  waktu: string;
}

export interface ActiveQrState {
  token: string;
  payload: string;
  issuedAt: number;
  expiresAt: number;
  durationSeconds: number;
  remainingSeconds: number;
  serverNow: number;
  tanggalHariIni: string;
  waktuSekarang: string;
  hariIni: DayName;
  timezone: string;
}

export interface EligibleSession {
  refType: 'schedule' | 'badal';
  refId: string;
  jenis: AttendanceKind;
  programId: string;
  programNama: string;
  shiftId: string;
  shiftNama: string;
  tanggal: string;
  jamMulai: string;
  toleransiMenit: number;
  guruDigantikanId?: string | null;
  guruDigantikanNama?: string | null;
  sudahAbsen: boolean;
  attendance: AttendanceRecord | null;
}

export interface AppSettings {
  namaInstansi: string;
  subjudul: string;
  timezone: string;
  qrIntervalSeconds: number;
}

export interface AdminDashboardSummary {
  tanggalHariIni: string;
  hariIni: DayName;
  waktuSekarang: string;
  timezone: string;
  totalGuruAktif: number;
  totalSesiTerjadwalHariIni: number;
  sesiSudahDiabsenHariIni: number;
  guruSudahHadirHariIni: number;
  guruTerlambatHariIni: number;
  guruBelumAbsenHariIni: number;
  badalMenunggu: number;
  koreksiMenunggu: number;
  grafik7Hari: {
    tanggal: string;
    label: string;
    hadir: number;
    terlambat: number;
    izin: number;
    sakit: number;
    tidakHadir: number;
  }[];
  distribusiHariIni: {
    name: string;
    value: number;
    fill: string;
  }[];
  aktivitasTerbaru: AuditLog[];
}

export interface TeacherDashboardSummary {
  guru: UserPublic;
  tanggalHariIni: string;
  hariIni: DayName;
  waktuSekarang: string;
  timezone: string;
  sesiHariIni: EligibleSession[];
  riwayatTerbaru: AttendanceRecord[];
  koreksiTerbaru: CorrectionRequest[];
  badalAktif: BadalRequest[];
}

export interface RecapSessionRow {
  guruId: string;
  guruCode: string;
  guruNama: string;
  jenis: AttendanceKind;
  hadir: number;
  terlambat: number;
  izin: number;
  sakit: number;
  tidakHadir: number;
  totalSesi: number;
  totalTerjadwal: number;
}

export interface RecapDayRow {
  guruId: string;
  guruCode: string;
  guruNama: string;
  jenis: AttendanceKind;
  hariHadir: number;
  hariTerlambat: number;
  hariTotalMasuk: number; // distinct days with Hadir or Terlambat (no double counting!)
  hariIzin: number;
  hariSakit: number;
  hariTidakHadir: number;
}

export interface RecapResponse {
  periode: 'harian' | 'mingguan' | 'bulanan';
  startDate: string;
  endDate: string;
  rekapSesiReguler: RecapSessionRow[];
  rekapSesiBadal: RecapSessionRow[];
  rekapHariReguler: RecapDayRow[];
  rekapHariBadal: RecapDayRow[];
  detailReguler: AttendanceRecord[];
  detailBadal: AttendanceRecord[];
}
