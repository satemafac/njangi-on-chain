import { createHash, createHmac, randomUUID } from 'crypto';
import type { NextApiRequest, NextApiResponse } from 'next';
import { resolveRateLimitKeySalt } from '@/lib/rate-limit-key';

type LogLevel = 'info' | 'warn' | 'error';

interface LogRecord {
  timestamp: string;
  level: LogLevel;
  service: 'coinbase-onramp-api';
  endpoint: string;
  event: string;
  correlationId: string;
  request: {
    method: string;
    path: string;
  };
  metadata?: Record<string, unknown>;
}

interface LoggerLike {
  info: (event: string, metadata?: Record<string, unknown>) => void;
  warn: (event: string, metadata?: Record<string, unknown>) => void;
  error: (event: string, metadata?: Record<string, unknown>) => void;
  correlationId: string;
}

const CORRELATION_HEADER = 'x-correlation-id';
const REQUEST_ID_HEADER = 'x-request-id';

const SENSITIVE_KEY_PATTERN =
  /(token|secret|signature|authorization|api[_-]?key|private[_-]?key|password|jwt|session[_-]?token)/i;

// Customer PII carried by ramp webhook payloads (MoonPay/Transak embed
// customer name, phone, date of birth, postal address, identity-document
// references). These are dropped entirely at the persistence boundary —
// reconciliation only needs ids, statuses, and amounts (2026-06 GTM audit).
// Wallet-address keys are deliberately NOT matched here: they fall through
// to the 0x-hex masking below so correlation stays possible.
const PII_KEY_PATTERN = new RegExp(
  [
    '^(first|last|middle|given|family|legal|full)?[_-]?name$',
    'surname',
    'phone|mobile|msisdn|whatsapp',
    '^dob$|date[_-]?of[_-]?birth|birth[_-]?(date|day)',
    'passport|national[_-]?id|document[_-]?(number|id)|ssn|tax[_-]?id',
    '^(address|street([_-]?(line|address)[0-9]*)?|sub[_-]?street|address[_-]?line[0-9]*|city|town|post[_-]?code|postal[_-]?code|zip([_-]?code)?)$',
  ].join('|'),
  'i',
);

const EMAIL_KEY_PATTERN = /email/i;

const EMAIL_VALUE_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const MAX_UNMASKED_STRING_LENGTH = 80;

// The one metadata key whose text may run longer: what a provider said when
// it refused a request. It is scrubbed (scrubFreeTextForLogs) instead of
// being cut to its first and last characters, because the sentence is the
// reason and a cut one says nothing.
const FREE_TEXT_KEYS: ReadonlySet<string> = new Set(['upstreamErrorMessage']);
const MAX_FREE_TEXT_LENGTH = 240;
/** Scrubbing cost is bounded: nothing past this is even looked at. */
const MAX_FREE_TEXT_INPUT = 2000;

