// app/login/page.jsx
'use client';
//Email-first login UI (discovers household tenant, then redirects straight to Google OAuth):
import { useState } from 'react';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });

      const data = await res.json();
      if (!res.ok || !data?.url) {
        setError(data?.error || 'Unable to sign in. Please verify your email.');
        setLoading(false);
        return;
      }

      // Redirect to Google OAuth via the household's own Supabase project
      window.location.assign(data.url);
    } catch {
      setError('Network error. Please try again.');
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border p-6 shadow-sm space-y-5">
        <div>
          <h1 className="text-2xl font-semibold">Household Ledger</h1>
          <p className="text-sm text-gray-600 mt-1">
            Enter your registered email to connect to your household&apos;s private database.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium mb-1">
              Google Email Address
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@gmail.com"
              className="w-full rounded-lg border px-3 py-2.5 text-base"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-lg p-3">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-black text-white py-2.5 font-medium disabled:opacity-60"
          >
            {loading ? 'Connecting to your household…' : 'Continue with Google'}
          </button>
        </form>
      </div>
    </main>
  );
}