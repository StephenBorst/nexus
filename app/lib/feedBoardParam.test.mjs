import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBoardParam, syncBoardParam } from './feedBoardParam.mjs';

test('parseBoardParam: ?board=x selects ranks view and x ranksBoard', () => {
  const res = parseBoardParam('?board=x');
  assert.deepEqual(res, { view: 'ranks', ranksBoard: 'x' });

  const withOtherParams = parseBoardParam('?foo=bar&board=x&baz=1');
  assert.deepEqual(withOtherParams, { view: 'ranks', ranksBoard: 'x' });
});

test('parseBoardParam: missing or other values return null (default behavior)', () => {
  assert.equal(parseBoardParam(''), null);
  assert.equal(parseBoardParam('?'), null);
  assert.equal(parseBoardParam('?board='), null);
  assert.equal(parseBoardParam('?board=callers'), null);
  assert.equal(parseBoardParam('?board=other'), null);
  assert.equal(parseBoardParam('?foo=bar'), null);
});

test('syncBoardParam: sets ?board=x when view is ranks and ranksBoard is x', () => {
  assert.equal(syncBoardParam('', 'ranks', 'x'), '?board=x');
  assert.equal(syncBoardParam('?foo=1', 'ranks', 'x'), '?foo=1&board=x');
  assert.equal(syncBoardParam('?board=x', 'ranks', 'x'), '?board=x');
});

test('syncBoardParam: clears board param when switching away from verified x', () => {
  // switching ranksBoard to callers
  assert.equal(syncBoardParam('?board=x', 'ranks', 'callers'), '');
  assert.equal(syncBoardParam('?foo=bar&board=x', 'ranks', 'callers'), '?foo=bar');

  // switching view to feed / following / coins
  assert.equal(syncBoardParam('?board=x', 'feed', 'x'), '');
  assert.equal(syncBoardParam('?board=x', 'following', 'x'), '');
  assert.equal(syncBoardParam('?board=x', 'coins', 'x'), '');
  assert.equal(syncBoardParam('?foo=1&board=x', 'feed', 'callers'), '?foo=1');
  assert.equal(syncBoardParam('?x=@vitalik&board=x', 'feed', 'callers'), '?x=%40vitalik');
});
