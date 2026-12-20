#!/usr/bin/env node
// coinbase-live-check: is Coinbase's Apple Pay order API open to this project
// in LIVE mode?
//
// Coinbase opens that API to a project only after approving its access
// application. Until then every live request is refused (HTTP 403), and a
// member who tapped Continue would only see "try again". Run this before
// NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED goes on, and turn the switch on only
// when it says OPEN.
//
// It asks Coinbase for one price quote in the sandbox (a control: same key)
// and one in live mode, through the app's own service class, so the request
// is the one production sends. A quote creates no order and moves no money.
// This script never creates an order.
//
// Usage:
//   npm run check:coinbase-live -- --key-file <file> --destination 0x… --domain <host>
//
//   --key-file <file>     the API key file from the Coinbase Developer Platform
//                         (JSON with "id" and "privateKey"). Without it, the
//                         key is read from CDP_API_KEY_ID / CDP_API_KEY_SECRET.
//   --destination <addr>  a Sui address you control. Nothing is sent to it.
//   --domain <host>       the site's host, as allowlisted with Coinbase.
//                         Default: the host of NEXT_PUBLIC_BASE_URL.
//   --client-ip <ip>      optional: a buyer IP to send, as production does.
//   --live-only           skip the sandbox control.
//
// Exit codes: 0 live orders are open; 1 they are closed, or Coinbase refused
// this request; 2 could not check; 3 bad arguments or an unreadable key.
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

import {
  CHECK_PAYMENT_USD,
  checkBuyerReference,
  isHostName,
  isSuiAddress,
  judgeLiveAccess,
} from './lib/coinbase-live-check.ts';
import { CoinbaseOnrampService } from '../src/services/coinbase-onramp-service.ts';

const USAGE =
  'Usage: npm run check:coinbase-live -- --key-file <file> --destination 0x… --domain <host>\n' +
  '       [--client-ip <ip>] [--live-only]\n' +
  'Asks Coinbase for a sandbox quote and a live quote. Creates no order.';

class InputError extends Error {}

function parseArgs(argv) {
  const options = { liveOnly: false };
  const takesValue = new Map([
    ['--key-file', 'keyFile'],
    ['--destination', 'destination'],
    ['--domain', 'domain'],
    ['--client-ip', 'clientIp'],
  ]);
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--live-only') {
      options.liveOnly = true;
    } else if (takesValue.has(arg)) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new InputError(`${arg} needs a value.`);
      }
      options[takesValue.get(arg)] = value;
      index += 1;
    } else {
      throw new InputError(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

function readKey(keyFile) {
  if (!keyFile) {
    const apiKeyId = process.env.CDP_API_KEY_ID ?? '';
    const apiKeySecret = (process.env.CDP_API_KEY_SECRET ?? '').replace(/\\n/g, '\n');
    if (!apiKeyId || !apiKeySecret) {
      throw new InputError(
        'No key: pass --key-file <file>, or set CDP_API_KEY_ID and CDP_API_KEY_SECRET.',
      );
    }
    return { apiKeyId, apiKeySecret };
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(keyFile, 'utf8'));
  } catch (error) {
    // Never echo the file's contents: only why it could not be used.
    const reason = error?.code === 'ENOENT' ? 'no such file' : 'not readable as JSON';
    throw new InputError(`Key file ${keyFile}: ${reason}.`);
  }
  const apiKeyId = typeof parsed?.id === 'string' ? parsed.id : '';
  const apiKeySecret = typeof parsed?.privateKey === 'string' ? parsed.privateKey : '';
  if (!apiKeyId || !apiKeySecret) {
    throw new InputError(`Key file ${keyFile}: expected "id" and "privateKey".`);
  }
  return { apiKeyId, apiKeySecret };
}

function defaultDomain() {
  try {
    return new URL(process.env.NEXT_PUBLIC_BASE_URL ?? '').hostname || undefined;
  } catch {
    return undefined;
  }
}

/** One quote through the app's service. Never throws: the answer is data. */
async function quote(service, input) {
  try {
    return { ok: true, quote: await service.quoteOrder(input) };
  } catch (error) {
    const cause = error && typeof error === 'object' ? error.cause : undefined;
    return {
      ok: false,
      code: typeof error?.code === 'string' ? error.code : undefined,
      message: error instanceof Error ? error.message : String(error),
      upstreamStatus: typeof cause?.status === 'number' ? cause.status : undefined,
      upstreamBody: typeof cause?.body === 'string' ? cause.body : undefined,
    };
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return 0;
  }

  if (!isSuiAddress(options.destination)) {
    throw new InputError('--destination must be a Sui address: 0x and 64 hex characters.');
  }
  const domain = options.domain ?? defaultDomain();
  if (!isHostName(domain)) {
    throw new InputError(
      '--domain must be the site\'s host, for example app.example.com (or set NEXT_PUBLIC_BASE_URL).',
    );
  }
  const key = readKey(options.keyFile);

  const service = new CoinbaseOnrampService({
    ...key,
    baseUrl: 'https://api.developer.coinbase.com',
    jwtExpiresInSeconds: 120,
    requestTimeoutMs: 15000,
  });
  const inputFor = (sandbox) => ({
    destinationAddress: options.destination.toLowerCase(),
    paymentAmount: CHECK_PAYMENT_USD,
    partnerUserRef: checkBuyerReference(randomBytes(32).toString('hex'), sandbox),
    clientIp: options.clientIp,
    domain,
  });

  const sandbox = options.liveOnly ? null : await quote(service, inputFor(true));
  const live = await quote(service, inputFor(false));
  const verdict = judgeLiveAccess(sandbox, live);
  console.log(verdict.lines.join('\n'));
  return verdict.exitCode;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    if (error instanceof InputError) {
      console.error(`${error.message}\n\n${USAGE}`);
      process.exitCode = 3;
      return;
    }
    console.error(`coinbase-live-check failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  },
);
