// Draws build/icon.png (512×512, transparent corners) from the VelorisCharts VC mark (VC-logo-pack.pdf), white on black, with
// Playwright (a headless Chromium): electron-builder makes the Windows .ico from it.
const path = require("path");
const fs = require("fs");
const pw = require(path.join(__dirname, "..", "..", "node_modules", "playwright"));

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect x="8" y="8" width="496" height="496" rx="112" fill="#000"/>
  <g transform="translate(256 256) scale(0.62) translate(-544 -545.5)" fill="#fff">
    <path d="M235 402H358L477 689H354Z"/><circle cx="470.5" cy="463.5" r="61.5"/>
    <path d="M729 402H853L801 491H729A55 55 0 0 0 729 601H801L853 689H729A143.5 143.5 0 0 1 729 402Z"/></g></svg>`;

(async () => {
  const browser = await pw.chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  await page.setContent(`<html><body style="margin:0;background:transparent">${SVG}</body></html>`);
  const out = path.join(__dirname, "..", "build", "icon.png");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.locator("svg").screenshot({ path: out, omitBackground: true });
  await browser.close();
  console.log("wrote", out);
})();
