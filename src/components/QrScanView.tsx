import { Component, useCallback, useEffect, useRef, useState } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import type { CameraDevice } from 'html5-qrcode';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Keyboard,
  Clock,
  ArrowLeft,
  ShieldCheck,
  UserCheck,
  SwitchCamera,
  AlertTriangle,
} from 'lucide-react';
import type { AttendanceRecord, EligibleSession } from '../types';
import { apiRequest } from '../lib/api';
import { attendanceStatusColor, formatTanggalIndonesia } from '../lib/format';
import {
  AlertBanner,
  EmptyState,
  FieldLabel,
  PageHeader,
  PrimaryButton,
  SecondaryButton,
  TextInput,
} from './ui';

interface ValidateResponse {
  valid: boolean;
  token: string;
  remainingSeconds: number;
  tanggalHariIni: string;
  hariIni: string;
  waktuSekarang: string;
  sessions: EligibleSession[];
}

type FacingMode = 'environment' | 'user';

function isMobileDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const narrowTouch =
    window.matchMedia?.('(max-width: 768px)').matches &&
    (navigator.maxTouchPoints || 0) > 0;
  return mobileUa || narrowTouch;
}

class CameraErrorBoundary extends Component<
  { children: ReactNode; onFallbackToManual: () => void },
  { hasError: boolean }
