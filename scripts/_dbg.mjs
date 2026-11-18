import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('console', m => console.log('console', m.text()));
await page.goto('http://localhost:4173/?play&pos=-30,3,8&cam=-2.2,-0.12,7');
await page.waitForFunction(() => document.body.classList.contains('ready'));
for (let i=0;i<4;i++){ await page.waitForTimeout(800);
console.log(await page.evaluate(() => { const g = window.__game; const v=(o)=>o.toArray().map(n=>+n.toFixed(2)); return { p: v(g.controller.pos), cam: v(g.camera.position), fade: document.getElementById('fade').style.opacity, mode: g.mode, toast: document.getElementById('toast').textContent }; }));}
await browser.close();
