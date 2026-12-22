import { useState } from 'react';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { AlertBanner, FieldLabel, Modal, PrimaryButton, SecondaryButton, TextInput } from './ui';

export function AccountModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (newPassword.length < 6) {
      setError('Password baru minimal 6 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Konfirmasi password baru tidak cocok.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ oldPassword, newPassword }),
      });
      setSuccess(res.message);
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui password.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Ubah Password Akun"
      subtitle="Password disimpan dalam bentuk terenkripsi (SHA-256) di penyimpanan lokal browser."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
        {success && <AlertBanner type="success" message={success} onDismiss={() => setSuccess('')} />}

        <div>
          <FieldLabel required>Password Lama</FieldLabel>
          <div className="relative">
            <TextInput
              type={show ? 'text' : 'password'}
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              placeholder="Masukkan password saat ini"
              required
              className="pr-11"
            />
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[38px] min-w-[38px] flex items-center justify-center text-zinc-400 hover:text-zinc-700 cursor-pointer"
              aria-label="Tampilkan atau sembunyikan password"
            >
              {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div>
          <FieldLabel required>Password Baru</FieldLabel>
          <TextInput
            type={show ? 'text' : 'password'}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Minimal 6 karakter"
            required
          />
        </div>

        <div>
          <FieldLabel required>Ulangi Password Baru</FieldLabel>
          <TextInput
            type={show ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Ulangi password baru"
            required
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <SecondaryButton type="button" onClick={onClose}>
            Tutup
          </SecondaryButton>
          <PrimaryButton type="submit" disabled={loading}>
            <KeyRound className="w-4 h-4" />
            {loading ? 'Menyimpan...' : 'Simpan Password'}
          </PrimaryButton>
        </div>
      </form>
    </Modal>
  );
}
