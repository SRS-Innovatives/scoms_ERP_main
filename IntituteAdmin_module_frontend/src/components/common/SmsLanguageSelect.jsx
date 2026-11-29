import React, { useEffect, useState } from 'react';
import { Languages } from 'lucide-react';
import apiCall from '../../services/api';
import { useNotification } from '../../context/NotificationContext';

const LABEL = { EN: 'English', TA: 'தமிழ் Tamil', HI: 'हिन्दी Hindi' };

/**
 * One family's SMS language (English / Tamil / Hindi) on the student profile — "School default" follows
 * Settings → SMS. The parent can also choose it themselves in the Student portal → Settings.
 */
export const SmsLanguageSelect = ({ studentId, value }) => {
  const { notifySuccess, notifyError } = useNotification();
  const [lang, setLang] = useState(value || '');
  const [schoolDefault, setSchoolDefault] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { apiCall('/settings/sms-language').then((r) => setSchoolDefault(r.data.smsLanguage)).catch(() => {}); }, []);

  const save = async (next) => {
    const before = lang;
    setLang(next);
    setSaving(true);
    try {
      const r = await apiCall(`/students/${studentId}/sms-language`, { method: 'PUT', body: { smsLanguage: next || null } });
      notifySuccess(`SMS to this family will go in ${LABEL[r.data.effective] || r.data.effective}`);
    } catch (e) {
      setLang(before);
      notifyError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
      <Languages className="h-3.5 w-3.5 text-indigo-500" /> SMS language
      <select
        aria-label="Family SMS language"
        value={lang}
        disabled={saving}
        onChange={(e) => save(e.target.value)}
        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
      >
        <option value="">School default{schoolDefault ? ` (${LABEL[schoolDefault]})` : ''}</option>
        {Object.entries(LABEL).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
      </select>
    </label>
  );
};

export default SmsLanguageSelect;
