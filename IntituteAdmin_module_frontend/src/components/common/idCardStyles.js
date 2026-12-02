// The school's ID card designs (Student ID Card Generator → "Card design"), shared with the library card so every
// printed card looks the same. Chosen once in Settings (idCardTemplate).
export const TEMPLATE_STYLES = {
  CLASSIC: { cardClass: 'bg-gradient-to-br from-brand-900 via-slate-900 to-brand-950 text-white border-2 border-brand-500', accentText: 'text-brand-300', mutedText: 'text-slate-400', photoBorder: 'border-brand-400', footerBorder: 'border-white/20' },
  MODERN: { cardClass: 'bg-white text-slate-900 border-2 border-info-500', accentText: 'text-info-600', mutedText: 'text-slate-500', photoBorder: 'border-info-500', footerBorder: 'border-slate-200' },
  MINIMAL: { cardClass: 'bg-white text-slate-900 border border-slate-300', accentText: 'text-slate-600', mutedText: 'text-slate-400', photoBorder: 'border-slate-300', footerBorder: 'border-slate-200' },
};
