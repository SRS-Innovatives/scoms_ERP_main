import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import FormSection from '../../components/common/FormSection';
import { useNotification } from '../../context/NotificationContext';
import { useInstitution } from '../../context/InstitutionContext';
import { Building2, Save, MapPin, Loader2, ImagePlus, Trash2, Upload } from 'lucide-react';
import institutionProfileService from '../../services/institutionProfileService';

const EMPTY_FORM = {
  affiliation: '', board: '', university: '', principalName: '', establishedYear: '',
  address: '', city: '', district: '', state: '', pincode: '', phone: '', email: '', website: '',
};

// Same rules as the server (institutionProfileController): PNG / JPG / WebP, at most 2 MB
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

const initialsOf = (name) => String(name || 'S').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

const INPUT = 'w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium focus:outline-none focus:ring-2 focus:ring-brand-500/40';
const LABEL = 'block font-semibold text-slate-700 dark:text-slate-300 mb-1';

/**
 * Institute Profile. Every "Complete your profile" button on the dashboard opens this page at its own field
 * (?focus=logo | address | phone | email | website) — each one must have a field here.
 */
export const InstituteProfilePage = () => {
  const { notifySuccess, notifyError } = useNotification();
  const { institution, loading, refetch } = useInstitution();
  const [searchParams] = useSearchParams();
  const [formData, setFormData] = useState(EMPTY_FORM);
  // undefined = logo unchanged · a data URI = new logo chosen · null = remove the logo
  const [logoChange, setLogoChange] = useState(undefined);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    if (institution) {
      setFormData({
        affiliation: institution.affiliation || '',
        board: institution.board || '',
        university: institution.university || '',
        principalName: institution.principalName || '',
        establishedYear: institution.establishedYear || '',
        address: institution.address || '',
        city: institution.city || '',
        district: institution.district || '',
        state: institution.state || '',
        pincode: institution.pincode || '',
        phone: institution.phone || '',
        email: institution.email || '',
        website: institution.website || '',
      });
    }
  }, [institution]);

  // opened from a dashboard button: scroll to that field and put the cursor in it
  const focusKey = searchParams.get('focus');
  useEffect(() => {
    if (loading || !focusKey) return undefined;
    const timer = setTimeout(() => {
      const el = document.getElementById(`profile-${focusKey}`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.focus({ preventScroll: true });
    }, 150);
    return () => clearTimeout(timer);
  }, [loading, focusKey]);

  const pickLogo = (file) => {
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) { notifyError('Choose a PNG, JPG or WebP image for the logo.'); return; }
    if (file.size > MAX_LOGO_BYTES) { notifyError('The logo must be 2 MB or smaller.'); return; }
    const reader = new FileReader();
    reader.onload = () => setLogoChange(reader.result);
    reader.onerror = () => notifyError('Could not read that file. Try another image.');
    reader.readAsDataURL(file);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await institutionProfileService.updateProfile(logoChange === undefined ? formData : { ...formData, logo: logoChange });
      await refetch();
      setLogoChange(undefined);
      notifySuccess('Institute profile details updated successfully!', 'Saved');
    } catch (err) {
      notifyError(`Failed to save profile: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;
  }

  const field = (key) => ({
    id: `profile-${key}`,
    value: formData[key],
    onChange: (e) => setFormData({ ...formData, [key]: e.target.value }),
  });

  const shownLogo = logoChange === undefined ? institution?.logo : logoChange;

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Institute Profile Setup</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Logo, contact and affiliation details printed on receipts, hall tickets & certificates</p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="flex items-center gap-2 px-5 py-2.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl font-semibold text-xs shadow-sm transition-all disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Saving...' : 'Save Changes'}</span>
        </button>
      </div>

      <FormSection title="Institution Logo" subtitle="Shown on the dashboard, receipts, ID cards, report cards and certificates" icon={ImagePlus}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 text-xs">
          <div className="w-24 h-24 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0">
            {shownLogo ? (
              <img src={shownLogo} alt={`${institution?.name || 'Institution'} logo`} className="w-full h-full object-contain p-2" />
            ) : (
              <span className="text-3xl font-black text-brand-600" aria-hidden="true">{initialsOf(institution?.name)}</span>
            )}
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <button
                id="profile-logo"
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800 font-semibold hover:bg-brand-100 dark:hover:bg-brand-900/50 focus:outline-none focus:ring-2 focus:ring-brand-500/40"
              >
                <Upload className="w-4 h-4" />{shownLogo ? 'Change logo' : 'Upload logo'}
              </button>
              {shownLogo && (
                <button
                  type="button"
                  onClick={() => setLogoChange(null)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold hover:bg-red-50 hover:text-red-600 hover:border-red-200 dark:hover:bg-red-900/20"
                >
                  <Trash2 className="w-4 h-4" />Remove
                </button>
              )}
              {logoChange !== undefined && (
                <button type="button" onClick={() => setLogoChange(undefined)} className="px-3 py-2 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 font-semibold">
                  Undo
                </button>
              )}
            </div>
            <p className="text-slate-500 dark:text-slate-400">PNG, JPG or WebP, up to 2 MB. A square image with a plain background looks best.</p>
            {logoChange !== undefined && (
              <p className="font-semibold text-amber-600 dark:text-amber-400">{logoChange ? 'New logo chosen' : 'Logo will be removed'} — press Save Changes to keep it.</p>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => { pickLogo(e.target.files?.[0]); e.target.value = ''; }}
          />
        </div>
      </FormSection>

      <FormSection title="General Information" subtitle="Institution name & code are managed by SCOMS Platform Admin" icon={Building2}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div>
            <label className={LABEL}>Institution Name (Read-Only)</label>
            <input type="text" disabled value={institution?.name || ''} className="w-full p-2.5 bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-500" />
          </div>
          <div>
            <label className={LABEL}>Institution Code (Read-Only)</label>
            <input type="text" disabled value={institution?.code || ''} className="w-full p-2.5 bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-500" />
          </div>
          <div>
            <label htmlFor="profile-principalName" className={LABEL}>Principal / Head Name</label>
            <input type="text" {...field('principalName')} className={INPUT} />
          </div>
          <div>
            <label htmlFor="profile-board" className={LABEL}>Board</label>
            <input type="text" placeholder="e.g. CBSE, State Board" {...field('board')} className={INPUT} />
          </div>
          <div>
            <label htmlFor="profile-affiliation" className={LABEL}>Affiliation</label>
            <input type="text" placeholder="e.g. affiliation number" {...field('affiliation')} className={INPUT} />
          </div>
          <div>
            <label htmlFor="profile-university" className={LABEL}>University (colleges)</label>
            <input type="text" {...field('university')} className={INPUT} />
          </div>
          <div>
            <label htmlFor="profile-establishedYear" className={LABEL}>Established Year</label>
            <input type="number" {...field('establishedYear')} className={INPUT} />
          </div>
        </div>
      </FormSection>

      <FormSection title="Contact & Location Details" subtitle="Official address for communication and printed documents" icon={MapPin}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="md:col-span-2">
            <label htmlFor="profile-address" className={LABEL}>Campus Address</label>
            <input type="text" {...field('address')} className={INPUT} />
          </div>
          <div>
            <label htmlFor="profile-city" className={LABEL}>City</label>
            <input type="text" {...field('city')} className={INPUT} />
          </div>
          <div>
            <label htmlFor="profile-district" className={LABEL}>District</label>
            <input type="text" {...field('district')} className={INPUT} />
          </div>
          <div>
            <label htmlFor="profile-state" className={LABEL}>State</label>
            <input type="text" {...field('state')} className={INPUT} />
          </div>
          <div>
            <label htmlFor="profile-pincode" className={LABEL}>Pincode</label>
            <input type="text" {...field('pincode')} className={INPUT} />
          </div>
          <div>
            <label htmlFor="profile-phone" className={LABEL}>Phone Number</label>
            <input type="text" {...field('phone')} className={INPUT} />
          </div>
          <div>
            <label htmlFor="profile-email" className={LABEL}>Official Email</label>
            <input type="email" {...field('email')} className={INPUT} />
          </div>
          <div>
            <label htmlFor="profile-website" className={LABEL}>Official Website</label>
            <input type="text" {...field('website')} className={INPUT} />
          </div>
        </div>
      </FormSection>
    </form>
  );
};

export default InstituteProfilePage;
