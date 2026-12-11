/**
 * Green Reaper — M1 Real-3D Visual Vertical Slice QA Capture (Headless Chrome WebGL2 over offline file://)
 * Captures 20:9 phone, 16:9 gameplay, Reaper & Witch 3D close-ups, Dash-Slash action, Bush crouch, and Wide Arena,
 * and logs FPS across Ultra / High / Medium / Low + Reaper screen-height % + 0 console/shader errors!
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ROOT = path.resolve('.');
const DIST_HTML = 'file:///' + path.join(ROOT, 'dist', 'index.html').replace(/\\/g, '/');
const OUT_DIR = path.join(ROOT, 'docs', 'screenshots');
fs.mkdirSync(OUT_DIR, { recursive: true });

const PORT = 9227;
const PROFILE = path.join(ROOT, '.qa_chrome_m1');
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

  // 1. Capture REAL 20:9 Android Phone Landscape Viewport FIRST (915x412 @ 2x DPR!)
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 915,
    height: 412,
    deviceScaleFactor: 2,
    mobile: true,
    screenOrientation: { type: 'landscapePrimary', angle: 90 },
  });
  await cdp.send('Page.navigate', { url: DIST_HTML });

  // Wait for all 14 real-3D GLB models + HDRI + PBR terrain to preload offline!
  let ready = false;
  for (let i = 0; i < 60; i++) {
    ready = await cdp.evalJS('Boolean(window.__greenReaperM1)');
    if (ready) break;
    await sleep(300);
  }
  if (!ready) throw new Error('M1 Vertical Slice did not initialize in time');
  await sleep(1600);

  const phoneState = await cdp.evalJS('window.__greenReaperM1.getTelemetry()');
  await cdp.shot('m1_01_phone_20x9_gameplay.png');

  // 2. Switch to 16:9 (1280x720) for detailed inspection shots
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(900);
  const desktopState = await cdp.evalJS('window.__greenReaperM1.getTelemetry()');
  await cdp.shot('m1_02_desktop_16x9_gameplay.png');

  // 3. Close-up of Real Rigged 3D Green Reaper (Skull, Eyes, Ribcage, Chains, Cloak, Scythe!)
  await cdp.evalJS('window.__greenReaperM1.setCameraPreset("reaper_closeup")');
  await sleep(700);
  await cdp.shot('m1_03_reaper_closeup_3d.png');

  // 4. Close-up of Real Rigged 3D Shadow Witch (Female Anatomy, White Eyes, 36 Hair Locks, Torn Dress!)
  await cdp.evalJS('window.__greenReaperM1.setCameraPreset("witch_closeup")');
  await sleep(700);
  await cdp.shot('m1_04_witch_closeup_3d.png');

  // 5. Mid-Dash-Slash Combat Cleave!
  await cdp.evalJS('window.__greenReaperM1.moveToHeroClearing()');
  await sleep(400);
  await cdp.evalJS('window.__greenReaperM1.triggerDash()');
  await sleep(140);
  await cdp.shot('m1_05_dash_slash_action.png');
  await sleep(500);

  // 6. Bush Stealth Crouch (`HideCrouch` + `● HIDDEN IN BUSH` pill!)
  await cdp.evalJS('window.__greenReaperM1.moveToBush()');
  await sleep(700);
  const bushState = await cdp.evalJS('window.__greenReaperM1.getTelemetry()');
  await cdp.shot('m1_06_bush_hide_crouch.png');

  // 7. Wide Arena Showcase (Crypt + Warm Amber Lanterns + Yellow-Green Acid Pool + Stone Bridge + Trees!)
  await cdp.evalJS('window.__greenReaperM1.moveToHeroClearing(); window.__greenReaperM1.setCameraPreset("arena_wide");');
  await sleep(700);
  await cdp.shot('m1_07_arena_overview.png');

  // 8. Quality Tier FPS Sweep (Ultra / High / Medium / Low)
  await cdp.evalJS('window.__greenReaperM1.setCameraPreset("gameplay")');
  const tierFps = {};
  for (const tier of ['ultra', 'high', 'medium', 'low']) {
    await cdp.evalJS(`window.__greenReaperM1.setQuality("${tier}")`);
    await sleep(1100);
    const t = await cdp.evalJS('window.__greenReaperM1.getTelemetry()');
    tierFps[tier] = { fps: t.fps, calls: t.drawCalls, tris: t.triangles };
  }

  console.log('\n=== M1 REAL-3D VISUAL VERTICAL SLICE QA ===');
  console.log('Phone 20:9 State:', JSON.stringify(phoneState));
  console.log('Desktop 16:9 State:', JSON.stringify(desktopState));
  console.log('Bush Hide State:', JSON.stringify(bushState));
  console.log('Tier Benchmarks:', JSON.stringify(tierFps));
  console.log('Console/Shader Errors:', cdp.errors.length, cdp.errors);

  ws.close();
} finally {
  chrome.kill();
  await sleep(300);
  fs.rmSync(PROFILE, { recursive: true, force: true });
}
