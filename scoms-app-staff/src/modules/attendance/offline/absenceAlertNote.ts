import type { AbsenceAlerts } from '../services/attendanceService';

/**
 * The line under "Attendance saved" about parents of absent students — the school decides whether they hear
 * straight away, at a set time, or not at all (Institute Admin → Settings → Automated messages).
 */
export function absenceAlertNote(absent: number, alerts?: AbsenceAlerts, at?: string | null): string {
  if (!absent) return '';
  if (alerts === 'SCHEDULED') {
    if (!at) return 'Parents of absent students will be told by SMS at the time your school has set.';
    const time = new Date(at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
    const sameDay = new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) === new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    return `Parents of absent students will be told by SMS at ${time}${sameDay ? '' : ' on the next school day'} — once a day, so a later period does not text them again.`;
  }
  if (alerts === 'OFF') return 'Your school has turned absence SMS off, so parents are not texted.';
  if (alerts === 'SKIPPED_LATE') return 'Sent a day later, so parents were not sent absence alerts.';
  return '';
}
