// goal-preview.ts — what a shared goal link says about itself.
//
// People send /pool/<id> over WhatsApp and iMessage, whose link cards come
// from the server-rendered <meta> tags. Same idea as invite-preview.ts, for
// goals. The end date is left out on purpose: it is the end of a day where the
// organizer lives, and the server would print it in its own time zone.

import type { SuiClient } from '@mysten/sui/client';
import type { NetworkType } from '../services/network-config';
import { readGoalPoolState } from './goal-pool-discovery';
import { resolveSupportedCoin } from './supported-coins';

export interface GoalPreview {
  name: string;
  /** e.g. "250 USDC"; null for a date goal or an unsupported coin. */
  target: string | null;
  status: 'open' | 'released' | 'cancelled';
}

const READ_TIMEOUT_MS = 4_000;
const MAX_NAME_LENGTH = 80;

function shownName(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim();
  const chars = Array.from(name);
  return chars.length > MAX_NAME_LENGTH ? `${chars.slice(0, MAX_NAME_LENGTH - 1).join('')}…` : name;
}

export function buildGoalShareCopy(preview: GoalPreview | null): { title: string; description: string } {
  if (!preview?.name) {
    return {
      title: 'A shared goal on Njangi On-Chain',
      description: 'Friends chip in toward one goal. Open the link to see it.',
    };
  }
  const { name, target, status } = preview;
  if (status === 'released') {
    return { title: `${name} on Njangi On-Chain`, description: 'This shared goal has been paid out.' };
  }
  if (status === 'cancelled') {
    return {
      title: `${name} on Njangi On-Chain`,
      description: 'This shared goal was cancelled. If you chipped in, open the link to take your money back.',
    };
  }
  return {
    title: `Chip in to ${name} on Njangi On-Chain`,
    description: `A shared goal${target ? ` of ${target}` : ''}. Open the link to see who receives the pot and when it pays out.`,
  };
}

/** Bounded by a short timeout and never throws: null falls back to the generic card. */
export async function readGoalPreview(
  poolId: string,
  network: NetworkType,
  client: SuiClient,
): Promise<GoalPreview | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), READ_TIMEOUT_MS);
  });
  const read = (async (): Promise<GoalPreview | null> => {
    const state = await readGoalPoolState(poolId, network, client);
    // An empty coin type means the id is some other kind of object.
    if (!state || !state.coinType) return null;
    const name = shownName(state.name);
    if (!name) return null;
    const coin = resolveSupportedCoin(state.coinType, network);
    const target = BigInt(state.targetAmount);
    return {
      name,
      target:
        coin && target > 0n
          ? `${(Number(target) / 10 ** coin.decimals).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${coin.symbol}`
          : null,
      status: state.released ? 'released' : state.cancelled ? 'cancelled' : 'open',
    };
  })().catch(() => null);
  try {
    return await Promise.race([read, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
