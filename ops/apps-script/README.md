# ตัวตั้งเวลาสำรอง Bond Master

Google Apps Script เรียก GitHub Actions ตัวเดิมทุก 5 นาทีเมื่อรอบตามเวลาของ GitHub ไม่สด ระบบตรวจแหล่งข้อมูล ตรวจสอบหลักฐาน และเผยแพร่ข้อมูลด้วย Worker เดิม ค่าใช้จ่ายเพิ่ม 0 บาทภายในโควตาฟรี

## เปิดใช้งานครั้งเดียว

1. สร้าง [Fine-grained token](https://github.com/settings/personal-access-tokens/new) ให้เฉพาะ repo `siegfriedken/thai-gov-bond-master` ด้วยสิทธิ **Actions → Read and write** เท่านั้น กำหนดวันหมดอายุตามต้องการ
2. เปิด [Google Apps Script](https://script.google.com/home) แล้วสร้างสคริปต์ส่วนตัวสำหรับเครื่องคำนวณพันธบัตรโดยเฉพาะ วางโค้ดจาก [Code.gs](Code.gs) ในตัวแก้ไข
3. ใน **Project Settings → Script properties** เพิ่ม `BOND_MASTER_GITHUB_TOKEN` แล้วใส่โทเคนที่สร้างไว้ในช่อง Value เก็บค่านี้ใน Script Properties ของโปรเจกต์ส่วนตัวเท่านั้น
4. กลับไปที่ตัวแก้ไข เลือก `installBondMasterClock` แล้วกด **Run** และอนุญาตในบัญชี Google ของ Owner ขั้นตอนนี้สร้าง Trigger เดียวและกดซ้ำได้

## หลักฐานก่อนปล่อยเว็บ

จับคู่รหัส `clock_ticket` หรือหมายเลข Run ใน **Executions** ของ Apps Script กับชื่อรายการ `Verify Bond Master · timer …` ใน [GitHub Actions](https://github.com/siegfriedken/thai-gov-bond-master/actions/workflows/bond-master.yml) ตรวจว่าประเภทการรันฝั่ง Google เป็น Trigger และฝั่ง GitHub จบด้วย Success จากนั้นตรวจเวลาและรุ่นข้อมูลใน [Worker status](../../public/status.json) งาน Timer จะปรากฏเป็น `workflow_dispatch` ฝั่ง GitHub เพื่อแยกจาก `schedule` ของ GitHub เอง

ในโหมดสำรองนี้ Trigger เรียก URL สูงสุดสองครั้งต่อรอบและงดเรียก GitHub เฉพาะเมื่อมีรอบอัตโนมัติสำเร็จภายในช่วง 5 นาทีเดียวกัน (UTC slot) ไม่ข้ามรอบเพียงเพราะผลสำเร็จยังไม่เกิน 15 นาที ตรวจระยะเวลาจริงของ Trigger ก่อนยืนยันว่าใช้โควตาฟรีได้ต่อเนื่อง [โควตา Apps Script](https://developers.google.com/apps-script/guides/services/quotas)

ถ้าต้องหยุดวิธีสำรอง ให้ลบเฉพาะ Trigger `runBondMasterClock` ใน Apps Script นี้ แล้วเพิกถอนโทเคนจาก GitHub
