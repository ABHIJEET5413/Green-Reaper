import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const androidAssetsDir = path.join(root, 'android', 'app', 'src', 'main', 'assets', 'www');

if (!fs.existsSync(distDir)) {
  console.error('dist/ does not exist. Run npm run build first.');
  process.exit(1);
}

fs.rmSync(androidAssetsDir, { recursive: true, force: true });
fs.mkdirSync(androidAssetsDir, { recursive: true });
fs.cpSync(distDir, androidAssetsDir, { recursive: true });

// Safety verification: ensure references/ is NEVER present in Android assets
const forbidden = path.join(androidAssetsDir, 'references');
if (fs.existsSync(forbidden)) {
  fs.rmSync(forbidden, { recursive: true, force: true });
}

console.log(`Synced dist/ -> ${androidAssetsDir}`);
