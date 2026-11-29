import React from 'react';

export const FormInput = ({ label, type = 'text', value, onChange, placeholder, required = false, error, helpText }) => {
  return (
    <div className="w-full">
      {label && (
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
          {label} {required && <span className="text-danger-500">*</span>}
        </label>
      )}
      <input
        type={type}
        required={required}
        value={value}
        onChange={(e) => onChange && onChange(e.target.value)}
        placeholder={placeholder}
        className={`w-full px-3.5 py-2.5 text-xs bg-slate-50 dark:bg-slate-800 border rounded-xl focus:outline-none focus:ring-2 transition-all text-slate-800 dark:text-slate-200 placeholder-slate-400 ${
          error
            ? 'border-danger-400 focus:ring-danger-500/20'
            : 'border-slate-200 dark:border-slate-700 focus:ring-brand-500/20 focus:border-brand-500'
        }`}
      />
      {error && <p className="text-[11px] font-semibold text-danger-500 mt-1">{error}</p>}
      {helpText && !error && <p className="text-[10px] text-slate-400 mt-1">{helpText}</p>}
    </div>
  );
};

export default FormInput;
