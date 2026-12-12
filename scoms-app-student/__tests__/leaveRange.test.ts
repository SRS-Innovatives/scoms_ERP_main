/**
 * Leave form: "N school days" from a start day → the last day, stepping over Sundays and school holidays
 * (src/modules/leave/services/leaveService.ts leaveRange).
 */
import { leaveRange } from '../src/modules/leave/services/leaveService';

// Sat 12 Dec 2026 … ; Sun 13 is a Sunday, Tue 15 a school holiday
const off = new Map([
  ['2026-12-13', 'Sunday'],
  ['2026-12-15', 'Pongal'],
  ['2026-12-20', 'Sunday'],
]);

test('one school day is just the start day', () => {
  expect(leaveRange('2026-12-12', 1, off)).toEqual({ end: '2026-12-12', skipped: [] });
});

test('Saturday + 2 school days ends on Monday; the Sunday is skipped, not counted', () => {
  expect(leaveRange('2026-12-12', 2, off)).toEqual({ end: '2026-12-14', skipped: [{ date: '2026-12-13', label: 'Sunday' }] });
});

test('a holiday in the middle is skipped too', () => {
  // Sat, (Sun), Mon, (Tue holiday), Wed
  expect(leaveRange('2026-12-12', 3, off)).toEqual({
    end: '2026-12-16',
    skipped: [{ date: '2026-12-13', label: 'Sunday' }, { date: '2026-12-15', label: 'Pongal' }],
  });
});

test('no off days: N school days are N calendar days', () => {
  expect(leaveRange('2026-12-16', 4, off).end).toBe('2026-12-19');
});
