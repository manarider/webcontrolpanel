#!/usr/bin/env node
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import readline from 'node:readline';

const require = createRequire('/opt/webhost-panel/api/package.json');
const dotenv = require('dotenv');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

dotenv.config({ path: '/opt/webhost-panel/api/.env' });

if (!process.env.DATABASE_URL) {
  console.error('Error: ไม่พบ DATABASE_URL ใน /opt/webhost-panel/api/.env (กรุณารันด้วย sudo)');
  process.exit(1);
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) =>
    rl.question(question, (ans) => {
      rl.close();
      resolve(ans.trim());
    })
  );
}

try {
  const { rows: admins } = await pool.query(
    "SELECT id, username, email FROM users WHERE role = 'superadmin' ORDER BY id ASC"
  );

  if (admins.length === 0) {
    console.error('ไม่พบบัญชี superadmin ในระบบ (สามารถสร้างใหม่ได้จากหน้าเว็บครั้งแรก)');
    process.exit(1);
  }

  console.log('พบบัญชี superadmin:');
  admins.forEach((a) => console.log(`  - ${a.username} (${a.email})`));

  let target = admins[0];
  if (admins.length > 1) {
    const picked = await ask(`ระบุ username ที่ต้องการรีเซ็ต [${target.username}]: `);
    if (picked) {
      const found = admins.find((a) => a.username === picked);
      if (!found) {
        console.error(`ไม่พบ superadmin ชื่อ "${picked}"`);
        process.exit(1);
      }
      target = found;
    }
  }

  let newPass = process.argv[2] || '';
  if (!newPass) {
    newPass = await ask('กรอกรหัสผ่านใหม่ (อย่างน้อย 12 ตัวอักษร, เว้นว่างเพื่อสุ่มอัตโนมัติ): ');
  }

  let generated = false;
  if (!newPass) {
    newPass = crypto.randomBytes(15).toString('base64url');
    generated = true;
  }

  if (newPass.length < 12) {
    console.error('Error: รหัสผ่านต้องมีความยาวอย่างน้อย 12 ตัวอักษร');
    process.exit(1);
  }

  const hash = await bcrypt.hash(newPass, 12);
  await pool.query('UPDATE users SET password_hash = $1, is_active = TRUE WHERE id = $2', [
    hash,
    target.id,
  ]);

  console.log(`\nรีเซ็ตรหัสผ่านของ "${target.username}" เรียบร้อยแล้ว!`);
  if (generated) {
    console.log(`รหัสผ่านใหม่: ${newPass}`);
  }
} finally {
  await pool.end();
}
