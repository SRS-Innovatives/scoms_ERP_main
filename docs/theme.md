# SCOMS colour theme

One brand, everywhere: the logo's **indigo** (`#4F46E5`) with a **cyan** accent (`#22D3EE`).

## Web portals (Admin, Super Admin, Staff, Student)

All colours live in **[shared/styles/theme.css](../shared/styles/theme.css)**, imported by each portal's `src/index.css`.
Pages use these *roles*, never raw colour names (`indigo`, `sky`, `emerald`…):

| Role | Use for | Example classes |
|---|---|---|
| `brand` | primary buttons, links, active menu item, focus | `bg-brand-600`, `text-brand-700`, `ring-brand-500` |
| `accent` | the small "smart" highlight | `text-accent-500` |
| `success` | paid, present, approved, active | `bg-success-50 text-success-700` |
| `warning` | pending, late, due soon | `bg-warning-50 text-warning-700` |
| `danger` | failed, absent, overdue, rejected, delete | `bg-danger-50 text-danger-700` |
| `info` | neutral notices | `bg-info-50 text-info-700` |
| `slate` | text, borders, surfaces | `text-slate-600`, `border-slate-200` |

Ready-made status chips: `badge badge-success | warning | danger | info | brand | neutral` (light and dark mode).

**To re-theme the whole application, edit the `brand` scale in `theme.css`. Nothing else.**

Also set there: surface/text/border variables for light and dark mode, the keyboard focus ring,
text selection colour, checkbox/radio accent colour, scrollbars and reduced-motion handling.

## Mobile apps

Same values, kept in `src/constants/theme.ts` of `scoms-app-student` and `scoms-app-staff`
(`primary #4F46E5`, `secondary #06B6D4`). Change both files together with `theme.css`.
The Student app's *parent* mode keeps its own violet on purpose, so a parent can tell at a glance which mode they are in.
