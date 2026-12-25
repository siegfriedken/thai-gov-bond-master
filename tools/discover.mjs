import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { validateCatalog } from '../site/catalog.mjs';

const PDMO = 'https://www.pdmo.go.th';
const BOT = 'https://www.bot.or.th/th/our-services/bond-and-debt-securities-services/Debt-Securities-Sales-to-Individuals.html';
const BOT_PAYMENT = 'https://www.bot.or.th/th/our-services/bond-and-debt-securities-services/bond-interest-and-principal-payment-services.html';
const BOT_HOLIDAY = 'https://www.bot.or.th/th/financial-institutions-holiday.html';
const THAIBMA_POLICY = 'https://ibondx.thaibma.or.th/EN/Shared/Term.aspx';
const allowed = ['bot.or.th', 'pdmo.go.th'];
export const fingerprint = body => createHash('sha256').update(body).digest('hex');
const PDMO_LIST = PDMO + '/th/press-conference';
const SYMBOL = /\b(?:RBP|SBST|SB[A-Z]?)[0-9][A-Z0-9]{2,8}\b/g;

function plain(html) {
  return html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ').replace(/\s+/g, ' ');
}
function linksFrom(html, base) {
  return [...html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .map(match => {
      try { return { url: new URL(match[1], base), title: plain(match[2]).trim() }; }
      catch { return null; }
    }).filter(Boolean);
}
const symbolsFrom = html => new Set(plain(html).match(SYMBOL) ?? []);
const inDomain = (host, domain) => host === domain || host.endsWith('.' + domain);

function allowedByRobots(text, pathname) {
  const groups = [];
  let group;
  for (const line of text.split(/\r?\n/)) {
    const match = /^(user-agent|allow|disallow):\s*([^#]*)/i.exec(line.trim());
    if (!match) continue;
    const field = match[1].toLowerCase(), value = match[2].trim();
    if (field === 'user-agent') {
      if (!group || group.rules.length) groups.push(group = { names: [], rules: [] });
      group.names.push(value.toLowerCase());
    } else if (group && value) group.rules.push({ field, value });
  }
  const specific = groups.filter(item => item.names.some(name => name !== '*' && 'thaigovbondcalculator'.startsWith(name)));
  const matching = (specific.length ? specific : groups.filter(item => item.names.includes('*'))).flatMap(item => item.rules);
  const matches = matching.filter(({value}) => {
    const anchored = value.endsWith('$');
    const pattern = anchored ? value.slice(0, -1) : value;
    const expression = pattern.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : '');
    return new RegExp('^' + expression).test(pathname);
  }).sort((a, b) => b.value.length - a.value.length || (a.field === 'allow' ? -1 : 1));
  return matches[0]?.field !== 'disallow';
}

export function sourceReader(fetcher = fetch, readRobots = true) {
  const robots = new Map(), reads = new Map();
  const request = async url => {
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(7000),
          headers: { 'User-Agent': 'ThaiGovBondCalculator/4.1.1 (official announcement checker)' } });
        if (attempt === 0 && [502, 503, 504].includes(response.status)) { await response.body?.cancel(); continue; }
        return response;
      } catch (error) {
        if (attempt !== 0 || !['TimeoutError', 'AbortError', 'TypeError'].includes(error.name)) throw error;
      }
    }
  };
  async function policy(url) {
    if (!readRobots) return;
    if (!robots.has(url.origin)) robots.set(url.origin, (async () => {
      const response = await request(new URL('/robots.txt', url));
      if (response.status === 404 || response.status === 410) return '';
      const location = response.headers.get('location');
      if ([301, 302, 303, 307, 308].includes(response.status) && location) {
        const redirect = new URL(location, url);
        if (redirect.origin === url.origin && /^\/login\/?$/.test(redirect.pathname)) {
          throw Object.assign(new Error('The source redirects robots.txt to sign-in'), { code: 'SIGN_IN_REQUIRED' });
        }
      }
      if (!response.ok || /text\/html/i.test(response.headers.get('content-type') ?? '')) {
        throw new Error('robots.txt could not be verified (HTTP ' + response.status + ')');
      }
      return (await response.text()).slice(0, 512000);
    })());
    if (!allowedByRobots(await robots.get(url.origin), url.pathname + url.search)) throw new Error('robots.txt disallows this path');
  }
  async function read(address, kind) {
    let url = new URL(address);
    for (let hop = 0; hop < 4; hop++) {
      if (url.protocol !== 'https:' || url.username || url.password || !allowed.some(host => inDomain(url.hostname, host))) {
        throw new Error('Source is outside the permitted domains');
      }
      await policy(url);
      const response = await request(url);
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const redirect = response.headers.get('location');
        if (!redirect) throw new Error('Missing redirect destination');
        url = new URL(redirect, url);
        continue;
      }
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const type = response.headers.get('content-type') ?? '';
      if (kind === 'html' && type && !type.toLowerCase().startsWith('text/html')) throw new Error('Unexpected file type');
      const max = kind === 'html' ? 3_000_000 : 8_000_000;
      if (Number(response.headers.get('content-length')) > max) throw new Error('Source exceeds size limit');
      const chunks = [];
      let size = 0;
      for await (const part of response.body) {
        size += part.byteLength;
        if (size > max) throw new Error('Source exceeds size limit');
        chunks.push(Buffer.from(part));
      }
      const body = Buffer.concat(chunks);
      if (kind === 'pdf' && !body.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('Invalid PDF document');
      if (kind === 'xlsx' && !body.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4]))) throw new Error('Invalid XLSX document');
      return { body, url: url.href, hash: fingerprint(body), kind, lastChecked: new Date().toISOString() };
    }
    throw new Error('Too many source redirects');
  }
  return (url, kind = 'html') => {
    if (!reads.has(url)) reads.set(url, read(url, kind));
    return reads.get(url);
  };
}

