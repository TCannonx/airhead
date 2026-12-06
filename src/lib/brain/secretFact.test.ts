import { describe, expect, it } from 'vitest';
import { captureSecret, detectSecret, hasLink, maskValue, redactForAI } from './secretFact';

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
  it('finds a secret in text only, never with a photo or a link', () => {
    expect(captureSecret({ text: 'door code 4821#' })).toEqual({
      label: 'Door code',
      value: '4821#',
    });
    expect(captureSecret({ text: 'door code 4821#', url: 'https://a.example' })).toBeNull();
    expect(captureSecret({ text: 'door code 4821#', photo: true })).toBeNull();
    expect(captureSecret({ text: 'wifi pw https://a.example/x1' })).toBeNull();
    expect(captureSecret({ text: null })).toBeNull();
    expect(hasLink('see http://x.example')).toBe(true);
    expect(hasLink('Blue-Fox-77')).toBe(false);
  });
});
