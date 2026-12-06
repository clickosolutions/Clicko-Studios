import test from 'node:test';
import assert from 'node:assert/strict';
import { providedQualityScore } from './optionalScore';
test('missing or invalid quality never acquires an invented default', () => {
  for (const value of [undefined, null, '', '90', NaN, Infinity, -1, 101]) assert.equal(providedQualityScore(value), undefined);
});
test('a measured zero and explicitly provided values are preserved', () => {
  for (const value of [0, 25.5, 90, 100]) assert.equal(providedQualityScore(value), value);
});
