import { describe, expect, it } from 'vitest';
import {
  captureSecret,
  detectSecret,
  findSecretIn,
  hasLink,
  isPlainLine,
  maskSecretIn,
  maskSecrets,
  maskValue,
  redactForAI,
} from './secretFact';

describe('detectSecret', () => {
  it.each([
    ['door code 4821#', { label: 'Door code', value: '4821#' }],
    ['wifi pw: Blue-Fox-77', { label: 'Wifi pw', value: 'Blue-Fox-77' }],
    ['Alarm PIN is 9921', { label: 'Alarm PIN', value: '9921' }],
    ['wifi pw:Blue-Fox-77', { label: 'Wifi pw', value: 'Blue-Fox-77' }],
    ['bike lock combo - 3-7-1-9', { label: 'Bike lock combo', value: '3-7-1-9' }],
    ['code for the gate 1234', { label: 'Code for the gate', value: '1234' }],
  ])('"%s" is a secret fact', (text, want) => {
    expect(detectSecret(text)).toEqual(want);
  });

  it.each([
    'call John about the door code tomorrow',
    'pin the poster up',
    'password reset email from the bank',
    'door code\n4821#',
    'Meeting code review at 3pm',
    'code review 3pm',
    'door code 12',
    '4821#',
    'the door code for the back gate of the old house is 4821#',
  ])('"%s" is not', (text) => {
    expect(detectSecret(text)).toBeNull();
  });

  it('maskValue is four dots whatever the length', () => {
    expect(maskValue('1')).toBe('••••');
    expect(maskValue('Blue-Fox-77-and-a-long-tail')).toBe('••••');
  });

  it('redactForAI gives the label for a secret and the text otherwise', () => {
    expect(redactForAI('door code 4821#')).toBe('Door code');
    expect(redactForAI('buy milk')).toBe('buy milk');
  });
});

describe('captureSecret (one rule for the device and the server)', () => {
  it('plain text becomes the label; a caption or link words keep their words, value masked', () => {
    expect(captureSecret({ text: 'door code 4821#' })).toEqual({
      label: 'Door code',
      value: '4821#',
      text: 'Door code',
      masked: false,
    });
    expect(captureSecret({ text: 'door code 4821#', photo: true })).toEqual({
      label: 'Door code',
      value: '4821#',
      text: 'door code •••',
      masked: true,
    });
    expect(
      captureSecret({ text: 'wifi pw: Blue-Fox-77', url: 'https://router.example' })?.text,
    ).toBe('wifi pw: •••');
    expect(captureSecret({ text: 'router https://a.example/x1\nwifi pw: Blue-Fox-77' })?.text).toBe(
      'router https://a.example/x1\nwifi pw: •••',
    );
    expect(captureSecret({ text: 'wifi pw https://a.example/x1' })).toBeNull();
    expect(captureSecret({ text: 'nice view', photo: true })).toBeNull();
    expect(captureSecret({ text: null })).toBeNull();
    expect(hasLink('see http://x.example')).toBe(true);
    expect(hasLink('Blue-Fox-77')).toBe(false);
  });

  it('a masked value is never found again, and maskSecrets masks every secret line', () => {
    expect(detectSecret('wifi pw: •••')).toBeNull();
    expect(findSecretIn('photo of the hall\nalarm PIN is 9921')).toEqual({
      label: 'Alarm PIN',
      value: '9921',
    });
    expect(maskSecretIn('code 4821# and again 4821#', { value: '4821#' })).toBe(
      'code ••• and again •••',
    );
    expect(maskSecrets('door code 4821#\nwifi pw: Blue-Fox-77\nbuy milk')).toBe(
      'door code •••\nwifi pw: •••\nbuy milk',
    );
  });
});

describe('fix round 3: several lines and links', () => {
  it('several lines of text keep their words, the value masked', () => {
    expect(captureSecret({ text: 'buy milk\ndoor code 4821#' })).toEqual({
      label: 'Door code',
      value: '4821#',
      text: 'buy milk\ndoor code •••',
      masked: true,
    });
    expect(isPlainLine({ text: 'door code 4821#' })).toBe(true);
    expect(isPlainLine({ text: 'buy milk\ndoor code 4821#' })).toBe(false);
  });

  it('a link holding the same characters as the value is left as it is', () => {
    expect(captureSecret({ text: 'door code 1234 https://e.example/p/1234' })?.text).toBe(
      'door code ••• https://e.example/p/1234',
    );
    expect(maskSecrets('door code 1234 https://e.example/p/1234')).toBe(
      'door code ••• https://e.example/p/1234',
    );
  });
});

describe('fix round 4: every secret line, list markers', () => {
  it('two secret lines: the fact is the first, and both values are masked', () => {
    const hit = captureSecret({ text: 'door code 4821#\nwifi pw: Blue-Fox-77' });
    expect(hit?.label).toBe('Door code');
    expect(hit?.value).toBe('4821#');
    expect(hit?.text).not.toContain('4821#');
    expect(hit?.text).not.toContain('Blue-Fox-77');
    expect(hit?.text).toContain('wifi pw: •••');
  });

  it('a list marker is not part of the label, and a lone carriage return splits lines', () => {
    expect(captureSecret({ text: 'buy milk\n- door code 4821#' })?.label).toBe('Door code');
    expect(captureSecret({ text: 'buy milk\n1. gate code 9876*' })?.label).toBe('Gate code');
    const cr = captureSecret({ text: 'Buy milk\rdoor code 4821#' });
    expect(cr?.label).toBe('Door code');
    expect(cr?.text).not.toContain('4821#');
  });
});
