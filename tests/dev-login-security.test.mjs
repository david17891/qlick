import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isDevLoginEmailAllowed,
  safeSecretEqual,
} from '../src/lib/auth/dev-login-security.ts';

test('safeSecretEqual compara secretos sin igualdad directa', () => {
  assert.equal(safeSecretEqual('abc123', 'abc123'), true);
  assert.equal(safeSecretEqual('abc124', 'abc123'), false);
  assert.equal(safeSecretEqual('short', 'a-long-secret'), false);
});

test('dev login no restringe correos fuera de producción', () => {
  assert.equal(
    isDevLoginEmailAllowed({
      email: 'student@example.com',
      isProduction: false,
      isAdmin: false,
    }),
    true,
  );
});

test('dev login en producción limita a admin o allowlist explícita', () => {
  assert.equal(
    isDevLoginEmailAllowed({
      email: 'admin@example.com',
      isProduction: true,
      isAdmin: true,
    }),
    true,
  );
  assert.equal(
    isDevLoginEmailAllowed({
      email: ' QA@example.com ',
      isProduction: true,
      isAdmin: false,
      extraAllowlist: 'qa@example.com, tour@example.com',
    }),
    true,
  );
  assert.equal(
    isDevLoginEmailAllowed({
      email: 'outsider@example.com',
      isProduction: true,
      isAdmin: false,
      extraAllowlist: 'qa@example.com',
    }),
    false,
  );
});
