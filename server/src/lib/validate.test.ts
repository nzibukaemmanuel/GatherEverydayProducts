import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError } from './errors';
import { requireEmail, requireStrongPassword, requireString } from './validate';

describe('requireString', () => {
  it('trims and returns the value', () => {
    assert.equal(requireString({ name: '  Ada ' }, 'name'), 'Ada');
  });

  it('rejects missing, blank and too-short values', () => {
    assert.throws(() => requireString({}, 'name'), ApiError);
    assert.throws(() => requireString({ name: '   ' }, 'name'), ApiError);
    assert.throws(() => requireString({ name: 'ab' }, 'name', 3), ApiError);
  });
});

describe('requireEmail', () => {
  it('lowercases valid addresses', () => {
    assert.equal(requireEmail({ email: 'Ada@Example.com' }), 'ada@example.com');
  });

  it('rejects malformed addresses', () => {
    assert.throws(() => requireEmail({ email: 'not-an-email' }), ApiError);
  });
});

describe('requireStrongPassword', () => {
  it('accepts a password with letters and numbers', () => {
    assert.equal(requireStrongPassword({ password: 'abcdef12' }), 'abcdef12');
  });

  it('rejects short, letter-only and number-only passwords', () => {
    assert.throws(() => requireStrongPassword({ password: 'abc1' }), ApiError);
    assert.throws(() => requireStrongPassword({ password: 'abcdefgh' }), ApiError);
    assert.throws(() => requireStrongPassword({ password: '12345678' }), ApiError);
  });
});
