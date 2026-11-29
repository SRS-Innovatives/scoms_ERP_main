/**
 * Day entry for the achievements form (no native date picker in the app): the typed text is turned into
 * a YYYY-MM-DD day, and a day that does not exist or is still in the future is rejected with a message.
 */
import { localDateKey, parseDayMonthYear, timeLabel } from '../src/utils/dates';

const err = (r: ReturnType<typeof parseDayMonthYear>) => ('error' in r ? r.error : null);

test('accepts DD-MM-YYYY, DD/MM/YYYY and DD.MM.YYYY', () => {
  expect(parseDayMonthYear('14-08-2024')).toEqual({ day: '2024-08-14' });
  expect(parseDayMonthYear('4/8/2024')).toEqual({ day: '2024-08-04' });
  expect(parseDayMonthYear(' 01.01.2023 ')).toEqual({ day: '2023-01-01' });
});

test('rejects text that is not a date', () => {
  expect(err(parseDayMonthYear(''))).toMatch(/DD-MM-YYYY/);
  expect(err(parseDayMonthYear('yesterday'))).toMatch(/DD-MM-YYYY/);
  expect(err(parseDayMonthYear('2024-08-14'))).toMatch(/DD-MM-YYYY/); // wrong order
});

test('rejects days that do not exist on the calendar', () => {
  expect(err(parseDayMonthYear('31-02-2024'))).toMatch(/does not exist/);
  expect(err(parseDayMonthYear('29-02-2023'))).toMatch(/does not exist/); // not a leap year
  expect(parseDayMonthYear('29-02-2024')).toEqual({ day: '2024-02-29' }); // a leap year
  expect(err(parseDayMonthYear('31-04-2024'))).toMatch(/does not exist/);
  expect(err(parseDayMonthYear('00-05-2024'))).toMatch(/does not exist/);
});

test('rejects a date in the future but accepts today', () => {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  expect(parseDayMonthYear(`${dd}-${mm}-${now.getFullYear()}`)).toEqual({ day: localDateKey(now) });
  expect(err(parseDayMonthYear(`${dd}-${mm}-${now.getFullYear() + 1}`))).toMatch(/future/);
});

test('timeLabel shows a 12-hour clock', () => {
  expect(timeLabel('09:00')).toBe('9:00 AM');
  expect(timeLabel('12:30')).toBe('12:30 PM');
  expect(timeLabel('00:15')).toBe('12:15 AM');
  expect(timeLabel('16:45')).toBe('4:45 PM');
  expect(timeLabel('morning')).toBe('morning');
});