function getHeaderValue(
  req: NextApiRequest,
  header: string,
): string | undefined {
  const value = req.headers[header];
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function resolveCorrelationId(req: NextApiRequest): string {
  const provided =
    getHeaderValue(req, CORRELATION_HEADER) ?? getHeaderValue(req, REQUEST_ID_HEADER);
  if (provided && provided.trim()) {
    return provided.trim();
  }
  return randomUUID();
}

function maskLongString(value: string): string {
  if (value.length <= MAX_UNMASKED_STRING_LENGTH) {
    return value;
  }
  return `${value.slice(0, 8)}...${value.slice(-4)}`;
}

export function maskWalletAddressForLogs(walletAddress: string): string {
  if (!walletAddress || walletAddress.length < 14) {
    return walletAddress;
  }
  return `${walletAddress.slice(0, 8)}...${walletAddress.slice(-4)}`;
}

// Domain separator for the log codes. Under the same key, one IP gives a
// different code here than in the rate-limit buckets (rate-limit-key.ts), so
// the two cannot be joined.
const LOG_CODE_SCOPE = 'onramp-log';
let warnedUnkeyedLogCodes = false;

/**
 * A short code for an IP address or a partner reference in the onramp logs.
 * HMAC-SHA256 keyed with the server's rate-limit secret (RATE_LIMIT_KEY_SALT,
 * else LEGAL_ACCEPT_IP_SALT), so only someone holding that secret can match
 * a code back to an IP; a plain digest of an IP can be reversed by trying
 * every address. With neither secret set it falls back to plain SHA-256 and
 * warns once per process: the logs keep working, but the codes are then
 * reversible (validate-env warns about the missing secret).
 */
export function hashForLogs(value: string): string {
  const material = `${LOG_CODE_SCOPE}\u001f${value}`;
  const salt = resolveRateLimitKeySalt();
  if (salt) {
    return createHmac('sha256', salt).update(material).digest('hex').slice(0, 16);
  }
  if (!warnedUnkeyedLogCodes) {
    warnedUnkeyedLogCodes = true;
    console.warn(
      '[onramp-logging] RATE_LIMIT_KEY_SALT and LEGAL_ACCEPT_IP_SALT are both unset; ' +
        'log codes for IP addresses fall back to unkeyed SHA-256, which can be ' +
        'matched back to the IP. Run npm run generate:secrets.',
    );
  }
  return createHash('sha256').update(material).digest('hex').slice(0, 16);
}

/** Test helper: re-arms the once-per-process unkeyed warning. */
export function __resetLogCodeWarningForTests(): void {
  warnedUnkeyedLogCodes = false;
}

/**
 * Masks an email address to `e***@domain` so persisted logs never carry a
 * customer's full address while support can still correlate the domain.
 */
export function maskEmailForLogs(email: string): string {
  const atIndex = email.indexOf('@');
  if (atIndex <= 0 || atIndex === email.length - 1) {
    return '***';
  }
  return `${email[0]}***@${email.slice(atIndex + 1)}`;
}

/**
 * A provider's free-text message, made safe to keep in the logs: anything
 * that could be a member's address, reference, IP, email or phone number, or
 * a credential, is cut out first, then the text is capped. Words survive;
 * identifiers do not.
 */
export function scrubFreeTextForLogs(text: string): string {
  let input = text;
  if (input.length > MAX_FREE_TEXT_INPUT) {
    // Cut at the last gap, so no half identifier is left to slip past the
    // patterns below; one unbroken run keeps only its first characters.
    input = input.slice(0, MAX_FREE_TEXT_INPUT);
    const lastGap = input.search(/\s\S*$/);
    input = lastGap > 0 ? input.slice(0, lastGap) : `${input.slice(0, 8)}...`;
  }
  const scrubbed = input
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]{2,}/g, '[email]')
    .replace(/\b(?:sk|pk)_[A-Za-z0-9_]+/g, '***')
    .replace(/0x[a-fA-F0-9]{16,}/g, (match) => maskWalletAddressForLogs(match))
    // Tokens, hashes, references, ids: any long unbroken run.
    .replace(/[A-Za-z0-9_+/=-]{32,}/g, (match) => `${match.slice(0, 8)}...`)
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[ip]')
    .replace(/\b[0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{0,4}){3,7}\b/g, '[ip]')
    .replace(/\+\d[\d\s().-]{5,}\d/g, '[phone]')
    .replace(/\s+/g, ' ')
    .trim();
  return scrubbed.length > MAX_FREE_TEXT_LENGTH
    ? `${scrubbed.slice(0, MAX_FREE_TEXT_LENGTH)}...`
    : scrubbed;
}

