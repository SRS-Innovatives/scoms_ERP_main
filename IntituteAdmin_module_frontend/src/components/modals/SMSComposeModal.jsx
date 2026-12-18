import React, { useState, useEffect } from 'react';
import { X, Send, MessageSquare } from 'lucide-react';
import { useNotification } from '../../context/NotificationContext';
import broadcastService from '../../services/broadcastService';
import courseService from '../../services/courseService';
import templateService from '../../services/templateService';
import { useAcademic } from '../../context/InstitutionContext';
import { BlanksWarning, blanksIn, groupTemplates } from '../../../../shared/components/TemplateBlanks';
import { TemplateLanguageFill, isMultiLanguage, blanksFilled } from '../../../../shared/components/TemplateLanguageFill';

const RECIPIENT_OPTIONS = [
  { value: 'absentees', label: "Today's Absent Students' Parents" },
  { value: 'pending_fees', label: 'Students with Pending Fees' },
  { value: 'course', label: 'By Course (choose below)' },
  { value: 'all_students', label: 'All Enrolled Students' },
  { value: 'staff', label: 'Teaching & Non-Teaching Staff' },
  { value: 'pre_admission', label: 'Pre-Admission Applicants (Parents)' },
];

export const SMSComposeModal = ({ isOpen, onClose, defaultRecipientType = 'absentees' }) => {
  const academic = useAcademic();
  const { success, error: showError } = useNotification();
  const [recipientType, setRecipientType] = useState(defaultRecipientType);
  const [courses, setCourses] = useState([]);
  const [courseId, setCourseId] = useState('');
  const [templates, setTemplates] = useState([]);
  const [templateId, setTemplateId] = useState('');
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  // a ready-made parent template: blanks once, each family in their own language (shared/messaging/smsTemplateLanguages.js)
  const [langTpl, setLangTpl] = useState(null);
  const [values, setValues] = useState({});
  const [language, setLanguage] = useState('FAMILY');
  const [estimate, setEstimate] = useState(null);
  const [estimating, setEstimating] = useState(false);
  const templateBody = () => ({ category: langTpl.category, blanks: values, language });
  const groupReady = recipientType !== 'course' || !!courseId;
  const ready = langTpl ? blanksFilled(langTpl, values) && groupReady : !!message.trim() && blanksIn(message).length === 0;

  // the credits before sending — once the blanks are filled (waits for typing to pause)
  useEffect(() => {
    setEstimate(null);
    if (!langTpl || !blanksFilled(langTpl, values) || !groupReady) return undefined;
    const t = setTimeout(() => {
      setEstimating(true);
      broadcastService.estimateSms({ recipientGroup: recipientType, courseId: recipientType === 'course' ? courseId : undefined, template: templateBody() })
        .then((res) => setEstimate(res.data)).catch(() => setEstimate(null)).finally(() => setEstimating(false));
    }, 600);
    return () => clearTimeout(t);
  }, [langTpl, values, language, recipientType, courseId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isOpen) return;
    courseService.getAll().then((res) => setCourses(res.data || [])).catch(() => {});
    templateService.getAll('SMS').then((res) => setTemplates(res.data || [])).catch(() => {});
  }, [isOpen]);

  const handleTemplateChange = (id) => {
    setTemplateId(id);
    const t = templates.find((tpl) => tpl.id === id);
    setValues({});
    if (t && isMultiLanguage(t)) { setLangTpl(t); setMessage(''); return; }
    setLangTpl(null);
    if (t) setMessage(t.body);
  };

  if (!isOpen) return null;

  const handleSend = async () => {
    if (!ready) return;
    if (recipientType === 'course' && !courseId) {
      showError('Select a course for this recipient group.', 'Course Required');
      return;
    }
    setIsSending(true);
    try {
      const res = await broadcastService.broadcastSms({
        recipientGroup: recipientType, courseId: recipientType === 'course' ? courseId : undefined,
        ...(langTpl ? { template: templateBody() } : { message }),
      });
      success(`SMS sent to ${res.data.sent} of ${res.data.totalRecipients} recipients (${res.data.skipped} had no phone on file).`, 'Broadcast Complete');
      onClose();
    } catch (err) {
      showError(err.message || 'Failed to send broadcast', 'Send Failed');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs no-print">
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-brand-50 dark:bg-brand-950/70 text-brand-600 dark:text-brand-400">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Compose SMS Broadcast</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Sent via your configured SMS gateway (or simulated if none set)</p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Target Recipients</label>
            <select
              value={recipientType}
              onChange={(e) => setRecipientType(e.target.value)}
              className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 font-medium"
            >
              {RECIPIENT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.value === 'course' ? `By ${academic.label('course')} (choose below)` : o.label}</option>)}
            </select>
          </div>

          {recipientType === 'course' && (
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">{academic.label('course')}</label>
              <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
                <option value="">Select course...</option>
                {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Use Template</label>
            <select
              value={templateId}
              onChange={(e) => handleTemplateChange(e.target.value)}
              className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 font-medium"
            >
              <option value="">— Start blank —</option>
              {groupTemplates(templates).map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.items.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                </optgroup>
              ))}
            </select>
          </div>

          {langTpl ? (
            <TemplateLanguageFill
              template={langTpl}
              values={values}
              setValue={(k, v) => setValues((x) => ({ ...x, [k]: v }))}
              language={language}
              setLanguage={setLanguage}
              estimate={estimate}
              estimating={estimating}
              nameHint="each student’s name"
              onEditText={() => { setMessage(langTpl.body.replace(/\[([^\]\n]{1,40})\]/g, (m, k) => values[k]?.trim() || m)); setLangTpl(null); }}
            />
          ) : (
          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="font-semibold text-slate-700 dark:text-slate-300">Message Text</label>
              <span className="text-[10px] font-mono text-slate-400">{message.length} / 160 chars</span>
            </div>
            <textarea
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your message, or pick a template above..."
              className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 font-medium"
            />
            <BlanksWarning text={message} />
            <p className="text-[10px] text-slate-400 mt-1">
              <span className="font-mono">{'{{name}}'}</span> is filled in automatically for each person. Replace every <span className="font-mono">[blank]</span> (date, time, reason…) before sending.
            </p>
          </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 mt-6 pt-4 border-t border-slate-100 dark:border-slate-800">
          <button onClick={onClose} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg font-semibold">
            Cancel
          </button>
          <button
            onClick={handleSend}
            disabled={isSending || !ready}
            className="flex items-center gap-1.5 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-semibold shadow-sm disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            <span>{isSending ? 'Dispatching...' : 'Dispatch SMS'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default SMSComposeModal;
