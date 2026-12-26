'use strict';
/**
 * Presses every button of the users' area as one kind of user: on the first page, on each page of the
 * menu, and in the windows that these buttons open. A press must do something, without an error on the
 * page, a refusal by the server, or a page that moves sideways.
 *   node buttons.js coord              one kind of user, on a phone
 *   node buttons.js owner 2/4          the second of four parts (to run side by side)
 */
const E = require('./browser.js');
const W = require('./seed.js')();
global.W = W; // the "server" of browser.js

const who = process.argv[2] || 'coord';
const [part, parts] = (process.argv[3] || '1/1').split('/').map(Number);

/* ---------- runs in the page ---------- */
/** The buttons of the top window (or the page), numbered in the attribute data-check. */
const listButtons = () => {
  const windows = [...document.querySelectorAll('dialog[open]')];
  const root = windows.sort((a, b) => a.contains(b) ? -1 : 1).pop() || document.body;
  document.querySelectorAll('[data-check]').forEach(b => b.removeAttribute('data-check'));
  return [...root.querySelectorAll('button,summary,a[href],[role=button]')].filter(b => b.checkVisibility() && b.getClientRects().length).map((b, n) => {
    b.dataset.check = n;
    // The same button on another card counts once: numbers and titles are left out of its name.
    const card = b.closest('article,li,tr');
    const name = (card ? b.innerText : b.getAttribute('aria-label') || b.innerText || b.title || '').replace(/[\d०-९]+/g, 'n').replace(/\s+/g, ' ').trim().slice(0, 60);
    const place = root === document.body ? (card ? 'card' : b.closest('nav,header,footer') ? 'menu' : 'page') : '#' + root.id + ' ' + ((root.querySelector('h2') || {}).innerText || '').slice(0, 40);
    return { n: n, name: name, id: place + ' | ' + (card && b.tagName === 'A' ? 'link' : name), off: b.disabled,
      app: /^(mailto|tel):./.test(b.getAttribute('href') || ''), // opens the mail or phone app, which cannot be seen here
     
      pressed: b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-current') !== null || b.classList.contains('active') };
  });
};
const picture = () => JSON.stringify([document.body.innerHTML, location.href, scrollY, document.activeElement.matches('input,select,textarea') && document.activeElement.id, // a pressed button gets the focus itself: that is nothing
 
  [...document.querySelectorAll('dialog')].map(d => d.open), [...document.querySelectorAll('details')].map(d => d.open),
  [...document.querySelectorAll('input,select,textarea')].map(x => x.type === 'checkbox' || x.type === 'radio' ? x.checked : x.value)]);

(async () => {
  const browser = await E.launch();
  const start = W.snapshot();
  const first = await E.context(browser, W, { email: who + '@example.com' });
  const p0 = await first.newPage();
  E.watch(p0, first.S);
  await E.signin(p0);
  const home = p0.url();
  const kept = await p0.evaluate(() => ({ ...localStorage }));
  const signedIn = W.snapshot();
  const items = await p0.evaluate(() => [...document.querySelectorAll('.menuitem')].filter(m => !m.hidden).map(m => m.textContent.trim()));
  await first.close();

  const c = await E.context(browser, W, { email: who + '@example.com' });
  c.setDefaultTimeout(4000);
  const S = c.S;
  const p = await c.newPage();
  E.watch(p, S);
  let elsewhere = 0; // new windows, files to save, file choosers
  c.on('page', q => { elsewhere++; q.close().catch(() => {}); });
  p.on('download', () => elsewhere++);
  p.on('filechooser', () => elsewhere++);
  await p.addInitScript(() => { window.print = () => { window.answered = true; };
    document.addEventListener('invalid', () => { window.answered = true; }, true); }); // the browser says "Please fill in this field"

  /** Time to answer; a document that is opening gets the time it needs. */
  const settle = async ms => {
    await p.waitForTimeout(ms);
    await p.waitForFunction(() => !document.querySelector('.dv-state.busy'), null, { timeout: 15000 });
  };

  /** The first page as it was, then the way there: a menu item and the buttons pressed. */
  async function goTo(way) {
    W.restore(signedIn);
    await p.goto(E.BASE + 'theme.js');
    await p.evaluate(s => { localStorage.clear(); Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, v)); }, kept);
    await p.goto(home);
    await p.waitForFunction(() => document.querySelector('#menu') && !/Verifying|Loading/.test(document.body.innerText));
    await p.waitForTimeout(80);
    if (way.item) {
      await p.evaluate(t => [...document.querySelectorAll('.menuitem')].find(m => m.textContent.trim() === t).click(), way.item);
      await p.waitForTimeout(200);
    }
    for (const id of way.steps) {
      const b = (await p.evaluate(listButtons)).find(x => x.id === id);
      if (!b) return false;
      await p.locator(`[data-check="${b.n}"]`).click();
      await settle(200);
    }
    return true;
  }

  /** Presses one button. Returns what is wrong ('' when nothing), and whether it opened a window. */
  async function press(way, id) {
    if (!(await goTo(way))) return { fault: 'could not get there again' };
    const b = (await p.evaluate(listButtons)).find(x => x.id === id);
    if (!b) return { fault: 'was gone when the page was opened again' };
    // Wait until the page is still: a page of a document drawn late must not count as the button's work.
    for (let last = '', n = 0; n < 20; n++) {
      const next = await p.evaluate(picture);
      if (next === last) break;
      last = next;
      await p.waitForTimeout(150);
    }
    S.errs.length = S.calls.length = S.dialogs.length = S.blocked.length = elsewhere = 0;
    const before = await p.evaluate(picture);
    const windows = await p.evaluate(() => document.querySelectorAll('dialog[open]').length);
    try {
      await p.locator(`[data-check="${b.n}"]`).click();
    } catch (err) {
      return { fault: 'could not be pressed: ' + (/<[^>]*>[^\n]* intercepts/.exec(err.message) || [String(err.message).split('\n')[0]])[0] };
    }
    if (p.url().startsWith(home)) await settle(250);
    if (!p.url().startsWith(home)) return { fault: S.errs[0] || '' }; // went to another page
    // In a window the form is still empty: the server may say what is missing, but not stumble.
    const refused = S.calls.find(x => x.ok === false && (!b.id.startsWith('#') || /Error:|undefined|not defined|not a function|cannot read|null/i.test(x.error)));
    const now = await p.evaluate(() => ({ sideways: document.documentElement.scrollWidth - innerWidth, answered: window.answered, windows: document.querySelectorAll('dialog[open]').length }));
    const nothing = !b.pressed && !b.app && !elsewhere && !S.calls.length && !S.dialogs.length && !S.blocked.length && !now.answered && (await p.evaluate(picture)) === before;
    return { opened: now.windows > windows,
      fault: S.errs[0] || (refused ? 'the server refused ' + refused.fn + ': ' + refused.error : '') || (now.sideways > 1 ? 'the page moves sideways' : '') || (nothing ? 'does nothing' : '') };
  }

  const seen = new Set();
  const faults = [];
  let pressed = 0, turn = 0;
  const ways = [{ item: '', steps: [] }].concat(items.filter(t => !/sign out|switch account|public website/i.test(t)).map(t => ({ item: t, steps: [] })));
  while (ways.length) {
    const way = ways.shift();
    if (!(await goTo(way))) continue;
    for (const b of await p.evaluate(listButtons)) {
      if (seen.has(b.id) || b.off) continue;
      seen.add(b.id);
      if (!way.steps.length && turn++ % parts !== part - 1) continue; // another part does it, with its windows
      pressed++;
      let r = await press(way, b.id);
      if (r.fault) r = await press(way, b.id); // once more: a busy computer is not a fault of the website
      if (r.fault) faults.push([way.item || 'First page'].concat(way.steps, b.id).join(' > ') + ': ' + r.fault);
      if (r.opened && way.steps.length < 2) ways.push({ item: way.item, steps: way.steps.concat(b.id) });
    }
  }
  W.restore(start);
  console.log((faults.length ? '✗ ' : '✓ ') + who + ' ' + part + '/' + parts + ': ' + pressed + ' buttons pressed' + (faults.length ? ', ' + faults.length + ' with a fault\n  ' + faults.join('\n  ') : ''));
  process.exit(faults.length || !pressed ? 1 : 0);
})();
