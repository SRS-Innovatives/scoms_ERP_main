import React from 'react';

/**
 * Ready-made SMS templates (shared/messaging/systemSmsTemplates.js) leave [blanks] — [date], [time],
 * [reason] … — for the sender to fill. The three portals that send SMS (Institute Admin, Staff, Super Admin)
 * show which are left and don't send until none is, so "[date]" never reaches a parent.
 */
export const blanksIn = (text) => String(text || '').match(/\[[^\]\n]{1,40}\]/g) || [];

/** the template groups, by category prefix */
export const TEMPLATE_GROUPS = [
  { prefix: 'SCHOOL_', label: 'School notices' },
  { prefix: 'CLASS_', label: 'Class messages' },
  { prefix: 'PLATFORM_', label: 'Platform notices' },
];

/** templates → [{ label, items }] for an <optgroup> list; a school's own templates last */
export const groupTemplates = (templates) => {
  const groups = TEMPLATE_GROUPS.map((g) => ({ label: g.label, items: templates.filter((t) => t.isSystem && String(t.category).startsWith(g.prefix)) }));
  const other = templates.filter((t) => !(t.isSystem && TEMPLATE_GROUPS.some((g) => String(t.category).startsWith(g.prefix))));
  return [...groups, { label: 'Your templates', items: other }].filter((g) => g.items.length);
};

/** "Fill in: [date], [reason]" under the message box, while any blank is left */
export function BlanksWarning({ text }) {
  const left = [...new Set(blanksIn(text))];
  if (!left.length) return null;
  return (
    <p className="text-[11px] font-semibold text-warning-700 dark:text-warning-400 bg-warning-50 dark:bg-warning-950/40 rounded-lg px-2.5 py-1.5 mt-1">
      Fill in before sending: {left.join(', ')}
    </p>
  );
}
