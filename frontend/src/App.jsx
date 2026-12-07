import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight, ArrowUpRight, BookOpen, BusFront, CalendarDays,
  CircleAlert, FileText, Info, LoaderCircle, Mic, Square, Utensils,
} from 'lucide-react';
import libraryPhoto from './assets/school-library.webp';
import { askPolicy, handbookUrl, maxQuestionLength } from './policyApi.js';
import { useSpeechInput } from './useSpeechInput.js';

const examples = [
  {
    label: 'Attendance',
    question: 'What happens to pending work if a student is absent for a week?',
    icon: CalendarDays,
  },
  {
    label: 'School meals',
    question: 'What is the school’s policy on non-vegetarian food?',
    icon: Utensils,
  },
  {
    label: 'Transport',
    question: 'How long will the school bus wait at the pickup point?',
    icon: BusFront,
  },
  {
    label: 'Library',
    question: 'How many library books can a student borrow, and for how long?',
    icon: BookOpen,
  },
];

function HandbookLink({ className = '', children }) {
  return (
    <a className={className} href={handbookUrl} target="_blank" rel="noreferrer">
      <FileText size={17} aria-hidden="true" />
      {children}
      <ArrowUpRight size={15} aria-hidden="true" />
    </a>
  );
}

function PolicyAnswer({ result }) {
  if (result.abstained) {
    return (
      <div className="notice notice-info" role="status">
        <Info size={20} aria-hidden="true" />
        <div>
          <strong>Answer unavailable in the handbook</strong>
          <p>{result.answer}</p>
          <HandbookLink className="text-link">Browse the handbook</HandbookLink>
        </div>
      </div>
    );
  }

  return (
    <article className="answer-card" aria-label="Policy answer" aria-live="polite">
      <h3>Answer</h3>
      <p className="answer-text">{result.answer}</p>
      <h4>Policy citations</h4>
      <ul className="citations">
        {result.citations.map(({ policy, section, page }) => (
          <li key={JSON.stringify([policy, section, page])}>
            <a href={`${handbookUrl}#page=${page}`} target="_blank" rel="noreferrer">
              <FileText size={18} aria-hidden="true" />
              <span>
                <strong>{policy}</strong>
                <span className="citation-detail">
                  {typeof section === 'string' && section ? `${section} · ` : ''}Page {page}
                </span>
              </span>
              <ArrowUpRight size={16} aria-hidden="true" className="citation-arrow" />
            </a>
          </li>
        ))}
      </ul>
    </article>
  );
}

