import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export const ErrorState = ({ title = 'Failed to load data', message = 'An unexpected error occurred while fetching information.', onRetry }) => {
  return (
    <div className="glass-card p-10 rounded-2xl border border-danger-200 dark:border-danger-900 bg-danger-50/50 dark:bg-danger-950/20 text-center flex flex-col items-center justify-center my-6">
      <div className="p-3.5 rounded-full bg-danger-100 dark:bg-danger-900/60 text-danger-600 dark:text-danger-400 mb-3">
        <AlertTriangle className="w-8 h-8" />
      </div>
      <h4 className="text-base font-bold text-danger-900 dark:text-danger-100">{title}</h4>
      <p className="text-xs text-danger-700 dark:text-danger-300 max-w-md mt-1 mb-4 leading-relaxed">{message}</p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-danger-600 hover:bg-danger-700 rounded-xl transition-all shadow-sm"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Retry Operation</span>
        </button>
      )}
    </div>
  );
};

export default ErrorState;