function firstString(source: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

export interface UpstreamErrorLogFields {
  upstreamErrorType?: string;
  upstreamErrorMessage?: string;
  upstreamCorrelationId?: string;
}

/**
 * What a provider answered when it refused a request, as log fields: its
 * error type, the correlation id its support asks for, and its message
 * (scrubbed by the logger). A body that is not JSON is kept as the message.
 * Fields it cannot read are left out. For the logs only, never a response.
 */
export function upstreamErrorLogFields(body: unknown): UpstreamErrorLogFields {
  if (typeof body !== 'string' || !body.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { upstreamErrorMessage: body };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { upstreamErrorMessage: body };
  }
  const source = parsed as Record<string, unknown>;
  const fields: UpstreamErrorLogFields = {};
  const errorType = firstString(source, ['errorType', 'error_type', 'code', 'error']);
  const errorMessage = firstString(source, ['errorMessage', 'error_message', 'message']);
  const correlationId = firstString(source, ['correlationId', 'correlation_id']);
  if (errorType) fields.upstreamErrorType = errorType;
  if (errorMessage) fields.upstreamErrorMessage = errorMessage;
  if (correlationId) fields.upstreamCorrelationId = correlationId;
  return fields;
}

export function redactSensitiveData(value: unknown, keyHint?: string): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (keyHint) {
    if (SENSITIVE_KEY_PATTERN.test(keyHint)) {
      return '***';
    }
    if (EMAIL_KEY_PATTERN.test(keyHint)) {
      return typeof value === 'string' ? maskEmailForLogs(value) : '***';
    }
    if (PII_KEY_PATTERN.test(keyHint) && !/wallet/i.test(keyHint)) {
      return '***';
    }
  }

  if (typeof value === 'string') {
    if (keyHint && FREE_TEXT_KEYS.has(keyHint)) {
      return scrubFreeTextForLogs(value);
    }
    if (EMAIL_VALUE_PATTERN.test(value)) {
      return maskEmailForLogs(value);
    }
    if (/^0x[a-fA-F0-9]{16,}$/.test(value)) {
      return maskWalletAddressForLogs(value);
    }
    if (/sk_[A-Za-z0-9]+/.test(value) || /pk_[A-Za-z0-9]+/.test(value)) {
      return '***';
    }
    if (value.length > MAX_UNMASKED_STRING_LENGTH) {
      return maskLongString(value);
    }
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: maskLongString(value.message),
    };
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item));
  }

  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, nestedValue] of Object.entries(
      value as Record<string, unknown>,
    )) {
      output[key] = redactSensitiveData(nestedValue, key);
    }
    return output;
  }

  return String(value);
}

function writeLog(level: LogLevel, record: LogRecord): void {
  const serialized = JSON.stringify(record);
  if (level === 'error') {
    console.error(serialized);
    return;
  }
  if (level === 'warn') {
    console.warn(serialized);
    return;
  }
  console.info(serialized);
}

export function createOnrampRequestLogger(
  req: NextApiRequest,
  res: NextApiResponse,
  endpoint: string,
): LoggerLike {
  const correlationId = resolveCorrelationId(req);
  res.setHeader(CORRELATION_HEADER, correlationId);

  const requestPath = req.url ?? endpoint;
  const requestMethod = req.method ?? 'UNKNOWN';

  const log = (level: LogLevel, event: string, metadata?: Record<string, unknown>) => {
    const record: LogRecord = {
      timestamp: new Date().toISOString(),
      level,
      service: 'coinbase-onramp-api',
      endpoint,
      event,
      correlationId,
      request: {
        method: requestMethod,
        path: requestPath,
      },
      metadata: metadata
        ? (redactSensitiveData(metadata) as Record<string, unknown>)
        : undefined,
    };

    writeLog(level, record);
  };

  return {
    info: (event, metadata) => log('info', event, metadata),
    warn: (event, metadata) => log('warn', event, metadata),
    error: (event, metadata) => log('error', event, metadata),
    correlationId,
  };
}

export type RampProvider = 'coinbase' | 'moonpay' | 'transak';

export interface RampEvent {
  provider: RampProvider;
  payload: Record<string, unknown>;
  receivedAt: Date;
}

/**
 * Persists a ramp webhook event to the audit log. Phase 1 just writes to
 * the structured logger; Phase 2 hooks this into Postgres for daily
 * reconciliation against partner settlement reports. PII is redacted at
 * this persistence boundary: emails are masked to `e***@domain`, customer
 * names/phones/DOB/postal addresses/document references are dropped, while
 * correlation ids, statuses, amounts, and masked wallet addresses are kept
 * for reconciliation.
 */
export async function recordOnrampEvent(event: RampEvent): Promise<void> {
  const sanitized = redactSensitiveData(event.payload) as Record<string, unknown>;
  const record: LogRecord = {
    timestamp: event.receivedAt.toISOString(),
    level: 'info',
    service: 'coinbase-onramp-api',
    endpoint: `/${event.provider}/webhook`,
    event: 'ramp_webhook_event',
    correlationId: randomUUID(),
    request: { method: 'POST', path: `/${event.provider}/webhook` },
    metadata: { provider: event.provider, payload: sanitized },
  };
  writeLog('info', record);
}
