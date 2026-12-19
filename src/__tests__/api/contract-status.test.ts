/**
 * GET /api/contract-status: what the /contract page and the scheduled
 * monitor both read. The monitor compares `site.packageId` with the approved
 * list from outside Vercel, so the route must report the id this deployment
 * really calls, in the shape parseSiteReport expects.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import approvedContractsJson from '@/config/approved-contracts.json';
import type { ChainCheck } from '@/lib/contract-chain-check';
import {
  evaluateSite,
  latestApprovedVersion,
  parseSiteReport,
  type ApprovedContractsManifest,
  type NetworkManifest,
} from '../../../scripts/lib/contract-guard';

const manifest = approvedContractsJson as unknown as ApprovedContractsManifest;
const testnet = manifest.networks.testnet as NetworkManifest;
const latest = latestApprovedVersion(testnet)!;
const STRANGER = '0x' + 'ab'.repeat(32);

let mockPackageId = latest.packageId;
let mockChain: ChainCheck = {
  status: 'match',
  version: latest.version,
  packageId: latest.packageId,
  holder: testnet.upgradeAuthority,
  checkedAt: '2026-12-19T00:00:00.000Z',
};

jest.mock('@/services/network-config', () => ({
  getCurrentNetwork: () => 'testnet',
  getCurrentPackageId: () => mockPackageId,
  getGraphqlUrlForNetwork: () => 'http://graphql.test',
}));
jest.mock('@/lib/contract-chain-check', () => ({
  getChainCheck: jest.fn(async () => mockChain),
}));

import handler from '@/pages/api/contract-status';

function call(method = 'GET') {
  const headers: Record<string, string> = {};
  const state: { status: number; body: unknown } = { status: 0, body: undefined };
  const res = {
    setHeader: (name: string, value: string) => {
      headers[name] = value;
      return res;
    },
    status: (code: number) => {
      state.status = code;
      return res;
    },
    json: (body: unknown) => {
      state.body = body;
      return res;
    },
  } as unknown as NextApiResponse;
  return handler({ method } as NextApiRequest, res).then(() => ({ ...state, headers }));
}

beforeEach(() => {
  mockPackageId = latest.packageId;
});

describe('GET /api/contract-status', () => {
  it('reports the contract this deployment calls, the newest approved one and the chain check', async () => {
    const { status, body, headers } = await call();
    expect(status).toBe(200);
    expect(body).toEqual({
      network: 'testnet',
      site: { packageId: latest.packageId, state: 'approved', version: latest.version },
      approved: {
        version: latest.version,
        packageId: latest.packageId,
        publishedAt: latest.publishedAt,
        digest: latest.digest,
      },
      upgradeCap: testnet.upgradeCap,
      upgradeAuthority: testnet.upgradeAuthority,
      chain: mockChain,
    });
    expect(headers['Cache-Control']).toBe('public, s-maxage=30, stale-while-revalidate=30');
  });

  it('answers in the shape the monitor reads, and the monitor finds nothing wrong', async () => {
    const { body } = await call();
    const report = parseSiteReport(body);
    expect(report).toEqual({ network: 'testnet', packageId: latest.packageId });
    expect(evaluateSite(manifest, 'https://example.test', report)).toEqual([]);
  });

  it('reports an unapproved contract as it is, so the monitor can raise the alarm', async () => {
    mockPackageId = STRANGER;
    const { status, body } = await call();
    expect(status).toBe(200);
    expect(body).toMatchObject({ site: { packageId: STRANGER, state: 'unapproved', version: null } });
    const findings = evaluateSite(manifest, 'https://example.test', parseSiteReport(body));
    expect(findings.map((finding) => finding.code)).toEqual(['SITE_UNAPPROVED_CONTRACT']);
  });

  it('passes a chain that could not be read through as "unavailable"', async () => {
    mockChain = { status: 'unavailable', version: null, packageId: null, holder: null, checkedAt: '2026-12-19T00:00:00.000Z' };
    const { body } = await call();
    expect(body).toMatchObject({ chain: { status: 'unavailable' } });
  });

  it('refuses anything but a read', async () => {
    const { status, headers } = await call('POST');
    expect(status).toBe(405);
    expect(headers.Allow).toBe('GET, HEAD');
  });
});
