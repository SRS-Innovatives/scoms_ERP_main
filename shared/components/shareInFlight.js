/**
 * Identical read-only requests made at the same moment share one network call.
 *
 * A page often asks for the same thing from two places at once (the top bar's badge and the
 * dashboard both want the student-leave list). The second asker now waits for the call that
 * is already on its way instead of sending another one. Only plain GETs are shared — never a
 * save, a payment or a file download — and nothing is kept once the answer arrives, so the
 * next request always fetches fresh. Each caller gets its own copy of the answer, so one page
 * changing its data cannot change another's.
 *
 *   export const apiCall = shareInFlight(request, () => localStorage.getItem('…token'));
 *   `whoFor` = whatever makes the same address mean different data (the signed-in token, the
 *   parent's chosen child) — part of the key, so two people never share an answer.
 */
const copy = (value) => {
  try {
    return typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
  } catch {
    return value;
  }
};

export function shareInFlight(call, whoFor = () => '') {
  const inFlight = new Map();
  return (endpoint, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase();
    const shareable = method === 'GET' && options.body === undefined && !options.responseType && !options._renewed && !options.signal;
    if (!shareable) return call(endpoint, options);

    const key = `${whoFor()}|${endpoint}|${JSON.stringify(options.headers || {})}`;
    let pending = inFlight.get(key);
    if (!pending) {
      pending = call(endpoint, options);
      inFlight.set(key, pending);
      // forget it as soon as it settles — no caching beyond the moment
      const forget = () => { if (inFlight.get(key) === pending) inFlight.delete(key); };
      pending.then(forget, forget);
    }
    return pending.then(copy);
  };
}

export default shareInFlight;
