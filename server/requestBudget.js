// Bound unauthenticated traffic before token verification. Per process only.
function createBudget(limit = 60, capacity = 4096) {
  const counters = new Map();
  return function allow(req, now = Date.now()) {
    const ip = req.headers?.['x-vercel-forwarded-for'] || req.socket?.remoteAddress;
    if (!ip) return true;
    const minute = Math.floor(now / 60000);
    let row = counters.get(ip);
    if (!row || row.minute !== minute) {
      if (!row && counters.size >= capacity) counters.delete(counters.keys().next().value);
      row = { minute, count: 0 };
      counters.set(ip, row);
    }
    row.count++;
    if (row.count === limit + 1) console.warn('security.api_rate_limit');
    return row.count <= limit;
  };
}
module.exports = { createBudget };
