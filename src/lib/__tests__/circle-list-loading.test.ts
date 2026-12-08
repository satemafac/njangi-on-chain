import {
  CIRCLE_LIST_FINDING_BODY,
  CIRCLE_LIST_FINDING_TITLE,
  CIRCLE_LIST_LOAD_STOPPED,
  CIRCLE_LIST_STILL_LOADING,
  circleCountText,
  circleListLoadStatus,
  circleSummaryText,
  circleTotalChipText,
} from '../circle-list-loading';

describe('circleListLoadStatus', () => {
  it('is finding while the load runs and nothing is shown', () => {
    expect(circleListLoadStatus(true, 0)).toBe('finding');
  });

  it('is still-loading while the load runs and some circles are shown', () => {
    expect(circleListLoadStatus(true, 1)).toBe('still-loading');
    expect(circleListLoadStatus(true, 31)).toBe('still-loading');
  });

  it('is loaded once the load finished, with or without circles', () => {
    expect(circleListLoadStatus(false, 0)).toBe('loaded');
    expect(circleListLoadStatus(false, 31)).toBe('loaded');
  });
});

describe('circleCountText', () => {
  it('never shows 0 while the circles are still being found', () => {
    expect(circleCountText(0, 'finding')).toBe('…');
  });

  it('shows the count once circles are shown, and 0 only once the load finished', () => {
    expect(circleCountText(12, 'still-loading')).toBe('12');
    expect(circleCountText(0, 'still-loading')).toBe('0');
    expect(circleCountText(0, 'loaded')).toBe('0');
    expect(circleCountText(31, 'loaded')).toBe('31');
  });
});

describe('circleTotalChipText', () => {
  it('says the circles are being found, then how many so far, then the total', () => {
    expect(circleTotalChipText(0, 'finding')).toBe('Finding your circles…');
    expect(circleTotalChipText(12, 'still-loading')).toBe('12 found so far');
    expect(circleTotalChipText(31, 'loaded')).toBe('31 total');
    expect(circleTotalChipText(0, 'loaded')).toBe('0 total');
  });
});

describe('circleSummaryText', () => {
  it('replaces a line that reads as "you have none" while finding', () => {
    expect(circleSummaryText('finding', 'Create a circle to become an admin.')).toBe(CIRCLE_LIST_FINDING_TITLE);
  });

  it('keeps the line once circles are shown or the load finished', () => {
    expect(circleSummaryText('still-loading', '3 member roles')).toBe('3 member roles');
    expect(circleSummaryText('loaded', 'Create a circle to become an admin.')).toBe('Create a circle to become an admin.');
  });
});

describe('the loading words', () => {
  it('are plain, and never claim the user has no circles', () => {
    for (const text of [CIRCLE_LIST_FINDING_TITLE, CIRCLE_LIST_FINDING_BODY, CIRCLE_LIST_STILL_LOADING]) {
      expect(text).not.toMatch(/\b0\b|no circles|none/i);
      expect(text).not.toMatch(/RPC|GraphQL|event|scan|sync|index/i);
    }
  });
});

describe('a load that stopped after showing circles it never confirmed', () => {
  it('is stopped, not loaded, once the load ends with unconfirmed circles on screen', () => {
    expect(circleListLoadStatus(false, 12, true)).toBe('stopped');
  });

  it('is loaded when the stopped load left nothing on screen or confirmed what it showed', () => {
    expect(circleListLoadStatus(false, 0, true)).toBe('loaded');
    expect(circleListLoadStatus(false, 12, false)).toBe('loaded');
  });

  it('is still loading while a new load runs, whatever the last one left', () => {
    expect(circleListLoadStatus(true, 12, true)).toBe('still-loading');
    expect(circleListLoadStatus(true, 0, true)).toBe('finding');
  });

  it('never shows a count as a total: the counts show "—" and the total says where it stopped', () => {
    expect(circleCountText(12, 'stopped')).toBe('—');
    expect(circleCountText(0, 'stopped')).toBe('—');
    expect(circleTotalChipText(12, 'stopped')).toBe('12 found before loading stopped');
    expect(circleTotalChipText(12, 'stopped')).not.toMatch(/total/);
    expect(circleSummaryText('stopped', 'Create a circle to become an admin.')).toBe(CIRCLE_LIST_LOAD_STOPPED);
  });
});
