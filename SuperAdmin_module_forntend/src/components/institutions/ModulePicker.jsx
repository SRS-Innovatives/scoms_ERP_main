import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

/**
 * Tick-list of modules and, inside each, its sub-modules — used by the plan editor.
 *   catalog          [{ key, label, description }] (modules catalog)
 *   featureCatalog   { [moduleKey]: { core, features: [{ key, label, description }] } }
 *   modules          module keys ticked
 *   disabledFeatures sub-module keys switched OFF (of ticked modules)
 *   onChange({ modules, disabledFeatures })
 */
export const ModulePicker = ({ catalog = [], featureCatalog = {}, modules = [], disabledFeatures = [], onChange }) => {
  const [open, setOpen] = useState({});
  const set = (next) => onChange({ modules, disabledFeatures, ...next });
  const toggleModule = (key) => set({ modules: modules.includes(key) ? modules.filter((m) => m !== key) : [...modules, key] });
  const toggleFeature = (key) => set({ disabledFeatures: disabledFeatures.includes(key) ? disabledFeatures.filter((k) => k !== key) : [...disabledFeatures, key] });

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold text-slate-600 dark:text-slate-300">{modules.length} of {catalog.length} modules</span>
        <span className="flex gap-3 font-semibold">
          <button type="button" onClick={() => set({ modules: catalog.map((m) => m.key), disabledFeatures: [] })} className="text-indigo-600">All</button>
          <button type="button" onClick={() => set({ modules: [], disabledFeatures: [] })} className="text-slate-500">None</button>
        </span>
      </div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {catalog.map((m) => {
          const on = modules.includes(m.key);
          const features = featureCatalog[m.key]?.features || [];
          const offCount = features.filter((f) => disabledFeatures.includes(f.key)).length;
          return (
            <div key={m.key} className={`rounded-xl border p-2.5 text-xs ${on ? 'border-emerald-300 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/20' : 'border-slate-200 dark:border-slate-800'}`}>
              <div className="flex items-start gap-2">
                <input type="checkbox" checked={on} onChange={() => toggleModule(m.key)} className="mt-0.5 h-4 w-4 rounded text-emerald-600" aria-label={m.label} />
                <button type="button" onClick={() => toggleModule(m.key)} className="flex-1 text-left">
                  <span className="block font-bold text-slate-800 dark:text-slate-100">{m.label}</span>
                  {features.length > 0 && on && <span className="block text-[10px] text-slate-500">{features.length - offCount} of {features.length} sub-modules on</span>}
                </button>
                {features.length > 0 && on && (
                  <button type="button" onClick={() => setOpen((p) => ({ ...p, [m.key]: !p[m.key] }))} className="text-slate-400" aria-label="Sub-modules">
                    {open[m.key] ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>
                )}
              </div>
              {open[m.key] && on && (
                <div className="mt-2 space-y-1 border-t border-slate-200 pt-2 dark:border-slate-800">
                  {features.map((f) => (
                    <label key={f.key} className="flex cursor-pointer items-start gap-2 rounded-md p-1 hover:bg-white dark:hover:bg-slate-800">
                      <input type="checkbox" checked={!disabledFeatures.includes(f.key)} onChange={() => toggleFeature(f.key)} className="mt-0.5 h-3.5 w-3.5 rounded text-emerald-600" />
                      <span><span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">{f.label}</span><span className="block text-[10px] text-slate-500">{f.description}</span></span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default ModulePicker;
