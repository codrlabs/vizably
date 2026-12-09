/**
 * ScanRunner unit tests — mocked Puppeteer (no Chromium in CI).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ScanRunner = require('../services/scanRunner');

function createMockPuppeteer({ evaluateResult, evaluateError } = {}) {
  const page = {
    setBypassCSP: async () => {},
    goto: async () => {},
    waitForNetworkIdle: async () => {},
    addScriptTag: async () => {},
    evaluate: async () => {
      if (evaluateError) throw evaluateError;
      return evaluateResult ?? { violations: [], passes: [] };
    },
  };
  const browser = {
    newPage: async () => page,
    close: async () => {
      browser.closed = true;
    },
    closed: false,
  };
  return {
    page,
    browser,
    puppeteer: {
      launch: async () => browser,
    },
  };
}

test('run rejects SSRF failures before launching a browser', async () => {
  let launched = false;
  const runner = new ScanRunner({
    validate: () => ({ ok: false, reason: 'Private/loopback hosts are not allowed' }),
    puppeteer: {
      launch: async () => {
        launched = true;
        throw new Error('should not launch');
      },
    },
  });

  await assert.rejects(
    () => runner.run('http://localhost'),
    /SSRF validation failed/,
  );
  assert.equal(launched, false);
});

test('run navigates, injects axe, transforms, and closes the browser', async () => {
  const { puppeteer, browser, page } = createMockPuppeteer({
    evaluateResult: { violations: [{ id: 'contrast' }], passes: [] },
  });
  const calls = [];
  page.setBypassCSP = async () => { calls.push('bypass'); };
  page.goto = async (url, opts) => {
    calls.push(['goto', url, opts.waitUntil]);
  };
  page.addScriptTag = async ({ content }) => {
    calls.push(['script', content]);
  };

  const runner = new ScanRunner({
    puppeteer,
    axe: { source: '/* axe-source */' },
    transform: (raw) => ({
      problems: { visualAccessibility: [{ id: raw.violations[0].id }] },
      whatsGood: [],
    }),
    validate: () => ({ ok: true, url: new URL('https://example.com') }),
  });

  const result = await runner.run('https://example.com');

  assert.deepEqual(result.problems.visualAccessibility, [{ id: 'contrast' }]);
  assert.equal(browser.closed, true);
  assert.ok(calls.includes('bypass'));
  assert.deepEqual(calls.find((c) => Array.isArray(c) && c[0] === 'goto'), [
    'goto',
    'https://example.com',
    'domcontentloaded',
  ]);
  assert.deepEqual(calls.find((c) => Array.isArray(c) && c[0] === 'script'), [
    'script',
    '/* axe-source */',
  ]);
});

test('run asks axe for violations and incomplete, keeping rule titles without per-node payloads', async () => {
  const { puppeteer, browser, page } = createMockPuppeteer();
  let axeCall = null;
  page.evaluate = async (fn) => {
    const vm = require('node:vm');
    const fakeAxe = {
      run: (...args) => {
        axeCall = args;
        const callback = args[args.length - 1];
        callback(null, { violations: [], passes: [], incomplete: [] });
      },
    };
    await vm.runInNewContext(`(${fn.toString()})()`, {
      axe: fakeAxe,
      document: {},
      Promise,
    });
    return { violations: [], passes: [], incomplete: [] };
  };

  const runner = new ScanRunner({
    puppeteer,
    axe: { source: '/* axe-source */' },
    transform: (raw) => ({ problems: {}, whatsGood: [] }),
    validate: () => ({ ok: true, url: new URL('https://example.com') }),
  });
  await runner.run('https://example.com');

  assert.ok(axeCall, 'axe.run was invoked');
  // The options object is built inside the vm sandbox, so its prototype chain
  // differs from this realm — compare fields, not deepStrictEqual.
  const options = JSON.parse(JSON.stringify(axeCall[1]));
  assert.deepEqual(options, { resultTypes: ['violations', 'incomplete'] });
  assert.equal(browser.closed, true);
});

