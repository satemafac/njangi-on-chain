// The link card of a shared goal, and the page and panel wiring around it.
import { readFileSync } from 'fs';
import path from 'path';

const readGoalPoolState = jest.fn();
jest.mock('../goal-pool-discovery', () => ({
  readGoalPoolState: (...args: unknown[]) => readGoalPoolState(...args),
}));
jest.mock('../supported-coins', () => ({
  resolveSupportedCoin: (type: string) => (type === 'usdc' ? { symbol: 'USDC', decimals: 6 } : null),
}));

import { buildGoalShareCopy, readGoalPreview } from '../goal-preview';

const state = {
  name: 'Roof repair',
  coinType: 'usdc',
  targetAmount: '1250000000',
  released: false,
  cancelled: false,
};
const read = () => readGoalPreview('0x1', 'testnet', {} as never);

afterEach(() => jest.useRealTimers());

describe('readGoalPreview', () => {
  it('reads the name and target', async () => {
    readGoalPoolState.mockResolvedValue(state);
    await expect(read()).resolves.toEqual({ name: 'Roof repair', target: '1,250 USDC', status: 'open' });
  });

  it('has no target for a date goal or a coin we do not support', async () => {
    readGoalPoolState.mockResolvedValue({ ...state, targetAmount: '0' });
    expect((await read())?.target).toBeNull();
    readGoalPoolState.mockResolvedValue({ ...state, coinType: 'other' });
    expect((await read())?.target).toBeNull();
  });

  it('puts a name on one line and shortens a long one', async () => {
    readGoalPoolState.mockResolvedValue({ ...state, name: ` Roof\n${'é'.repeat(200)}` });
    const name = (await read())?.name ?? '';
    expect(name.startsWith('Roof é')).toBe(true);
    expect(Array.from(name)).toHaveLength(80);
  });

  it('answers null for a missing goal, another kind of object, or a failed read', async () => {
    readGoalPoolState.mockResolvedValue(null);
    await expect(read()).resolves.toBeNull();
    readGoalPoolState.mockResolvedValue({ ...state, coinType: '' });
    await expect(read()).resolves.toBeNull();
    readGoalPoolState.mockRejectedValue(new Error('503'));
    await expect(read()).resolves.toBeNull();
  });

  it('gives up on a slow read', async () => {
    jest.useFakeTimers();
    readGoalPoolState.mockReturnValue(new Promise(() => undefined));
    const pending = read();
    jest.advanceTimersByTime(4_000);
    await expect(pending).resolves.toBeNull();
  });
});

describe('buildGoalShareCopy', () => {
  it('names the goal, and only asks for money while it is open', () => {
    const goal = { name: 'Roof repair', target: '250 USDC' };
    const open = buildGoalShareCopy({ ...goal, status: 'open' });
    expect(open.title).toBe('Chip in to Roof repair on Njangi On-Chain');
    expect(open.description).toContain('250 USDC');
    expect(buildGoalShareCopy({ ...goal, status: 'released' }).title).toBe('Roof repair on Njangi On-Chain');
    expect(buildGoalShareCopy({ ...goal, status: 'cancelled' }).description).toContain('take your money back');
  });

  it('still says it is a shared goal when the read failed', () => {
    expect(buildGoalShareCopy(null).title).toBe('A shared goal on Njangi On-Chain');
  });
});

describe('wiring', () => {
  const source = (file: string) => readFileSync(path.join(process.cwd(), 'src', file), 'utf8');

  it('the pool page renders its card on the server and stays out of search', () => {
    const page = source('pages/pool/[id].tsx');
    expect(page).toContain('export const getServerSideProps');
    expect(page).toMatch(/<Seo[\s\S]*?noindex[\s\S]*?\/>/);
  });

  it('the panel asks before cancelling and offers sign-in instead of a dead button', () => {
    const panel = source('components/goals/GoalPoolPanel.tsx');
    expect(panel).not.toContain('onClick={onCancel}');
    expect(panel).toContain('onConfirm={onCancel}');
    expect(panel).toMatch(/\{userAddress \? \([\s\S]*?onClick=\{onContribute\}[\s\S]*?<SignInHere/);
  });
});
