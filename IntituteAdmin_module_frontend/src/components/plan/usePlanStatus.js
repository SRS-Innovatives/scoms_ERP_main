// "Your plan" status (GET /plan), loaded once per page load and shared by the sidebar, the dashboard
// card, the Your Plan page and the admission screens. An institution without a plan gets { onPlan: false }
// and nothing plan-related is shown.
import { useEffect, useState } from 'react';
import apiCall from '../../services/api';

let cache = null;
let inflight = null;

const load = () => {
  if (cache) return Promise.resolve(cache);
  if (!inflight) {
    inflight = apiCall('/plan')
      .then((r) => { cache = r.data || { onPlan: false }; return cache; })
      .catch(() => ({ onPlan: false }))
      .finally(() => { inflight = null; });
  }
  return inflight;
};

export const refreshPlanStatus = () => { cache = null; return load(); };

export const usePlanStatus = () => {
  const [status, setStatus] = useState(cache);
  useEffect(() => {
    let alive = true;
    load().then((s) => { if (alive) setStatus(s); });
    return () => { alive = false; };
  }, []);
  return status;
};

export default usePlanStatus;