export default function App() {
  const [question, setQuestion] = useState('');
  const [inputError, setInputError] = useState('');
  const [requestError, setRequestError] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);
  const resultRef = useRef(null);
  const voice = useSpeechInput((transcript) => {
    setQuestion(transcript);
    void submitQuestion(transcript);
  });
  const capturingVoice = voice.phase !== 'idle';
  const busy = loading || capturingVoice;

  useEffect(() => {
    if (result) resultRef.current?.scrollIntoView({ block: 'nearest' });
  }, [result]);

  function updateQuestion(value) {
    setQuestion(value);
    setInputError('');
    setRequestError('');
    setResult(null);
    voice.clearError();
  }

  function selectExample(example) {
    updateQuestion(example);
    inputRef.current?.focus();
  }

  async function submitQuestion(value) {
    if (loading) return;

    const trimmed = value.trim();
    if (!trimmed || trimmed.length > maxQuestionLength) {
      setInputError(trimmed
        ? `Use at most ${maxQuestionLength.toLocaleString()} characters.`
        : 'Enter a question about the school policies.');
      inputRef.current?.focus();
      return;
    }

    setInputError('');
    setRequestError('');
    setResult(null);
    voice.clearError();
    setLoading(true);
    try {
      setResult(await askPolicy(trimmed));
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!busy) void submitQuestion(question);
  }

  return (
    <>
      <a className="skip-link" href="#ask">Skip to policy search</a>
      <header className="site-header">
        <div className="page-width header-inner">
          <a className="school-mark" href="#top" aria-label="Suchitra Academy, back to top">
            <span className="school-icon"><BookOpen size={23} strokeWidth={1.7} aria-hidden="true" /></span>
            <span>
              <span className="school-name">Suchitra Academy</span>
              <span className="school-section">Family resources</span>
            </span>
          </a>
          <nav className="header-nav" aria-label="Policy guide navigation">
            <a className="nav-question" href="#ask">Ask a question</a>
            <HandbookLink className="handbook-button">View handbook</HandbookLink>
          </nav>
        </div>
      </header>

      <main id="top" className="page-width">
        <section className="hero" aria-labelledby="page-title">
          <div className="hero-copy">
            <h1 id="page-title">School Policy <br className="hero-break" />Guide</h1>
            <p>Find answers about attendance, meals, transport, and more. Each answer points you to the relevant pages in the school handbook.</p>
          </div>
          <img className="hero-photo" src={libraryPhoto} alt="A sunlit school library with bookshelves and reading tables" width="1260" height="840" />
        </section>

        <div className="guide-layout">
          <section id="ask" className="question-panel" aria-labelledby="ask-title">
            <h2 id="ask-title">Ask a policy question</h2>
            <form onSubmit={handleSubmit} aria-busy={loading} noValidate>
              <label htmlFor="policy-question">Your question</label>
              <textarea
                id="policy-question"
                name="question"
                rows="3"
                ref={inputRef}
                value={question}
                placeholder="For example, how long can a student borrow a library book?"
                maxLength={maxQuestionLength}
                readOnly={busy}
                aria-invalid={Boolean(inputError)}
                aria-describedby={inputError ? 'question-error' : undefined}
                onChange={(event) => updateQuestion(event.target.value)}
              />
              {inputError && <p className="field-error" id="question-error" role="alert">{inputError}</p>}
              {requestError && (
                <div className="notice notice-error" role="alert">
                  <CircleAlert size={19} aria-hidden="true" />
                  <p>{requestError}</p>
                </div>
              )}
              <div className="form-actions">
                <button
                  className="voice-button"
                  type="button"
                  onClick={voice.toggle}
                  disabled={!voice.supported || loading || voice.phase === 'finishing'}
                  aria-describedby="voice-status"
                  data-capturing={capturingVoice}
                >
                  {capturingVoice ? <Square size={15} aria-hidden="true" /> : <Mic size={17} aria-hidden="true" />}
                  {voice.phase === 'finishing' ? 'Finishing…' : capturingVoice ? 'Stop listening' : 'Use microphone'}
                </button>
                <button className="ask-button" type="submit" disabled={busy}>
                  {loading ? (
                    <><LoaderCircle className="spinner" size={17} aria-hidden="true" /> Searching…</>
                  ) : (
                    <>Find answer <ArrowRight size={18} aria-hidden="true" /></>
                  )}
                </button>
              </div>
              <p className="voice-status" id="voice-status" role="status">
                {!voice.supported && 'Voice input is unavailable in this browser. You can still type your question.'}
                {voice.phase === 'listening' && 'Listening… Your question will send automatically when you finish.'}
                {voice.phase === 'finishing' && 'Finishing transcription…'}
              </p>
              {voice.error && <p className="field-error" role="alert">{voice.error}</p>}
            </form>
            {loading && <p className="loading-message" role="status">Looking through the school handbook…</p>}
            {result && <div className="result" ref={resultRef}><PolicyAnswer result={result} /></div>}
          </section>

          <aside className="examples-panel" aria-labelledby="examples-title">
            <h2 id="examples-title">Popular questions</h2>
            <ul>
              {examples.map(({ label, question: example, icon: Icon }) => (
                <li key={label}>
                  <button type="button" className="example-button" disabled={busy} onClick={() => selectExample(example)}>
                    <span className="example-icon"><Icon size={19} strokeWidth={1.8} aria-hidden="true" /></span>
                    <span className="example-copy">
                      <strong>{label}</strong>
                      <span>{example}</span>
                    </span>
                    <ArrowRight className="example-arrow" size={17} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      </main>

      <footer className="site-footer">
        <div className="page-width footer-inner">
          <span>Suchitra Academy</span>
          <HandbookLink className="text-link">School policy handbook</HandbookLink>
        </div>
      </footer>
    </>
  );
}
