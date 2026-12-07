import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp, ArrowUpRight, BookOpen, FileText, LoaderCircle,
  LogOut, Menu, MessageSquare, Plus, Search, Trash2,
} from 'lucide-react';
import { chatPageSize, createChat, deleteChat, getChat, listChats, sendQuestion } from '../chatApi.js';
import { handbookUrl, maxQuestionLength } from '../policyApi.js';
import SchoolBrand, { SchoolCrest } from '../SchoolBrand.jsx';
import './chat.css';

const suggestions = [
  { title: 'Attendance', question: 'What happens to pending work if a student is absent for a week?' },
  { title: 'School meals', question: 'What is the school’s policy on non-vegetarian food?' },
  { title: 'Transport', question: 'How long will the school bus wait at the pickup point?' },
];

function rememberChat(id) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set('conversation', id);
  else url.searchParams.delete('conversation');
  window.history.replaceState(null, '', url);
}

function ChatTurn({ turn }) {
  return (
    <div className="chat-turn">
      <div className="chat-question"><span className="chat-sr-only">You: </span>{turn.question}</div>
      <div className="chat-answer">
        <span className="chat-assistant-icon"><BookOpen size={16} aria-hidden="true" /></span>
        <div>
          <strong>Policy guide</strong>
          <p>{turn.answer}</p>
          {turn.citations.length > 0 && (
            <ul className="chat-citations" aria-label="Policy citations">
              {turn.citations.map(({ policy, section, page }) => (
                <li key={JSON.stringify([policy, section, page])}>
                  <a href={`${handbookUrl}#page=${page}`} target="_blank" rel="noreferrer">
                    <FileText size={14} aria-hidden="true" />
                    <span>{policy}{section ? ` · ${section}` : ''} · p. {page}</span>
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ChatPage({ account, token, onSignOut }) {
  const name = account.displayName || account.username || account.email.split('@')[0];
  const [chats, setChats] = useState([]);
  const [chat, setChat] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [search, setSearch] = useState('');
  const [question, setQuestion] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [sending, setSending] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const retry = useRef(null);
  const messagesRef = useRef(null);
  const composerRef = useRef(null);
  const deleteButtonRef = useRef(null);
  const deleteDialogRef = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function load() {
      try {
        const saved = await listChats(token, 0, signal);
        signal.throwIfAborted();
        setChats(saved);
        setHasMore(saved.length === chatPageSize);
        const id = new URLSearchParams(window.location.search).get('conversation');
        if (id) {
          try {
            const selected = await getChat(token, id, signal);
            signal.throwIfAborted();
            setChat(selected);
          } catch (requestError) {
            if (requestError.status !== 404) throw requestError;
            rememberChat(null);
          }
        }
      } catch (requestError) {
        if (!signal.aborted) {
          if (requestError.status === 401) onSignOut();
          else setError(requestError.message);
        }
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    }

    void load();
    return () => controller.abort();
  }, [token, onSignOut]);

  useEffect(() => {
    const messages = messagesRef.current;
    if (messages) messages.scrollTop = messages.scrollHeight;
  }, [chat?.id, chat?.turns.length, sending]);

  function showError(requestError) {
    if (requestError.status === 401) onSignOut();
    else setError(requestError.message);
  }

  function newChat() {
    setChat(null);
    setQuestion('');
    setError('');
    setSidebarOpen(false);
    rememberChat(null);
    retry.current = null;
    composerRef.current?.focus();
  }

  async function openChat(id) {
    setSidebarOpen(false);
    if (chat?.id === id) return;
    setBusy(true);
    setError('');
    try {
      setChat(await getChat(token, id));
      setQuestion('');
      rememberChat(id);
      retry.current = null;
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  async function loadOlderChats() {
    setBusy(true);
    setError('');
    try {
      const page = await listChats(token, chats.length);
      setChats([...chats, ...page.filter((entry) => !chats.some((saved) => saved.id === entry.id))]);
      setHasMore(page.length === chatPageSize);
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  function openDeleteDialog() {
    setDeleteError('');
    deleteDialogRef.current.returnValue = '';
    deleteDialogRef.current.showModal();
  }

  async function removeChat(event) {
    event.preventDefault();
    if (!chat || deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteChat(token, chat.id);
    } catch (requestError) {
      if (requestError.status === 401) {
        onSignOut();
        return;
      }
      if (requestError.status !== 404) {
        setDeleteError(requestError.message);
        return;
      }
    } finally {
      setDeleting(false);
    }
    deleteDialogRef.current.close('deleted');
    setChats((saved) => saved.filter((entry) => entry.id !== chat.id));
    newChat();
  }

  async function submit(event) {
    event.preventDefault();
    const text = question.trim();
    if (busy || !text) return;
    setBusy(true);
    setSending(true);
    setError('');
    try {
      let currentChat = chat;
      if (!currentChat) {
        const created = await createChat(token);
        currentChat = { ...created, turns: [] };
        setChat(currentChat);
        setChats((saved) => [created, ...saved]);
        rememberChat(created.id);
      }
      const savedRequest = retry.current;
      const requestId = savedRequest?.chatId === currentChat.id && savedRequest.question === text
        ? savedRequest.requestId
        : crypto.randomUUID();
      retry.current = { chatId: currentChat.id, question: text, requestId };

      const turn = await sendQuestion(token, currentChat.id, text, requestId);
      const { turns, ...summary } = currentChat;
      const updated = {
        ...summary,
        title: !turns.length && summary.title === 'New conversation'
          ? Array.from(turn.question).slice(0, 80).join('')
          : summary.title,
        turnCount: turns.length + 1,
        updatedAt: turn.createdAt,
      };
      setChat({ ...updated, turns: [...turns, turn] });
      setChats((saved) => [updated, ...saved.filter((entry) => entry.id !== updated.id)]);
      setQuestion('');
      retry.current = null;
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
      setSending(false);
    }
  }

  const visibleChats = chats.filter((entry) => entry.title.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="chat-workspace">
      <a className="skip-link" href="#chat-main">Skip to conversation</a>
      <aside className="chat-sidebar" id="chat-sidebar" data-open={sidebarOpen} aria-label="Saved chats">
        <SchoolBrand className="chat-brand" section="Policy guide" />
        <button className="ask-button chat-new" onClick={newChat} disabled={busy} type="button">
          <Plus size={18} aria-hidden="true" /> New chat
        </button>
        <label className="chat-search">
          <Search size={17} aria-hidden="true" />
          <span className="chat-sr-only">Search chats</span>
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search chats" />
        </label>
        <div className="chat-history">
          <h2>Saved chats</h2>
          {visibleChats.length > 0 ? (
            <ul>
              {visibleChats.map((entry) => (
                <li key={entry.id}>
                  <button type="button" disabled={busy} aria-current={chat?.id === entry.id ? 'true' : undefined}
                    onClick={() => void openChat(entry.id)} title={entry.title}>
                    <MessageSquare size={16} aria-hidden="true" /><span>{entry.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>{search.trim() ? 'No matching chats.' : busy && !chat ? 'Loading chats…' : 'No saved chats yet.'}</p>
          )}
          {hasMore && (
            <button className="chat-more" type="button" disabled={busy} onClick={() => void loadOlderChats()}>
              Load older chats
            </button>
          )}
        </div>
        <div className="chat-profile">
          <span className="chat-avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
          <div className="chat-identity"><strong>{name}</strong><span title={account.email}>{account.email}</span></div>
          <button className="chat-icon-button" aria-label="Sign out" title="Sign out" type="button" onClick={onSignOut}>
            <LogOut size={18} aria-hidden="true" />
          </button>
        </div>
      </aside>

      <main className="chat-main" id="chat-main" tabIndex={-1}>
        <header className="chat-toolbar">
          <button className="chat-icon-button chat-menu" type="button" aria-expanded={sidebarOpen}
            aria-controls="chat-sidebar" aria-label="Saved chats menu" onClick={() => setSidebarOpen(!sidebarOpen)}>
            <Menu size={21} aria-hidden="true" />
          </button>
          <h1 title={chat?.title}>{chat?.title ?? 'New chat'}</h1>
          {chat && (
            <button ref={deleteButtonRef} className="chat-icon-button chat-delete" type="button" disabled={busy} aria-label="Delete chat"
              aria-haspopup="dialog" title="Delete chat" onClick={openDeleteDialog}>
              <Trash2 size={17} aria-hidden="true" />
            </button>
          )}
          <a className="handbook-button" href="/">Policy guide <ArrowUpRight size={15} aria-hidden="true" /></a>
        </header>
        <div className="chat-messages" ref={messagesRef}>
          {chat?.turns.length ? (
            <div className="chat-thread">{chat.turns.map((turn) => <ChatTurn key={turn.id} turn={turn} />)}</div>
          ) : !sending && (
            <section className="chat-welcome">
              <SchoolCrest className="chat-welcome-crest" />
              <h2>Welcome, {name}</h2>
              <p>Ask a question about the school handbook.</p>
              <div className="chat-suggestions">
                {suggestions.map(({ title, question: example }) => (
                  <button key={title} type="button" disabled={busy} onClick={() => {
                    setQuestion(example);
                    composerRef.current?.focus();
                  }}>
                    <strong>{title}</strong><span>{example}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {sending && (
            <div className="chat-thread">
              <div className="chat-question"><span className="chat-sr-only">You: </span>{question}</div>
              <p className="chat-progress" role="status"><LoaderCircle className="spinner" size={17} aria-hidden="true" /> Searching the handbook…</p>
            </div>
          )}
        </div>
        <form className="chat-composer" onSubmit={submit} aria-busy={sending}>
          {error && <p className="chat-error" role="alert">{error}</p>}
          <label className="chat-sr-only" htmlFor="chat-question">Your policy question</label>
          <div className="chat-input">
            <textarea id="chat-question" ref={composerRef} placeholder="Ask a policy question…" rows={2}
              maxLength={maxQuestionLength} value={question} readOnly={busy}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form.requestSubmit();
                }
              }} />
            <button className="ask-button" type="submit" disabled={busy || !question.trim()} aria-label="Send question">
              {sending ? <LoaderCircle className="spinner" size={19} aria-hidden="true" /> : <ArrowUp size={20} aria-hidden="true" />}
            </button>
          </div>
        </form>
      </main>
      <dialog
        ref={deleteDialogRef}
        className="chat-delete-dialog"
        aria-labelledby="delete-chat-title"
        aria-describedby="delete-chat-description"
        onCancel={(event) => { if (deleting) event.preventDefault(); }}
        onClose={(event) => {
          if (event.currentTarget.returnValue !== 'deleted') deleteButtonRef.current?.focus();
        }}
      >
        <form onSubmit={removeChat} aria-busy={deleting}>
          <div className="chat-delete-icon"><Trash2 size={22} aria-hidden="true" /></div>
          <h2 id="delete-chat-title">Delete this chat?</h2>
          <p id="delete-chat-description">
            <strong>{chat?.title}</strong> and all its messages will be permanently deleted.
          </p>
          {deleteError && <p className="chat-error" role="alert">{deleteError}</p>}
          <div className="chat-delete-actions">
            <button className="handbook-button" type="button" disabled={deleting}
              onClick={() => deleteDialogRef.current.close()}>Cancel</button>
            <button className="ask-button chat-delete-confirm" type="submit" disabled={deleting}>
              {deleting ? 'Deleting…' : 'Delete chat'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