export async function discovery(master, fetcher = fetch, config = {}) {
  const catalog = validateCatalog(master);
  const deep = config.deep !== false;
  const known = new Set(catalog.series.map(row => row.symbol));
  const prior = new Set(catalog.series.flatMap(row => row.sources));
  const candidates = new Map(), errors = [], announcements = [], documents = [], calendarFiles = [];
  const sources = {};
  const readSource = config.reader ?? sourceReader(fetcher, config.robots !== false);
  async function read(url, kind) {
    try {
      const entry = await readSource(url, kind);
      sources[url] = { status: 'ok', hash: entry.hash, lastChecked: entry.lastChecked };
      return entry;
    } catch (error) {
      // A PDMO notice can be monitored from its public page. An attachment
      // requiring sign-in is unavailable as automatic evidence for its terms.
      const restrictedAttachment = kind === 'pdf' && inDomain(new URL(url).hostname, 'pdmo.go.th') &&
        error.code === 'SIGN_IN_REQUIRED';
      if (!restrictedAttachment) errors.push({ url, error: error.message });
      sources[url] = {
        status: restrictedAttachment ? 'restricted' : 'unavailable',
        lastChecked: new Date().toISOString(),
        reason: error.message
      };
      return null;
    }
  }
  const collect = (html, url) => {
    for (const symbol of symbolsFrom(html)) {
      if (known.has(symbol)) continue;
      if (!candidates.has(symbol)) candidates.set(symbol, new Set());
      candidates.get(symbol).add(url);
    }
  };
  const asText = entry => entry?.body.toString('utf8') ?? '';
  const focus = html => /<main\b[^>]*>([\s\S]+?)<\/main>/i.exec(html)?.[1] ?? html;
  const inputs = [PDMO_LIST, BOT, BOT_PAYMENT, BOT_HOLIDAY];
  const [pdmo, bot, payments, holidays] = (await Promise.all(inputs.map(url => read(url)))).map(asText);
  sources[THAIBMA_POLICY] = { status: 'excluded', reason: 'ThaiBMA data use restrictions. No automated access.' };
  if (pdmo) {
    const articleLinks = linksFrom(pdmo, PDMO_LIST).filter(({ url, title }) =>
      inDomain(url.hostname, 'pdmo.go.th') && /\/th\/(?:mobile-)?press-conference\/\d+$/.test(url.pathname) &&
      /ออมพลัส|ออมทรัพย์/.test(title));
    const articles = [...new Map(articleLinks.map(({ url, title }) => [url.pathname.replace('mobile-', ''),
      { url: PDMO + url.pathname.replace('mobile-', ''), title }])).values()].slice(0, 4);
    if (!articles.length) errors.push({ url: PDMO_LIST, error: 'No linked savings-bond announcements found' });
    for (const article of articles) {
      if (!deep && prior.has(article.url)) continue;
      const entry = await read(article.url);
      if (!entry) continue;
      const html = focus(asText(entry));
      const symbols = [...symbolsFrom(html)];
      const attachments = linksFrom(html, article.url).filter(({url}) =>
        inDomain(url.hostname, 'pdmo.go.th') && /\.pdf$/i.test(url.pathname));
      // The site's eye icon and adjacent counter are traffic metadata.
      const notice = html.replace(/<svg\b[^>]*\bclass\s*=\s*["'][^"']*\blucide-eye\b[^"']*["'][^>]*>[\s\S]*?<\/svg>\s*<span\b[^>]*>\s*[\d,]+\s*<\/span>/gi, ' ');
      announcements.push({ ...article, symbols });
      const noticeText = plain(notice).trim();
      const attachmentURLs = attachments.map(({url}) => url.href);
      // Store only factual indicators and a digest, not the publisher's prose.
      // Indicators are observations, never independently verified bond terms.
      const facts = {
        symbols: [...new Set(symbols)].sort(),
        numbers: [...new Set(noticeText.match(/[0-9๐-๙]+(?:[.,][0-9๐-๙]+)*/g) ?? [])].sort(),
        attachments: [...new Set(attachmentURLs)].sort()
      };
      documents.push({ url: article.url, kind: 'announcement', hashBasis: 'notice-content-v2',
        hash: fingerprint(JSON.stringify([noticeText, attachmentURLs])), symbols, facts });
      collect(html, article.url);
      if (!deep) continue;
      for (const {url} of attachments.slice(0, 4)) {
        const pdf = await read(url.href, 'pdf');
        if (pdf) documents.push({ url: url.href, kind: 'terms', hash: pdf.hash, symbols });
      }
    }
  }
  if (bot) collect(focus(bot), BOT);
  if (bot && deep) {
    const entries = linksFrom(bot, BOT).filter(({ url, title }) => inDomain(url.hostname, 'bot.or.th') &&
      /ออมพลัส|หนังสือชี้ชวน.*ออมทรัพย์/.test(title) && /\.pdf$/i.test(url.pathname)).slice(0, 5);
    for (const {url, title} of entries) {
      const pdf = await read(url.href, 'pdf');
      if (pdf) documents.push({ url: url.href, title, kind: 'terms', hash: pdf.hash, symbols: [] });
    }
  }
  if (payments && deep) {
    const sheets = [...new Set(linksFrom(payments, BOT_PAYMENT).map(({url}) => url.href)
      .filter(url => /^https:\/\/www\.bot\.or\.th\/content\/dam\/bot\/.*\/25[0-9]{2}-IntandRedeemSchedule_Th\.xlsx$/.test(url)))]
      .sort().reverse().slice(0, 2);
    if (!sheets.length) errors.push({ url: BOT_PAYMENT, error: 'No official XI/payment calendar workbook found' });
    for (const url of sheets) {
      const file = await read(url, 'xlsx');
      if (!file) continue;
      documents.push({ url, kind: 'xi', hash: file.hash, symbols: [] });
      calendarFiles.push({ url, hash: file.hash, body: file.body });
    }
  }
  if (holidays && deep) {
    const published = linksFrom(holidays, BOT_HOLIDAY).filter(({url, title}) =>
      inDomain(url.hostname, 'bot.or.th') && /วันหยุด|Holiday/i.test(title) && /\.pdf$/i.test(url.pathname)).slice(0, 4);
    if (!published.length) documents.push({ url: BOT_HOLIDAY, kind: 'holidays', hash: fingerprint(plain(focus(holidays))), symbols: [] });
    for (const {url} of published) {
      const pdf = await read(url.href, 'pdf');
      if (pdf) documents.push({ url: url.href, kind: 'holidays', hash: pdf.hash, symbols: [] });
    }
  }
  return { status: errors.length ? 'partial' : 'complete', observedAt: new Date().toISOString(),
    candidates: Array.from(candidates, ([symbol, urls]) => ({ symbol, status: 'unverified', sources: [...urls] })),
    announcements: announcements.filter(article => !prior.has(article.url)),
    errors, sources, documents, calendarFiles };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = process.argv[2] ?? new URL('../data/bonds.json', import.meta.url);
  const catalog = JSON.parse(await readFile(path, 'utf8'));
  const report = await discovery(catalog);
  console.log(JSON.stringify({ ...report, calendarFiles: report.calendarFiles.map(({url, hash}) => ({url, hash})) }, null, 2));
  if (report.status === 'partial') process.exitCode = 2;
}
