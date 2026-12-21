from playwright.sync_api import sync_playwright, expect
from pathlib import Path
from datetime import datetime, date, timezone
import shutil, os
import json, threading, http.server, functools
base=Path.cwd()
data={x:(base/'public'/x).read_text() for x in ('bonds.json','status.json','market.json')}
fixture=json.loads(data['market.json'])
fixture['observations']=[x for x in fixture['observations'] if x['auction']<='2026-12-21']
fixture['sources']=[x for x in fixture['sources'] if x['year']<=2026]
fixture.update(status='ok',checkedAt='2026-12-21T01:57:38.383Z',lastSuccessfulCheck='2026-12-21T01:57:38.383Z')
data['market.json']=json.dumps(fixture)
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(base/'site')))
threading.Thread(target=s.serve_forever,daemon=True).start()
checks=0
def check(v,msg):
 global checks
 assert v,msg
 checks+=1
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or shutil.which('google-chrome') or shutil.which('chromium'),headless=True,args=['--no-sandbox'])
 for width in (320,390,1280):
  page=browser.new_page(viewport={'width':width,'height':850})
  page.clock.set_fixed_time(datetime(2026,12,21,2,20,tzinfo=timezone.utc))
  errors=[]
  page.on('pageerror',lambda error:errors.append(str(error)))
  def api(route):
   name=route.request.url.split('/')[-1].split('?')[0]
   if name in data:route.fulfill(content_type='application/json',body=data[name],headers={'Access-Control-Allow-Origin':'*'})
   else:route.abort()
  page.route('**/market.json*',api)
  page.route('https://raw.githubusercontent.com/**',api)
  page.route('https://thai-gov-bond-master-siegfriedken-4066.vercel.app/**',api)
  page.goto('http://127.0.0.1:'+str(s.server_port))
  expect(page.locator('#series-button')).to_be_enabled()
  page.locator('#series-button').click()
  page.locator('#series-search').fill('RBP36OA')
  page.locator('#series-list button').first.click()
  page.locator('#investment').fill('1000000')
  page.locator('#calculate').click()
  expect(page.locator('#market-status')).to_contain_text('26 วันก่อน')
  check(not page.locator('#market-valuation').is_visible(),'old auto must not price')
  check('เกิน 7 วัน' in page.locator('#market-warning').inner_text(),'stale warning')
  check(page.locator('#market-mark-card').get_attribute('data-state')=='historical-preview','explicit stale mark illustration')
  check(page.locator('#market-mark-value').inner_text()=='2.3783%','stale illustration plus dealer mark-up')
  check(page.locator('#market-mark-reference').inner_text()=='1.8783%','reference visible')
  check('50' in page.locator('#market-mark-dealer').inner_text(),'mark-up visible')
  check('26 วันก่อน' in page.locator('#market-mark-source').inner_text(),'price age visible')
  check('ไม่ใช่วันที่ราคา' in page.locator('#market-mark-check').inner_text(),'check date distinct')
  check(page.locator('#market-reload').is_visible(),'reload in main card')
  page.locator('#market-mark-historical').click()
  expect(page.locator('#market-valuation')).to_be_visible()
  check('2.3783%' in page.locator('#market-tech').text_content(),'historic yield +50 bp')
  check(page.locator('#market-mark-card').get_attribute('data-state')=='auction','actual opt-in changes card')
  check(page.locator('#market-mark-value').inner_text()=='2.3783%','opted-in mark equals calculation')
  page.locator('#market-method').select_option('manual')
  check(not page.locator('#market-valuation').is_visible(),'no unintended fallback')
  page.locator('#market-manual').fill('1.9')
  expect(page.locator('#market-valuation')).to_be_visible()
  check('2.40%' in page.locator('#market-tech').text_content(),'manual rate +50bp')
  check(page.locator('#market-mark-value').inner_text()=='2.40%','manual mark visible without advanced')
  check(page.locator('#market-mark-card').get_attribute('data-state')=='manual','manual source visibly distinguished')
  page.locator('#market-date').fill('2026-12-18')
  check('18' in page.locator('#market-status').inner_text(),'market input date')
  page.locator('#market-date').fill('2026-12-22')
  check(not page.locator('#market-valuation').is_visible(),'future date invalid')
  check(page.locator('#market-mark-value').inner_text()=='—','invalid date clears old mark')
  page.locator('#market-date').fill('2026-12-18')
  page.locator('#market-method').select_option('curve')
  check(not page.locator('#market-valuation').is_visible(),'curve incomplete not fallback')
  page.locator('#market-low-years').fill('9')
  page.locator('#market-high-years').fill('10')
  page.locator('#market-low-yield').fill('1.8')
  page.locator('#market-high-yield').fill('2.0')
  expect(page.locator('#market-valuation')).to_be_visible()
  val=page.locator('#market-tech').text_content()
  y=1.8+0.2*((date(2036,10,26)-date(2027,4,26)).days/365.25-9)+0.5
  expected=f'{y:.4f}'.rstrip('0'); expected=expected if len(expected.split('.')[1])>=2 else f'{y:.2f}'
  check(expected+'%' in val, 'curve result, expected '+expected+' '+val)
  page.locator('#market-high-years').fill('9.1')
  check(not page.locator('#market-valuation').is_visible(),'no extrapolation')
  page.locator('#market-high-years').fill('10')
  page.locator('#dealer-markup').fill('37.5')
  expect(page.locator('#market-valuation')).to_be_visible()
  check('37.5' in page.locator('#market-tech').text_content(),'custom markup')
  check(page.evaluate('document.documentElement.scrollWidth <= innerWidth'),'no horizontal overflow')
  page.locator('#market-method').select_option('auto')
  check(not page.locator('#market-valuation').is_visible(),'return to auto never leaks manual result')
  check(page.locator('#market-mark-card').get_attribute('data-state')=='historical-preview','return to auto is explicit old illustration')
  page.locator('#market-mark-manual').click()
  check(page.locator('#market-method').input_value()=='manual','manual action selects correct mode')
  check(not errors,'no runtime errors '+str(errors))
  print('PASS viewport',width)
  page.close()
 browser.close()
print('PASS checks',checks)
s.shutdown()
