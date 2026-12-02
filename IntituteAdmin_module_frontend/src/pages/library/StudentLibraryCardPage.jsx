import { useCallback, useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CreditCard, Loader2, Printer, Search, UserPlus, Users, X } from 'lucide-react';
import DataTable from '../../components/common/DataTable';
import ErrorState from '../../components/common/ErrorState';
import FormSection from '../../components/common/FormSection';
import StudentPicker from '../../components/common/StudentPicker';
import { TEMPLATE_STYLES } from '../../components/common/idCardStyles';
import { useNotification } from '../../context/NotificationContext';
import customFieldService from '../../services/customFieldService';
import libraryService from '../../services/libraryService';
import sectionService from '../../services/sectionService';
import settingsService from '../../services/settingsService';

/**
 * Library → Library Members & Cards.
 *   Members: who is in the library (the membership number is the admission number), add a whole class or one
 *            student, change status.
 *   Cards:   print library cards for a class or one student — ID-card size, 8 per A4 sheet, in the school's ID card
 *            design, with the admission number and its QR (the Issue Book page reads that number). No SCOMS ID.
 */

const STATUS_STYLE = {
  ACTIVE: 'bg-success-100 text-success-800 dark:bg-success-950/60 dark:text-success-300',
  SUSPENDED: 'bg-warning-100 text-warning-800 dark:bg-warning-950/60 dark:text-warning-300',
  EXPIRED: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};
const PER_SHEET = 8;
const sectionLabel = (s) => [s.semester?.course?.name, s.semester?.name, s.name].filter(Boolean).join(' · ');
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const inputCls = 'p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold';

