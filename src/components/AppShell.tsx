import type { ReactNode } from 'react';
import { useState } from 'react';
import {
  LayoutDashboard,
  Users,
  BookOpen,
  CalendarClock,
  QrCode,
  ScanLine,
  UserCheck,
  FilePenLine,
  BarChart3,
  History,
  Settings,
  LogOut,
  Menu,
  X,
  KeyRound,
} from 'lucide-react';
import type { UserPublic } from '../types';

export type NavRoute =
  | 'dashboard'
  | 'teachers'
  | 'programs'
  | 'schedules'
  | 'qr-display'
  | 'qr-scan'
  | 'badal'
  | 'corrections'
  | 'recap'
  | 'audit'
  | 'history'
  | 'settings';

interface NavItem {
  id: NavRoute;
  label: string;
  shortLabel?: string;
  icon: typeof LayoutDashboard;
}

const ADMIN_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Beranda', icon: LayoutDashboard },
  { id: 'teachers', label: 'Data Guru', shortLabel: 'Guru', icon: Users },
  { id: 'programs', label: 'Program & Shift', shortLabel: 'Program', icon: BookOpen },
  { id: 'schedules', label: 'Jadwal Guru', shortLabel: 'Jadwal', icon: CalendarClock },
  { id: 'qr-display', label: 'Layar QR TPQ', shortLabel: 'QR TPQ', icon: QrCode },
  { id: 'badal', label: 'Guru Badal', shortLabel: 'Badal', icon: UserCheck },
  { id: 'corrections', label: 'Koreksi Absensi', shortLabel: 'Koreksi', icon: FilePenLine },
  { id: 'recap', label: 'Rekap Absensi', shortLabel: 'Rekap', icon: BarChart3 },
  { id: 'audit', label: 'Riwayat Aktivitas', shortLabel: 'Log', icon: History },
  { id: 'settings', label: 'Pengaturan', shortLabel: 'Atur', icon: Settings },
];

const TEACHER_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Beranda', icon: LayoutDashboard },
  { id: 'qr-scan', label: 'Scan QR', shortLabel: 'Scan QR', icon: ScanLine },
  { id: 'history', label: 'Riwayat Hadir', shortLabel: 'Riwayat', icon: History },
  { id: 'badal', label: 'Tugas Badal', shortLabel: 'Badal', icon: UserCheck },
  { id: 'corrections', label: 'Koreksi Absensi', shortLabel: 'Koreksi', icon: FilePenLine },
];

export function AppShell({
  user,
  route,
  onNavigate,
  onLogout,
  onOpenPassword,
  pendingBadalCount = 0,
  pendingCorrectionCount = 0,
  children,
}: {
  user: UserPublic;
  route: NavRoute;
  onNavigate: (r: NavRoute) => void;
  onLogout: () => void;
  onOpenPassword: () => void;
  pendingBadalCount?: number;
  pendingCorrectionCount?: number;
  children: ReactNode;
}) {
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const navItems = user.role === 'admin' ? ADMIN_NAV : TEACHER_NAV;
  const mobileBottomItems = user.role === 'admin'
    ? [navItems[0], navItems[4], navItems[1], navItems[7]] // Dashboard, QR TPQ, Guru, Rekap
    : navItems; // All 5 fit cleanly

  const activeLabel = navItems.find((n) => n.id === route)?.label || 'HADIR TPQ';

  function handleNav(id: NavRoute) {
    onNavigate(id);
    setMobileDrawerOpen(false);
  }

  return (
    <div className="min-h-screen bg-[#FAF9FC] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[248px] lg:fixed lg:inset-y-0 bg-white border-r border-zinc-200/80 z-30 no-print">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-zinc-100 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-lavender-700 text-white flex items-center justify-center shrink-0">
            <QrCode className="w-4 h-4" />
          </div>
          <span className="font-display font-bold text-base tracking-tight text-zinc-900 whitespace-nowrap">
            HADIR TPQ
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = route === item.id;
            const count =
              user.role === 'admin'
                ? item.id === 'badal'
                  ? pendingBadalCount
                  : item.id === 'corrections'
                  ? pendingCorrectionCount
                  : 0
                : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-lavender-50 text-lavender-800'
                    : 'text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900'
                }`}
              >
                <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-lavender-700' : 'text-zinc-400'}`} />
                <span className="flex-1 text-left truncate">{item.label}</span>
                {count > 0 && (
                  <span className="text-xs font-mono tabular-nums font-semibold text-lavender-700">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-zinc-100 shrink-0">
          <div className="px-3 py-2 mb-1">
            <div className="text-sm font-semibold text-zinc-900 truncate">{user.namaLengkap}</div>
            <div className="text-xs text-zinc-500 flex items-center gap-1.5 mt-0.5">
              <span>{user.role === 'admin' ? 'Admin' : 'Guru'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{user.guruCode}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenPassword}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900 transition-colors cursor-pointer"
          >
            <KeyRound className="w-4 h-4 text-zinc-400" />
            <span>Ubah Password</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sticky Top Header (52px) */}
      <header className="lg:hidden sticky top-0 z-30 h-[52px] bg-white/95 backdrop-blur-md border-b border-zinc-200/80 px-3 flex items-center justify-between gap-2 no-print">
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-zinc-700 hover:bg-zinc-100 cursor-pointer"
          aria-label="Buka menu navigasi"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="font-display font-semibold text-sm text-zinc-900 truncate">
          {activeLabel}
        </div>
        <button
          type="button"
          onClick={onOpenPassword}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 cursor-pointer"
          aria-label="Akun dan ubah password"
        >
          <KeyRound className="w-4 h-4" />
        </button>
      </header>

      {/* Mobile Slide-Over Menu Drawer */}
      {mobileDrawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex no-print">
          <div
            className="fixed inset-0 bg-zinc-950/40 backdrop-blur-[1px]"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative w-[272px] max-w-[85vw] bg-white h-full flex flex-col shadow-xl animate-fade-in">
            <div className="h-14 px-4 flex items-center justify-between border-b border-zinc-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-lavender-700 text-white flex items-center justify-center">
                  <QrCode className="w-4 h-4" />
                </div>
                <span className="font-display font-bold text-base text-zinc-900">HADIR TPQ</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 cursor-pointer"
                aria-label="Tutup menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = route === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={`w-full min-h-[44px] flex items-center gap-3 px-3 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-lavender-50 text-lavender-800'
                        : 'text-zinc-600 hover:bg-zinc-50'
                    }`}
                  >
                    <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-lavender-700' : 'text-zinc-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-zinc-100">
              <div className="text-sm font-semibold text-zinc-900 truncate">{user.namaLengkap}</div>
              <div className="text-xs text-zinc-500 mt-0.5 mb-3">
                {user.role === 'admin' ? 'Administrator' : 'Guru TPQ'} · {user.guruCode}
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-rose-200 text-rose-600 text-sm font-medium hover:bg-rose-50 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Keluar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 lg:pl-[248px] min-w-0 pb-[72px] lg:pb-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 lg:py-7">
          {children}
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar (58px) */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-[58px] bg-white/95 backdrop-blur-md border-t border-zinc-200/80 grid no-print"
        style={{ gridTemplateColumns: `repeat(${mobileBottomItems.length}, minmax(0, 1fr))` }}
        aria-label="Navigasi utama"
      >
        {mobileBottomItems.map((item) => {
          const Icon = item.icon;
          const active = route === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                active ? 'text-lavender-700' : 'text-zinc-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium whitespace-nowrap leading-none mt-0.5">
                {item.shortLabel || item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
