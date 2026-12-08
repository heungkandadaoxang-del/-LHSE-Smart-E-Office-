import test from 'node:test';
import assert from 'node:assert/strict';
import { computeNextEmployeeCode, formatEmployeeCode } from './employeeCodeGenerator.ts';

test('starts at LHSE-001 when no employees exist yet', () => {
  assert.equal(computeNextEmployeeCode([]), 'LHSE-001');
  assert.equal(computeNextEmployeeCode(['', null, undefined]), 'LHSE-001');
});

test('increments sequentially from existing LHSE codes with 3-digit zero padding', () => {
  assert.equal(computeNextEmployeeCode(['LHSE-001']), 'LHSE-002');
  assert.equal(computeNextEmployeeCode(['LHSE-001', 'LHSE-002', 'LHSE-003']), 'LHSE-004');
  assert.equal(computeNextEmployeeCode(['LHSE-009']), 'LHSE-010');
});

test('handles unordered lists, gaps, and 3-to-4 digit rollovers cleanly', () => {
  assert.equal(computeNextEmployeeCode(['LHSE-063', 'LHSE-001', 'LHSE-014']), 'LHSE-064');
  assert.equal(computeNextEmployeeCode(['LHSE-099']), 'LHSE-100');
  assert.equal(computeNextEmployeeCode(['LHSE-103']), 'LHSE-104');
  assert.equal(computeNextEmployeeCode(['LHSE-999']), 'LHSE-1000');
});

test('ignores non-matching legacy codes and handles lowercase/whitespace safely', () => {
  assert.equal(computeNextEmployeeCode(['EMP-999', 'ADMIN', 'VTE-050']), 'LHSE-001');
  assert.equal(computeNextEmployeeCode(['  lhse-005  ', 'EMP-200']), 'LHSE-006');
});

test('formatEmployeeCode normalizes invalid or small numbers safely', () => {
  assert.equal(formatEmployeeCode(0), 'LHSE-001');
  assert.equal(formatEmployeeCode(1), 'LHSE-001');
  assert.equal(formatEmployeeCode(42), 'LHSE-042');
  assert.equal(formatEmployeeCode(105), 'LHSE-105');
});
