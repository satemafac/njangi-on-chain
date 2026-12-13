/**
 * What the MoonPay and Transak launchers show when their session route
 * refuses: the route's own sentence, never the raw response.
 */
import { rampSessionFailureMessage } from '@/lib/ramp-session-error';

describe('rampSessionFailureMessage', () => {
  it("shows the route's message", () => {
    const body = JSON.stringify({
      provider: 'moonpay',
      error: 'AUTH_REQUIRED',
      message: 'Please sign in again to continue.',
      requiresReauth: true,
    });
    expect(rampSessionFailureMessage('MoonPay', 401, body)).toBe('Please sign in again to continue.');
  });

  it("shows the sentence of Transak's region refusal, which sits in `error`", () => {
    const body = JSON.stringify({
      error: 'This service is not available in your region.',
      code: 'BLOCKED_REGION',
    });
    expect(rampSessionFailureMessage('Transak', 403, body)).toBe(
      'This service is not available in your region.',
    );
  });

  it('never shows a bare code or a raw body', () => {
    expect(rampSessionFailureMessage('Transak', 405, JSON.stringify({ error: 'Method not allowed' }))).toBe(
      'Method not allowed',
    );
    expect(rampSessionFailureMessage('MoonPay', 503, JSON.stringify({ error: 'MOONPAY_DISABLED' }))).toBe(
      'MoonPay could not start a purchase (503). Please try again.',
    );
    expect(rampSessionFailureMessage('MoonPay', 502, '<html>Bad gateway</html>')).toBe(
      'MoonPay could not start a purchase (502). Please try again.',
    );
  });
});
