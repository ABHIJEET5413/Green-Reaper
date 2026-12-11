/**
 * Green Reaper — Final Complete Real-3D QA Suite (M3 Boss + M4 Live 3D Menu & Shop + M5 Offline Verification)
 * Captures:
 * 1. final_01_menu_20x9_phone.png     — Live 3D Main Menu on 20:9 Android phone (zero Reaper cut-off!)
 * 2. final_02_menu_16x9_desktop.png   — Live 3D Main Menu on 16:9 display
 * 3. final_03_armory_shop.png         — Offline Armory Shop modal (upgrades + live 3D aura cosmetics!)
 * 4. final_04_boss_warden_closeup.png — Real 3D Faceless Warden Boss close-up (hood void, pauldrons, crystal staff!)
 * 5. final_05_boss_wavy_ray_combat.png — Active 3D Sinusoidal WAVY-RAY STAFF BEAM + 3 Phantom Shadow Clones + Boss HP Bar!
 * 6. final_06_crypt_escape_portal.png — Unlocked North Crypt Escape Portal Vortex (10/10 Souls!)
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ROOT = path.resolve('.');
const DIST_HTML = 'file:///' + path.join(ROOT, 'dist', 'index.html').replace(/\\/g, '/');
const OUT_DIR = path.join(ROOT, 'docs', 'screenshots');
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 9229;
const PROFILE = path.join(ROOT, '.qa_chrome_final');
fs.rmSync(PROFILE, { recursive: true, force: true });

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu-sandbox',
    '--use-gl=angle',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--allow-file-access-from-files',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    '--window-size=1280,720',
    'about:blank',
  ],
  { stdio: 'ignore' }
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connectCDP() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error('Could not connect to Chrome CDP');
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.errors = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.errors.push(msg.params.exceptionDetails?.text || JSON.stringify(msg.params));
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.errors.push(msg.params.args.map((a) => a.value || a.description).join(' '));
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async evalJS(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return r.result?.value;
  }
  async shot(name) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    const dst = path.join(OUT_DIR, name);
    fs.writeFileSync(dst, Buffer.from(data, 'base64'));
    console.log('Captured:', dst);
  }
}

try {
  const wsUrl = await connectCDP();
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  // 1. Live 3D Main Menu on REAL 20:9 Phone (915x412 @ 2x DPR!)
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 915,
    height: 412,
    deviceScaleFactor: 2,
    mobile: true,
    screenOrientation: { type: 'landscapePrimary', angle: 90 },
  });
  await cdp.send('Page.navigate', { url: DIST_HTML });

  let ready = false;
  for (let i = 0; i < 65; i++) {
    ready = await cdp.evalJS('Boolean(window.__GR_GAME_DEBUG)');
    if (ready) break;
    await sleep(300);
  }
  if (!ready) throw new Error('Game did not initialize in time');
  await sleep(1600);

  const menuPhoneState = await cdp.evalJS('window.__GR_GAME_DEBUG.getState()');
  await cdp.shot('final_01_menu_20x9_phone.png');

  // 2. Live 3D Main Menu on 16:9 Display + Armory Shop Modal
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(700);
  await cdp.shot('final_02_menu_16x9_desktop.png');

  // Buy 1 Scythe Upgrade in Armory Shop and screenshot!
  await cdp.evalJS('window.__GR_GAME_DEBUG.openShop(true); window.__GR_GAME_DEBUG.buyUpgrade("scythe");');
  await sleep(400);
  const shopState = await cdp.evalJS('window.__GR_GAME_DEBUG.getState()');
  await cdp.shot('final_03_armory_shop.png');
  await cdp.evalJS('window.__GR_GAME_DEBUG.openShop(false);');
  await sleep(250);

  // 3. Faceless Warden 3D Boss Close-Up!
  await cdp.evalJS('window.__GR_GAME_DEBUG.showcaseBossCloseup()');
  await sleep(800);
  await cdp.shot('final_04_boss_warden_closeup.png');

  // 4. Active 3D Sinusoidal WAVY-RAY STAFF BEAM + 3 Phantom Shadow Clones + Boss HP Bar + Crimson Boss Minimap Icon!
  await cdp.evalJS('window.__GR_GAME_DEBUG.showcaseBossWavyBeam()');
  await sleep(260);
  const bossCombatState = await cdp.evalJS('window.__GR_GAME_DEBUG.getState()');
  await cdp.shot('final_05_boss_wavy_ray_combat.png');

  // 5. Unlocked 3D North Crypt Escape Portal Vortex (10/10 Smoke Souls!)
  await cdp.evalJS('window.__GR_GAME_DEBUG.showcasePortalUnlocked()');
  await sleep(700);
  const portalState = await cdp.evalJS('window.__GR_GAME_DEBUG.getState()');
  await cdp.shot('final_06_crypt_escape_portal.png');

  console.log('\n=== FINAL M3/M4/M5 REAL-3D QA SUMMARY ===');
  console.log('Menu 20:9 State:', JSON.stringify(menuPhoneState));
  console.log('After Shop Upgrade State:', JSON.stringify(shopState));
  console.log('Boss Wavy-Ray + Clones State:', JSON.stringify(bossCombatState));
  console.log('Escape Portal Unlocked State:', JSON.stringify(portalState));
  console.log('Console/Shader Errors:', cdp.errors.length, JSON.stringify(cdp.errors));

  ws.close();
  if (cdp.errors.length > 0) process.exitCode = 1;
} finally {
  chrome.kill();
  await sleep(250);
  fs.rmSync(PROFILE, { recursive: true, force: true });
}
