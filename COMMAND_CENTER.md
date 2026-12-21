# Command Center — เครื่องคำนวณพันธบัตรรัฐบาลไทย

[เปิดเว็บหลัก V4.2.4](https://thai-gov-bond-calculator-siegfriedken-4066.vercel.app/) · [ดูรอบตรวจอัตโนมัติ](https://github.com/siegfriedken/thai-gov-bond-master/actions/workflows/bond-master.yml) · [สถานะล่าสุดจาก Worker](public/status.json) · [ผลสังเกตการณ์ V4.3](worker/soak-v43.json) · [CURRENT_STATE และ NEXT_ACTION](CURRENT_STATE.md)

## สถานะ ณ 21 ธ.ค. 2569 เวลา 14:38:38 น. (เวลาไทย)

| งาน | สถานะ |
|---|---|
| Calculator | V4.2.4 Production เดิม, 22 รุ่น |
| V4.3 | เริ่มสังเกตการณ์ 72 ชม. ยังไม่อนุมัติ Production |
| QA | 83 Node + 255 responsive checks ผ่าน 338/338 |
| Worker | แก้ probe ที่ใช้ข้อความเว็บเก่า; รอบอัตโนมัติผ่านจริง |
| Bond Master | Revision 2 ไม่เปลี่ยน; ระงับเผยแพร่ revision ใหม่ระหว่างสังเกตการณ์ |
| Pending | 6 รายการจาก 4 หน้า ตรวจประเภทแล้ว แต่ยังต้องรักษาหลักฐาน revision |
| ค่าใช้จ่ายเพิ่ม | 0 บาท |

[QA log](https://github.com/siegfriedken/thai-gov-bond-master/actions/runs/50752372540) · [รอบอัตโนมัติเริ่มนับ 72 ชม.](https://github.com/siegfriedken/thai-gov-bond-master/actions/runs/50752935726)

**NEXT_ACTION:** วันที่ 24 ธันวาคม 2569 เวลา 14:45 น. (เวลาไทย) สั่ง “ตรวจ V4.3 Quality Gate จากหลักฐาน 72 ชั่วโมง” หลังสิ้นสุด 14:38:38 น. ตรวจผลอย่างน้อย 856 จาก 864 ช่วง 5 นาที, deep source checks, data integrity, physical Safari/LINE test, notification evidence. ไม่สลับ Production หรือยกเลิก hold ก่อน Owner อนุมัติแยกต่างหาก

## คำสั่งในแชตนี้

| พิมพ์ | ใช้เมื่อ |
|---|---|
| SC | สถานะสด |
| QA | ผลทดสอบและข้อจำกัด |
| NEXT | ดำเนินงานที่ได้รับอนุมัติ |
| BUDGET | ตรวจค่าใช้จ่ายและข้อจำกัดแผนฟรี |

## Roadmap

V4.3 Data Reliability → V5.0 Personal Portfolio บันทึกในอุปกรณ์ ไม่สมัครสมาชิก → V5.1 Portfolio Analytics. Membership และ Admin พักไว้. ห้ามเพิ่มหรือยกเลิก Scheduled Task. ไม่ใช้ข้อมูล ThaiBMA แบบอัตโนมัติหากไม่มีสิทธิ; คงช่องกรอกสองช่วง Yield และลิงก์ทางการไว้.
