#!/usr/bin/env node
/* =========================================================
   tools/lock.js —— 把私人数据加密成密文

   为什么需要它：
   网站是公开仓库，私人后台的数据不能明文放上去。
   所以流程是：
     1. 你在本地编辑  private/data.plain.json   （明文，已在 .gitignore 里，不会提交）
     2. 运行        node tools/lock.js           （读明文，加密，写密文）
     3. 提交        private/data.enc.json        （密文，别人拿到也解不开）
   密码只存在你脑子里，不写进任何文件。

   用法：
     node tools/lock.js            加密（会提示输入密码）
     node tools/lock.js --check    验证密码是否能解开现有的密文
   也可以用环境变量避免交互：SITE_PASS='你的密码' node tools/lock.js
   ========================================================= */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PLAIN = path.join(__dirname, '..', 'private', 'data.plain.json');
const ENC = path.join(__dirname, '..', 'private', 'data.enc.json');

const ITER = 210000;   // PBKDF2 迭代次数，越大越难被暴力破解
const KEYLEN = 32;     // 32 字节 = AES-256
const IVLEN = 12;      // GCM 推荐 12 字节

/* ---------- 读密码（输入时不回显） ---------- */
function askPassword(prompt) {
  return new Promise((resolve) => {
    if (process.env.SITE_PASS) return resolve(process.env.SITE_PASS);

    process.stdout.write(prompt);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    if (stdin.isTTY) stdin.setRawMode(true);

    let buf = '';
    function onData(chunk) {
      const s = chunk.toString('utf8');
      for (const ch of s) {
        if (ch === '\n' || ch === '\r' || ch === '\u0004') {      // 回车 / Ctrl+D
          stdin.removeListener('data', onData);
          if (stdin.isTTY) stdin.setRawMode(wasRaw);
          process.stdout.write('\n');
          return resolve(buf);
        } else if (ch === '\u0003') {                             // Ctrl+C
          process.stdout.write('\n已取消\n');
          process.exit(1);
        } else if (ch === '\u007f' || ch === '\b') {              // 退格
          buf = buf.slice(0, -1);
        } else {
          buf += ch;
        }
      }
    }
    stdin.on('data', onData);
    stdin.resume();
  });
}

/* ---------- 加密 ---------- */
function encrypt(plaintext, password) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(IVLEN);
  const key = crypto.pbkdf2Sync(password, salt, ITER, KEYLEN, 'sha256');

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();     // GCM 自带的完整性校验：密文被改过就会解密失败

  return {
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iter: ITER,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    // 认证标签拼在密文后面
    ct: Buffer.concat([ct, tag]).toString('base64')
  };
}

/* ---------- 解密（--check 用） ---------- */
function decrypt(payload, password) {
  const salt = Buffer.from(payload.salt, 'base64');
  const iv = Buffer.from(payload.iv, 'base64');
  const all = Buffer.from(payload.ct, 'base64');
  const ct = all.subarray(0, all.length - 16);
  const tag = all.subarray(all.length - 16);

  const key = crypto.pbkdf2Sync(password, salt, payload.iter, KEYLEN, 'sha256');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

/* ---------- 主流程 ---------- */
async function main() {
  const isCheck = process.argv.includes('--check');

  if (isCheck) {
    if (!fs.existsSync(ENC)) return console.log('还没有密文文件，先跑一次 node tools/lock.js');
    const payload = JSON.parse(fs.readFileSync(ENC, 'utf8'));
    const pw = await askPassword('密码：');
    try {
      const text = decrypt(payload, pw);
      const data = JSON.parse(text);
      console.log('✓ 密码正确，能解开。');
      console.log('  数据更新于：' + (data.updatedAt || '未知'));
      console.log('  任务条数：' + countTasks(data));
    } catch (e) {
      console.log('✗ 密码错误，或者密文文件被改动过。');
      process.exit(1);
    }
    return;
  }

  if (!fs.existsSync(PLAIN)) {
    console.log('找不到 private/data.plain.json');
    console.log('先复制一份模板过去：cp private/data.example.json private/data.plain.json');
    process.exit(1);
  }

  const plain = fs.readFileSync(PLAIN, 'utf8');
  JSON.parse(plain);   // 提前校验一下 JSON 格式，别把坏数据加密进去

  const pw = await askPassword('设置密码（至少 10 位，输入时不显示）：');
  if (pw.length < 10) {
    console.log('✗ 密码太短。仓库是公开的，短密码扛不住离线暴力破解。');
    process.exit(1);
  }
  const pw2 = await askPassword('再输一遍确认：');
  if (pw !== pw2) {
    console.log('✗ 两次输入不一致。');
    process.exit(1);
  }

  const payload = encrypt(plain, pw);
  fs.writeFileSync(ENC, JSON.stringify(payload, null, 2) + '\n');

  console.log('✓ 已加密 → private/data.enc.json');
  console.log('  密文大小：' + (fs.statSync(ENC).size / 1024).toFixed(1) + ' KB');
  console.log('  接下来：git add private/data.enc.json && git commit -m "更新私人数据" && git push');
  console.log('  记得：data.plain.json 绝对不要提交。');
}

function countTasks(data) {
  let n = 0;
  (data.tracks || []).forEach(t => (t.stages || []).forEach(s => { n += (s.tasks || []).length; }));
  return n;
}

main().catch(e => { console.error(e); process.exit(1); });
