# CURRENT_STATE

ตรวจ 16 ธ.ค. 2569 เวลา 23:00 น. เวลาไทย

Production V4.1.3 deployment dpl_7JtFFyofo7LnxvVroYX8MN667tP9 ใช้ URL เดิม ยืนยันการเปิดโดยไม่ล็อกอิน โหลด worker และเทียบ Yield 2.55% กับ 2.65% ได้ผลต่างประมาณ 720.38–720.53 บาท

ตรวจข้อมูลล่าสุด 22:58:49 น. สถานะ complete มี pending 6 รายการตามหลักฐาน สบน. และ revision 2 โดยยังไม่เผยแพร่ข้อมูลที่ไม่ผ่านตรวจ GitHub schedule และ Apps Script backup มีหลักฐานรันสำเร็จ QA 62 tests ผ่าน Rollback dpl_3JcHQJa8FiVGM3bywYryz4MPzPD4

ยังต้องตรวจ XI บน Production และ iPhone/LINE Browser อุปกรณ์จริง V5 ยังไม่ได้เริ่มและยังไม่เก็บข้อมูลสมาชิก ค่าใช้จ่ายเพิ่ม 0 บาท

# NEXT_ACTION

ตรวจ XI บน Production และทบทวน pending จากแหล่งทางการ ปิด Data Reliability QA แล้วพัฒนา V5 พร้อม backend ฟรีและตรวจสิทธิ User A/B/C และ Admin ก่อนเปิดรับข้อมูลจริง Token หมดอายุ 15 ม.ค. 2570

## Production XI QA

ทดสอบเว็บจริง SBST357A วันที่ 30, 31 ธ.ค. 2569 และ 4 ม.ค. 2570 แสดงก่อน ตรงวัน และหลัง XI พร้อมผู้รับสิทธิถูกตามวัน XI ที่มีในฐานข้อมูล ทดสอบ RBP36DA ที่ XI ไม่ครบพบตัวเลือกสามกรณี แสดงผลใน Chrome โดยไม่ล็อกอิน ยังไม่ได้ทดสอบอุปกรณ์จริง iPhone/LINE Browser รายการ pending 6 รายการยังรอหลักฐานการแก้ไขและข้อมูลรุ่น ห้ามลบโดยไม่มีหลักฐาน

## Owner mobile feedback and pending review

Owner รายงาน Safari ผ่าน และ LINE คิดว่าผ่าน เบื้องต้น ยังไม่มีผลยืนยันการกรอก Yield ใน LINE จึงยังไม่สรุป QA ว่าผ่านครบ ตรวจสถานะ worker สำเร็จล่าสุด 17 ธ.ค. 00:03:46 น. เวลาไทย พบ 6 pending ครอบคลุม 4 URL สบน. โดย 2 รายการไม่มีรหัสรุ่นและ 4 รายการเป็น hash ของหน้าเปลี่ยน ต้องตรวจหลักฐานเนื้อหาก่อนปิดคิว การเปิดต้นทางผ่าน web retrieval รอบนี้ผิดพลาดทั้ง 4 URL ข้อมูลคง pending ต่อ

# NEXT_ACTION

ตรวจข้อแตกต่างของประกาศ สบน. จากหลักฐานเก่าและปัจจุบันโดยไม่แก้ฐาน verified หากหลักฐานไม่ครบ ตรวจ LINE กรอก Yield ให้ครบ แล้วเริ่ม V5 ตามขอบเขต privacy และ zero cost

## Pending evidence review

สบน. 3988 เป็นข่าวผลจัดสรรและเตรียมขายรอบพฤศจิกายน ส่วน 3998 เป็นประกาศขายรอบพฤศจิกายนและ 4026 เป็นประกาศขายรอบธันวาคม ตรวจชื่อและเนื้อหาปัจจุบันจากผลค้นแหล่งทางการแล้ว แต่ไม่มีสำเนาเนื้อหาเดิมเพื่อพิสูจน์ว่ามีการแก้ข้อกำหนดหรือไม่ คงทั้ง 6 pending ไว้และไม่แก้ Bond Master

