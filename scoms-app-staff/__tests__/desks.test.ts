/**
 * The small rules inside the Lab Equipment and Expense Logging screens: how calibration is described,
 * which items can be handed out, and what counts as a valid amount.
 */
import { calibrationState, conditionOf, isIssuable } from '../src/modules/lab/services/labService';
import { parseAmount, rupees, categoryLabel } from '../src/modules/expenses/services/expensesService';

const TODAY = new Date(2026, 10, 29); // 29 Nov 2026

test('calibration: overdue, due soon (within 30 days), fine, or not tracked', () => {
  expect(calibrationState(null, TODAY)).toEqual({ kind: 'none', days: 0 });
  expect(calibrationState('2026-11-20T00:00:00.000Z', TODAY)).toEqual({ kind: 'overdue', days: -9 });
  expect(calibrationState('2026-11-28', TODAY)).toEqual({ kind: 'overdue', days: -1 });
  expect(calibrationState('2026-11-29', TODAY)).toEqual({ kind: 'soon', days: 0 }); // due today is not overdue yet
  expect(calibrationState('2026-12-29', TODAY)).toEqual({ kind: 'soon', days: 30 });
  expect(calibrationState('2026-12-30', TODAY)).toEqual({ kind: 'ok', days: 31 });
});

test('calibration reads the stored day as text, so the time zone cannot move it', () => {
  // a date stored as midnight UTC must not become the day before on a phone west of UTC
  expect(calibrationState('2026-12-01T00:00:00.000Z', TODAY).days).toBe(2);
});

test('only gear in working order can be issued', () => {
  expect(isIssuable('GOOD')).toBe(true);
  expect(isIssuable('NEEDS_REPAIR')).toBe(true);
  expect(isIssuable('DAMAGED')).toBe(false);
  expect(isIssuable('DISPOSED')).toBe(false);
  expect(conditionOf('NEEDS_REPAIR').label).toBe('Needs repair');
  expect(conditionOf('UNKNOWN').value).toBe('GOOD'); // an unfamiliar value never breaks the card
});

test('an amount: a positive number with at most 2 decimals; commas are fine; nothing else', () => {
  expect(parseAmount('2500')).toBe(2500);
  expect(parseAmount('2,500.50')).toBe(2500.5);
  expect(parseAmount(' 99.9 ')).toBe(99.9);
  expect(parseAmount('0')).toBeNull();
  expect(parseAmount('0.00')).toBeNull();
  expect(parseAmount('-5')).toBeNull();
  expect(parseAmount('12.345')).toBeNull();
  expect(parseAmount('abc')).toBeNull();
  expect(parseAmount('12abc')).toBeNull();
  expect(parseAmount('')).toBeNull();
  expect(parseAmount('1e5')).toBeNull();
  expect(parseAmount('100000001')).toBeNull(); // far beyond any real entry — an extra zero
});

test('rupees: whole amounts without .00, others with two decimals, Indian grouping', () => {
  expect(rupees(2500)).toBe('₹2,500');
  expect(rupees(125000)).toBe('₹1,25,000');
  expect(rupees(2500.5)).toBe('₹2,500.50');
  expect(rupees(0)).toBe('₹0');
});

test('expense categories have readable names', () => {
  expect(categoryLabel('PROFESSIONAL_FEES')).toBe('Professional fees');
  expect(categoryLabel('SOMETHING_ELSE')).toBe('SOMETHING_ELSE');
});
