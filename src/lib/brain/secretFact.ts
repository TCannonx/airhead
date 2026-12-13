/**
 * Secret quick facts (Task 21.3): "door code 4821#", "wifi pw: Blue-Fox-77",
 * "Alarm PIN is 9921". The owner's decision is that a secret value is never
 * sent to the AI, embedded, or written anywhere but the fact's data.value.
 * Only the label ("Door code") is.
 *
 * The device runs detectSecret on every typed capture, and sort-batch runs it
 * again on the server for Shortcut and bookmarklet captures and for the
 * corrections it shows the model.
 *
 * This file has no imports on purpose: the same text is copied to
 * supabase/functions/_shared/brain/secretFact.ts, and a Deno test checks the
 * two copies are identical.
 */

/** Words that make a label secret, matched as whole words of the label. */
export const SECRET_WORDS = [
  'code',
  'pin',
  'password',
  'passcode',
  'pw',
  'pwd',
  'passphrase',
  'combination',
  'combo',
] as const;

/** Words a label may carry after its secret word ("code for the gate"). */
const AFTER_WORD = new Set(['for', 'to', 'of', 'on', 'at']);

const MAX_WORDS = 12;
const MAX_LABEL_WORDS = 4;
const MIN_VALUE = 3;
const MAX_VALUE = 64;
/** Separators allowed between label and value. */
const SEPARATORS = new Set(['is', ':', '-', '–', '=']);
/** A clock time is never a secret value ("code review at 3pm"). */
const CLOCK = /^\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)$/i;

const isSecretWord = (word: string) =>
  word
    .toLowerCase()
    .split(/[-/_]+/)
    .some((part) => (SECRET_WORDS as readonly string[]).includes(part));

/**
 * A secret fact in a capture: a single line of at most 12 words, a label of
 * 1–4 words that ends in (or contains, before "for", "to", "of", "on" or "at")
 * one of the secret words, an optional "is", ":" or "-", then one value token
 * of 3–64 characters with a digit or a symbol, which ends the text. The label
 * comes back capitalised, without the separator. Anything else is null.
 */
export function detectSecret(text: string): { label: string; value: string } | null {
  const line = (text ?? '').trim();
  if (!line || /[\r\n]/.test(line)) return null;
  const tokens = line.split(/\s+/);
  if (tokens.length > MAX_WORDS) return null;
  let value = tokens.pop() ?? '';
  // "wifi pw:Blue-Fox-77": the colon joins the last label word to the value.
  const colon = value.indexOf(':');
  if (colon > 0 && isSecretWord(value.slice(0, colon))) {
    tokens.push(`${value.slice(0, colon)}:`);
    value = value.slice(colon + 1);
  }
  if (!tokens.length) return null;
  const last = tokens[tokens.length - 1] ?? '';
  if (SEPARATORS.has(last.toLowerCase())) tokens.pop();
  else if (last.endsWith(':')) tokens[tokens.length - 1] = last.slice(0, -1);
  const label = tokens.filter(Boolean);
  if (label.length < 1 || label.length > MAX_LABEL_WORDS) return null;

  const at = label.findIndex(isSecretWord);
  if (at < 0) return null;
  // The label ends in its secret word, or only "for the gate"-style words follow it.
  if (at !== label.length - 1 && !AFTER_WORD.has((label[at + 1] ?? '').toLowerCase())) return null;

  const chars = Array.from(value);
  if (chars.length < MIN_VALUE || chars.length > MAX_VALUE) return null;
  if (!/[\d]|[^\p{L}\p{N}]/u.test(value) || CLOCK.test(value)) return null;
  // A value already masked ("wifi pw: •••") is not a secret any more.
  if (/^•+$/.test(value)) return null;

  const words = label.join(' ');
  return { label: words.charAt(0).toUpperCase() + words.slice(1), value };
}

/** A secret value as shown on screen: always four dots, whatever its length. */
export function maskValue(_value: string): string {
  return '••••';
}

/** A web link anywhere in the text (the same test the device's findUrls uses). */
export function hasLink(text: string): boolean {
  return /https?:\/\/[^\s<>"']/i.test(text ?? '');
}

/** What a masked secret value reads as in a capture's text. */
export const MASK = '•••';

const LINKS = /https?:\/\/[^\s<>"']+/gi;

/**
 * The secret in text that may also hold links or several lines (a photo's
 * caption, a shared link's words): the first line that, with its links taken
 * out, reads as a secret fact.
 */
export function findSecretIn(text: string): { label: string; value: string } | null {
  for (const raw of (text ?? '').split(/\r\n|\r|\n/)) {
    // A list marker ("- ", "* ", "• ", "1. ") is not part of the label.
    const line = raw
      .replace(LINKS, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^(?:[-*•]|\d+[.)])\s+/, '');
    const hit = line ? detectSecret(line) : null;
    if (hit) return hit;
  }
  return null;
}

/**
 * The text with every occurrence of the secret value replaced by MASK, outside
 * links: a link that happens to hold the same characters is kept as it is.
 */
export function maskSecretIn(text: string, secret: { value: string }): string {
  if (!secret.value) return text;
  let out = '';
  let at = 0;
  for (const m of text.matchAll(LINKS)) {
    const start = m.index ?? 0;
    out += text.slice(at, start).split(secret.value).join(MASK) + m[0];
    at = start + m[0].length;
  }
  return out + text.slice(at).split(secret.value).join(MASK);
}

/** The text with every secret it holds masked (findSecretIn, until none is left). */
export function maskSecrets(text: string): string {
  let out = text ?? '';
  for (let i = 0; i < 10; i++) {
    const hit = findSecretIn(out);
    if (!hit) break;
    out = maskSecretIn(out, hit);
  }
  return out;
}

/**
 * Whether a capture is a whole secret fact when its text is one: one line of
 * text, no photo, no url and no link in the text.
 */
export function isPlainLine(capture: {
  text: string | null | undefined;
  url?: string | null;
  photo?: boolean;
}): boolean {
  const text = capture.text?.trim() ?? '';
  return !capture.url && !capture.photo && !hasLink(text) && !/[\r\n]/.test(text);
}

/**
 * The secret in a capture, by the one rule the device and the server share
 * (Task 21.3), and what the capture's text becomes:
 * - one line of text only (no photo, no url, no link in the text): the whole
 *   text is the secret fact, and the capture keeps only its label (`masked` false);
 * - several lines, a photo's caption or a link's words: the secret is found
 *   line by line, and the capture keeps its words with the value masked
 *   (`masked` true), so "buy milk" on the line above is still sorted.
 * Either way the value is never kept in the capture.
 */
export function captureSecret(capture: {
  text: string | null | undefined;
  url?: string | null;
  photo?: boolean;
}): { label: string; value: string; text: string; masked: boolean } | null {
  const text = capture.text?.trim() ?? '';
  if (!text) return null;
  if (isPlainLine(capture)) {
    const hit = detectSecret(text);
    return hit ? { ...hit, text: hit.label, masked: false } : null;
  }
  const hit = findSecretIn(text);
  // Every secret line is masked, not only the one that becomes the fact.
  return hit ? { ...hit, text: maskSecrets(maskSecretIn(text, hit)), masked: true } : null;
}

/**
 * What may be sent to the AI for a text: the label when the whole text is a
 * secret fact; otherwise the text with any secret line's value masked.
 */
export function redactForAI(text: string): string {
  const hit = detectSecret(text);
  return hit ? hit.label : maskSecrets(text);
}
