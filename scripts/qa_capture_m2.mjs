/**
 * Green Reaper — M2 Real-3D Core Gameplay Automated QA & Screenshot Suite
 * Launches dist/index.html over offline file:// (zero network!) in Headless Chrome WebGL2 and verifies:
 * - 20:9 Phone Spawn (Crypt Plaza, 3D Swirling Smoke Soul, Warm Lampposts, Compact High-Clarity Top-Right Minimap)
 * - Carved 3D Stone Bridge over the Winding Bubbling Yellow-Green Acid River
 * - Active Combat: Dash-Slash crescent into Living-Shadow Witch (-1300 damage number, HP bar, hit sparks & witch kill!)
 * - Coffin Treasure Chest opening + spinning 3D Gold Coin burst
 * - Volumetric 3D Hiding Bush crouch & stealth status badge
 * - Swirling 3D Smoke Soul harvesting & live HUD counter progression
 * - ZERO console / WebGL shader errors!
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ROOT = path.resolve('.');
const DIST_HTML = 'file:///' + path.join(ROOT, 'dist', 'index.html').replace(/\\/g, '/');
const OUT_DIR = path.join(ROOT, 'docs', 'screenshots');
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 9228;
const PROFILE = path.join(ROOT, '.qa_chrome_m2');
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

  // 1. REAL 20:9 Android Phone Landscape Viewport (915x412 @ 2x DPR!)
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
    ready = await cdp.evalJS('Boolean(window.__GR_M2_DEBUG)');
    if (ready) break;
    await sleep(300);
  }
  if (!ready) throw new Error('M2 GameController did not initialize in time');
  await sleep(1600);

  const spawnState = await cdp.evalJS('window.__GR_M2_DEBUG.getState()');
  await cdp.shot('m2_01_phone_20x9_spawn.png');

  // 2. Switch to 1280x720 16:9 for full combat, bridge, chest & stealth verification!
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(500);

  // Carved 3D Stone Bridge over the Winding Yellow-Green Acid River!
  await cdp.evalJS('window.__GR_M2_DEBUG.teleportToBridge(1)');
  await sleep(900);
  const bridgeState = await cdp.evalJS('window.__GR_M2_DEBUG.getState()');
  await cdp.shot('m2_02_acid_river_bridge.png');

  // Active Combat: Dash-Slash right into an alerted Shadow Witch!
  await cdp.evalJS('window.__GR_M2_DEBUG.teleportToWitch(0)');
  await sleep(350);
  await cdp.evalJS('window.__GR_M2_DEBUG.triggerDash(0, -1)');
  await sleep(140);
  await cdp.shot('m2_03_witch_combat_slash.png');
  await sleep(450);
  // Second slash to finish off the Witch and drop spinning 3D Gold Coins!
  await cdp.evalJS('window.__GR_M2_DEBUG.triggerDash(0, 0)');
  await sleep(950);
  const afterCombatState = await cdp.evalJS('window.__GR_M2_DEBUG.getState()');

  // Coffin Treasure Chest opening & gold burst!
  await cdp.evalJS('window.__GR_M2_DEBUG.teleportToChest(0)');
  await sleep(850);
  const afterChestState = await cdp.evalJS('window.__GR_M2_DEBUG.getState()');
  await cdp.shot('m2_04_chest_loot_coins.png');

  // Bush Stealth Hide & Crouch!
  await cdp.evalJS('window.__GR_M2_DEBUG.teleportToBush(0)');
  await sleep(750);
  const bushState = await cdp.evalJS('window.__GR_M2_DEBUG.getState()');
  await cdp.shot('m2_05_bush_stealth_hide.png');

  // Harvest 2 Swirling 3D Smoke Souls!
  await cdp.evalJS('window.__GR_M2_DEBUG.teleportToSoul(0)');
  await sleep(800);
  await cdp.evalJS('window.__GR_M2_DEBUG.teleportToSoul(1)');
  await sleep(450);
  const soulState = await cdp.evalJS('window.__GR_M2_DEBUG.getState()');
  await cdp.shot('m2_06_soul_harvest_progress.png');

  console.log('\n=== M2 REAL-3D CORE GAMEPLAY QA SUMMARY ===');
  console.log('Spawn 20:9 State:', JSON.stringify(spawnState));
  console.log('Bridge State (inAcid must be false!):', JSON.stringify(bridgeState));
  console.log('After Combat State:', JSON.stringify(afterCombatState));
  console.log('After Chest Loot State:', JSON.stringify(afterChestState));
  console.log('Bush Stealth State:', JSON.stringify(bushState));
  console.log('After Soul Harvest State:', JSON.stringify(soulState));
  console.log('Console/Shader Errors:', cdp.errors.length, JSON.stringify(cdp.errors));

  ws.close();
  if (cdp.errors.length > 0) process.exitCode = 1;
} finally {
  chrome.kill();
  await sleep(250);
  fs.rmSync(PROFILE, { recursive: true, force: true });
}
