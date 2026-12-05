/**
 * NJA-3976: KNOWN_PACKAGE_IDS.testnet must name the real second testnet
 * deployment, 0x8d44cd03f332…0dd8e1 (njangi_circles v1, published
 * 2025-08-21 by the publisher of today's package), not the typo'd
 * 0x8d44cd03809c…0cb78f, which exists on no chain. appPackageIds builds the
 * allow-list every pinned read (circleMoveTypes, custodyWalletMoveTypes,
 * the escrow 'ours'/'not-ours' verdict) is checked against, so a circle of
 * the real deployment is otherwise rejected as a look-alike while discovery
 * scans a package that does not exist.
 *
 * Nothing here reaches the network: the network config is stubbed and only
 * the constant is read.
 */
jest.mock('../../services/network-config', () => ({
  getCurrentNetwork: jest.fn(() => 'testnet'),
  getNetworkConfig: jest.fn(() => ({
    rpcUrl: 'http://localhost:9000',
    packageId: `0x${'aa'.repeat(32)}`,
  })),
}));

import { KNOWN_PACKAGE_IDS } from '../../lib/app-packages';

const REAL_SECOND_TESTNET_PACKAGE =
  '0x8d44cd03f3326198b6edf29364c0b5d308c28af3ad0d4d4a71023364aa0dd8e1';
const TYPOD_SECOND_TESTNET_PACKAGE =
  '0x8d44cd03809c95bd8b46c3f26cc9f7a62085d0f8b1bb22082b6ff768be0cb78f';

describe('KNOWN_PACKAGE_IDS.testnet (NJA-3976)', () => {
  it('names the real second testnet deployment and keeps every other entry unchanged', () => {
    expect(KNOWN_PACKAGE_IDS.testnet).not.toContain(TYPOD_SECOND_TESTNET_PACKAGE);
    expect(KNOWN_PACKAGE_IDS.testnet).toContain(REAL_SECOND_TESTNET_PACKAGE);

    // The whole list, in order: the one correction and nothing else.
    expect(KNOWN_PACKAGE_IDS.testnet).toEqual([
      '0x9f916ce4a0a4970e1d466a79ec2a916ec930feac10218e2b94c282a3906d7926',
      REAL_SECOND_TESTNET_PACKAGE,
      '0xd0f586ee515a0289be671399c3a4550f96cd556592e10686b820cdba6a56ecdc',
      '0xafdc1beeda48394d47ecfacf2f03592af72dd59f54887099551ca8c369c460cd',
    ]);

    // Mainnet is untouched by this change.
    expect(KNOWN_PACKAGE_IDS.mainnet).toEqual([
      '0xcec9cfc2bd69cd02e302433333142db502ab1566fab71d8489630b164927177b',
      '0x7bf5274804a6008ebfbd9bfe766defb7fd5aa5fe6777419c2b6531ec99120b55',
    ]);
  });
});
