import { DEBUG_LOG_STORAGE_KEY, readDebugLogFlag } from '../debug-log';

const storageWith = (value: string | null) => ({ getItem: jest.fn(() => value) });

describe('readDebugLogFlag', () => {
  it('logs in development', () => {
    expect(readDebugLogFlag('development', undefined)).toBe(true);
  });

  it('stays quiet in production and tests without the browser switch', () => {
    expect(readDebugLogFlag('production', undefined)).toBe(false);
    expect(readDebugLogFlag('test', undefined)).toBe(false);
    expect(readDebugLogFlag('production', storageWith(null))).toBe(false);
    expect(readDebugLogFlag('production', storageWith('0'))).toBe(false);
    expect(readDebugLogFlag('production', storageWith('true'))).toBe(false);
  });

  it('logs in production once the browser switch is set to 1', () => {
    const storage = storageWith('1');
    expect(readDebugLogFlag('production', storage)).toBe(true);
    expect(storage.getItem).toHaveBeenCalledWith(DEBUG_LOG_STORAGE_KEY);
  });

  it('stays quiet when storage refuses to be read', () => {
    const storage = {
      getItem: () => {
        throw new Error('SecurityError: storage is disabled');
      },
    };
    expect(readDebugLogFlag('production', storage)).toBe(false);
  });
});

describe('debugLog', () => {
  const globalWithWindow = globalThis as unknown as { window?: unknown };
  let log: jest.SpyInstance;

  beforeEach(() => {
    // The switch is read once per page load, so each case loads the module anew.
    jest.resetModules();
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    log.mockRestore();
    delete globalWithWindow.window;
  });

  it('prints nothing outside development without the switch', async () => {
    const { debugLog } = await import('../debug-log');
    debugLog('circle read', { fields: 12 });
    expect(log).not.toHaveBeenCalled();
  });

  it('prints with the switch on, reading storage once for many logs', async () => {
    const getItem = jest.fn(() => '1');
    globalWithWindow.window = { localStorage: { getItem } };
    const { debugLog } = await import('../debug-log');
    for (let i = 0; i < 50; i += 1) debugLog('circle read', i);
    expect(log).toHaveBeenCalledTimes(50);
    expect(log).toHaveBeenLastCalledWith('circle read', 49);
    expect(getItem).toHaveBeenCalledTimes(1);
  });

  it('prints nothing when the window has no readable storage', async () => {
    globalWithWindow.window = {
      get localStorage() {
        throw new Error('SecurityError: storage is disabled');
      },
    };
    const { debugLog } = await import('../debug-log');
    debugLog('circle read');
    expect(log).not.toHaveBeenCalled();
  });
});
