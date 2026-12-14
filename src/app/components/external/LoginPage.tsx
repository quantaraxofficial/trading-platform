'use client';
import React, { useEffect, useState } from 'react';
import { inApp } from '@/app/lib/appBridge';
import { Eye, EyeOff, TrendingUp, Mail, Lock, LogIn, ArrowRight, User, UserPlus } from 'lucide-react';
import { VcBrand } from "../VcLogo";

import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';

// Where to go once signed in: ?next=/a/path on this site (the referral claim page sends people here), else the chart
function afterLogin(): string {
  try {
    const n = new URLSearchParams(window.location.search).get('next') || '';
    if (n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\')) return n;
  } catch { /* ignore */ }
  return '/chart';
}
import TradingBackground from './TradingBackground';

/**
 * Sign in and sign up, in the home page's look: email (or user ID) and password, "Remember me",
 * "Forgot password?" (Firebase emails a reset link) and Google. Sign-up (mode "signup", /signup):
 * name, email, password twice; the account is made at once and signed in (backend sync_user).
 */
export default function LoginPage({ initialMode = 'signin' }: { initialMode?: 'signin' | 'signup' } = {}) {
  const { signIn, signInWithGoogle, signUp, resetPassword } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [info, setInfo] = useState('');
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState('');
  const [emailUpdates, setEmailUpdates] = useState(false);   // (opt-in: unticked until they choose)
  const switchMode = (m: 'signin' | 'signup') => {
    setMode(m); setError(''); setInfo('');
    try { window.history.replaceState(null, '', (m === 'signup' ? '/signup' : '/login') + window.location.search); } catch { /* ignore */ }
  };
  // (inside the VelorisCharts phone apps Google's sign-in can't open: Google refuses apps' web views)
  const [app, setApp] = useState(false);
  useEffect(() => setApp(inApp()), []);
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [remember, setRemember] = useState(true);
  const [formData, setFormData] = useState({ email: '', password: '' });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleManualSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (mode === 'signup') {
      if (!name.trim()) { setError('Enter your name.'); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) { setError('Enter a valid email address.'); return; }
      if (formData.password.length < 8) { setError('Choose a password of at least 8 characters.'); return; }
      if (formData.password !== confirm) { setError("The two passwords don't match."); return; }
    }
    setBusy(true);
    try {
      if (mode === 'signup') await signUp(formData.email.trim(), formData.password, name.trim(), '', emailUpdates);
      else await signIn(formData.email, formData.password);
      // "Remember me" keeps this browser's Firebase session persistent;
      // unchecking it uses the browser's default (session-only) auth
      if (!remember) {
        try { localStorage.removeItem('tv_keep_me'); } catch { /* ignore */ }
      } else {
        try { localStorage.setItem('tv_keep_me', '1'); } catch { /* ignore */ }
      }
      router.push(afterLogin());
    } catch (err: any) {
      setError(err.message || (mode === 'signup' ? 'Sign-up failed' : 'Sign-in failed'));
    } finally {
      setBusy(false);
    }
  };

  // Google account sign-in (a pop-up); closing the pop-up just leaves the form as it was
  const handleGoogleSignIn = async () => {
    setError('');
    setBusy(true);
    try {
      if (await signInWithGoogle()) router.push(afterLogin());
    } catch (err: any) {
      setError(err.message || 'Google sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  const field = "w-full bg-gray-900/50 border border-purple-700/50 rounded-lg py-3 text-white placeholder-purple-500 focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 transition-all";

  return (
    <div data-site-page className="min-h-screen relative bg-gradient-to-br from-black via-purple-950 to-black text-white">
      {/* The 3D candles moving behind the form (as before the home page look), over the home page's blobs */}
      <TradingBackground />
      {/* The home page's background blobs */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none" style={{ zIndex: 0 }}>
        <div className="blob blob-1"></div>
        <div className="blob blob-2"></div>
        <div className="blob blob-3"></div>
      </div>

      <div className="relative z-10 min-h-screen flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-md">
          {/* Logo and title */}
          <div className="text-center mb-8">
            <a href="/" aria-label="VelorisCharts home" className="inline-flex justify-center mx-auto mb-5">
              <VcBrand badge={52} text={30} />
            </a>
            <h1 className="text-3xl font-bold mb-2">
              <span className="bg-gradient-to-r from-purple-400 via-pink-400 to-indigo-400 bg-clip-text text-transparent">{mode === 'signup' ? 'Create your account' : 'Welcome back'}</span>
            </h1>
            <p className="text-purple-300">{mode === 'signup' ? 'Free: charts, drawings and indicators, saved across your devices' : 'Sign in to VelorisCharts: your charts follow you across devices'}</p>
          </div>

          <div className="bg-black/60 backdrop-blur-xl border border-purple-800/50 rounded-2xl p-8 shadow-2xl">
            <form className="space-y-5" onSubmit={handleManualSignIn}>
              {error && (
                <div role="alert" className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm text-center">
                  {error}
                </div>
              )}
              {info && (
                <div role="status" className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm text-center">
                  {info}
                </div>
              )}
              {mode === 'signup' && (
                <div>
                  <label htmlFor="signup-name" className="block text-purple-300 text-sm font-medium mb-2">Name</label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-purple-400" />
                    <input id="signup-name" type="text" autoComplete="name" value={name} onChange={e => setName(e.target.value)} required maxLength={80}
                      placeholder="Your name" className={`${field} pl-12 pr-4`} />
                  </div>
                </div>
              )}
              <div>
                <label htmlFor="login-email" className="block text-purple-300 text-sm font-medium mb-2">{mode === 'signup' ? 'Email' : 'Email or user ID'}</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-purple-400" />
                  <input id="login-email" type="text" name="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
                    value={formData.email} onChange={handleChange} required placeholder={mode === 'signup' ? 'you@example.com' : 'you@example.com or your user ID'}
                    className={`${field} pl-12 pr-4`} />
                </div>
              </div>

              <div>
                <label htmlFor="login-password" className="block text-purple-300 text-sm font-medium mb-2">Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-purple-400" />
                  <input id="login-password" type={showPassword ? 'text' : 'password'} name="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={formData.password} onChange={handleChange} required placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
                    className={`${field} pl-12 pr-12`} />
                  <button type="button" onClick={() => setShowPassword(s => !s)} aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-purple-400 hover:text-purple-300">
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              {mode === 'signup' && (
                <div>
                  <label htmlFor="signup-confirm" className="block text-purple-300 text-sm font-medium mb-2">Confirm password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-purple-400" />
                    <input id="signup-confirm" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={confirm}
                      onChange={e => setConfirm(e.target.value)} required placeholder="The same password again" className={`${field} pl-12 pr-4`} />
                  </div>
                </div>
              )}

              {mode === 'signup' && (
                <label className="flex items-start gap-2 cursor-pointer select-none" data-name="signup-email-updates">
                  <input type="checkbox" checked={emailUpdates} onChange={e => setEmailUpdates(e.target.checked)}
                    className="w-4 h-4 mt-0.5 rounded accent-purple-600 cursor-pointer flex-shrink-0" />
                  <span className="text-purple-300 text-sm">Email me updates, help, promotions and offers from VelorisCharts and our sponsors. You can stop them any time.</span>
                </label>
              )}

              {/* Remember me + Forgot password */}
              {mode === 'signin' && <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <label className="flex items-center cursor-pointer select-none whitespace-nowrap">
                  <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)}
                    className="w-4 h-4 rounded accent-purple-600 cursor-pointer" />
                  <span className="ml-2 text-purple-300 text-sm">Remember me</span>
                </label>
                <a href="#" className="text-purple-400 hover:text-purple-300 text-sm whitespace-nowrap"
                  onClick={async e => {
                    e.preventDefault();
                    setError(''); setInfo('');
                    const em = formData.email.trim();
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { setError('Type your email above, then click Forgot password? again.'); return; }
                    try {
                      setBusy(true);
                      await resetPassword(em);
                      setInfo(`If ${em} has an account, a link to set a new password is on its way. Check your inbox (and spam).`);
                    } catch (err: any) { setError(err.message || "Couldn't send the reset email"); }
                    finally { setBusy(false); }
                  }}>
                  Forgot password?
                </a>
              </div>}

              <button type="submit" disabled={busy}
                className="w-full bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 disabled:opacity-60 disabled:cursor-wait text-white py-3 rounded-lg font-semibold transition-all transform hover:scale-[1.02] hover:shadow-xl hover:shadow-purple-500/25 flex items-center justify-center">
                {mode === 'signup' ? <UserPlus className="w-5 h-5 mr-2" /> : <LogIn className="w-5 h-5 mr-2" />}
                {mode === 'signup' ? (busy ? 'Creating account…' : 'Create account') : (busy ? 'Signing in…' : 'Sign in')}
              </button>
            </form>

            {/* Or with a Google account */}
            {app ? (
              <p className="text-center text-purple-300 text-sm mt-6" data-name="app-google-note">
                Google sign-in isn't available in the app (Google doesn't allow it inside apps). Sign in with your email and password.
              </p>
            ) : (<>
            <div className="flex items-center gap-4 my-6 text-sm text-purple-300">
              <div className="flex-1 border-t border-purple-700/50" />or<div className="flex-1 border-t border-purple-700/50" />
            </div>
            <button type="button" onClick={handleGoogleSignIn} disabled={busy} data-name="google-sign-in"
              className="w-full bg-gray-900/50 border border-purple-700/50 hover:bg-gray-900/70 disabled:opacity-60 py-3 px-4 rounded-lg transition-all flex items-center justify-center font-semibold">
              <svg className="w-5 h-5 mr-2" viewBox="0 0 48 48" aria-hidden>
                <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
                <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
              </svg>
              Continue with Google
            </button>
            </>)}

            {/* Sign in <-> sign up */}
            <p className="text-center text-purple-300 text-sm mt-6" data-name="auth-switch">
              {mode === 'signup' ? <>Already have an account?{' '}
                <a href="/login" onClick={e => { e.preventDefault(); switchMode('signin'); }} className="text-purple-200 font-semibold hover:text-white">Sign in</a></>
              : <>No account yet?{' '}
                <a href="/signup" onClick={e => { e.preventDefault(); switchMode('signup'); }} className="text-purple-200 font-semibold hover:text-white">Create one free</a></>}
            </p>
          </div>

          {/* Back to home */}
          <div className="text-center mt-6">
            <a href="/" className="text-purple-400 hover:text-purple-300 inline-flex items-center justify-center">
              <ArrowRight className="w-4 h-4 mr-1 rotate-180" />
              Back to home
            </a>
          </div>
        </div>
      </div>

      {/* The same blobs as the home page (LandingPage) */}
      <style jsx global>{`
        .blob { position: absolute; border-radius: 50%; filter: blur(80px); opacity: 0.15; will-change: opacity; transform: translateZ(0); animation: pulse-blob 6s ease-in-out infinite; }
        .blob-1 { width: 320px; height: 320px; background: #2a2a2e; top: -80px; right: -80px; }
        .blob-2 { width: 320px; height: 320px; background: #2a2a2e; bottom: -80px; left: -80px; }
        .blob-3 { width: 384px; height: 384px; background: #2a2a2e; top: 50%; left: 50%; transform: translate3d(-50%, -50%, 0); opacity: 0.08; }
        @keyframes pulse-blob { 0%, 100% { opacity: 0.15; } 50% { opacity: 0.25; } }
      `}</style>
    </div>
  );
}