> {
  constructor(props: { children: ReactNode; onFallbackToManual: () => void }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error handled gracefully by fallback UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 text-center rounded-2xl border border-amber-200 bg-amber-50/70 space-y-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="text-sm font-semibold text-zinc-900">
            Komponen kamera tidak dapat dimuat
          </div>
          <p className="text-xs text-zinc-600 max-w-sm mx-auto">
            Browser atau perangkat Anda mengalami kendala saat mengakses kamera. Anda tetap bisa melakukan absensi melalui input token manual.
          </p>
          <div className="flex justify-center">
            <PrimaryButton
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onFallbackToManual();
              }}
            >
              <Keyboard className="w-4 h-4" />
              Gunakan Input Token
            </PrimaryButton>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function QrScanView({
  onDone,
}: {
  onDone?: () => void;
}) {
  const [mode, setMode] = useState<'camera' | 'manual'>(() =>
    isMobileDevice() ? 'camera' : 'manual'
  );
  const [facingMode, setFacingMode] = useState<FacingMode>('environment');
  const [cameras, setCameras] = useState<CameraDevice[]>([]);
  const [activeCameraLabel, setActiveCameraLabel] = useState<string>('');
  const [manualToken, setManualToken] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState('');

  // Step 2: validated token + eligible sessions
  const [validated, setValidated] = useState<ValidateResponse | null>(null);
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  // Step 3: success receipt
  const [receipt, setReceipt] = useState<AttendanceRecord | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const cameraBusyRef = useRef(false);
  const mountedRef = useRef(true);
  const autoStartedRef = useRef(false);
  const activeCameraIndexRef = useRef<number>(-1);

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
      } catch {
        // Ignore stop errors if already stopped
      }
      try {
        instance.clear();
      } catch {
        // Ignore clear errors
      }
    }
    // Clean container directly because html5-qrcode owns its DOM children
    const el = document.getElementById('qr-reader-container');
    if (el) {
      el.innerHTML = '';
    }
    if (mountedRef.current) {
      setCameraActive(false);
      setCameraStarting(false);
    }
  }, []);

  const validateToken = useCallback(async (tokenInput: string) => {
    const clean = tokenInput.trim();
    if (!clean) {
      setError('Masukkan kode token QR terlebih dahulu.');
      return;
    }
    setError('');
    setValidating(true);
    try {
      const res = await apiRequest<ValidateResponse>('/api/qr/validate', {
        method: 'POST',
        body: JSON.stringify({ token: clean }),
      });
      if (!mountedRef.current) return;
      setValidated(res);
      const firstOpen = res.sessions.find((s) => !s.sudahAbsen);
      setSelectedKey(firstOpen ? `${firstOpen.refType}:${firstOpen.refId}` : '');
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Kode QR tidak valid.');
    } finally {
      if (mountedRef.current) {
        setValidating(false);
      }
    }
  }, []);

  const startCamera = useCallback(
    async (
      preferredFacing: FacingMode = 'environment',
      preferredDeviceId?: string
    ) => {
      if (cameraBusyRef.current) return;
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraError(
          'Browser atau perangkat ini tidak mendukung akses kamera. Silakan gunakan tab Input Token.'
        );
        setMode('manual');
        return;
      }

      const containerEl = document.getElementById('qr-reader-container');
      if (!containerEl) return;

      cameraBusyRef.current = true;
      setCameraError('');
      setError('');
      setCameraStarting(true);

      await stopCamera();
      if (!mountedRef.current) {
        cameraBusyRef.current = false;
        return;
      }

      const boxSize = Math.min(240, Math.max(180, Math.floor((containerEl.clientWidth || 280) * 0.72)));
      const scanConfig = {
        fps: 10,
        qrbox: { width: boxSize, height: boxSize },
        aspectRatio: 1,
      };

      const onDecoded = (decodedText: string) => {
        void stopCamera();
        void validateToken(decodedText);
      };

      const tryStart = async (cameraConfig: string | MediaTrackConstraints) => {
        const el = document.getElementById('qr-reader-container');
        if (!el) throw new Error('Container kamera tidak tersedia.');
        el.innerHTML = '';
        const qr = new Html5Qrcode('qr-reader-container');
        scannerRef.current = qr;
        try {
          await qr.start(cameraConfig, scanConfig, onDecoded, () => {
            // Ignore per-frame decode misses
          });
          return true;
        } catch (err) {
          scannerRef.current = null;
          try {
            qr.clear();
          } catch {
            // Ignore
          }
          el.innerHTML = '';
          throw err;
        }
      };

      let started = false;
      let usedFacing: FacingMode = preferredFacing;
      let lastErr: unknown = null;

      try {
        if (preferredDeviceId) {
          await tryStart(preferredDeviceId);
          started = true;
        } else {
          // 1. Prioritize requested facingMode (default: rear camera "environment")
          try {
            await tryStart({ facingMode: { ideal: preferredFacing } });
            started = true;
            usedFacing = preferredFacing;
          } catch (err1) {
            lastErr = err1;
            const errName = (err1 as { name?: string } | null)?.name || '';
            const msg = String(err1 || '');
            const permissionDenied =
              errName === 'NotAllowedError' ||
              errName === 'PermissionDeniedError' ||
              /permission|denied/i.test(msg);
            if (permissionDenied) {
              throw err1;
            }

            // 2. Fallback to opposite facingMode (e.g. laptop with front webcam only)
            const fallbackFacing: FacingMode =
              preferredFacing === 'environment' ? 'user' : 'environment';
            try {
              await tryStart({ facingMode: fallbackFacing });
              started = true;
              usedFacing = fallbackFacing;
            } catch (err2) {
              lastErr = err2;
              // 3. Last-resort fallback: first available enumerated camera
              const available = await Html5Qrcode.getCameras();
              if (mountedRef.current) setCameras(available);
              if (available.length > 0) {
                const pickIdx =
                  preferredFacing === 'environment'
                    ? available.findIndex((c) => /back|rear|environment|belakang/i.test(c.label))
                    : available.findIndex((c) => /front|user|depan/i.test(c.label));
                const idx = pickIdx >= 0 ? pickIdx : 0;
                activeCameraIndexRef.current = idx;
                await tryStart(available[idx].id);
                started = true;
                setActiveCameraLabel(available[idx].label || 'Kamera Perangkat');
              }
            }
          }
        }

        if (started && mountedRef.current) {
          setFacingMode(usedFacing);
          setCameraActive(true);
          if (!preferredDeviceId) {
            setActiveCameraLabel(
              usedFacing === 'environment' ? 'Kamera Belakang' : 'Kamera Depan'
            );
          }
          // Enumerate devices cleanly after permission granted for manual camera switching
          Html5Qrcode.getCameras()
            .then((list) => {
              if (mountedRef.current && Array.isArray(list)) {
                setCameras(list);
              }
            })
            .catch(() => {
              // Ignore enumeration errors
            });
        } else if (!started) {
          throw lastErr || new Error('Kamera tidak ditemukan.');
        }
      } catch (finalErr) {
        await stopCamera();
        if (!mountedRef.current) return;
        const name = (finalErr as { name?: string } | null)?.name || '';
        const text = String(finalErr || '');
        if (name === 'NotAllowedError' || /permission|denied/i.test(text)) {
          setCameraError(
            'Izin kamera ditolak oleh browser. Aktifkan izin kamera pada pengaturan browser atau gunakan tab Input Token.'
          );
        } else if (name === 'NotFoundError' || /no.*camera|not found/i.test(text)) {
          setCameraError(
            'Tidak ada kamera yang terdeteksi pada perangkat ini. Silakan gunakan tab Input Token.'
          );
        } else {
          setCameraError(
            'Kamera tidak dapat dimuat pada perangkat ini. Anda tetap dapat melakukan absensi menggunakan tab Input Token.'
          );
        }
        setCameraActive(false);
        setMode('manual');
      } finally {
        cameraBusyRef.current = false;
        if (mountedRef.current) {
          setCameraStarting(false);
        }
      }
    },
    [stopCamera, validateToken]
  );

  // Switch between front and rear camera (manual toggle)
  async function handleSwitchCamera() {
    if (cameraBusyRef.current) return;
    const nextFacing: FacingMode =
      facingMode === 'environment' ? 'user' : 'environment';

    if (cameras.length >= 2) {
      // Prefer camera matching requested facing label if available
      const matchIdx = cameras.findIndex((c) =>
        nextFacing === 'environment'
          ? /back|rear|environment|belakang/i.test(c.label)
          : /front|user|depan/i.test(c.label)
      );
      if (matchIdx >= 0) {
        activeCameraIndexRef.current = matchIdx;
        setActiveCameraLabel(
          nextFacing === 'environment' ? 'Kamera Belakang' : 'Kamera Depan'
        );
        setFacingMode(nextFacing);
        await startCamera(nextFacing, cameras[matchIdx].id);
        return;
      }
      // Otherwise cycle to the next available camera device
      const nextIdx =
        activeCameraIndexRef.current >= 0
          ? (activeCameraIndexRef.current + 1) % cameras.length
          : 0;
      activeCameraIndexRef.current = nextIdx;
      const dev = cameras[nextIdx];
      setActiveCameraLabel(
        dev.label || (nextFacing === 'environment' ? 'Kamera Belakang' : 'Kamera Depan')
      );
      setFacingMode(nextFacing);
      await startCamera(nextFacing, dev.id);
      return;
    }

    setFacingMode(nextFacing);
    await startCamera(nextFacing);
  }

  // Cleanup on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      void stopCamera();
    };
  }, [stopCamera]);

  // Auto-open rear camera on mobile phones when Scan QR view opens
  useEffect(() => {
    if (
      !autoStartedRef.current &&
      mode === 'camera' &&
      !validated &&
      !receipt &&
      isMobileDevice()
    ) {
      autoStartedRef.current = true;
      const t = window.setTimeout(() => {
        if (mountedRef.current) {
          void startCamera('environment');
        }
      }, 120);
      return () => window.clearTimeout(t);
    }
  }, [mode, validated, receipt, startCamera]);

  async function handleCheckin() {
    if (!validated || !selectedKey) {
      setError('Pilih salah satu program dan sesi mengajar terlebih dahulu.');
      return;
    }
    const [refType, refId] = selectedKey.split(':');
    setSubmitting(true);
    setError('');
    try {
      const rec = await apiRequest<AttendanceRecord>('/api/attendance/checkin', {
        method: 'POST',
        body: JSON.stringify({
          token: validated.token,
          refType,
          refId,
        }),
      });
      setReceipt(rec);
      setValidated(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan absensi.');
    } finally {
      setSubmitting(false);
    }
  }

  function resetAll() {
    setReceipt(null);
    setValidated(null);
    setManualToken('');
    setSelectedKey('');
    setError('');
    if (isMobileDevice()) {
      setMode('camera');
    }
  }

  return (
    <div className="animate-fade-in max-w-3xl mx-auto">
      <PageHeader
        title="Scan QR Absensi"
        subtitle="Pindai QR Code dinamis yang tampil di layar TPQ atau masukkan token secara manual."
      />

      {error && (
        <div className="mb-5">
          <AlertBanner type="error" message={error} onDismiss={() => setError('')} />
        </div>
      )}

      {/* Step 3: Receipt */}
      {receipt ? (
        <div className="bg-white border border-zinc-200/80 rounded-3xl p-7 sm:p-10 text-center">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 className="w-7 h-7" />
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-zinc-900">
            Absensi Berhasil Tercatat
          </h2>
          <p className="text-sm text-zinc-500 mt-1">
            Terima kasih, kehadiran Anda telah tersimpan ke sistem HADIR TPQ.
          </p>

          <div className="mt-6 max-w-md mx-auto text-left border border-zinc-200/80 rounded-2xl divide-y divide-zinc-100 overflow-hidden">
            <div className="px-4 py-3 flex justify-between text-sm">
              <span className="text-zinc-500">Status</span>
              <span className={`font-semibold ${attendanceStatusColor(receipt.status)}`}>
                {receipt.status}
                {receipt.menitTerlambat > 0 ? ` (${receipt.menitTerlambat} mnt)` : ''}
              </span>
            </div>
            <div className="px-4 py-3 flex justify-between text-sm">
              <span className="text-zinc-500">Jenis</span>
              <span className="font-medium text-zinc-900">
                {receipt.jenis}
                {receipt.guruDigantikanNama ? ` (ganti ${receipt.guruDigantikanNama})` : ''}
              </span>
            </div>
            <div className="px-4 py-3 flex justify-between text-sm">
              <span className="text-zinc-500">Program &amp; Sesi</span>
              <span className="font-medium text-zinc-900">
                {receipt.programNama} · {receipt.shiftNama}
              </span>
            </div>
            <div className="px-4 py-3 flex justify-between text-sm">
              <span className="text-zinc-500">Tanggal</span>
              <span className="font-medium text-zinc-900 tabular-nums">
                {formatTanggalIndonesia(receipt.tanggal)}
              </span>
            </div>
            <div className="px-4 py-3 flex justify-between text-sm">
              <span className="text-zinc-500">Waktu Scan</span>
              <span className="font-mono font-semibold text-zinc-900 tabular-nums">
                {receipt.waktuScan}
              </span>
            </div>
          </div>

          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <SecondaryButton onClick={resetAll}>Absen Sesi Lain</SecondaryButton>
            {onDone && <PrimaryButton onClick={onDone}>Kembali ke Dashboard</PrimaryButton>}
          </div>
        </div>
      ) : validated ? (
        /* Step 2: Select Eligible Session */
        <div className="bg-white border border-zinc-200/80 rounded-3xl p-5 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-zinc-100">
            <div className="flex items-center gap-2 text-emerald-700 text-sm font-medium">
              <ShieldCheck className="w-4 h-4" />
              <span>QR Code valid ({validated.token})</span>
            </div>
            <button
              type="button"
              onClick={() => setValidated(null)}
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Scan Ulang
            </button>
          </div>

          <div>
            <h2 className="text-lg font-bold text-zinc-900">Pilih Program &amp; Sesi Mengajar</h2>
            <p className="text-sm text-zinc-500 mt-0.5 tabular-nums">
              {formatTanggalIndonesia(validated.tanggalHariIni)} · Pukul {validated.waktuSekarang}
            </p>
          </div>

          {validated.sessions.length === 0 ? (
            <EmptyState
              icon={<Clock className="w-5 h-5" />}
              title="Tidak ada jadwal aktif hari ini"
              description="Anda hanya dapat melakukan absensi untuk jadwal yang ditentukan administrator atau penugasan badal yang sudah disetujui."
            />
          ) : (
            <div className="space-y-3">
              {validated.sessions.map((s) => {
                const key = `${s.refType}:${s.refId}`;
                const selected = selectedKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={s.sudahAbsen}
                    onClick={() => setSelectedKey(key)}
                    className={`w-full text-left p-4 rounded-2xl border transition-all flex items-start justify-between gap-3 ${
                      s.sudahAbsen
                        ? 'bg-zinc-50 border-zinc-200 opacity-70 cursor-not-allowed'
                        : selected
                        ? 'bg-lavender-50 border-lavender-600 ring-2 ring-lavender-500/15 cursor-pointer'
                        : 'bg-white border-zinc-200 hover:border-lavender-300 cursor-pointer'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-medium mb-1">
                        <span className={s.jenis === 'Badal' ? 'text-lavender-700' : 'text-zinc-600'}>
                          {s.jenis === 'Badal' ? 'Penugasan Badal' : 'Jadwal Reguler'}
                        </span>
                        <span aria-hidden="true" className="text-zinc-300">·</span>
                        <span className="font-mono tabular-nums text-zinc-600">
                          Mulai {s.jamMulai} (toleransi {s.toleransiMenit} mnt)
                        </span>
                      </div>
                      <div className="text-base font-semibold text-zinc-900">
                        {s.programNama} — Shift {s.shiftNama}
                      </div>
                      {s.jenis === 'Badal' && s.guruDigantikanNama && (
                        <div className="mt-1 text-xs text-lavender-700 flex items-center gap-1">
                          <UserCheck className="w-3.5 h-3.5" />
                          Menggantikan: {s.guruDigantikanNama}
                        </div>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      {s.sudahAbsen && s.attendance ? (
                        <div className={`text-xs font-semibold ${attendanceStatusColor(s.attendance.status)}`}>
                          Sudah Absen ({s.attendance.status})
                          <div className="font-mono font-normal text-zinc-500 tabular-nums mt-0.5">
                            {s.attendance.waktuScan}
                          </div>
                        </div>
                      ) : selected ? (
                        <span className="text-xs font-semibold text-lavender-700">Dipilih</span>
                      ) : (
                        <span className="text-xs text-zinc-400">Pilih</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {validated.sessions.some((s) => !s.sudahAbsen) && (
            <div className="pt-2">
              <PrimaryButton
                type="button"
                disabled={!selectedKey || submitting}
                onClick={handleCheckin}
                className="w-full min-h-[48px]"
              >
                <CheckCircle2 className="w-4 h-4" />
                {submitting ? 'Menyimpan Absensi...' : 'Konfirmasi Absensi'}
              </PrimaryButton>
            </div>
          )}
        </div>
      ) : (
        /* Step 1: Camera / Manual Token */
        <div className="bg-white border border-zinc-200/80 rounded-3xl p-5 sm:p-8 space-y-6">
          <div className="grid grid-cols-2 p-1 bg-zinc-100 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setMode('camera');
                setCameraError('');
              }}
              className={`min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                mode === 'camera' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
              }`}
            >
              <Camera className="w-4 h-4" />
              Kamera QR
            </button>
            <button
              type="button"
              onClick={() => {
                void stopCamera();
                setMode('manual');
              }}
              className={`min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                mode === 'manual' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
              }`}
            >
              <Keyboard className="w-4 h-4" />
              Input Token
            </button>
          </div>

          {cameraError && (
            <AlertBanner type="info" message={cameraError} onDismiss={() => setCameraError('')} />
          )}

          {/* Camera Panel wrapped in ErrorBoundary; #qr-reader-container kept empty of React children */}
          <div className={mode === 'camera' ? 'space-y-4' : 'hidden'}>
            <CameraErrorBoundary
              onFallbackToManual={() => {
                void stopCamera();
                setMode('manual');
              }}
            >
              <div className="relative w-full max-w-sm mx-auto rounded-2xl overflow-hidden bg-zinc-950/5 min-h-[260px] border border-zinc-200">
                <div id="qr-reader-container" className="w-full min-h-[260px]" />
                {!cameraActive && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-zinc-50/95">
                    <Camera className="w-8 h-8 text-lavender-600 mb-2" />
                    <p className="text-sm text-zinc-600">
                      {cameraStarting
                        ? 'Membuka kamera belakang...'
                        : 'Tekan tombol di bawah untuk mengaktifkan kamera dan memindai QR di layar TPQ.'}
                    </p>
                  </div>
                )}
              </div>

              {cameraActive && activeCameraLabel && (
                <div className="text-center text-xs text-zinc-500">
                  Aktif: <span className="font-medium text-zinc-800">{activeCameraLabel}</span>
                </div>
              )}

              <div className="flex flex-wrap justify-center gap-2.5">
                {!cameraActive ? (
                  <PrimaryButton
                    type="button"
                    disabled={cameraStarting}
                    onClick={() => void startCamera('environment')}
                  >
                    <Camera className="w-4 h-4" />
                    {cameraStarting ? 'Membuka Kamera...' : 'Aktifkan Kamera'}
                  </PrimaryButton>
                ) : (
                  <>
                    <SecondaryButton
                      type="button"
                      disabled={cameraStarting}
                      onClick={() => void handleSwitchCamera()}
                    >
                      <SwitchCamera className="w-4 h-4" />
                      Ganti Kamera ({facingMode === 'environment' ? 'Depan' : 'Belakang'})
                    </SecondaryButton>
                    <SecondaryButton type="button" onClick={() => void stopCamera()}>
                      <CameraOff className="w-4 h-4" />
                      Matikan
                    </SecondaryButton>
                  </>
                )}
              </div>
            </CameraErrorBoundary>
          </div>

          {mode === 'manual' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void validateToken(manualToken);
              }}
              className="space-y-4 max-w-md mx-auto py-2"
            >
              <div>
                <FieldLabel required>Kode Token QR TPQ</FieldLabel>
                <TextInput
                  value={manualToken}
                  onChange={(e) => setManualToken(e.target.value.toUpperCase())}
                  placeholder="Contoh: HTPQ-AB12CD"
                  className="font-mono text-base tracking-wider uppercase text-center min-h-[48px]"
                  autoComplete="off"
                />
                <p className="text-xs text-zinc-500 mt-2">
                  Lihat kode token yang tampil jelas di bawah gambar QR Code pada halaman Layar QR TPQ (berubah setiap 5 menit).
                </p>
              </div>
              <PrimaryButton type="submit" disabled={validating} className="w-full min-h-[48px]">
                {validating ? 'Memvalidasi Token...' : 'Validasi Token & Lanjutkan'}
              </PrimaryButton>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
