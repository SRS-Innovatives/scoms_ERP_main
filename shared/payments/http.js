/**
 * Calls to the payment gateways: a time limit, JSON in / out, and errors that never carry a secret.
 * `GatewayError.userMessage` is safe to show; `.message` (for the log) has the gateway's own text.
 */
class GatewayError extends Error {
  constructor(message, { status = null, userMessage = null, body = null } = {}) {
    super(message);
    this.name = 'GatewayError';
    this.status = status;
    this.body = body;
    this.userMessage = userMessage || 'The payment gateway is not responding right now. Please try again in a few minutes.';
  }
}

const TIMEOUT_MS = 20000;

/** → { status, ok, data } — data is the parsed JSON (or { raw } when the reply is not JSON). */
const call = async (url, { method = 'GET', headers = {}, body, form, timeoutMs = TIMEOUT_MS } = {}) => {
  const h = { Accept: 'application/json', ...headers };
  let payload;
  if (form) {
    h['Content-Type'] = 'application/x-www-form-urlencoded';
    payload = new URLSearchParams(form).toString();
  } else if (body !== undefined) {
    h['Content-Type'] = h['Content-Type'] || 'application/json';
    payload = typeof body === 'string' ? body : JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, { method, headers: h, body: payload, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new GatewayError(`${method} ${new URL(url).host}: ${err.name === 'TimeoutError' ? 'timed out' : err.message}`);
  }
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text.slice(0, 500) }; }
  return { status: res.status, ok: res.ok, data };
};

const toPaise = (rupees) => Math.round(Number(rupees) * 100);

module.exports = { call, GatewayError, toPaise };
