#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadEnvFile() {
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

function runPreflight(mode) {
  // 1. Ensure shared core is synchronized across Web and Mini Program.
  execFileSync(process.execPath, [path.join(rootDir, 'scripts', 'sync-core.mjs'), '--check'], {
    stdio: 'inherit',
  });

  // 2. Run unit + cross-platform parity tests.
  execFileSync(process.execPath, ['--test', path.join(rootDir, 'site', 'tests', 'calculator.test.mjs')], {
    stdio: 'inherit',
  });

  // 3. Validate miniprogram/app.json and project.config.json.
  const appJsonPath = path.join(rootDir, 'miniprogram', 'app.json');
  const projectConfigPath = path.join(rootDir, 'project.config.json');
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
  const projectConfig = JSON.parse(fs.readFileSync(projectConfigPath, 'utf8'));

  if (!Array.isArray(appJson.pages) || appJson.pages.length === 0) {
    throw new Error('miniprogram/app.json must define at least one page.');
  }
  for (const page of appJson.pages) {
    for (const ext of ['.js', '.wxml', '.wxss', '.json']) {
      const p = path.join(rootDir, 'miniprogram', page + ext);
      if (!fs.existsSync(p)) {
        throw new Error(`Missing page file: ${path.relative(rootDir, p)}`);
      }
    }
  }

  // 4. Security check: ensure no private key files are tracked by git.
  try {
    const tracked = execFileSync('git', ['ls-files'], { cwd: rootDir, encoding: 'utf8' });
    const leaked = tracked
      .split(/\r?\n/)
      .filter((f) => /(^|\/)(private\..*\.key|.*\.key|.*\.pem|\.env)$/.test(f));
    if (leaked.length > 0) {
      throw new Error(`Security block: private credential tracked by git: ${leaked.join(', ')}`);
    }
  } catch (err) {
    if (err && String(err.message).startsWith('Security block:')) throw err;
  }

  // 5. Check review compliance: warn if miniprogram contains external http(s) links.
  const indexWxml = fs.readFileSync(path.join(rootDir, 'miniprogram', 'pages', 'index', 'index.wxml'), 'utf8');
  if (/https?:\/\//i.test(indexWxml)) {
    throw new Error('Compliance block: external URL detected in miniprogram/pages/index/index.wxml');
  }

  console.log('Preflight checks passed.');
  if (mode === 'check') return null;

  const appid = process.env.WECHAT_APPID || projectConfig.appid;
  if (!appid || appid === 'touristappid') {
    throw new Error(
      'Missing real WeChat AppID. Set WECHAT_APPID in .env (or environment) or update project.config.json.'
    );
  }

  const keyPathRaw = process.env.WECHAT_PRIVATE_KEY_PATH || `private.${appid}.key`;
  const privateKeyPath = path.isAbsolute(keyPathRaw) ? keyPathRaw : path.join(rootDir, keyPathRaw);
  if (!fs.existsSync(privateKeyPath)) {
    throw new Error(
      `Missing WeChat upload private key at: ${privateKeyPath}\n` +
        'Download it from mp.weixin.qq.com -> 开发管理 -> 开发设置 -> 小程序代码上传, and configure IP whitelist.'
    );
  }

  return { appid, privateKeyPath };
}

async function main() {
  loadEnvFile();
  const mode = process.argv[2] || 'check';
  if (!['check', 'preview', 'upload'].includes(mode)) {
    console.error('Usage: node scripts/mp-ci.mjs <check|preview|upload>');
    process.exit(1);
  }

  const creds = runPreflight(mode);
  if (!creds) return;

  let ci;
  try {
    const mod = await import('miniprogram-ci');
    ci = mod.default || mod;
  } catch {
    console.error('`miniprogram-ci` is not installed yet. Run: npm install -D miniprogram-ci');
    process.exit(1);
  }

  const version =
    process.env.MP_VERSION ||
    (fs.existsSync(path.join(rootDir, 'VERSION'))
      ? fs.readFileSync(path.join(rootDir, 'VERSION'), 'utf8').trim()
      : '1.0.0');
  const desc = process.env.MP_DESC || `买房底气测算 ${version} (${mode})`;
  const robot = Number(process.env.MP_ROBOT || 1);

  const project = new ci.Project({
    appid: creds.appid,
    type: 'miniProgram',
    projectPath: path.join(rootDir, 'miniprogram'),
    privateKeyPath: creds.privateKeyPath,
    ignores: ['node_modules/**/*'],
  });

  const setting = {
    es6: true,
    es7: true,
    minifyJS: true,
    minifyWXML: true,
    minifyWXSS: true,
    autoPrefixWXSS: true,
  };

  if (mode === 'preview') {
    const qrcodePath = path.join(rootDir, '.mp-preview-qrcode.jpg');
    const res = await ci.preview({
      project,
      desc,
      robot,
      setting,
      qrcodeFormat: 'image',
      qrcodeOutputDest: qrcodePath,
      onProgressUpdate: console.log,
    });
    console.log('Preview generated:', qrcodePath);
    console.log(res);
  } else if (mode === 'upload') {
    const res = await ci.upload({
      project,
      version,
      desc,
      robot,
      setting,
      onProgressUpdate: console.log,
    });
    console.log(`Uploaded version ${version} to WeChat MP backend.`);
    console.log(res);
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
