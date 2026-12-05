/** Voice dictation with the browser's Web Speech API (Task 20.3). No React in here. */

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function dictationSupported(): boolean {
  return ctor() !== null;
}

/** Starts listening; returns a function that stops it. `onEnd` runs once when listening stops. */
export function startDictation(onText: (text: string) => void, onEnd: () => void): () => void {
  const Ctor = ctor();
  if (!Ctor) {
    onEnd();
    return () => {};
  }
  const rec = new Ctor();
  rec.lang = navigator.language;
  rec.interimResults = false;
  rec.continuous = false;
  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    onEnd();
  };
  rec.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r?.isFinal) {
        const t = r[0].transcript.trim();
        if (t) onText(t);
      }
    }
  };
  rec.onend = finish;
  rec.onerror = finish;
  rec.start();
  return () => rec.stop();
}
