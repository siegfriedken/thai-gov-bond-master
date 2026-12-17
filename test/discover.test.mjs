import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discovery, sourceReader } from '../tools/discover.mjs';

const html = body => new Response(body, { headers: { 'Content-Type': 'text/html' } });
const raw = JSON.parse(readFileSync(new URL('../data/bonds.json', import.meta.url)));
const sheet = '<a href="/content/dam/bot/calendar/2569-IntandRedeemSchedule_Th.xlsx">XI</a>';

test('new official symbols are pending and ThaiBMA restricted routes are not requested', async () => {
  const unknown = 'RBP39XA';
  const fetcher = async url => {
    assert.ok(!url.hostname.endsWith('thaibma.or.th'));
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /private/');
    if (url.pathname === '/th/press-conference') {
      return html('<a href="/th/press-conference/9020">ออมพลัส</a><a href="/th/mobile-press-conference/9020">ออมพลัส</a>');
    }
    if (url.pathname.endsWith('/9020')) return html('<p>' + unknown + ' RBP36DA</p>');
    if (url.pathname.endsWith('payment-services.html')) return html(sheet);
    if (url.pathname.endsWith('.xlsx')) return new Response(new Uint8Array([80, 75, 3, 4]));
    return html('<p>RBP36DA</p>');
  };
  const result = await discovery(raw, fetcher);
  assert.equal(result.status, 'complete');
  assert.equal(result.announcements.length, 1);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].status, 'unverified');
  assert.equal(result.calendarFiles.length, 1);
  assert.match(result.calendarFiles[0].hash, /^[0-9a-f]{64}$/);
});

test('quiet or failed public feeds are partial and redirect respects source access limits', async () => {
  const result = await discovery(raw, async url => {
    if (url.hostname.endsWith('bot.or.th')) return new Response('unavailable', { status: 503 });
    if (url.pathname === '/robots.txt') return new Response('User-agent: *');
    return html('<html></html>');
  });
  assert.equal(result.status, 'partial');
  assert.equal(result.candidates.length, 0);
  assert.equal(result.errors.length, 4);
  const made = [];
  const blocked = sourceReader(async url => {
    made.push(url.pathname);
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /restricted\nAllow: /restricted/public$');
    return new Response(null, { status:302, headers:{Location:'/restricted/private'} });
  });
  await assert.rejects(() => blocked('https://www.bot.or.th/open'), /robots.txt disallows/);
  assert.deepEqual(made, ['/robots.txt','/open']);
});

test('PDMO sign-in redirect holds attachment evidence without blocking public feeds', async () => {
  const attachment = 'https://apiwebcenter.pdmo.go.th/files/terms.pdf';
  const visited = [];
  const result = await discovery(raw, async url => {
    visited.push(url.href);
    if (url.hostname === 'apiwebcenter.pdmo.go.th') {
      assert.equal(url.pathname, '/robots.txt');
      return new Response(null, { status: 302, headers: { location: '/login' } });
    }
    if (url.pathname === '/robots.txt') return new Response('User-agent: *');
    if (url.pathname === '/th/press-conference') {
      return html('<a href="/th/press-conference/9020">ออมพลัส</a>');
    }
    if (url.pathname.endsWith('/9020')) {
      return html('<p>RBP39XA</p><a href="' + attachment + '">หนังสือชี้ชวน</a>');
    }
    if (url.pathname.endsWith('payment-services.html')) return html(sheet);
    if (url.pathname.endsWith('.xlsx')) return new Response(new Uint8Array([80, 75, 3, 4]));
    return html('<p>RBP36DA</p>');
  });
  assert.equal(result.status, 'complete');
  assert.equal(result.sources[attachment].status, 'restricted');
  assert.equal(result.candidates[0].symbol, 'RBP39XA');
  assert.ok(!result.documents.some(document => document.url === attachment));
  assert.ok(!visited.includes(attachment));
});

test('PDMO view count changes do not signal a revision but coupon and attachment changes do', async () => {
  const url = 'https://www.pdmo.go.th/th/press-conference/9020';
  async function check(views, rate, attachment) {
    const result = await discovery(raw, async address => {
      if (address.href === url) {
        return html('<main><h1>ออมพลัส</h1><time>11 ธันวาคม 2569</time>' +
          '<svg class="lucide lucide-eye text-secondary"><path d="M2 1"></path></svg><span class="ms-2">' +
          views + '</span><p>RBP39XA ' + rate + '%</p><a href="/files/' + attachment + '">ประกาศ</a></main>');
      }
      if (address.pathname === '/th/press-conference') return html('<a href="' + url + '">ออมพลัส</a>');
      return html('<main>Official source</main>');
    }, { deep:false, robots:false });
    const document = result.documents.find(row => row.url === url);
    return { notice:document.hash, facts:document.facts, raw:result.sources[url].hash };
  }
  const baseline = await check('999', '2.80', 'terms.pdf');
  const visited = await check('1,000', '2.80', 'terms.pdf');
  assert.equal(baseline.notice, visited.notice);
  assert.deepEqual(baseline.facts, visited.facts);
  assert.deepEqual(baseline.facts.symbols,['RBP39XA']);
  assert.ok(baseline.facts.numbers.includes('2.80'));
  assert.ok(!baseline.facts.numbers.includes('999'));
  assert.deepEqual(baseline.facts.attachments,['https://www.pdmo.go.th/files/terms.pdf']);
  assert.notEqual(baseline.raw, visited.raw);
  assert.notEqual(baseline.notice, (await check('1,000', '2.85', 'terms.pdf')).notice);
  assert.notEqual(baseline.notice, (await check('1,000', '2.80', 'amended.pdf')).notice);
});
