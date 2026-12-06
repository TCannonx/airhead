import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { Page } from '../../app/Page';
import { useAuth } from '../../lib/auth/context';
import { dictationSupported, startDictation } from '../../lib/capture/dictation';
import { createCapture, isUrl, type CaptureInput } from '../../lib/db/captures';
import { captureViewPath } from '../../lib/db/captureView';
import { useDb } from '../../lib/db/context';
import { eventLabel, undoInstantEvent } from '../../lib/db/events';
import { createNote } from '../../lib/db/notes';
import { TOAST_MS, UNDO_TOAST_MS } from './toast';
import { Toast } from '../../ui/Toast';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { TextArea } from '../../ui/TextArea';
import { compressImage } from '../../lib/files/image';

const isTouch = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

/** Capture is only capture (Task 20.3): one box, five buttons and a Saved toast. */
export default function CapturePage() {
  const db = useDb();
  const { user, deviceId } = useAuth();
  const navigate = useNavigate();
  const userId = user?.id ?? '';
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [photoName, setPhotoName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const handwriting = useRef(false);
  const [toast, setToast] = useState<{
    captureId: string;
    label: string;
    undoId: string | null;
  } | null>(null);

  useEffect(() => {
    boxRef.current?.focus();
    return () => stopRef.current?.();
  }, []);

  const canSave = text.trim().length > 0 || photo !== null;

  async function saveCapture(input: CaptureInput) {
    setError(null);
    try {
      const { capture, event, fact } = await createCapture(db, userId, input);
      setToast(
        fact
          ? // A secret fact (Task 21.3): only its label is shown or sent anywhere.
            { captureId: capture.id, label: `Saved as a quick fact: ${fact.title}`, undoId: null }
          : event?.status === 'open'
            ? {
                captureId: capture.id,
                label: `Saved. Event added: ${eventLabel(event)}`,
                undoId: event.id,
              }
            : { captureId: capture.id, label: 'Saved. Airhead will file it', undoId: null },
      );
    } catch {
      setError('That capture could not be saved. Try again.');
      return false;
    }
    return true;
  }

  async function submit() {
    if (!canSave) return;
    const value = text.trim();
    const ok = await saveCapture({
      text: isUrl(value) ? null : value,
      url: isUrl(value) ? value : null,
      photo,
    });
    if (ok) {
      setText('');
      setPhoto(null);
      setPhotoName(null);
      if (fileRef.current) fileRef.current.value = '';
      boxRef.current?.focus();
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Desktop: Enter saves, Shift+Enter adds a line. Touch: Enter adds a line.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouch()) {
      e.preventDefault();
      void submit();
    }
  }

  async function pasteLink() {
    setError(null);
    let clip = '';
    try {
      clip = (await navigator.clipboard.readText()).trim();
    } catch {
      setError('Airhead could not read the clipboard. Paste into the box instead.');
      return;
    }
    if (isUrl(clip)) {
      await saveCapture({ url: clip });
    } else if (clip) {
      setText((t) => (t ? `${t} ${clip}` : clip));
      boxRef.current?.focus();
    }
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      setPhoto(await compressImage(file));
      setPhotoName(file.name);
    } catch {
      setError('That photo could not be attached.');
    }
  }

  function handwrite() {
    // The same call "New handwritten note" makes in the Library.
    if (handwriting.current) return; // a double tap must not make two notes
    handwriting.current = true;
    setError(null);
    createNote(db, userId, deviceId ?? '', { type: 'note', kind: 'ink', title: '' }).then(
      ({ item }) => {
        handwriting.current = false;
        void navigate(`/notes/${item.id}`);
      },
      () => {
        handwriting.current = false;
        setError('That note could not be created. Try again.');
      },
    );
  }

  function dictate() {
    if (listening) {
      stopRef.current?.();
      return;
    }
    if (!dictationSupported()) {
      setHint('Use the microphone on your keyboard to dictate.');
      boxRef.current?.focus();
      return;
    }
    setHint(null);
    setListening(true);
    try {
      stopRef.current = startDictation(
        (t) => setText((cur) => (cur ? `${cur} ${t}` : t)),
        () => {
          stopRef.current = null;
          setListening(false);
        },
      );
    } catch {
      stopRef.current = null;
      setListening(false);
      setHint('Microphone not available');
    }
  }

  async function viewSaved(captureId: string) {
    // Resolved at click time: what the capture became, else its receipt panel in Library.
    void navigate(await captureViewPath(db, captureId));
  }

  return (
    <Page title="Capture">
      <div className="space-y-3">
        <TextArea
          ref={boxRef}
          label="Capture"
          hideLabel
          placeholder="Dump it here. A thought, a note, a link, a door code…"
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          className="[&_textarea]:rounded-card [&_textarea]:p-4 [&_textarea]:shadow-xs"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={handwrite}>Handwrite</Button>
          <Button aria-pressed={listening} onClick={dictate}>
            Dictate
          </Button>
          <Button onClick={() => fileRef.current?.click()}>Photo</Button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            aria-label="Attach photo"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => void onPhoto(e.target.files?.[0])}
          />
          <Button onClick={() => void pasteLink()}>Paste link</Button>
          <Button variant="primary" disabled={!canSave} onClick={() => void submit()}>
            Save
          </Button>
        </div>
        {photoName && (
          <Chip className="max-w-full">
            <span className="truncate">📷 {photoName}</span>
          </Chip>
        )}
        {/* While listening the hint says so: the pressed button alone shows no state (M2). */}
        {(listening || hint) && (
          <p className="text-footnote text-fg-muted" aria-live="polite">
            {listening ? 'Listening… tap Dictate to stop' : hint}
          </p>
        )}
        {error && (
          <p role="alert" className="text-footnote text-danger">
            {error}
          </p>
        )}
      </div>

      {toast && (
        <Toast
          key={toast.captureId}
          message={toast.label}
          duration={toast.undoId ? UNDO_TOAST_MS : TOAST_MS}
          onDismiss={() => setToast(null)}
          action={
            toast.undoId
              ? { label: 'Undo', onClick: () => void undoInstantEvent(db, toast.undoId ?? '') }
              : { label: 'View', onClick: () => void viewSaved(toast.captureId) }
          }
        />
      )}
    </Page>
  );
}
