// /api/contract-status — which contract this deployment calls, the newest
// approved one, and the server's own look at the chain.
//
// Public and read-only: everything in it is already public (the package id
// is in the browser bundle, the list is in the repository, the rest is chain
// state). Two readers:
//   - the /contract page, for the live "does the network agree?" line;
//   - the scheduled monitor (scripts/contract-monitor.mjs --site), which
//     compares `site.packageId` with the approved list from outside Vercel.
//
// It touches no database, and the chain read is cached for a minute in
// src/lib/contract-chain-check.ts, so polling it is cheap.

import type { NextApiRequest, NextApiResponse } from 'next';
import { getChainCheck, type ChainCheck } from '../../lib/contract-chain-check';
import { getSiteContractStatus, type SiteContractState } from '../../lib/contract-status';

export interface ContractStatusResponse {
  network: 'testnet' | 'mainnet';
  site: {
    packageId: string | null;
    state: SiteContractState;
    version: number | null;
  };
  approved: {
    version: number;
    packageId: string;
    publishedAt: string;
    digest: string;
  } | null;
  upgradeCap: string | null;
  upgradeAuthority: string | null;
  chain: ChainCheck;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ContractStatusResponse | { error: string }>,
) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const site = getSiteContractStatus();
  const chain = await getChainCheck(site.network);

  // Short shared cache: the monitor and the page want a current answer, and
  // a fresh alarm must not sit behind a long one.
  res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=30');
  res.status(200).json({
    network: site.network,
    site: {
      packageId: site.packageId,
      state: site.state,
      version: site.current?.version ?? null,
    },
    approved: site.latest
      ? {
          version: site.latest.version,
          packageId: site.latest.packageId,
          publishedAt: site.latest.publishedAt,
          digest: site.latest.digest,
        }
      : null,
    upgradeCap: site.upgradeCap,
    upgradeAuthority: site.upgradeAuthority,
    chain,
  });
}