# NEXT_ACTION

ตรวจหลักฐานเก่าของ 4 ประกาศเพิ่มเติมและเตรียม V5 โดยไม่เปิดรับข้อมูลจริง LINE Browser การกรอก Yield ยังรอยืนยัน

## V5 staging backend

Owner อนุมัติ siegfried.ken Org สร้าง Supabase project thai-gov-bond-portfolio region Singapore ราคาเสนอ 0 USD/month สถานะ ACTIVE_HEALTHY สร้าง bond_holdings และ portfolio_privacy แบบ staging เปิด RLS และถอนสิทธิ anon/authenticated ทั้งหมด ตรวจด้วย SQL ยืนยันทั้งสองตารางไม่มีสิทธิ select จากสอง role advisor รายงาน INFO ยังไม่มี policy ตามสถานะปิดรับข้อมูล ไม่ได้เปิดสมาชิกและยังไม่มี Security/Privacy QA ครบ

# NEXT_ACTION

พัฒนา owner-only RLS พร้อม consent และ admin audit ที่ป้องกัน cross-user ทดสอบบัญชีจำลอง A/B/C/Admin ก่อน grant สิทธิ และสร้าง UI ต่อโดยไม่เปิดรับข้อมูลจริง ตรวจ LINE Yield และ pending 6 รายการต่อ

## Owner phase change — 17 ธ.ค. 2569

Owner ให้ปิดงาน V4 เครื่องคำนวณและอัปเดตข้อมูลก่อน พักระบบสมาชิกและ Admin ไว้ phase หลัง ปัจจุบัน Production V4.1.3 รองรับ verified 22 รุ่น ตรวจอัตโนมัติล่าสุด 09:03:39 น. เวลาไทย source complete และ production OK มี pending 6 รายการจาก 4 ประกาศ สบน. คงรอตรวจโดยไม่มีหลักฐานยืนยันการเปลี่ยนแปลงครบ Owner รายงาน Safari ผ่าน และ LINE คิดว่าผ่าน ยังไม่ยืนยันการกรอก Yield บน LINE

# NEXT_ACTION

ตรวจรายละเอียดและจัดการ pending ด้วยหลักฐานเท่านั้น ตรวจผลกรอก Yield บน LINE และทบทวนระบบแจ้งเตือนการหยุดทำงานของ scheduler ก่อนประกาศ V4 สมบูรณ์ ระบบสมาชิกพักไว้ตาม Owner

## V4 data reliability — 17 ธ.ค. 2569 10:00 น. เวลาไทย

PR #25 merge 6f4d4f8dddf8a25e457f5453f32843a1e16faa0f: เพิ่มหลักฐานเชิงข้อเท็จจริง (รหัสรุ่น ตัวเลขที่ปรากฏโดยยังไม่รับรองความหมาย รายการ attachment และ hash) ของประกาศเพื่อเทียบการเปลี่ยนแปลงในอนาคต กักข้อมูลที่ไม่ครบเหมือนเดิม ไม่สร้างข้อมูลเก่าเทียม เพิ่มแจ้งเหตุ native scheduler ล่าช้า ≥60 นาทีผ่าน outbox/issue เดิมเมื่อ fallback ทำงาน โดย deduplicate ตลอด incident และ reset เมื่อ native check สำเร็จ ไม่มีระบบ scheduler ใหม่ ไม่มีการแก้ production website หรือ catalog โดยตรง

