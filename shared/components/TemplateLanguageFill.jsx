import React from 'react';
import { Languages } from 'lucide-react';
import { blanksIn } from './TemplateBlanks';

/**
 * A ready-made parent SMS in English, Tamil and Hindi (shared/messaging/smsTemplateLanguages.js): the sender
 * fills each [blank] once, picks the language (each family's own — recommended — or one for everyone), sees
 * the message in every language it will go in, and the credits before sending. Used by the Institute Admin
 * bulk SMS and the Staff SMS Center. The server builds the real messages.
 *
 * props:
 *   template   { category, body, translations: { TA, HI } }   ({{school}} already filled)
 *   values     { date: '…', … }          setValue(blank, value)
 *   language   FAMILY | EN | TA | HI      setLanguage(lang)
 *   estimate   { recipients, credits, byLanguage: { EN: { people, credits } } } | null    estimating: bool
 *   onEditText switch to typing the text by hand (English, sent as typed)
 */
export const LANGUAGE_NAMES = { EN: 'English', TA: 'தமிழ் Tamil', HI: 'हिन्दी Hindi' };
const OPTIONS = [
  ['FAMILY', "Each family's own language (recommended)"],
  ['EN', 'Everyone in English'],
  ['TA', 'Everyone in Tamil — தமிழ்'],
  ['HI', 'Everyone in Hindi — हिन्दी'],
];

/** the [blanks] of a template, once each, without brackets */
export const templateBlanks = (body) => [...new Set(blanksIn(body).map((b) => b.slice(1, -1)))];
/** a template that can go in Tamil / Hindi */
export const isMultiLanguage = (t) => Boolean(t?.isSystem && t?.translations?.TA && t?.translations?.HI);
/** every blank has a value */
export const blanksFilled = (t, values) => templateBlanks(t?.body).every((b) => String(values[b] || '').trim());

const fillText = (text, values) => String(text || '').replace(/\[([^\]\n]{1,40})\]/g, (m, k) => (String(values[k] || '').trim() ? values[k].trim() : m));
const field = 'w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg';

export function TemplateLanguageFill({ template, values, setValue, language, setLanguage, estimate, estimating, onEditText, nameHint = 'the child’s name' }) {
  const blanks = templateBlanks(template.body);
  const texts = { EN: template.body, TA: template.translations.TA, HI: template.translations.HI };
  const shown = language === 'FAMILY' ? ['EN', 'TA', 'HI'] : [language];
  return (
    <div className="space-y-3 text-xs">
      {blanks.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {blanks.map((b) => (
            <label key={b} className="block">
              <span className="font-semibold text-slate-700 dark:text-slate-300 capitalize">{b}</span>
              <input value={values[b] || ''} maxLength={80} onChange={(e) => setValue(b, e.target.value)} placeholder={b === 'date' || /date/.test(b) ? 'e.g. 25-12-2026' : /time/.test(b) ? 'e.g. 9:00 am' : ''} className={`${field} mt-1`} data-blank={b} />
            </label>
          ))}
        </div>
      )}
      <label className="block">
        <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1"><Languages className="w-3.5 h-3.5" /> Language</span>
        <select value={language} onChange={(e) => setLanguage(e.target.value)} className={`${field} mt-1`} data-language>
          {OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <div className="space-y-1.5">
        <span className="font-semibold text-slate-700 dark:text-slate-300">Preview{language === 'FAMILY' ? ' — each family gets one of these' : ''}</span>
        {shown.map((k) => (
          <div key={k} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-0.5">{LANGUAGE_NAMES[k]}</p>
            <p className="text-slate-800 dark:text-slate-200 leading-relaxed">{fillText(texts[k], values)}</p>
          </div>
        ))}
        <p className="text-[10px] text-slate-400"><span className="font-mono">{'{{name}}'}</span> becomes {nameHint}. What you type in a blank goes as typed in every language.</p>
      </div>
      {(estimate || estimating) && (
        <div className="p-2.5 rounded-lg bg-brand-50 dark:bg-brand-950/40 text-brand-800 dark:text-brand-200" data-estimate>
          {estimating && !estimate ? 'Working out the credits…' : estimate.recipients === 0 ? 'No one in this group has a phone number on file.' : (
            <>
              <b>{estimate.recipients}</b> SMS · <b>{estimate.credits}</b> credits
              {' — '}
              {Object.entries(estimate.byLanguage).map(([k, v]) => `${v.people} ${LANGUAGE_NAMES[k].split(' ').pop()} (${v.credits} credits)`).join(' · ')}
              {(estimate.byLanguage.TA || estimate.byLanguage.HI) && <span className="block text-[10px] opacity-80 mt-0.5">Tamil / Hindi SMS fit 70 letters a part, so each one usually uses 2–3 credits.</span>}
            </>
          )}
        </div>
      )}
      {onEditText && <button type="button" onClick={onEditText} className="text-[11px] font-semibold text-slate-500 hover:text-brand-600 underline">Edit the text myself instead (sent as typed)</button>}
    </div>
  );
}

export default TemplateLanguageFill;