test('run returns null and still closes the browser when evaluate fails', async () => {
  const { puppeteer, browser } = createMockPuppeteer({
    evaluateError: new Error('axe blew up'),
  });
  const runner = new ScanRunner({
    puppeteer,
    axe: { source: '/* axe */' },
    transform: () => ({ problems: {}, whatsGood: [] }),
    validate: () => ({ ok: true, url: new URL('https://example.com') }),
  });

  const result = await runner.run('https://example.com');
  assert.equal(result, null);
  assert.equal(browser.closed, true);
});

test('getResults delegates to run', async () => {
  const runner = new ScanRunner({
    validate: () => ({ ok: false, reason: 'bad' }),
  });
  await assert.rejects(() => runner.getResults('http://127.0.0.1'), /SSRF/);
});

test('importing scanRunner does not pull in puppeteer', () => {
  // Vercel traces static requires into the function bundle, and puppeteer
  // carries its own Chromium download. A top-level require here would blow
  // the 250MB limit even though the serverless path never uses it.
  const { execFileSync } = require('node:child_process');
  const script = `
    const path = require('path');
    require('./services/scanRunner');
    const marker = path.sep + 'node_modules' + path.sep + 'puppeteer' + path.sep;
    const loaded = Object.keys(require.cache).some((p) => p.includes(marker));
    console.log(loaded ? 'LOADED' : 'NOT_LOADED');
  `;
  const out = execFileSync(process.execPath, ['-e', script], {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8',
  });

  assert.match(out, /NOT_LOADED/);
});

test('run emits one structured log line per scan (ok and error)', async (t) => {
  const lines = [];
  t.mock.method(console, 'log', (l) => lines.push(JSON.parse(l)));
  t.mock.method(console, 'error', (l) => lines.push(JSON.parse(l)));

  const ok = new ScanRunner({
    puppeteer: createMockPuppeteer().puppeteer,
    axe: { source: '' },
    transform: () => ({ problems: { visualAccessibility: [{}, {}], multimedia: [{}] }, whatsGood: [] }),
    validate: () => ({ ok: true }),
  });
  await ok.run('https://example.com');

  const err = new Error('boom');
  err.name = 'TimeoutError';
  const bad = new ScanRunner({
    puppeteer: createMockPuppeteer({ evaluateError: err }).puppeteer,
    axe: { source: '' },
    validate: () => ({ ok: true }),
  });
  await bad.run('https://example.com');

  assert.equal(lines.length, 2);
  assert.equal(lines[0].event, 'scan');
  assert.equal(lines[0].outcome, 'ok');
  assert.deepEqual(lines[0].violations, { visualAccessibility: 2, multimedia: 1 });
  assert.equal(lines[0].totalViolations, 3);
  assert.equal(typeof lines[0].durationMs, 'number');
  assert.equal(lines[1].outcome, 'error');
  assert.equal(lines[1].errorClass, 'TimeoutError');
  assert.equal(lines[1].url, 'https://example.com/');
});

test('scan log keeps origin + path only, in the url and in error text', async (t) => {
  const lines = [];
  t.mock.method(console, 'log', (l) => lines.push(JSON.parse(l)));
  t.mock.method(console, 'error', (l) => lines.push(JSON.parse(l)));
  const secretUrl = 'https://user:pw@example.com/reset?token=s3cret#frag';

  const ok = new ScanRunner({
    puppeteer: createMockPuppeteer().puppeteer,
    axe: { source: '' },
    transform: () => ({ problems: {}, whatsGood: [] }),
    validate: () => ({ ok: true }),
  });
  await ok.run(secretUrl);

  // Puppeteer navigation errors quote the URL they failed on.
  const navErr = new Error(`net::ERR_NAME_NOT_RESOLVED at ${secretUrl}`);
  const bad = new ScanRunner({
    puppeteer: createMockPuppeteer({ evaluateError: navErr }).puppeteer,
    axe: { source: '' },
    validate: () => ({ ok: true }),
  });
  await bad.run(secretUrl);

  assert.equal(lines[0].url, 'https://example.com/reset');
  assert.equal(lines[1].url, 'https://example.com/reset');
  assert.equal(lines[1].error, 'net::ERR_NAME_NOT_RESOLVED at https://example.com/reset');
  for (const line of lines) {
    assert.doesNotMatch(JSON.stringify(line), /s3cret|frag|user:pw/);
  }
});
