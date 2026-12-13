// ramp-session-error.ts — what a ramp launcher shows when its session route
// refuses.
//
// The routes answer with a sentence meant for the member (`message`; the
// Transak region refusal puts its sentence in `error`, beside a `code`). Show
// that sentence, never the raw response.

export function rampSessionFailureMessage(
  providerName: string,
  status: number,
  bodyText: string,
): string {
  try {
    const body = JSON.parse(bodyText) as { message?: unknown; error?: unknown };
    if (typeof body.message === 'string' && body.message.trim()) {
      return body.message;
    }
    if (typeof body.error === 'string' && /\s/.test(body.error.trim())) {
      return body.error;
    }
  } catch {
    // Not JSON: fall through to the generic sentence.
  }
  return `${providerName} could not start a purchase (${status}). Please try again.`;
}
