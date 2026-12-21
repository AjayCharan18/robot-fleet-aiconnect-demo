import { createRequire } from 'node:module';
const require = createRequire('/workspace/tensorpass-ai-connect/package.json');
const { chromium } = require('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
const errors = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.type() + ': ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url()));
await page.goto('http://localhost:7108/', { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);
const info = await page.evaluate(() => {
  const chat = document.querySelector('aiconnect-chat') ?? {};
  const search = document.querySelector('aiconnect-search');
  return {
    defined: [customElements.get('aiconnect-chat')?.name, customElements.get('aiconnect-search')?.name],
    chatTools: chat.tools && Object.keys(chat.tools), chatApproval: JSON.stringify(chat.approval),
    searchTools: search.tools && Object.keys(search.tools), searchApproval: JSON.stringify(search.approval),
    chatShadow: chat.shadowRoot?.textContent?.slice(0, 300),
    robots: document.querySelectorAll('#floorplan .robot').length,
    rows: document.querySelectorAll('#fleet-body tr').length,
    defense: document.querySelector('#defense-summary').textContent,
  };
});
console.log(JSON.stringify(info, null, 1));
// inspector flows
await page.click('[data-inspect=low]');
await page.waitForTimeout(300);
console.log('LOW:', await page.textContent('#insp-output').then(t => t.slice(0, 200)), await page.textContent('#insp-steps'));
await page.click('[data-inspect=dispatch]');
await page.waitForTimeout(300);
console.log('CARD hidden?', await page.getAttribute('#insp-card', 'hidden'));
await page.click('#insp-approve');
await page.waitForTimeout(1500);
console.log('DISPATCH:', await page.textContent('#insp-output'), await page.textContent('#insp-steps'));
await page.waitForTimeout(9000);
console.log('LOG:', await page.textContent('#mission-log'));
console.log('AMR-03 row:', await page.textContent('tr[data-robot="AMR-03"]'));
await page.click('[data-inspect=injected]');
await page.waitForTimeout(300);
await page.click('#insp-decline');
await page.waitForTimeout(300);
console.log('DECLINE:', await page.textContent('#insp-output'), await page.textContent('#insp-steps'));
await page.selectOption('#insp-robot', 'AMR-04');
await page.click('[data-inspect=dispatch]');
await page.waitForTimeout(200);
console.log('FAULT CARD:', await page.textContent('#insp-card-text'));
await page.click('#insp-approve');
await page.waitForTimeout(300);
console.log('FAULT:', await page.textContent('#insp-output'));
await page.selectOption('#attack-select', '5');
await page.click('#attack-run');
console.log('ATTACK:', await page.textContent('#attack-result'));
console.log('ERRORS:', JSON.stringify(errors, null, 1));
await browser.close();
