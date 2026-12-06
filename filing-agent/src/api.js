// Outbound-only client for Xproflow's filing server (TLS; the agent opens no ports). The device credential goes in
// X-PP-Device: Azure can replace the Authorization header on its way in.
const { validateServer } = require('./config');

class ApiError extends Error {
  constructor(status, code) {
    super(`api_${status}_${code}`);
    this.status = status;
    this.code = code;
  }
}

function createApi(server, token) {
  const origin = validateServer(server);
  return async function call(pathname, body) {
    const res = await fetch(`${origin}${pathname}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'X-PP-Device': token } : {}) },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(30000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, data.code || 'request_failed');
    return data;
  };
}

module.exports = { createApi, ApiError };
