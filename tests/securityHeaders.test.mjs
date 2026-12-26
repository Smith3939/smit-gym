import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
test('all routes restrict framing while allowing the same-origin Firebase iframe', () => {
  const rule = require('../vercel.json').headers.find(h => h.source === '/(.*)');
  const headers = Object.fromEntries(rule.headers.map(h => [h.key,h.value]));
  assert.match(headers['Content-Security-Policy'], /frame-ancestors 'self'/);
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['X-Frame-Options'], 'SAMEORIGIN');
});
for (const name of ['claude','phoneDiscovery']) {
  test(name + ' rejects cross-site browser posts before processing data', async () => {
    const handler = require('../api/' + name);
    const res = {setHeader(){}, status(code){this.code=code;return this}, json(){}};
    await handler({method:'POST',headers:{'sec-fetch-site':'cross-site'}},res);
    assert.equal(res.code,403);
  });
}
test('request budgets isolate addresses and reset each minute', () => {
  const allow = require('../server/requestBudget').createBudget(2);
  const req = ip => ({headers:{'x-vercel-forwarded-for':ip}});
  assert.ok(allow(req('a'),0));
  assert.ok(allow(req('a'),10));
  assert.equal(allow(req('a'),20),false);
  assert.ok(allow(req('b'),30));
  assert.ok(allow(req('a'),60000));
});
