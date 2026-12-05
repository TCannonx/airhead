import { afterEach, describe, expect, it, vi } from 'vitest';
import { dictationSupported, startDictation } from './dictation';

type W = Record<string, unknown>;
const w = window as unknown as W;

class FakeRecognition {
  static last: FakeRecognition | null = null;
  lang = '';
  interimResults = true;
  continuous = true;
  onresult: ((e: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn(() => this.onend?.());
  constructor() {
    FakeRecognition.last = this;
  }
}

afterEach(() => {
  delete w.SpeechRecognition;
  delete w.webkitSpeechRecognition;
  FakeRecognition.last = null;
});

describe('dictation', () => {
  it('is unsupported without SpeechRecognition', () => {
    expect(dictationSupported()).toBe(false);
  });

  it('is supported with either constructor name', () => {
    w.webkitSpeechRecognition = FakeRecognition;
    expect(dictationSupported()).toBe(true);
    delete w.webkitSpeechRecognition;
    w.SpeechRecognition = FakeRecognition;
    expect(dictationSupported()).toBe(true);
  });

  it('uses the device language, no interim results, and passes final text on', () => {
    w.SpeechRecognition = FakeRecognition;
    const onText = vi.fn();
    const onEnd = vi.fn();
    const stop = startDictation(onText, onEnd);
    const rec = FakeRecognition.last as FakeRecognition;
    expect(rec.lang).toBe(navigator.language);
    expect(rec.interimResults).toBe(false);
    expect(rec.start).toHaveBeenCalled();
    rec.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: ' buy milk ' } }],
    });
    expect(onText).toHaveBeenCalledWith('buy milk');
    stop();
    expect(rec.stop).toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('calls onEnd once on error then end', () => {
    w.SpeechRecognition = FakeRecognition;
    const onEnd = vi.fn();
    startDictation(vi.fn(), onEnd);
    const rec = FakeRecognition.last as FakeRecognition;
    rec.onerror?.();
    rec.onend?.();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});