QA 64/64 ผ่านทั้ง local และ GitHub Actions รอบ push 49963908748 (https://github.com/siegfriedken/thai-gov-bond-master/actions/runs/49963908748) เวลา 10:00:53 น. source complete, productionOK true, revision 2, pending 6, ไม่มีการเปลี่ยน bond terms, บันทึก baseline ทั้ง 4 URL แล้ว ยังไม่มี baseline ย้อนหลังก่อนการเปลี่ยนเดิม จึงคง 6 รายการ pending. การทดสอบ simulated incident ผ่าน แต่การรับอีเมลจริงยังไม่ยืนยัน (GitHub issue notification ขึ้นกับการตั้งค่าของ Owner). Native cron สำเร็จล่าสุด 04:26:31 น. เวลาไทย; fallback ทำงานจริงล่าสุดก่อนรอบ push 09:58:40 น. เวลาไทยตาม heartbeat ก่อน push. ทั้งสองนาฬิกาหยุดพร้อมกันยังตรวจจากภายในระบบไม่ได้.

# NEXT_ACTION

ตรวจ fallback run หลัง merge และผลการสร้าง incident issue จริง; เก็บ baseline รอบต่อไป ไม่ clear pending 6 เดิมโดยไม่มีหลักฐาน; ตรวจ LINE Yield เมื่อมีอุปกรณ์จริง (Safari Owner รายงานผ่าน). พัก V5 ตาม Owner, 0 THB เพิ่มเติม, ไม่มี paid plan หรือ ChatGPT Scheduled Task ใหม่. ไม่อนุมัติ V4 final gate ทั้งหมดจนข้อจำกัดถูกบันทึก/รับรอง.

## Live fallback + alert acceptance — 17 ธ.ค. 2569

10:03:39 น. Apps Script backup clock เรียก worker รอบ 49964363696 (https://github.com/siegfriedken/thai-gov-bond-master/actions/runs/49964363696) สำเร็จจริง, QA 64/64, source complete, productionOK true, revision 2, pending 6, no publication. Native cron สำเร็จล่าสุด 04:26:31 น. จึงตรวจพบ incident ตามเงื่อนไข ≥60 นาที, issue #26 (https://github.com/siegfriedken/thai-gov-bond-master/issues/26) ถูกสร้างและ assign Owner, outbox ว่างหลังส่ง และยืนยัน Gmail ของ Owner ได้รับอีเมลจริง 10:04:04 น. จาก notifications@github.com. Dedup test ผ่าน. พบประกาศ 4009 และ 3988 hash ต่างกันระหว่าง 10:00 และ 10:03 แต่ตัวเลขที่สกัด รหัสรุ่น และ attachment ไม่เปลี่ยน จึงมีหลักฐานว่าความต่างไม่ได้ปรากฏในตัวชี้วัดที่สกัด แต่ยังไม่ยืนยันข้อความทุกส่วนหรือย้อนหลังและไม่ clear pending. ข้อมูลที่ตรวจได้ยังใช้งานต่อจาก 22 verified series. ทั้งสอง scheduler หยุดพร้อมกันยังไม่มี external heartbeat alert; ไม่เพิ่มบริการ/ตาราง ChatGPT ตามข้อกำหนด.

# NEXT_ACTION

ระบบปกติทำงานเองผ่าน GitHub Actions + Apps Script fallback เดิม แจ้ง Owner เฉพาะ incident/ข้อมูลเปลี่ยน/รอตรวจ. ไม่ต้องสั่ง NEXT เป็นรอบ ๆ; คง pending 6 อย่างปลอดภัยจนมีหลักฐานต้นทางย้อนหลังหรือเงื่อนไขรุ่นที่เข้าถึงได้อย่างถูกต้อง. หาก Owner ใช้ LINE Browser ทดสอบกรอก Yield และยืนยันผลได้ให้บันทึกผลจริง; ยังไม่มีหลักฐานอุปกรณ์นั้น. ภายในรอบนี้ production calculator เดิมยังใช้งานได้ ไม่อนุมัติ final gate ที่ยังไม่ครบ ไม่เริ่มระบบสมาชิก. ก่อน 15 ม.ค. 2570 เปลี่ยน token ของ backup clock ตามวันหมดอายุ โดยไม่แชร์ค่า token ในแชต ค่าใช้จ่ายเพิ่มเติม 0 บาท (ไม่ได้สร้างบริการใหม่).

## V4.2.0 — Exit valuation + Dealer mark-up (17 ธ.ค. 2569)
Owner approved V4.2 and explicitly requested Dealer mark-up; V5/member/admin deferred. Production deploy dpl_DpYj8m68qk288riBJZZMbPRyMBWp READY and original public alias https://thai-gov-bond-calculator-siegfriedken-4066.vercel.app/ mapped to it, public access preserved. Rollback to V4.1.3 dpl_7JtFFyofo7LnxvVroYX8MN667tP9. PR #30 merged 75f6fcf992cb467e7d8f831e7abeb8b9df05a840.
- Market reference from 100 valid fixed-rate BOT auction observations across 2025–26 workbooks, source hashes, no claimed current secondary market quotes. Matched tenor, maximum age 45 days; show age/market-data failure warnings and last known good. Historical monthly changes only when sufficient paired sample, otherwise explicitly hypothetical sensitivity. No forward discount curve or inferred executable spread. 50 bp is an adjustable hypothetical default, not verified dealer quote; optional separate liquidity assumption 0 bp, avoid double-count. Actual bid comparison uses entered all-in yield with no extra spread.
- QA: local 70/70 node tests, actual GitHub Actions run #49977813428 success (https://github.com/siegfriedken/thai-gov-bond-master/actions/runs/49977813428), worker source complete, productionOK true, 22 verified, revision 2, existing 6 pending preserved. Chromium QA of exact site source at 1280/390/320 px, no horizontal overflow or page errors; actual live production page opened without login and verified v4.2.0, interactive market reference and markup, no double counting of actual bid. Real-device LINE Browser not independently verified. Production example RBP36OA, 1,000,000 THB, buy 26 Oct 2026, sell 26 Apr 2027, LB365A weighted auction yield 1.8783% on 25 Nov (22 days old) · 50 bp leads 2.3783%, net sale 1,024,722–1,030,620, total 1,042,488–1,042,523. 100 bp leads total 1,004,628–1,005,625; comparison of 2.55 vs 2.65 yields difference 7,201.99–7,203.45. Ranges due to unresolved XI. Production page confirmed fresh public data at 11:43 Thai, market check last successful 11:43:12 Thai; same existing worker, daily BOT market refresh (forced on push/manual), catalog 5-minute target via existing primary+backup. No new scheduled task, service, project, AI API, or paid plan; budget increment THB 0.

# NEXT_ACTION
V4.2 production live, no Owner intervention now. Retain 6 historical PENDING entries until original evidence available without bypassing source restrictions; monitor existing clock and confirm continued automatic market refresh using its existing execution logs. LINE on actual device remains unverified; user previously reported Safari pass and thought LINE passed. Rotate expiring backup clock token before 15 Jan 2027 without sharing token. Keep membership and Admin disabled/deferred pending Owner's later phase approval. STOP REASON: approved V4.2 feature delivered, production QA passed with documented device/source limits; remaining V4 historical evidence unavailable, no fabricated XI or forced clearance; V5 explicitly postponed.

## V4.2.1 — Simple-first + custom mark-up (17 ธ.ค. 2569)
Owner requested adjustable custom Mark-up and simpler UI retaining depth. Production dpl_QT9R5gVgtDQrBSZz1iqUMBNponwz READY; same public URL https://thai-gov-bond-calculator-siegfriedken-4066.vercel.app/ confirmed without login. Rollback dpl_DpYj8m68qk288riBJZZMbPRyMBWp (V4.2.0). PR #32 merged c50850c572a7d2d553ab2ab59283f200e1e9be7c. Shared four primary inputs, default automatic price estimate; separate manual yield mode, preserves inputs. Money-first result, plain Thai, tag of assumption/source and age warning, conditional XI range; optional deeper coupon/returns/tax, interest-rate scenario, reference yield, liquidity, spread comparison, detailed cashflow and actual quote comparison. Mark-up custom numeric 0–500 bp (fractional supported) plus presets, 50 bp default as hypothetical only, actual quote not altered by markup. Formula and catalog/worker unchanged. QA 71/71 node incl exact fractional 37.5 bp and invalid bounds. Actual GitHub worker run 49980439482 completed success. Local Chromium functional tests 320/390/1280 px: default estimate, custom/invalid/reset, actual quote invariance, details handoff, redemption, no page errors/no horizontal overflow. Production browser verified live 37.5 bp conversion 0.375%, RBP36OA 1M THB total 1,051,733–1,051,766 THB vs 50 bp 1,042,488–1,042,523 THB, both scenario ranges. Data health success latest 14:08:38 Thai, 22 verified, revision 2, pending 6 preserved. No paid services, project, schedule or membership added; THB 0 increment. LINE/iPhone actual device V4.2.1 not independently tested.

# NEXT_ACTION
V4.2.1 is live; no owner action required. Continue existing automatic worker. Preserve previous pending 6 and evidence gate; no guessed data. Owner feedback on simplified UI welcome; V5 remains deferred. Rotate backup token before expiration 15 Jan 2027. STOP REASON: requested UX and Mark-up delivered and production verified; historical evidence/actual LINE device still limited as documented.

## Owner verification — 17 ธ.ค. 2569
Owner initially saw a different version; public URL and the version query both returned V4.2.1 (HTTP 200), same deployment dpl_QT9R5gVgtDQrBSZz1iqUMBNponwz. Owner followed https://thai-gov-bond-calculator-siegfriedken-4066.vercel.app/?v=4.2.1 and confirmed the displayed version now matches. Root cause on Owner device not independently proven; no new deployment or cache setting changed. This is confirmation of the correct UI, not a separate LINE Browser functional QA pass or authorization to start deferred V5.

# NEXT_ACTION
V4.2.1 public release ready for sharing, retain evidence limitations already documented. Existing worker continues. Await Owner's approval of V5 phase after the proposed stabilization period, without blocking on safely quarantined historical entries. No Owner action needed for version mismatch now.


## Owner scope change and V4.3 preview — 17 Dec 2026
Owner explicitly shelved membership/Admin and requested individual saved portfolios. V4.3 local-only portfolio is implemented in draft PR #41 (https://github.com/siegfriedken/thai-gov-bond-master/pull/41), branch v4.3-local-portfolio. Guest calculator unchanged; no signup, no API or central holdings DB. LocalStorage per browser + origin; add/edit/delete lots, sum actual acquisition cost, show scheduled past/remaining net coupon (not verified cash receipts), future coupon calendar, projected net return if held to maturity, send saved purchase parameters to existing sale estimator, and explicit local backup copy/paste import/export. Up to 100 lots, validated schema; malformed/duplicate backup rejected, storage failure cannot claim success, unavailable series leaves aggregate projections blank. Safari/LINE/other devices or shared browser profiles do not provide automatic isolation/sync; backup required, clearing storage can lose holdings. No data to Owner/admin. Existing Supabase staging remains untouched and closed to member data.
- QA 98/98 Node tests across 22 verified series incl 4 with future issue dates; 17/17 Chromium browser acceptance checks (390/320 mobile and 1280 desktop), independent browser context isolation, persistence, edit/delete, backup/import invalid and valid, no transmitted holding data, blocked-storage failure. Browser test uses deterministic catalog/market fixtures; no actual iPhone/LINE persistence test yet. Source committed; preview dpl_CMz37yM17H2mKqhkP7eKpwyM5b8W READY on same Vercel project, protected preview https://thai-gov-bond-calculator-k32mg9nfl-siegfriedken-4066.vercel.app returned HTTP 200 for HTML and portfolio module via authorized Vercel access. Original public URL still returned V4.2.1, no promotion, no production config changes. No added paid plan/backend/API/automation.
- Existing worker last successful check 17 Dec 2026 20:43:40 ICT (backup clock), sources complete, productionOK true, revision 2, 6 pending preserved, 0 failures. Last successful native schedule 14:50:20 ICT; fallback is working. 24-hour stabilization measures continuity, not an ongoing ChatGPT task; cannot guarantee indefinite uptime or protect against both clocks stopping concurrently. Existing backup token expires 15 Jan 2027. GitHub public standard runners and Apps Script use free quotas, no ChatGPT usage for worker; billing endpoint unavailable so actual invoice not independently verified. THB 0 newly authorized expense.
# NEXT_ACTION
Complete the already-agreed V4.2.1 24-hour observation window (18 Dec 2026) by inspecting actual worker logs, fail streak and source/production health. Then verify final V4.3 release candidate and request Owner release approval before production promotion. Keep current production and pending-evidence gate unchanged in the meantime. Membership/Admin V5 closed/deferred at Owner request; no RLS/consent work or acceptance of member data. No intervention now. STOP REASON: preview implemented and tested; agreed release stage gate not yet elapsed; no additional owner work immediately required.


## Maintenance — 21 Dec 2026: delayed worker checkout
Owner reported repeated red GitHub runs. Actions history at inspection: 23 of latest 25 completed successfully, including 14 consecutive successes following failures #1284 and #1286. Failed job logs 156466303596 and 156469947049 each passed 71/71 tests and official source checks; both failed only when pushing the catalog/heartbeat to main (non-fast-forward, fetch first). #1284 checked out bb9bc921 (07:28:40 ICT) at 08:15:33 ICT; #1286 checked out d1a996f6 (07:38:47 ICT) at 08:25:43 ICT. Prior successful worker commits had already advanced main before each checkout, so queued triggers were using stale event SHAs despite serialized execution. No catalog change was forced.
- Applied minimal maintenance fix 0fda6747555ac9b446cd180761a3e40f5c2557c4 on main: existing pinned checkout now explicitly selects refs/heads/main once the job starts. No change to concurrency, permissions, polling frequency, formula, validation, notification rules or data policy. No force push/rebase of state. If an external concurrent write races an active run, the non-fast-forward protection still intentionally fails that run so a subsequent run can read fresh state.
- QA: parsed workflow with only checkout ref changed; local temporary Git simulation reproduced stale-event push rejection, passed latest-main publishing, and verified rejection preserves newer concurrent external update. Actual post-fix push run https://github.com/siegfriedken/thai-gov-bond-master/actions/runs/50710858258 completed SUCCESS, 71/71 tests, fresh checkout ref, official sources complete, both publish and notification-state save passed. public/status.json last success 08:57:38 ICT, zero source failures, productionOK true, revision 2, 22 verified series; 6 pending remain quarantined. Last successful backup 08:53:38 ICT and native scheduled check 06:56:18 ICT. Native cron remains delayed; existing Apps Script fallback works. New expense THB 0, no plan/schedule/project/website promotion.
# NEXT_ACTION
Keep existing worker and fallback; monitor subsequent real runs for recurrence of non-fast-forward. Existing failed historical runs will remain red; do not rerun stale historical checks unnecessarily. Refresh expiring backup token before 15 Jan 2027. V4.3 portfolio release remains a separate approval gate; no website changes in this repair.


## V4.2.2 market freshness — 21 Dec 2026
Owner explicitly requested immediate fix to stale reference. Verified root cause: site/market.mjs selected closest eligible BOT auction within 45 calendar days, not secondary-market EOD. BOT source checked 08:57:38 ICT on Dec 21; LB365A Nov 25 yield 1.8783% was 26 days old; newer auctions had unsuitable maturities. Worker not failed in this case. ThaiBMA daily curve exists (https://www.thaibma.or.th/EN/Market/YieldCurve/Government.aspx) but restrictions https://www.thaibma.or.th/EN/TermsandConditions.aspx require written permission for automated capture, redistribution or derivatives; no verified zero-cost licensed daily feed identified. No scraping or new paid services.
- Draft PR #69 https://github.com/siegfriedken/thai-gov-bond-master/pull/69 head fbbcb7ab85eead1e87cf950d138ad881a190bb9e: auto mode blocks auction reference older than 7 calendar days or unavailable/stale source check; explicit historical opt-in within existing 45-day/tenor bounds. Manual single market yield and optional same-date two-point bounded interpolation, input date shown separately from fetch/check timestamp, no unsupported extrapolation or automatic source attribution. Existing dealer markup and XI calculation unchanged. Official daily curve link for personal reference only. No daily feed activated (permission blocker).
- Local Node 74/74; GitHub Actions PR-only Calculator preview QA run https://github.com/siegfriedken/thai-gov-bond-master/actions/runs/50714964936 completed success, node 74/74 and browser 42/42 checks (320/390/1280px, stale auto suppression, historical opt-in 2.3783%, entered yield/date and curve, invalid dates, no extrapolation, custom markup, no horizontal scroll/page errors). Standard public runner, no new periodic schedules. Local Chromium unavailable; real runner performed UI tests. Protected Vercel preview dpl_8qEeW91vcuim7oRt1MFXuAeByJRv READY, HTML fetched via authorized Vercel access HTTP 200 and V4.2.2 confirmed: https://thai-gov-bond-calculator-3gcl4v0sg-siegfriedken-4066.vercel.app. Production stays V4.2.1 dpl_QT9R5gVgtDQrBSZz1iqUMBNponwz until Owner accepts interim release; not a complete daily-market feed. Real iPhone/LINE not independently tested. Zero new paid expense.
- Prepared unsent Gmail draft requesting explicit free continuous daily data-use permission from official ThaiBMA pricing contact; no email sent and no commitments. Owner approval requested for sending and interim production release.
# NEXT_ACTION
If Owner accepts partial release, merge reviewed PR without touching worker data, deploy tested source on existing Vercel project and original URL, verify public unauthenticated access and rollback point. If Owner authorizes, send prepared permission request. Do not start daily feed until a genuinely permitted and free source is confirmed; implement deterministic dated curve validation, interpolation and source outage QA under existing worker only. V4.3 local portfolio remains staged; member/admin deferred. No new ChatGPT or worker schedules.


## V4.2.2.1 visible Mark yield — 21 Dec 2026
Owner reported stale data and inability to see the yield to mark in the app. Verified original production URL still V4.2.1, deployment dpl_QT9R5gVgtDQrBSZz1iqUMBNponwz; PR #69 was still open and draft. BOT market.json remained checked 08:57:38 ICT on Dec 21, with last comparable 9.5y result LB365A 1.8783% auction Nov 25. A fresh fetch does not turn old auction into a current market price. ThaiBMA published non-member Yield Curve API fee THB 50,000 current / 70,000 historical+ongoing annually (https://www.thaibma.or.th/pdf/api/api_register_nonmember_en_2025.pdf); no confirmed free redistribution/feed. Owner asked whether free access is normal; answered no, exemption request only; draft unsent and no paid plan.
- Updated existing PR #69 head 3c741a20c0e900488f12843de7601e215b5e0ef5, V4.2.2.1: prominent all-in Mark yield card, reference yield, dealer and optional liquidity spread, price date/age and separate file check timestamp, refresh button in main view. If automatic valuation blocked by age/source failure, dated illustrative auction yield plus spread (e.g. 1.8783%+50bp=2.3783%) with explicit historical opt-in only; not claimed current/actual bid and not automatically used. User-entered yield/curve continues to clear invalid values; no new scheduled worker or paid service. QA GitHub run https://github.com/siegfriedken/thai-gov-bond-master/actions/runs/50717673959 completed success: Node 74/74, browser 84/84 across 320/390/1280px. Protected preview dpl_GYM8VBTURJDVAkv5N4tyAk6keDS6 READY, authorized HTTP 200 confirmed version and card, https://thai-gov-bond-calculator-80tqsy9rv-siegfriedken-4066.vercel.app. Actual iPhone/LINE not independently tested. Original production not promoted pending Owner express interim approval; daily market feed remains NO-GO until permission/free licensed source. Zero new paid expense.
# NEXT_ACTION
Owner can authorize interim Production release separately from email. If authorized, merge tested PR and deploy exact tested site on existing Vercel project/URL; retain current production rollback, verify unauthenticated public access and visible Mark. Only send the ThaiBMA free-exemption request if expressly authorized; no subscription or cost commitment. If no exemption, maintain lawful manual reference/curve and clearly dated auction illustration. V4.3 and membership unchanged.
