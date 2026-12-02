import type { AbstractControl } from '@angular/forms';
import { describe, expect, it } from 'vitest';
import { letterAndNumber } from './password-strength.validator';

describe('letterAndNumber', () => {
  const check = (value: string) => letterAndNumber({ value } as AbstractControl);

  it('accepts passwords with a letter and a number', () => {
    expect(check('abcdef12')).toBeNull();
  });

  it('rejects letter-only and number-only passwords', () => {
    expect(check('abcdefgh')).toEqual({ weakPassword: true });
    expect(check('12345678')).toEqual({ weakPassword: true });
  });

  it('leaves empty values to the required validator', () => {
    expect(check('')).toBeNull();
  });
});
