// The sign-in option badge and the empty-dashboard hint, rendered to static
// markup (the suite runs under node with no DOM, so both views are stateless;
// the rules are in src/lib/__tests__/signin-provider.test.ts).

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ account: null, userAddress: '' }),
}));
jest.mock('@/lib/zklogin-client-signer', () => ({ loadSignerSession: () => null }));

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { tIn } from '@/lib/i18n';
import type { CircleListReadState, SignInProvider } from '@/lib/signin-provider';
import { OtherSignInHintView, SignInProviderBadgeView } from '../SignInProvider';

const en = (key: string, vars?: Record<string, string | number>) => tIn('en', key, vars);
const fr = (key: string, vars?: Record<string, string | number>) => tIn('fr', key, vars);
const decode = (html: string) => html.replaceAll('&#x27;', "'");

function badge(provider: SignInProvider | null, t = en, variant?: 'chip' | 'inline'): string {
  return decode(renderToStaticMarkup(createElement(SignInProviderBadgeView, { provider, t, variant })));
}

function hint(provider: SignInProvider | null, list: CircleListReadState, t = en): string {
  return decode(renderToStaticMarkup(createElement(OtherSignInHintView, { provider, list, t })));
}

const READ_EMPTY: CircleListReadState = { loading: false, circleCount: 0, readFailed: false, readIncomplete: false };

describe('SignInProviderBadgeView', () => {
  it.each(['Google', 'Facebook', 'Apple'] as const)('says "Signed in with %s", with its icon', (provider) => {
    const html = badge(provider);
    expect(html).toContain(`Signed in with ${provider}`);
    expect(html).toContain('<svg');
    expect(html).toContain('aria-hidden="true"');
  });

  it('is in French for a French reader', () => {
    expect(badge('Apple', fr)).toContain('Session ouverte avec Apple');
  });

  it('renders nothing when the option is unknown', () => {
    expect(badge(null)).toBe('');
  });

  it('has a plain variant for the dark tooltip', () => {
    const html = badge('Google', en, 'inline');
    expect(html).toContain('Signed in with Google');
    expect(html).not.toContain('bg-white');
  });
});

describe('OtherSignInHintView', () => {
  it('shows one line naming the option and the other two when the list is read and empty', () => {
    const html = hint('Facebook', READ_EMPTY);
    expect(html).toContain('role="note"');
    expect(html).toContain("You're signed in with Facebook.");
    expect(html).toContain('with Google or Apple, sign out and sign in with that one.');
  });

  it('is in French for a French reader', () => {
    expect(hint('Google', READ_EMPTY, fr)).toContain('Votre session est ouverte avec Google.');
  });

  it.each([
    ['while loading', { ...READ_EMPTY, loading: true }],
    ['after a failed read', { ...READ_EMPTY, readFailed: true }],
    ['after a partial read', { ...READ_EMPTY, readIncomplete: true }],
    ['when the list has circles', { ...READ_EMPTY, circleCount: 3 }],
  ])('renders nothing %s', (_label, list) => {
    expect(hint('Facebook', list)).toBe('');
  });

  it('renders nothing when the option is unknown', () => {
    expect(hint(null, READ_EMPTY)).toBe('');
  });
});
