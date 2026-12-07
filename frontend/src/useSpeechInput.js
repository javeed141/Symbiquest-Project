import { useEffect, useRef, useState } from 'react';

const noSpeechMessage = 'No speech was recognised. Try the microphone again or type your question.';
const defaultErrorMessage = 'Voice input is unavailable right now. Try again or type your question.';
const speechErrors = {
  'not-allowed': 'Allow microphone access in your browser, or type your question.',
  'service-not-allowed': 'Your browser blocked speech recognition. You can still type your question.',
  'audio-capture': 'No microphone is available. Connect one or type your question.',
  'no-speech': noSpeechMessage,
  network: 'Couldn’t reach the speech recognition service. Try again or type your question.',
};

export function useSpeechInput(onTranscript) {
  const active = useRef(null);
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState('');
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const supported = Boolean(window.isSecureContext && SpeechRecognition);

  useEffect(() => () => {
    const recognition = active.current;
    active.current = null;
    recognition?.abort();
  }, []);

  function toggle() {
    if (active.current) {
      setPhase('finishing');
      active.current.stop();
      return;
    }
    if (!supported) return;

    setError('');
    try {
      const recognition = new SpeechRecognition();
      active.current = recognition;
      recognition.lang = 'en-IN';
      recognition.continuous = false;
      recognition.interimResults = false;

      let transcript = '';
      function finish() {
        if (active.current !== recognition) return false;
        active.current = null;
        setPhase('idle');
        return true;
      }

      recognition.onresult = (event) => {
        transcript = Array.from(event.results)
          .filter((result) => result.isFinal)
          .map((result) => result[0].transcript)
          .join(' ')
          .trim();
      };
      recognition.onerror = (event) => {
        if (finish()) setError(speechErrors[event.error] ?? defaultErrorMessage);
      };
      recognition.onend = () => {
        if (!finish()) return;
        if (transcript) onTranscript(transcript);
        else setError(noSpeechMessage);
      };

      setPhase('listening');
      recognition.start();
    } catch (startError) {
      active.current = null;
      setPhase('idle');
      setError(startError.name === 'NotAllowedError' ? speechErrors['not-allowed'] : defaultErrorMessage);
    }
  }

  return { supported, phase, error, toggle, clearError: () => setError('') };
}
