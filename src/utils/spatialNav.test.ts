import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findBestDirectionalCandidate,
  isBackKey,
  isOkKey,
  mapRemoteDirection,
  shouldLetElementHandleArrow,
  type FocusCandidate,
  type FocusRect,
} from './spatialNav';

function rect(left: number, top: number, width = 160, height = 220): FocusRect {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

test('mapRemoteDirection recognizes keyboard arrows and Android/SmartTV D-pad codes', () => {
  assert.equal(mapRemoteDirection({ key: 'ArrowUp' }), 'up');
  assert.equal(mapRemoteDirection({ key: 'DPAD_DOWN' }), 'down');
  assert.equal(mapRemoteDirection({ keyCode: 21 }), 'left');
  assert.equal(mapRemoteDirection({ keyCode: 22 }), 'right');
  assert.equal(mapRemoteDirection({ key: 'a' }), null);
});

test('isOkKey and isBackKey recognize standard keyboard and Smart TV remote keys', () => {
  assert.equal(isOkKey({ key: 'Enter' }), true);
  assert.equal(isOkKey({ keyCode: 23 }), true);
  assert.equal(isOkKey({ key: 'Select' }), true);

  assert.equal(isBackKey({ key: 'Escape' }), true);
  assert.equal(isBackKey({ key: 'XF86Back' }), true);
  assert.equal(isBackKey({ keyCode: 10009 }), true);
  assert.equal(isBackKey({ key: 'Backspace' }, false), true);
  assert.equal(isBackKey({ key: 'Backspace' }, true), false);
});

test('findBestDirectionalCandidate navigates cleanly within rows and across columns', () => {
  const row1Col1 = rect(240, 100);
  const row1Col2 = rect(420, 100);
  const row1Col3 = rect(600, 100);
  const row2Col1 = rect(240, 360);
  const row2Col2 = rect(420, 360);
  const sidebarItem = rect(16, 120, 180, 44);

  const candidates: FocusCandidate<string>[] = [
    { item: 'r1c1', rect: row1Col1 },
    { item: 'r1c2', rect: row1Col2 },
    { item: 'r1c3', rect: row1Col3 },
    { item: 'r2c1', rect: row2Col1 },
    { item: 'r2c2', rect: row2Col2 },
    { item: 'sidebar', rect: sidebarItem },
  ];

  assert.equal(findBestDirectionalCandidate(row1Col1, candidates, 'right'), 'r1c2');
  assert.equal(findBestDirectionalCandidate(row1Col2, candidates, 'right'), 'r1c3');
  assert.equal(findBestDirectionalCandidate(row1Col2, candidates, 'left'), 'r1c1');
  assert.equal(findBestDirectionalCandidate(row1Col1, candidates, 'left'), 'sidebar');
  assert.equal(findBestDirectionalCandidate(row1Col2, candidates, 'down'), 'r2c2');
  assert.equal(findBestDirectionalCandidate(row2Col2, candidates, 'up'), 'r1c2');
});

test('findBestDirectionalCandidate prefers overlapping row neighbors over closer diagonal items', () => {
  const current = rect(100, 100, 140, 44);
  const sameRowFar = rect(360, 100, 140, 44);
  const diagonalSlightlyCloserX = rect(280, 260, 140, 44);

  const picked = findBestDirectionalCandidate(
    current,
    [
      { item: 'sameRow', rect: sameRowFar },
      { item: 'diagonal', rect: diagonalSlightlyCloserX },
    ],
    'right'
  );
  assert.equal(picked, 'sameRow');
});

test('findBestDirectionalCandidate moves from wide button down into split tab row rather than skipping to lower wide input', () => {
  const wideButton = rect(529, 347, 382, 44);
  const leftTab = rect(534, 438, 185, 36);
  const rightTab = rect(723, 438, 185, 36);
  const lowerWideInput = rect(529, 531, 382, 40);

  const picked = findBestDirectionalCandidate(
    wideButton,
    [
      { item: 'leftTab', rect: leftTab },
      { item: 'rightTab', rect: rightTab },
      { item: 'lowerWideInput', rect: lowerWideInput },
    ],
    'down'
  );
  assert.equal(picked === 'leftTab' || picked === 'rightTab', true);
});

test('findBestDirectionalCandidate ignores nested card corner quick-actions so arrows glide across cards cleanly', () => {
  const card1 = rect(300, 500, 168, 310);
  const card1Fav = rect(392, 508, 32, 32);
  const card1Block = rect(428, 508, 32, 32);
  const card2 = rect(484, 500, 168, 310);
  const heroBtn = rect(288, 390, 150, 44);

  const candidates: FocusCandidate<string>[] = [
    { item: 'card1Fav', rect: card1Fav, isSecondary: true },
    { item: 'card1Block', rect: card1Block, isSecondary: true },
    { item: 'card2', rect: card2 },
    { item: 'heroBtn', rect: heroBtn },
  ];

  assert.equal(findBestDirectionalCandidate(card1, candidates, 'right'), 'card2');
  assert.equal(findBestDirectionalCandidate(card1, candidates, 'up'), 'heroBtn');

  // Moving left from card2 should focus card1, not card1Block micro-button
  const fromCard2 = findBestDirectionalCandidate(
    card2,
    [
      { item: 'card1', rect: card1 },
      { item: 'card1Block', rect: card1Block, isSecondary: true },
    ],
    'left'
  );
  assert.equal(fromCard2, 'card1');

  // Moving from a secondary button itself can still reach siblings and adjacent cards
  assert.equal(
    findBestDirectionalCandidate(
      card1Fav,
      [
        { item: 'card1Block', rect: card1Block, isSecondary: true },
        { item: 'card2', rect: card2 },
      ],
      'right',
      { currentIsSecondary: true }
    ),
    'card1Block'
  );
});

test('findBestDirectionalCandidate avoids jumping up/down to shorter elements on the exact same row', () => {
  const tallLeft = rect(100, 100, 140, 48);
  const shortRightSameRow = rect(260, 100, 100, 28);
  const rowAbove = rect(100, 30, 140, 40);

  const picked = findBestDirectionalCandidate(
    tallLeft,
    [
      { item: 'shortRightSameRow', rect: shortRightSameRow },
      { item: 'rowAbove', rect: rowAbove },
    ],
    'up'
  );
  assert.equal(picked, 'rowAbove');
});

test('shouldLetElementHandleArrow allows escaping inputs at boundaries and sliders marked data-spatial-pass', () => {
  const makeInput = (props: {
    type?: string;
    value?: string;
    selectionStart?: number;
    selectionEnd?: number;
    spatialPass?: boolean;
  }) =>
    ({
      tagName: 'INPUT',
      value: props.value ?? '',
      selectionStart: props.selectionStart ?? 0,
      selectionEnd: props.selectionEnd ?? 0,
      getAttribute: (name: string) => {
        if (name === 'type') return props.type ?? 'text';
        if (name === 'data-spatial-pass') return props.spatialPass ? 'true' : null;
        return null;
      },
    }) as unknown as Element;

  const emptySearch = makeInput({ type: 'search', value: '' });
  assert.equal(shouldLetElementHandleArrow(emptySearch, 'left'), false);
  assert.equal(shouldLetElementHandleArrow(emptySearch, 'right'), false);
  assert.equal(shouldLetElementHandleArrow(emptySearch, 'down'), false);

  const midWordText = makeInput({ type: 'text', value: 'Claro', selectionStart: 2, selectionEnd: 2 });
  assert.equal(shouldLetElementHandleArrow(midWordText, 'left'), true);
  assert.equal(shouldLetElementHandleArrow(midWordText, 'right'), true);
  assert.equal(shouldLetElementHandleArrow(midWordText, 'up'), false);

  const atStart = makeInput({ type: 'text', value: 'Claro', selectionStart: 0, selectionEnd: 0 });
  assert.equal(shouldLetElementHandleArrow(atStart, 'left'), false);
  assert.equal(shouldLetElementHandleArrow(atStart, 'right'), true);

  const atEnd = makeInput({ type: 'text', value: 'Claro', selectionStart: 5, selectionEnd: 5 });
  assert.equal(shouldLetElementHandleArrow(atEnd, 'right'), false);
  assert.equal(shouldLetElementHandleArrow(atEnd, 'left'), true);

  const passSlider = makeInput({ type: 'range', spatialPass: true });
  assert.equal(shouldLetElementHandleArrow(passSlider, 'left'), false);
  assert.equal(shouldLetElementHandleArrow(passSlider, 'right'), false);
});
