/**
 * Green Reaper 3D — Automated WebGL2 Visual & Functional QA Harness
 * Tests BOTH 16:9 HD (1280x720) AND real Android 20:9 phone landscape (915x412 @2x DPR)
 * directly against the standalone offline file:// IIFE bundle!
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9229;
const URL = process.argv[2] || 'file:///C:/Users/abhij/OneDrive/Desktop/major%20project/game/dist/index.html';
const OUT_DIR = path.join(process.cwd(), 'docs', 'screenshots');
fs.mkdirSync(OUT_DIR, { recursive: true });

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gr3d-chrome-qa-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        const list = this.listeners.get(msg.method) || [];
        for (const fn of list) fn(msg.params);
      }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJS(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`JS Error: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result?.value;
  }

  async screenshot(name) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    const fp = path.join(OUT_DIR, `${name}.png`);
    fs.writeFileSync(fp, Buffer.from(data, 'base64'));
    console.log(`Captured: ${fp}`);
    return fp;
  }

  close() {
    this.ws.close();
  }
}

async function waitForDevTools(port, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(250);
  }
  throw new Error('Timed out waiting for Chrome DevTools endpoint');
}

async function main() {
  const chrome = spawn(
    CHROME,
    [
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--headless=new',
      '--window-size=1280,720',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--allow-file-access-from-files',
      '--no-first-run',
      '--no-default-browser-check',
      '--autoplay-policy=no-user-gesture-required',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  const errors = [];

  try {
    const wsUrl = await waitForDevTools(PORT);
    const cdp = new CDPClient(wsUrl);
    await cdp.ready;

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 720,
      deviceScaleFactor: 1,
      mobile: false,
    });

    cdp.on('Runtime.exceptionThrown', (p) => {
      errors.push(`EXCEPTION: ${p.exceptionDetails.text} ${p.exceptionDetails.exception?.description || ''}`);
    });
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error' || p.type === 'warning') {
        const text = p.args.map((a) => a.value ?? a.description ?? '').join(' ');
        if (p.type === 'error' || /shader|webgl|gl_/i.test(text)) {
          errors.push(`CONSOLE[${p.type}]: ${text}`);
        }
      }
    });

    await cdp.send('Page.navigate', { url: URL });
    for (let i = 0; i < 40; i++) {
      const ready = await cdp.evalJS(`document.getElementById('gr-menu')?.classList.contains('active')`);
      if (ready) break;
      await sleep(250);
    }
    await sleep(600);

    // 1. 16:9 Main Menu
    await cdp.screenshot('01_main_menu');

    // 1b. REAL ULTRA-WIDE ANDROID 20:9 PHONE MENU TEST (915x412 @ 2x DPR)!
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 915,
      height: 412,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await sleep(300);
    await cdp.screenshot('phone_20x9_menu');

    // Start match in 20:9 phone viewport to verify wider visibility & compact top-right minimap!
    await cdp.evalJS(`window.__greenReaperDebug.startMatch(959271, true)`);
    await sleep(600);
    await cdp.screenshot('phone_20x9_gameplay');

    // Restore 16:9 HD for full milestone gallery
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 720,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(300);

    // 2. 3D Letterboxed Intro Cinematic
    await cdp.evalJS(`window.__greenReaperDebug.startMatch(959271, false)`);
    await sleep(2200);
    await cdp.screenshot('02_cinematic_intro_shot1');
    await sleep(3400);
    await cdp.screenshot('02b_cinematic_intro_reaper_rise');

    // 3. Skip Intro -> 3D Graveyard World, Acid Rivers, Bridges, Crypt & Compact Minimap
    await cdp.evalJS(`document.getElementById('btn-skip-intro').click()`);
    await sleep(650);
    const playState = await cdp.evalJS(`window.__greenReaperDebug.getState()`);
    await cdp.screenshot('03_gameplay_world');

    // 4. 3D Witch Combat + Dash-Slash Arc & 3D Afterimages
    await cdp.evalJS(`window.__greenReaperDebug.teleportReaperToWitch(); window.__greenReaperDebug.triggerDash();`);
    await sleep(110);
    await cdp.screenshot('04_witch_dash_combat');
    await sleep(450);

    // 5. 3D Bush Hiding
    await cdp.evalJS(`window.__greenReaperDebug.startMatch(959271, true); window.__greenReaperDebug.teleportReaperToBush();`);
    await sleep(450);
    const bushState = await cdp.evalJS(`window.__greenReaperDebug.getState()`);
    await cdp.screenshot('05_bush_hiding');

    // 6. 3D Faceless Warden Boss + WAVY RAY Long-Range Beam Attack!!
    await cdp.evalJS(`window.__greenReaperDebug.teleportReaperToWarden();`);
    await sleep(450);
    await cdp.evalJS(`window.__greenReaperDebug.fireWardenWavyRayNow();`);
    await sleep(180);
    const bossState = await cdp.evalJS(`window.__greenReaperDebug.getState()`);
    await cdp.screenshot('06_warden_wavy_ray_boss');

    // 7. Quality Tier FPS Benchmark (High / Medium / Low)
    const fpsResults = {};
    for (const q of ['high', 'medium', 'low']) {
      await cdp.evalJS(`window.__greenReaperDebug.setQuality('${q}')`);
      await sleep(1050);
      const st = await cdp.evalJS(`window.__greenReaperDebug.getState()`);
      fpsResults[q] = st.fps;
    }
    await cdp.evalJS(`window.__greenReaperDebug.setQuality('high')`);
    await sleep(250);

    // 8. 3D Feet-Up Smoke Dissolve Shader + Slow-Mo Desaturation -> Game Over
    await cdp.evalJS(`window.__greenReaperDebug.startMatch(959271, true); window.__greenReaperDebug.teleportReaperToWarden();`);
    await sleep(450);
    await cdp.evalJS(`window.__greenReaperDebug.triggerDeath();`);
    await sleep(750);
    await cdp.screenshot('07_death_dissolve');
    await sleep(2600);
    await cdp.screenshot('08_game_over');

    console.log('\n=== 3D QA SUMMARY ===');
    console.log('Play State:', JSON.stringify(playState));
    console.log('Bush State:', JSON.stringify(bushState));
    console.log('Boss Wavy Ray State:', JSON.stringify(bossState));
    console.log('Quality FPS:', JSON.stringify(fpsResults));
    console.log('Console/Shader Errors:', errors.length, errors);

    cdp.close();
  } finally {
    chrome.kill();
    await sleep(400);
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }

  if (errors.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
