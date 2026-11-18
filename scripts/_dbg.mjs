import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('console', m => { if (m.type()!=='warning') console.log('console', m.text().slice(0,3000)); });
await page.goto('http://localhost:4173/?play&noscale');
await page.waitForFunction(() => document.body.classList.contains('ready'));
await page.waitForTimeout(1500);
console.log(await page.evaluate(() => { const g = window.__game; const t = g.scene.getObjectByName('terrain'); const progs = g.ink.renderer.info.programs.map(p=>p.name+':'+p.cacheKey.slice(0,80)); return { obc: t.material.onBeforeCompile.toString().slice(0,200), progs }; }));
await browser.close();
