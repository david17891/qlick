import { timingSafeEqual } from 'node:crypto';

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function safeSecretEqual(actual: string, expected: string): boolean {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(actualBuffer, expectedBuffer);
}

export function isDevLoginEmailAllowed(input: {
  email: string;
  isProduction: boolean;
  isAdmin: boolean;
  extraAllowlist?: string;
}): boolean {
  if (!input.isProduction) return true;
  if (input.isAdmin) return true;

  const normalized = normalizeEmail(input.email);
  const allowlist = (input.extraAllowlist ?? '')
    .split(',')
    .map(normalizeEmail)
    .filter(Boolean);
  return allowlist.includes(normalized);
}
