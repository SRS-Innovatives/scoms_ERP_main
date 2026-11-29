/**
 * Research & Publications: the typed publication date and which values the app turns into a tappable link.
 */
import { parseDayMonthYear } from '../src/utils/dates';
import { linkFor } from '../src/modules/research/services/researchService';

const err = (r: ReturnType<typeof parseDayMonthYear>) => ('error' in r ? r.error : null);

test('publication date: DD-MM-YYYY, DD/MM/YYYY and DD.MM.YYYY', () => {
  expect(parseDayMonthYear('14-08-2022')).toEqual({ day: '2022-08-14' });
  expect(parseDayMonthYear('4/8/2022')).toEqual({ day: '2022-08-04' });
  expect(parseDayMonthYear(' 01.01.2019 ')).toEqual({ day: '2019-01-01' });
});

test('publication date: impossible days, wrong format and ancient years are refused', () => {
  expect(err(parseDayMonthYear('31-02-2024'))).toMatch(/does not exist/);
  expect(err(parseDayMonthYear('29-02-2023'))).toMatch(/does not exist/);
  expect(parseDayMonthYear('29-02-2024')).toEqual({ day: '2024-02-29' });
  expect(err(parseDayMonthYear('2024-08-14'))).toMatch(/DD-MM-YYYY/);
  expect(err(parseDayMonthYear('soon'))).toMatch(/DD-MM-YYYY/);
  expect(err(parseDayMonthYear('01-01-1900'))).toMatch(/1950/);
});

test('publication date: the future is refused unless allowed (an accepted paper may be dated ahead)', () => {
  const next = new Date().getFullYear() + 1;
  expect(err(parseDayMonthYear(`01-01-${next}`))).toMatch(/future/);
  expect(parseDayMonthYear(`01-01-${next}`, { allowFuture: true })).toEqual({ day: `${next}-01-01` });
});

test('links: web addresses and DOIs open; patent numbers, free text and anything that runs code do not', () => {
  expect(linkFor('https://example.org/paper')).toBe('https://example.org/paper');
  expect(linkFor('HTTP://Example.org')).toBe('HTTP://Example.org');
  expect(linkFor('10.1000/xyz123')).toBe('https://doi.org/10.1000/xyz123');
  expect(linkFor('doi: 10.1038/s41586-020-2649-2')).toBe('https://doi.org/10.1038/s41586-020-2649-2');
  expect(linkFor('US 10,123,456 B2')).toBeNull();
  // eslint-disable-next-line no-script-url -- the point of the test: this must never become a link
  expect(linkFor('javascript:alert(1)')).toBeNull();
  expect(linkFor('file:///etc/passwd')).toBeNull();
  expect(linkFor('intent://scan/#Intent;scheme=zxing;end')).toBeNull();
  expect(linkFor('')).toBeNull();
  expect(linkFor(null)).toBeNull();
});
