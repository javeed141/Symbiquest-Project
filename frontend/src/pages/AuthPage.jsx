import { useState } from 'react';
import { ArrowRight, CircleAlert, Eye, EyeOff, LoaderCircle } from 'lucide-react';
import libraryPhoto from '../assets/school-library.webp';
import { register, signIn } from '../authApi.js';
import './auth.css';

export default function AuthPage({ mode, account, checking, onSignOut }) {
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const signingUp = mode === 'sign-up';
  const title = signingUp ? 'Create an account' : 'Sign in';
  const registered = !signingUp && new URLSearchParams(window.location.search).has('registered');

  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    setError('');
    const username = form.get('username').trim();
    const password = form.get('password');
    if (signingUp && (password.length < 8 || !/\p{L}/u.test(password) || !/[0-9]/.test(password) || !/[^\p{L}\p{N}\s]/u.test(password))) {
      setError('Use 8+ characters with a letter, a number, and a special character.');
      return;
    }
    if (signingUp && new TextEncoder().encode(password).length > 72) {
      setError('Use a password of no more than 72 UTF-8 bytes.');
      return;
    }
    setPending(true);
    try {
      if (signingUp) {
        await register({ username, email: form.get('email').trim(), password });
        window.location.replace('/sign-in?registered=1');
      } else {
        await signIn({ username, password });
        window.location.replace('/chat');
      }
    } catch (requestError) {
      setError(requestError.message);
      setPending(false);
    }
  }

  return (
    <main id="account" className="page-width auth-page" aria-labelledby="auth-title" tabIndex={-1}>
      <div className="auth-card">
        <img className="auth-photo" src={libraryPhoto} width="500" height="350" alt="" />
        <div className="auth-panel">
          <h1 id="auth-title">{account ? 'You’re signed in' : title}</h1>
          {checking ? (
            <p className="auth-status" role="status">Checking your account…</p>
          ) : account ? (
            <>
              <p className="auth-status">{account.email}</p>
              <a className="ask-button auth-submit" href="/chat">Open my chats <ArrowRight size={18} aria-hidden="true" /></a>
              <button className="account-button auth-signout" type="button" onClick={onSignOut}>Sign out</button>
            </>
          ) : (
            <>
              {registered && (
                <p className="auth-confirmation" role="status">Account created. Sign in with your username and password.</p>
              )}
              <form className="auth-form" onSubmit={submit} aria-busy={pending}>
                <label htmlFor="username">{signingUp ? 'User name' : 'User name or email'}</label>
                <input
                  autoComplete="username"
                  id="username"
                  maxLength={signingUp ? 50 : 254}
                  name="username"
                  pattern={signingUp ? '[A-Za-z0-9_ .\\-]{2,50}' : undefined}
                  title={signingUp ? 'Use 2 to 50 characters (letters, numbers, spaces, ., -, _).' : undefined}
                  placeholder={signingUp ? 'Enter your name' : 'Enter your user name or email'}
                  readOnly={pending}
                  required
                  type="text"
                />
                {signingUp && (
                  <>
                    <label htmlFor="email">Email address</label>
                    <input autoComplete="email" id="email" maxLength={254} name="email"
                      placeholder="you@example.com" readOnly={pending} required type="email" />
                  </>
                )}
                <label htmlFor="password">Password</label>
                <div className="password-field">
                  <input
                    aria-describedby={signingUp ? 'password-hint' : undefined}
                    autoComplete={signingUp ? 'new-password' : 'current-password'}
                    id="password"
                    maxLength={128}
                    minLength={signingUp ? 8 : undefined}
                    name="password"
                    readOnly={pending}
                    required
                    type={visible ? 'text' : 'password'}
                  />
                  <button
                    aria-label={visible ? 'Hide password' : 'Show password'}
                    className="password-toggle"
                    onClick={() => setVisible(!visible)}
                    type="button"
                  >
                    {visible ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                  </button>
                </div>
                {signingUp && (
                  <p className="password-hint" id="password-hint">Use 8+ characters with a letter, a number, and a special character.</p>
                )}
                {error && (
                  <div className="notice notice-error" role="alert">
                    <CircleAlert size={19} aria-hidden="true" /><p>{error}</p>
                  </div>
                )}
                <button className="ask-button auth-submit" disabled={pending} type="submit">
                  {pending
                    ? <><LoaderCircle className="spinner" size={17} aria-hidden="true" />{signingUp ? 'Creating account…' : 'Signing in…'}</>
                    : <>{title} <ArrowRight size={18} aria-hidden="true" /></>}
                </button>
              </form>
              <p className="auth-switch">
                {signingUp ? 'Already have an account? ' : 'New here? '}
                <a href={signingUp ? '/sign-in' : '/sign-up'}>{signingUp ? 'Sign in' : 'Create an account'}</a>
              </p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
