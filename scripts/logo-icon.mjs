// src/lib/assets/logo.svg から、スマホのホーム画面のアイコン（static/apple-touch-icon.png）を作り直す（Issue #282）
//   node scripts/logo-icon.mjs
// 角は端末が丸めるので、丸めずに隅まで塗る
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const root = join(import.meta.dirname, '..');
const svg = readFileSync(join(root, 'src/lib/assets/logo.svg'), 'utf8')
	.replace(' rx="14"', '')
	.replace('<svg ', '<svg width="180" height="180" style="display:block" ');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 180, height: 180 } });
await page.setContent(`<body style="margin:0">${svg}`);
await page.screenshot({ path: join(root, 'static/apple-touch-icon.png') });
await browser.close();
