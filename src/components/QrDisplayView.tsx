import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { RefreshCw, Copy, Check, Maximize2, Minimize2, Clock } from 'lucide-react';
import type { ActiveQrState } from '../types';
import { apiRequest } from '../lib/api';
import { formatTanggalIndonesia, tzLabel } from '../lib/format';
import { AlertBanner, PageHeader, PrimaryButton, SecondaryButton } from './ui';

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function QrDisplayView() {
  const [qrState, setQrState] = useState<ActiveQrState | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [remaining, setRemaining] = useState<number>(300);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [rotating, setRotating] = useState(false);
  const [error, setError] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [liveClock, setLiveClock] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const offsetMsRef = useRef(0);
  const fetchingRef = useRef(false);

  async function renderQrImage(payload: string) {
    try {
      const url = await QRCode.toDataURL(payload, {
        width: 360,
        margin: 2,
        color: {
          dark: '#2e1065',
          light: '#ffffff',
        },
        errorCorrectionLevel: 'M',
      });
      setQrDataUrl(url);
    } catch {
      setError('Gagal merender gambar QR Code.');
    }
  }

  async function fetchActiveQr() {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      const data = await apiRequest<ActiveQrState>('/api/qr/active');
      offsetMsRef.current = data.serverNow - Date.now();
      setQrState(data);
      setRemaining(data.remainingSeconds);
      await renderQrImage(data.payload);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat QR Code.');
    } finally {
      fetchingRef.current = false;
      setLoading(false);
    }
  }

  async function rotateNow() {
    setRotating(true);
    fetchingRef.current = true;
    try {
      const data = await apiRequest<ActiveQrState>('/api/qr/rotate', { method: 'POST' });
      offsetMsRef.current = data.serverNow - Date.now();
      setQrState(data);
      setRemaining(data.remainingSeconds);
      await renderQrImage(data.payload);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui QR Code.');
    } finally {
      fetchingRef.current = false;
      setRotating(false);
    }
  }

  useEffect(() => {
    void fetchActiveQr();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Countdown tick synced accurately to server expiresAt
  useEffect(() => {
    if (!qrState) return;
    const timer = window.setInterval(() => {
      const approxServerNow = Date.now() + offsetMsRef.current;
      const secs = Math.max(0, Math.ceil((qrState.expiresAt - approxServerNow) / 1000));
      setRemaining(secs);

      const clockStr = new Intl.DateTimeFormat('id-ID', {
        timeZone: qrState.timezone || 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(new Date(approxServerNow));
      setLiveClock(clockStr.replace(/\./g, ':'));

      if (secs <= 0 && !fetchingRef.current) {
        void fetchActiveQr();
      }
    }, 500);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrState]);

  useEffect(() => {
    function onFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen rejection in restricted iframes
    }
  }

  async function handleCopy() {
    if (!qrState) return;
    try {
      await navigator.clipboard.writeText(qrState.token);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Gagal menyalin kode token.');
    }
  }

  const duration = qrState?.durationSeconds || 300;
  const pct = Math.min(100, Math.max(0, (remaining / duration) * 100));
  const isAlmostExpired = remaining <= 30;

  return (
    <div
      ref={containerRef}
      className={
        isFullscreen
          ? 'bg-[#FAF9FC] p-6 sm:p-10 min-h-screen flex flex-col justify-center'
          : 'animate-fade-in'
      }
    >
      {!isFullscreen && (
        <PageHeader
          title="Layar QR TPQ"
          subtitle="Satu QR Code dinamis untuk seluruh program & shift. Berubah otomatis setiap 5 menit (300 detik)."
          actions={
            <>
              <SecondaryButton onClick={rotateNow} disabled={rotating}>
                <RefreshCw className={`w-4 h-4 ${rotating ? 'animate-spin' : ''}`} />
                Perbarui Sekarang
              </SecondaryButton>
              <PrimaryButton onClick={toggleFullscreen}>
                <Maximize2 className="w-4 h-4" />
                Layar Penuh
              </PrimaryButton>
            </>
          }
        />
      )}

      {error && (
        <div className="mb-5">
          <AlertBanner type="error" message={error} onDismiss={() => setError('')} />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch max-w-5xl mx-auto w-full">
        {/* QR Code Card */}
        <div className="lg:col-span-7 bg-white border border-zinc-200/80 rounded-3xl p-6 sm:p-10 flex flex-col items-center justify-center text-center">
          <div className="text-xs font-medium text-lavender-700 mb-1">
            HADIR TPQ Al-Hijrah
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-zinc-900">
            Pindai QR untuk Absensi
          </h2>
          <p className="text-sm text-zinc-500 mt-1 mb-6 max-w-xs">
            Arahkan kamera HP melalui menu Scan QR pada akun guru Anda.
          </p>

          <div className="p-4 bg-white border border-zinc-200 rounded-2xl shadow-xs">
            {loading || !qrDataUrl ? (
              <div className="w-[240px] h-[240px] sm:w-[290px] sm:h-[290px] bg-zinc-100 rounded-xl animate-pulse" />
            ) : (
              <img
                src={qrDataUrl}
                alt={`QR Code Absensi TPQ token ${qrState?.token || ''}`}
                className="w-[240px] h-[240px] sm:w-[290px] sm:h-[290px] block"
              />
            )}
          </div>

          {/* Token Text Clearly Shown Below QR Code */}
          <div className="w-full max-w-[322px] mt-5">
            <div className="text-xs font-medium text-zinc-500 mb-1.5">
              Kode Token Aktif
            </div>
            <div className="flex items-center justify-between gap-2 px-4 py-3 rounded-2xl bg-lavender-50 border border-lavender-200/90">
              <span className="font-mono text-xl sm:text-2xl font-bold tracking-widest text-lavender-950 tabular-nums select-all">
                {qrState?.token || '--------'}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                disabled={!qrState}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-white border border-lavender-200 text-xs font-medium text-lavender-800 hover:bg-lavender-100/60 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                aria-label="Salin kode token QR"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Disalin' : 'Salin'}
              </button>
            </div>
          </div>

          {/* Progress Bar Countdown */}
          <div className="w-full max-w-[322px] mt-5">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="text-zinc-500">Berganti otomatis dalam</span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  isAlmostExpired ? 'text-rose-600' : 'text-lavender-700'
                }`}
              >
                {formatCountdown(remaining)} ({remaining} dtk)
              </span>
            </div>
            <div className="h-2 w-full bg-zinc-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isAlmostExpired ? 'bg-rose-500' : 'bg-lavender-600'
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>

          {isFullscreen && (
            <div className="mt-6 flex items-center gap-2">
              <SecondaryButton onClick={rotateNow} disabled={rotating}>
                <RefreshCw className={`w-4 h-4 ${rotating ? 'animate-spin' : ''}`} />
                Perbarui
              </SecondaryButton>
              <SecondaryButton onClick={toggleFullscreen}>
                <Minimize2 className="w-4 h-4" />
                Keluar Layar Penuh
              </SecondaryButton>
            </div>
          )}
        </div>

        {/* Info Panel */}
        <div className="lg:col-span-5 flex flex-col gap-5 justify-between">
          <div className="bg-white border border-zinc-200/80 rounded-3xl p-6 space-y-5 flex-1 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-xs text-zinc-500 mb-2">
                <Clock className="w-4 h-4 text-lavender-700" />
                <span>Waktu Server TPQ ({tzLabel(qrState?.timezone || 'Asia/Jakarta')})</span>
              </div>
              <div className="font-mono text-3xl font-bold tabular-nums text-zinc-900">
                {liveClock || qrState?.waktuSekarang || '--:--:--'}
              </div>
              <div className="text-sm text-zinc-500 mt-1">
                {qrState ? formatTanggalIndonesia(qrState.tanggalHariIni) : '-'}
              </div>
            </div>

            <div className="pt-5 border-t border-zinc-100 space-y-2">
              <div className="text-xs font-medium text-zinc-500">Masa Berlaku Token</div>
              <div className="text-sm font-semibold text-zinc-900 tabular-nums">
                {Math.round(duration / 60)} menit ({duration} detik) penuh
              </div>
              <p className="text-xs text-zinc-500 leading-relaxed">
                Kode token yang sama dapat digunakan oleh banyak guru secara bersamaan selama masa berlaku belum habis. Bila kamera mengalami kendala, guru dapat mengetik kode token di bawah QR Code.
              </p>
            </div>

            <div className="pt-5 border-t border-zinc-100 text-xs text-zinc-500 space-y-1.5">
              <div className="font-medium text-zinc-800">Ketentuan Keamanan QR</div>
              <p>• Satu QR berlaku untuk semua program dan shift.</p>
              <p>• Token kedaluwarsa otomatis ditolak oleh server.</p>
              <p>• Setiap sesi hanya dapat diabsen satu kali per hari.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
