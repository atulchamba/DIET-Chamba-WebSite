#!/usr/bin/env node
'use strict';
/*
 * Makes the letterheads of the block project offices, without a logo (apps-script/Letterhead.gs):
 *   letterheads/bpo-<block>.png, 2800 x 440.
 * Needed once, and again only when a block is added or its name changes. It needs Playwright and two fonts:
 *   npm install playwright @fontsource/suez-one @fontsource/noto-serif     (in any folder)
 *   NODE_PATH=<that folder>/node_modules node tools/block-letterheads.js [block ...]
 * After a change of the design, also raise the number in LETTERHEAD_2_ (letterheadData_, Letters.gs).
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BLOCKS = ['Banikhet', 'Bharmour', 'Chamba', 'Chowari', 'Garola', 'Gehra', 'Hardaspura', 'Kalhel', 'Kiani', 'Mehla',
  'Pangi', 'Salooni', 'Sihunta', 'Sundla', 'Tissa'];
const font = (name, weight, file) => `@font-face{font-family:${name};font-weight:${weight};src:url(data:font/woff2;base64,${
  fs.readFileSync(require.resolve('@fontsource/' + file)).toString('base64')})}`;

/** The coloured corner on the left; the right one is the same, turned round. */
const CORNER = `<path d="M0 0H330C190 12 80 46 0 118Z" fill="#f59e0b"/><path d="M0 0H215C120 14 50 42 0 86Z" fill="#0b7a4b"/>
  <path d="M0 134C95 52 225 14 420 9C245 22 110 64 0 152Z" fill="#0b7a4b"/><path d="M0 164C100 82 230 34 390 20C245 42 115 92 0 174Z" fill="#7cc6a0"/>`;

const page = block => `<style>${font('Head', 400, 'suez-one/files/suez-one-latin-400-normal.woff2')}
  ${font('Text', 700, 'noto-serif/files/noto-serif-latin-700-normal.woff2')}${font('Text', 600, 'noto-serif/files/noto-serif-latin-600-normal.woff2')}
  body{margin:0;width:1400px;height:220px;position:relative;overflow:hidden;background:#fff;text-align:center}
  svg{position:absolute;inset:0}div{position:absolute;left:0;right:0;white-space:nowrap}</style>
  <svg width="1400" height="220">${CORNER}<g transform="matrix(-1 0 0 1 1400 0)">${CORNER}</g>
  <rect x="18" y="207" width="1030" height="6" fill="#0b7a4b"/><rect x="1048" y="207" width="334" height="6" fill="#f59e0b"/></svg>
  <div style="top:29px;font:400 46px/52px Head;color:#075e3a">O/o The Block Project Officer,</div>
  <div style="top:90px;font:700 33px/44px Text;color:#14235f">Samagra Shiksha, Block ${block}</div>
  <div style="top:141px;font:600 26px/38px Text;color:#14235f">District Chamba (H.P.)</div>`;

(async () => {
  const browser = await chromium.launch();
  const tab = await browser.newPage({ viewport: { width: 1400, height: 220 }, deviceScaleFactor: 2 });
  for (const block of process.argv.length > 2 ? process.argv.slice(2) : BLOCKS) {
    await tab.setContent(page(block));
    await tab.evaluate(() => document.fonts.ready);
    await tab.screenshot({ path: path.join(__dirname, '..', 'letterheads', 'bpo-' + block.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.png') });
  }
  await browser.close();
})();