// ------------------------------------------------------------------ the card
const LibraryCard = ({ card, institution, validUntil, style }) => (
  <div
    className={`lib-card relative overflow-hidden rounded-xl flex flex-col ${style.cardClass}`}
    style={{ width: '85.6mm', height: '54mm', padding: '3mm', printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact', breakInside: 'avoid' }}
  >
    <div className="flex items-center gap-1.5">
      {institution?.logo
        ? <img src={institution.logo} alt="" className="rounded object-cover" style={{ width: '6mm', height: '6mm' }} />
        : <span className="rounded bg-brand-500 text-white font-black flex items-center justify-center" style={{ width: '6mm', height: '6mm', fontSize: '7pt' }}>{institution?.code?.[0] || 'S'}</span>}
      <p className={`font-black uppercase truncate ${style.accentText}`} style={{ fontSize: '7pt', letterSpacing: '0.04em' }}>{institution?.name}</p>
      <span className="ml-auto font-black uppercase" style={{ fontSize: '6pt', letterSpacing: '0.12em' }}>Library card</span>
    </div>
    <div className="flex flex-1 items-center gap-2.5" style={{ marginTop: '2mm' }}>
      <div className={`overflow-hidden border-2 rounded-lg bg-slate-100 flex items-center justify-center shrink-0 ${style.photoBorder}`} style={{ width: '17mm', height: '21mm' }}>
        {card.photo ? <img src={card.photo} alt="" className="w-full h-full object-cover" /> : <span className="font-black text-slate-400" style={{ fontSize: '14pt' }}>{card.name.charAt(0)}</span>}
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-extrabold leading-tight truncate" style={{ fontSize: '9pt' }}>{card.name}</p>
        <p className={`truncate ${style.mutedText}`} style={{ fontSize: '6.5pt' }}>{card.className || '—'}</p>
        <p className={`uppercase ${style.mutedText}`} style={{ fontSize: '5.5pt', marginTop: '1.5mm', letterSpacing: '0.08em' }}>Admission no.</p>
        <p className="font-black font-mono leading-tight break-all" style={{ fontSize: '10pt' }}>{card.admissionNumber}</p>
      </div>
      <div className="bg-white rounded-md shrink-0" style={{ padding: '1mm' }}>
        <QRCodeSVG value={card.admissionNumber} size={58} />
      </div>
    </div>
    <div className={`flex justify-between border-t ${style.footerBorder} ${style.mutedText}`} style={{ fontSize: '5.5pt', paddingTop: '1mm' }}>
      <span>Valid until {validUntil ? fmtDate(validUntil) : 'end of the academic year'}</span>
      <span>Show this card to borrow books</span>
    </div>
  </div>
);

// ------------------------------------------------------------------ members tab
const MembersTab = ({ sections }) => {
  const { notifySuccess, notifyError } = useNotification();
  const [filters, setFilters] = useState({ sectionId: '', status: '', search: '' });
  const [searchText, setSearchText] = useState('');
  const [members, setMembers] = useState(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [classToAdd, setClassToAdd] = useState('');
  const [addingOne, setAddingOne] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [fieldDefs, setFieldDefs] = useState([]);
  const [answers, setAnswers] = useState({});

  const load = useCallback(() => {
    libraryService.getMembers(filters)
      .then((r) => { setMembers(r.data || []); setError(false); })
      .catch((err) => { notifyError(`Could not load library members: ${err.message}`); setError(true); });
  }, [filters, notifyError]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { customFieldService.getApproved('LIBRARY_MEMBERSHIP').then((r) => setFieldDefs(r.data || [])).catch(() => {}); }, []);

  const addClass = async () => {
    if (!classToAdd) return;
    setBusy(true);
    try {
      const r = await libraryService.registerClass(classToAdd);
      notifySuccess(r.message);
      load();
    } catch (err) {
      notifyError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const addOne = async (e) => {
    e.preventDefault();
    if (!studentId) return;
    setBusy(true);
    try {
      const r = await libraryService.registerMember(studentId, answers);
      notifySuccess(r.message);
      setStudentId(''); setAnswers({}); setAddingOne(false);
      load();
    } catch (err) {
      notifyError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (row, status) => {
    try {
      await libraryService.setMemberStatus(row.id, status);
      setMembers((list) => list.map((m) => (m.id === row.id ? { ...m, status } : m)));
      notifySuccess(`${row.name}: ${status.toLowerCase()}`);
    } catch (err) {
      notifyError(err.message);
    }
  };

  const setAnswer = (key) => (e) => { const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value; setAnswers((a) => ({ ...a, [key]: v })); };

  const columns = [
    {
      header: 'Student',
      key: 'name',
      render: (v, r) => (
        <div className="flex items-center gap-2.5">
          {r.photo ? <img src={r.photo} alt="" className="w-8 h-8 rounded-full object-cover" /> : <span className="w-8 h-8 rounded-full bg-brand-100 dark:bg-brand-950 text-brand-600 font-bold text-xs flex items-center justify-center">{v.charAt(0)}</span>}
          <span className="font-bold text-slate-900 dark:text-white">{v}</span>
        </div>
      ),
      exportValue: (r) => r.name,
    },
    { header: 'Admission no. (card no.)', key: 'membershipNumber', render: (v) => <span className="font-mono font-bold">{v}</span> },
    { header: 'Class', key: 'className', render: (v) => v || '—', exportValue: (r) => r.className || '' },
    {
      header: 'Status',
      key: 'status',
      render: (v, r) => (
        <select value={v} onChange={(e) => changeStatus(r, e.target.value)} aria-label={`Status of ${r.name}`} className={`px-2 py-1 rounded-md text-[11px] font-bold border-0 ${STATUS_STYLE[v]}`}>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="EXPIRED">Expired</option>
        </select>
      ),
      exportValue: (r) => r.status,
    },
    { header: 'Joined', key: 'joinedAt', render: (v) => fmtDate(v), exportValue: (r) => fmtDate(r.joinedAt) },
  ];

  if (error && !members) return <ErrorState onRetry={load} />;

  return (
    <div className="space-y-6">
      <FormSection title="Add to the library" subtitle="The library number is the student's admission number — nothing new to type" icon={UserPlus}>
        <div className="flex flex-wrap items-end gap-3 text-xs">
          <label className="flex flex-col gap-1 font-semibold">A whole class
            <select value={classToAdd} onChange={(e) => setClassToAdd(e.target.value)} className={`${inputCls} min-w-56`}>
              <option value="">Choose a class…</option>
              {sections.map((s) => <option key={s.id} value={s.id}>{sectionLabel(s)}</option>)}
            </select>
          </label>
          <button type="button" onClick={addClass} disabled={!classToAdd || busy} className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-600 text-white font-bold rounded-xl disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />} Add the class
          </button>
          <span className="text-slate-400 pb-2">or</span>
          <button type="button" onClick={() => setAddingOne((v) => !v)} className="inline-flex items-center gap-1.5 px-4 py-2 font-bold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
            {addingOne ? <X className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />} {addingOne ? 'Cancel' : 'Add one student'}
          </button>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">Students already in the library are skipped. Only current (active) students are added.</p>

        {addingOne && (
          <form onSubmit={addOne} className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4 text-xs">
            <div className="max-w-md">
              <span className="block font-semibold mb-1">Student</span>
              <StudentPicker required value={studentId} onChange={(id) => setStudentId(id)} />
            </div>
            {fieldDefs.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {fieldDefs.map((f) => (
                  f.fieldType === 'SELECT' ? (
                    <label key={f.fieldKey} className="flex flex-col gap-1 font-semibold">{f.label}{f.required && ' *'}
                      <select required={f.required} value={answers[f.fieldKey] || ''} onChange={setAnswer(f.fieldKey)} className={inputCls}>
                        <option value="">Select…</option>
                        {(f.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    </label>
                  ) : f.fieldType === 'CHECKBOX' ? (
                    <label key={f.fieldKey} className="flex items-center gap-2 font-semibold pt-5">
                      <input type="checkbox" checked={!!answers[f.fieldKey]} onChange={setAnswer(f.fieldKey)} className="w-4 h-4 rounded" /> {f.label}{f.required && ' *'}
                    </label>
                  ) : f.fieldType === 'TEXTAREA' ? (
                    <label key={f.fieldKey} className="flex flex-col gap-1 font-semibold md:col-span-3">{f.label}{f.required && ' *'}
                      <textarea required={f.required} rows={2} value={answers[f.fieldKey] || ''} onChange={setAnswer(f.fieldKey)} className={inputCls} />
                    </label>
                  ) : (
                    <label key={f.fieldKey} className="flex flex-col gap-1 font-semibold">{f.label}{f.required && ' *'}
                      <input required={f.required} type={{ NUMBER: 'number', DATE: 'date', EMAIL: 'email', PHONE: 'tel' }[f.fieldType] || 'text'} value={answers[f.fieldKey] || ''} onChange={setAnswer(f.fieldKey)} className={inputCls} />
                    </label>
                  )
                ))}
              </div>
            )}
            <button type="submit" disabled={!studentId || busy} className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-600 text-white font-bold rounded-xl disabled:opacity-50">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />} Add to the library
            </button>
          </form>
        )}
      </FormSection>

      <FormSection title="Members" subtitle={members ? `${members.length} member${members.length === 1 ? '' : 's'}` : ''} icon={Users}>
        <div className="flex flex-wrap items-end gap-3 text-xs mb-4">
          <label className="flex flex-col gap-1 font-semibold">Class
            <select value={filters.sectionId} onChange={(e) => setFilters((f) => ({ ...f, sectionId: e.target.value }))} className={inputCls}>
              <option value="">All classes</option>
              {sections.map((s) => <option key={s.id} value={s.id}>{sectionLabel(s)}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 font-semibold">Status
            <select value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))} className={inputCls}>
              <option value="">All</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="EXPIRED">Expired</option>
            </select>
          </label>
          <form onSubmit={(e) => { e.preventDefault(); setFilters((f) => ({ ...f, search: searchText.trim() })); }} className="flex items-end gap-2">
            <label className="flex flex-col gap-1 font-semibold">Search
              <input value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Name or admission no." className={`${inputCls} w-56`} />
            </label>
            <button type="submit" className="p-2 rounded-lg border border-slate-200 dark:border-slate-700" aria-label="Search"><Search className="w-4 h-4" /></button>
          </form>
        </div>
        {!members
          ? <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-brand-600" /></div>
          : members.length
            ? <DataTable columns={columns} data={members} exportName="Library members" />
            : <p className="text-xs text-slate-500 py-6 text-center">No library members{filters.sectionId || filters.status || filters.search ? ' match these filters' : ' yet — add a class above'}.</p>}
      </FormSection>
    </div>
  );
};

// ------------------------------------------------------------------ cards tab
const CardsTab = ({ sections }) => {
  const { notifyError } = useNotification();
  const [mode, setMode] = useState('class');
  const [sectionId, setSectionId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [template, setTemplate] = useState('CLASSIC');

  useEffect(() => { settingsService.getSettings().then((r) => setTemplate(r.data?.idCardTemplate || 'CLASSIC')).catch(() => {}); }, []);

  const show = async () => {
    setLoading(true);
    try {
      const r = await libraryService.getCards(mode === 'class' ? { sectionId } : { studentId });
      setData(r.data);
    } catch (err) {
      notifyError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const style = TEMPLATE_STYLES[template] || TEMPLATE_STYLES.CLASSIC;
  const sheets = useMemo(() => {
    const cards = data?.cards || [];
    const out = [];
    for (let i = 0; i < cards.length; i += PER_SHEET) out.push(cards.slice(i, i + PER_SHEET));
    return out;
  }, [data]);

  return (
    <div className="space-y-6">
      <div className="no-print">
        <FormSection title="Print library cards" subtitle="ID-card size, 8 to an A4 sheet, in your ID card design. Only active members are printed." icon={CreditCard}>
          <div className="flex flex-wrap items-end gap-3 text-xs">
            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800">
              {[['class', 'A class'], ['student', 'One student']].map(([v, l]) => (
                <button key={v} type="button" onClick={() => { setMode(v); setData(null); }} className={`px-3 py-1.5 rounded-lg font-bold ${mode === v ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-300 shadow-sm' : 'text-slate-500'}`}>{l}</button>
              ))}
            </div>
            {mode === 'class' ? (
              <select value={sectionId} onChange={(e) => { setSectionId(e.target.value); setData(null); }} className={`${inputCls} min-w-56`} aria-label="Class">
                <option value="">Choose a class…</option>
                {sections.map((s) => <option key={s.id} value={s.id}>{sectionLabel(s)}</option>)}
              </select>
            ) : (
              <div className="min-w-72"><StudentPicker value={studentId} onChange={(id) => { setStudentId(id); setData(null); }} /></div>
            )}
            <button type="button" onClick={show} disabled={loading || (mode === 'class' ? !sectionId : !studentId)} className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-600 text-white font-bold rounded-xl disabled:opacity-50">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />} Show cards
            </button>
            {data?.cards?.length ? (
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-4 py-2 font-bold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                <Printer className="w-4 h-4" /> Print {data.cards.length} card{data.cards.length === 1 ? '' : 's'}
              </button>
            ) : null}
          </div>
        </FormSection>
      </div>

      {data && !data.cards.length && (
        <p className="no-print text-xs text-slate-500 text-center py-8">
          {mode === 'class' ? 'No active library members in this class. Add the class in the Members tab first.' : 'This student is not an active library member. Add them in the Members tab first.'}
        </p>
      )}

      {sheets.map((sheet, i) => (
        <div key={i} className="lib-sheet" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 85.6mm)', gap: '5mm', justifyContent: 'center', breakAfter: i < sheets.length - 1 ? 'page' : 'auto' }}>
          {sheet.map((c) => (
            <div key={c.id} style={{ outline: '1px dashed #cbd5e1', outlineOffset: '1.5mm' }}>
              <LibraryCard card={c} institution={data.institution} validUntil={data.validUntil} style={style} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};

export const StudentLibraryCardPage = () => {
  const [tab, setTab] = useState('members');
  const [sections, setSections] = useState([]);

  useEffect(() => {
    sectionService.getAll()
      .then((r) => setSections((r.data || []).slice().sort((a, b) => sectionLabel(a).localeCompare(sectionLabel(b)))))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Library Members &amp; Cards</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Who can borrow books, and their library cards. The library number is the student&apos;s admission number.</p>
        <div className="mt-4 inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800 text-xs">
          {[['members', 'Members', Users], ['cards', 'Print cards', CreditCard]].map(([v, l, Icon]) => (
            <button key={v} type="button" onClick={() => setTab(v)} className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-bold ${tab === v ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-300 shadow-sm' : 'text-slate-500'}`}>
              <Icon className="w-4 h-4" /> {l}
            </button>
          ))}
        </div>
      </div>
      {tab === 'members' ? <MembersTab sections={sections} /> : <CardsTab sections={sections} />}
    </div>
  );
};

export default StudentLibraryCardPage;
