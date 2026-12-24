import { validateCatalog } from '../site/catalog.mjs';

export const SITE_URL = 'https://thai-gov-bond-calculator-siegfriedken-4066.vercel.app';
export const CATALOG_URL = 'https://thai-gov-bond-master-siegfriedken-4066.vercel.app/bonds.json';

const canonical = value => Array.isArray(value) ? value.map(canonical) :
  value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k,canonical(value[k])])) : value;

// Do not depend on volatile display copy or a specific version. Reject error/login pages,
// redirects, invalid catalogs and catalogs that do not match the repository's trusted revision.
export async function checkProduction(expected, fetcher = fetch) {
  async function check(url, type, validate) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let res;
      try {
        res = await fetcher(url,{signal:AbortSignal.timeout(8000),redirect:'manual',cache:'no-store'});
      } catch (err) {
        const transient = ['TimeoutError','AbortError','TypeError'].includes(err.name);
        if (attempt === 0 && transient) continue;
        return {ok:false,reason:err.name==='TimeoutError'?'timeout':err.name==='AbortError'?'aborted':'fetch failed'};
      }
      if (attempt === 0 && [502,503,504].includes(res.status)) {
        await res.body?.cancel();
        continue;
      }
      if (!res.ok) return {ok:false,reason:'HTTP '+res.status};
      if (!(res.headers.get('content-type') ?? '').toLowerCase().includes(type))
        return {ok:false,reason:'unexpected content type'};
      try { return await validate(res); }
      catch (err) {
        // Response parsing and validation failures never qualify for a retry or success.
        return {ok:false,reason:err instanceof SyntaxError?'invalid JSON':'validation failed'};
      }
    }
  }
  const [site,catalog] = await Promise.all([
    check(SITE_URL,'text/html',async res=>{
      const html=await res.text();
      const valid=/<title>[^<]*พันธบัตรรัฐบาลไทย[^<]*<\/title>/i.test(html) &&
        /<script\b[^>]*\bsrc=["']\/app\.mjs["'][^>]*>/i.test(html) &&
        /\bid=["']investment["']/i.test(html);
      return valid?{ok:true}:{ok:false,reason:'calculator application markers missing'};
    }),
    check(CATALOG_URL,'application/json',async res=>{
      const raw=await res.json();
      validateCatalog(raw);
      if(raw.revision!==expected.revision) return {ok:false,reason:'catalog revision mismatch',revision:raw.revision};
      if(JSON.stringify(canonical(raw))!==JSON.stringify(canonical(expected)))
        return {ok:false,reason:'catalog contents mismatch',revision:raw.revision};
      return {ok:true,revision:raw.revision,series:raw.series.length};
    })
  ]);
  return {ok:site.ok&&catalog.ok,site,catalog};
}

