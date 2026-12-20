import { describe, expect, it } from '@jest/globals';
import { redactSensitiveText, safeErrorMessage } from './redaction';

describe('bot error redaction', () => {
  it('redacts assigned secrets and backend payloads', () => {
    const sentinel = 'sentinel-private-key-EXAMPLE';
    const value = `backend failed: private_key=${sentinel}; recipient=GDESTINATION; payload={"x":"secret-value"}`;

    const redacted = redactSensitiveText(value);

    expect(redacted).not.toContain(sentinel);
    expect(redacted).not.toContain('GDESTINATION');
    expect(redacted).toContain('[REDACTED]');
  });

  it('supports explicitly supplied sentinel secrets', () => {
    const sentinel = 'SENTINEL_RECIPIENT_0x123';
    expect(redactSensitiveText(`failed for ${sentinel}`, [sentinel])).not.toContain(sentinel);
  });

  it('returns a safe reply for errors containing secret-bearing text', () => {
    expect(safeErrorMessage(new Error('password=sentinel-password'))).toBe(
      'An unexpected error occurred'
    );
  });

  it('preserves ordinary error text for user-facing replies', () => {
    expect(safeErrorMessage(new Error('Request timed out'))).toBe('Request timed out');
  });

  it('redacts Stellar secret keys', () => {
    const secret = `S${'A'.repeat(55)}`;
    expect(redactSensitiveText(`failed with ${secret}`)).not.toContain(secret);
  });
});
