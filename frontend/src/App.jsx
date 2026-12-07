import { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, FileText, LogIn } from 'lucide-react';
import PolicyGuide from './PolicyGuide.jsx';
import SchoolBrand from './SchoolBrand.jsx';
import AuthPage from './pages/AuthPage.jsx';
import ChatPage from './pages/ChatPage.jsx';
import { clearSession, getAccount, readSession } from './authApi.js';
import { handbookUrl } from './policyApi.js';

const path = window.location.pathname.replace(/\/$/, '');
const chatRoute = path === '/chat';
const authMode = ({
  '/sign-in': 'sign-in',
  '/sign-up': 'sign-up',
})[path];

export default function App() {
  const [session, setSession] = useState(readSession);
  const [account, setAccount] = useState(null);
  const [checkingAccount, setCheckingAccount] = useState(Boolean(session));
  const [accountError, setAccountError] = useState('');

  const signOut = useCallback(() => {
    clearSession();
    setSession(null);
    setAccount(null);
    setCheckingAccount(false);
  }, []);

  useEffect(() => {
    if (chatRoute) document.title = 'My chats | Suchitra Academy';
    if (!authMode) return;
    document.title = `${authMode === 'sign-up' ? 'Create an account' : 'Sign in'} | Suchitra Academy`;
  }, []);

  useEffect(() => {
    if (chatRoute && !session) window.location.replace('/sign-in');
  }, [session]);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    const expiry = window.setInterval(() => {
      if (session.expiresAt <= Date.now()) signOut();
    }, 1_000);

    getAccount(session.token, controller.signal)
      .then((user) => {
        if (!controller.signal.aborted) setAccount(user);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error.status === 401) signOut();
        else setAccountError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setCheckingAccount(false);
      });

    return () => {
      controller.abort();
      window.clearInterval(expiry);
    };
  }, [session, signOut]);

  if (chatRoute) {
    if (account && session) return <ChatPage account={account} token={session.token} onSignOut={signOut} />;
    return (
      <main className="page-width chat-access">
        {accountError ? (
          <>
            <p role="alert">{accountError}</p>
            <button className="account-button" type="button" onClick={() => window.location.reload()}>Try again</button>
          </>
        ) : <p role="status">{checkingAccount ? 'Checking your account…' : 'Opening sign in…'}</p>}
      </main>
    );
  }

  return (
    <>
      <a className="skip-link" href={authMode ? '#account' : '#ask'}>
        {authMode ? 'Skip to account form' : 'Skip to policy search'}
      </a>
      <header className="site-header">
        <div className="page-width header-inner">
          <SchoolBrand href={authMode ? '/' : '#top'} />
          <nav className="header-nav" aria-label="Main navigation">
            {authMode ? (
              <a className="handbook-button" href="/">Policy guide</a>
            ) : (
              <>
                <a className="nav-question" href="#ask">Ask a question</a>
                <a className="handbook-button header-handbook" href={handbookUrl} target="_blank" rel="noreferrer">
                  <FileText size={17} aria-hidden="true" /> View handbook
                  <ArrowUpRight size={15} aria-hidden="true" />
                </a>
                {account ? (
                  <div className="account-nav">
                    <span className="account-email" title={account.email}>{account.email}</span>
                    <button className="account-button" type="button" onClick={signOut}>Sign out</button>
                  </div>
                ) : !checkingAccount && (
                  <a className="account-button" href="/sign-in"><LogIn size={16} aria-hidden="true" /> Sign in</a>
                )}
              </>
            )}
          </nav>
        </div>
      </header>

      {authMode
        ? <AuthPage mode={authMode} account={account} checking={checkingAccount} onSignOut={signOut} />
        : <PolicyGuide />}

      <footer className="site-footer">
        <div className="page-width footer-inner">
          <span>Suchitra Academy</span>
          <a className="text-link" href={handbookUrl} target="_blank" rel="noreferrer">
            <FileText size={17} aria-hidden="true" /> School policy handbook
            <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </div>
      </footer>
    </>
  );
}
