/**
 * The round panel's money buttons when this tab has no signer (walk 3, F15).
 *
 * Every money button is `disabled={!isReady …}`. Without a signer a press
 * only dimmed the button; the one hint sat at the top of the panel, while
 * the status still said "Share due". Now:
 * - each money button has a line beside it saying what to do ("Sign in
 *   again to pay your share");
 * - a press checks the signer as it is now, not as it was at the last render;
 * - "Pay my share" and "Collect my payout" show busy before any lookup, and
 *   a lookup that fails says so (pressWithBusy), instead of an unhandled
 *   rejection with nothing on screen.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { DICTIONARIES } from '@/lib/i18n';
import { pressWithBusy, SIGN_IN_AGAIN_KEYS, type MoneyButton } from '@/lib/money-press';

const panel = readFileSync(join(process.cwd(), 'src/components/CycleEscrowPanel.tsx'), 'utf8');

/** The source from a handler's definition to the next `const on…`. */
function handler(name: string): string {
  const start = panel.indexOf(`const ${name} = useCallback(`);
  expect(start).toBeGreaterThan(-1);
  const next = panel.indexOf('\n  const on', start + 10);
  return panel.slice(start, next === -1 ? undefined : next);
}

describe('the line beside a money button without a signer', () => {
  it('has a plain line for every money button, in English and French', () => {
    expect(DICTIONARIES.en[SIGN_IN_AGAIN_KEYS.pay]).toBe('Sign in again to pay your share.');
    expect(DICTIONARIES.en[SIGN_IN_AGAIN_KEYS.collect]).toBe('Sign in again to collect your payout.');
    expect(DICTIONARIES.en[SIGN_IN_AGAIN_KEYS.sendBack]).toBe('Sign in again to send the contributions back.');
    expect(DICTIONARIES.en[SIGN_IN_AGAIN_KEYS.cancel]).toBe(
      'Sign in again to cancel the round and send the shares back.',
    );
    expect(DICTIONARIES.en[SIGN_IN_AGAIN_KEYS.advance]).toBe('Sign in again to move the circle on to the next member.');
    expect(DICTIONARIES.en[SIGN_IN_AGAIN_KEYS.open]).toBe('Sign in again to open the round.');
    for (const key of Object.values(SIGN_IN_AGAIN_KEYS)) {
      expect(DICTIONARIES.fr[key]).toMatch(/^Reconnectez-vous pour /);
    }
  });

  it('shows only when this tab has no signer', () => {
    expect(panel).toContain('const signInAgainLine = (button: MoneyButton) =>\n    !isReady ? (');
    expect(panel).toContain('{t(SIGN_IN_AGAIN_KEYS[button])}');
  });

  it('sits right after each money button', () => {
    const after = (closing: string, button: MoneyButton) => {
      const at = panel.indexOf(closing);
      expect(at).toBeGreaterThan(-1);
      expect(panel.slice(at, at + closing.length + 260)).toContain(`signInAgainLine('${button}')`);
    };
    after("{openControlLabel(t('escrow.openRound'))}\n              </button>", 'open');
    after("{openControlLabel(t('escrow.reopenRound'))}\n                    </button>", 'open');
    after("{openControlLabel('Open the next round')}\n                    </button>", 'open');
    after(": t('escrow.action.payShare', { amount: friendlyAmount })}\n                  </button>", 'pay');
    after(": t('escrow.action.collect')}\n                  </button>", 'collect');
    after(": t('escrow.action.sendBack')}\n                  </button>", 'sendBack');
    after("{busy === 'advance' ? 'Advancing…' : 'Advance to next round'}\n                  </button>", 'advance');
    after(": t('escrow.action.cancelRound')}\n                </button>", 'cancel');
  });

  it('keeps the sign-in hint at the top of the panel', () => {
    expect(panel).toContain("{t('escrow.signInHint')}");
  });
});

describe('no silent press', () => {
  it('every press checks the signer as it is now', () => {
    expect(panel).toContain('const { isReady, userAddress, recheckSigner, signAndExecute } = useZkLoginSigner();');
    for (const name of ['onPayShare', 'onCollectPayout', 'onStartRound']) {
      const body = handler(name);
      expect(body).toMatch(/recheckSigner\(\)/);
      expect(body).toContain("toast.error(t('toast.signInAgain'));");
    }
    const run = panel.slice(panel.indexOf('const runWithSigner = useCallback('), panel.indexOf('const updateOpenLock'));
    expect(run).toContain("if (!recheckSigner()) {\n        toast.error(t('toast.signInAgain'));");
  });

  it('pay and collect show busy before the verification lookup, and say when it fails', () => {
    for (const [name, busy] of [
      ['onPayShare', 'pay'],
      ['onCollectPayout', 'claim'],
    ] as const) {
      const body = handler(name);
      const press = body.indexOf('await pressWithBusy({');
      const lookup = body.indexOf('await resolveAttestationIdOrAbort()');
      expect(press).toBeGreaterThan(-1);
      expect(lookup).toBeGreaterThan(press);
      expect(body).toContain(`start: () => setBusy('${busy}'),`);
      expect(body).toContain('finish: () => setBusy(null),');
      expect(body).toContain(
        "fail: (err) => toast.error(moveAbortUserMessage(err) ?? t('toast.genericError', { error: explain(err) })),",
      );
      expect(body).not.toMatch(/void runWithSigner\(/);
    }
  });

  it('pressWithBusy: busy first, a failure is told, busy always cleared', async () => {
    const events: string[] = [];
    await pressWithBusy({
      start: () => events.push('busy'),
      run: async () => {
        events.push('lookup');
        throw new Error('lookup failed');
      },
      fail: (err) => events.push(`told: ${(err as Error).message}`),
      finish: () => events.push('idle'),
    });
    expect(events).toEqual(['busy', 'lookup', 'told: lookup failed', 'idle']);

    const quiet: string[] = [];
    await pressWithBusy({
      start: () => quiet.push('busy'),
      run: async () => {
        quiet.push('sent');
      },
      fail: () => quiet.push('told'),
      finish: () => quiet.push('idle'),
    });
    expect(quiet).toEqual(['busy', 'sent', 'idle']);
  });
});
