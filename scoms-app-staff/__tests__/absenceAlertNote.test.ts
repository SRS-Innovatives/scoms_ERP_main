/**
 * The note under "Attendance saved" about absence SMS — follows the school's choice (now / at a time / off).
 */
import { absenceAlertNote } from '../src/modules/attendance/offline/absenceAlertNote';

describe('absenceAlertNote', () => {
  it('says nothing when no one is absent, or when the SMS went straight away', () => {
    expect(absenceAlertNote(0, 'SCHEDULED', new Date().toISOString())).toBe('');
    expect(absenceAlertNote(3, 'SENT')).toBe('');
    expect(absenceAlertNote(3, undefined)).toBe('');
  });

  it("gives the school's time for scheduled SMS", () => {
    const at = new Date();
    at.setMinutes(at.getMinutes() + 5);
    const note = absenceAlertNote(2, 'SCHEDULED', at.toISOString());
    expect(note).toMatch(/^Parents of absent students will be told by SMS at /);
    expect(note).toMatch(/once a day/);
    expect(absenceAlertNote(2, 'SCHEDULED', null)).toMatch(/time your school has set/);
  });

  it('says when it is the next school day', () => {
    const later = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
    expect(absenceAlertNote(1, 'SCHEDULED', later)).toMatch(/on the next school day/);
  });

  it('explains off and late', () => {
    expect(absenceAlertNote(1, 'OFF')).toMatch(/turned absence SMS off/);
    expect(absenceAlertNote(1, 'SKIPPED_LATE')).toMatch(/a day later/);
  });
});
