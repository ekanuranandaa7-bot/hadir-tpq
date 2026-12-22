import { useState } from 'react';
import { Eye, EyeOff, LogIn, QrCode, ShieldCheck } from 'lucide-react';
import type { AppSettings, UserPublic } from '../types';
import { apiRequest, setAuthToken } from '../lib/api';
import { AlertBanner, FieldLabel, PrimaryButton, TextInput } from './ui';

interface LoginResponse {
  token: string;
  user: UserPublic;
  settings: AppSettings;
}

export function LoginView({
  onLoginSuccess,
}: {
  onLoginSuccess: (user: UserPublic, settings: AppSettings) => void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('Masukkan username dan password Anda.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<LoginResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      setAuthToken(res.token);
      onLoginSuccess(res.user, res.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF9FC] flex items-center justify-center p-4 sm:p-6 lg:p-10">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 bg-white rounded-3xl border border-zinc-200/80 overflow-hidden shadow-sm items-stretch">
        {/* Visual Architectural Panel (Desktop) */}
        <div className="hidden lg:flex lg:col-span-6 relative bg-lavender-950 overflow-hidden">
          {!imgFailed ? (
            <img
              src="/src/assets/images/login_tpq_hero_1797927148762.jpg"
              alt="Arsitektur putih minimalis TPQ Al-Hijrah dengan cahaya pagi lembut"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-lavender-800 via-lavender-900 to-zinc-950" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-lavender-950/90 via-lavender-950/35 to-lavender-950/10 flex flex-col justify-between p-10">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur-sm border border-white/20 flex items-center justify-center text-white">
                <QrCode className="w-5 h-5" />
              </div>
              <span className="font-display font-bold text-lg tracking-tight text-white">
                HADIR TPQ
              </span>
            </div>
            <div>
              <h2 className="text-3xl font-bold text-white leading-tight tracking-tight max-w-sm">
                Kehadiran tertib untuk pendidik Al-Qur&apos;an.
              </h2>
              <p className="mt-3 text-sm text-lavender-100/90 leading-relaxed max-w-sm">
                Absensi mandiri berbasis QR Code dinamis, jadwal mengajar per sesi, penugasan badal, dan rekap laporan otomatis TPQ Al-Hijrah.
              </p>
              <div className="mt-6 pt-5 border-t border-white/15 flex items-center gap-2 text-xs text-lavender-100/80">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>QR berganti setiap 5 menit</span>
                <span aria-hidden="true">·</span>
                <span>Akses terpisah Admin &amp; Guru</span>
              </div>
            </div>
          </div>
        </div>

        {/* Login Form Panel */}
        <div className="lg:col-span-6 p-7 sm:p-10 lg:p-12 flex flex-col justify-center">
          <div className="flex items-center gap-3 lg:hidden mb-8">
            <div className="w-10 h-10 rounded-xl bg-lavender-700 text-white flex items-center justify-center">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <div className="font-display font-bold text-lg leading-tight text-zinc-900">
                HADIR TPQ
              </div>
              <div className="text-xs text-zinc-500">TPQ Al-Hijrah</div>
            </div>
          </div>

          <div className="max-w-sm w-full mx-auto">
            <p className="text-xs font-medium text-lavender-700 mb-1.5">
              TPQ Al-Hijrah
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900">
              Masuk ke HADIR TPQ
            </h1>
            <p className="mt-2 text-sm text-zinc-500">
              Sistem Absensi Mandiri Guru TPQ Al-Hijrah. Gunakan akun yang telah terdaftar.
            </p>

            <form onSubmit={handleSubmit} className="mt-7 space-y-4">
              {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}

              <div>
                <FieldLabel required>Username</FieldLabel>
                <TextInput
                  type="text"
                  name="username"
                  autoComplete="username"
                  placeholder="Masukkan username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={loading}
                />
              </div>

              <div>
                <FieldLabel required>Password</FieldLabel>
                <div className="relative">
                  <TextInput
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    autoComplete="current-password"
                    placeholder="Masukkan password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={loading}
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-700 cursor-pointer"
                    aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <PrimaryButton type="submit" disabled={loading} className="w-full min-h-[46px] mt-2">
                <LogIn className="w-4 h-4" />
                {loading ? 'Memverifikasi...' : 'Masuk'}
              </PrimaryButton>
            </form>

            <div className="mt-7 pt-5 border-t border-zinc-100 text-xs text-zinc-500 space-y-1">
              <p>
                Gunakan akun Administrator atau akun Guru yang terdaftar.
              </p>
              <p className="text-zinc-400">
                Akun guru dibuat oleh Administrator melalui menu Data Guru.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
