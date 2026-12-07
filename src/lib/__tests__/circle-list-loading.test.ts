import {
  CIRCLE_LIST_FINDING_BODY,
  CIRCLE_LIST_FINDING_TITLE,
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
