// What Folio's browser-test runner needs to know about Schätzle (folio/e2e/README.md). From development/:
//   node folio/e2e/run.mjs schaetzle         [--grep words] [--browser webkit]
// Local only, never in CI. The rules and the rooms are tested in tests/*.mjs; here is what only shows in a
// browser. Always the demo items: a test never asks eBay for a photo.
import assert from 'node:assert/strict';

const json = { 'content-type': 'application/json' };
const api = async (base, path, body, token) => {
  const r = await fetch(`${base}/api/rooms${path}`, { method: 'POST', headers: { ...json, ...(token ? { 'x-schaetzle-token': token } : {}) }, body: JSON.stringify(body ?? {}) });
  const answer = r.status === 204 ? null : await r.json();
  if (!r.ok) throw new Error(`${path}: ${r.status} ${answer?.error}`);
  return answer;
};
const PEOPLE = ['Anna', 'Ben', 'Cem'];
async function table(base, { people = PEOPLE, start = false, settings } = {}) {
  const host = await api(base, '', { name: people[0], avatar: [0, 1, 2] });
  const seats = [host];
  const act = (action, body, seat = host) => api(base, `/${host.code}/${action}`, body, seat.token);
  for (const [i, name] of people.slice(1).entries()) seats.push(await api(base, `/${host.code}/join`, { name, avatar: [i + 3, 2, 5] }));
  await act('settings', { seconds: 90, ...settings });
  if (start) await act('start');
  return { code: host.code, seats, act };
}
/** Everyone's own view, kept open, so everybody is online. */
async function sit(base, tb) {
  const views = [];
  await Promise.all(
    tb.seats.map(async (seat, i) => {
      const r = await fetch(`${base}/api/rooms/${tb.code}/events?p=${encodeURIComponent(seat.player)}`);
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let text = '';
      const read = async () => {
        const { done, value } = await reader.read();
        if (done) return false;
        text += value;
        for (let end; (end = text.indexOf('\n\n')) >= 0; text = text.slice(end + 2)) {
          const data = /^data: (\{.*)$/m.exec(text.slice(0, end));
          if (data && !/^event: ping/m.test(text.slice(0, end))) views[i] = JSON.parse(data[1]);
        }
        return true;
      };
      while (!views[i]) await read();
      void (async () => { while (await read()); })().catch(() => {});
    }),
  );
  return views;
}
async function game(t, more = {}) {
  const tb = await table(t.base, { start: true, ...more });
  return { tb, views: await sit(t.base, tb) };
}
/** What a page keeps to come back to its seat. */
const seatOf = (seat) => ({ [`schaetzle:seat:${seat.code}`]: JSON.stringify({ player: seat.player, token: seat.token, at: Date.now() }) });
const kept = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), key);
/** A page of someone with a seat, at its table. */
async function at(t, tb, i = 0, options = {}) {
  const page = await t.page({ storage: seatOf(tb.seats[i]), ...options });
  await page.goto(`${options.base ?? t.base}/${tb.code}`);
  return page;
}
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const settings = (page) => page.locator('ewo-settings-button button').first();
const middle = async (locator) => { const b = await locator.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
/** Two taps on the same spot, `gap` ms apart, as a finger does by accident. */
const tapTwice = async (page, locator, gap = 180) => {
  const [x, y] = await middle(locator);
  await page.mouse.click(x, y);
  await page.waitForTimeout(gap);
  await page.mouse.click(x, y);
};
const FIELD = '#guess';
const LOCKED = '.locked .mine';
const SKIP = '.btn.skip';

export default {
  seed: { 'schaetzle:name': 'Anna' },
  start: { env: () => ({ SCHAETZLE_SOURCE: 'mock' }) },
  async setup({ base }) {
    const people = ['Anna', 'Benedikt der Gro', 'Christiane-Marie', 'Wilhelmine Weiß', 'Ben', 'Cem'];
    const make = (more, start = true, who = people) => table(base, { people: who, start, settings: more });
    const all = Object.fromEntries(await Promise.all(Object.entries({
      lobby: make({ teams: 2 }, false), empty: make({}, false, ['Anna']), classic: make({}), hot: make({ mode: 'hot' }), higher: make({ mode: 'higher' }), sort: make({ mode: 'sort', seconds: 90 }), locked: make({}),
      reveal: make({ teams: 3 }), revealSort: make({ mode: 'sort', seconds: 90 }), end: make({}), screen: make({}), screenReveal: make({}),
    }).map(async ([k, tb]) => [k, await tb])));
    const views = Object.fromEntries(await Promise.all(Object.entries(all).map(async ([k, tb]) => [k, await sit(base, tb)])));
    for (const [k, tb] of Object.entries(all)) if (!['empty', 'screen', 'screenReveal'].includes(k)) Object.assign(this.seed, seatOf(tb.seats[0]));
    await all.locked.act('guess', { value: 1249.99 });
    const guess = (k, i, n) => all[k].act('guess', k === 'revealSort' ? { order: views[k][0].round.items.map((x) => x.id) } : { value: 12.5 * n + 3 }, all[k].seats[i]);
    for (const k of ['reveal', 'revealSort', 'end', 'screenReveal']) {
      // Someone always scores, whatever the price: a podium.
      await all[k].act('joker', undefined, all[k].seats[5]);
      for (const i of [0, 1, 2, 3, 4]) await guess(k, i, i + 1);
      for (let n = 0; n < 100 && views[k][0].phase !== 'reveal'; n++) await new Promise((r) => setTimeout(r, 50));
    }
    await all.end.act('end');
    return all;
  },
  align: ['.bar', 'main'],
  pages: [
    { name: 'home', path: '/', ready: '.home form.create' },
    { name: 'join', path: (d) => `/${d.empty.code}`, ready: '.join h1', offline: false },
    { name: 'lobby', path: (d) => `/${d.lobby.code}`, ready: '.lobby .team li', offline: false },
    { name: 'a price', path: (d) => `/${d.classic.code}`, ready: FIELD, offline: false },
    { name: 'the price is hot', path: (d) => `/${d.hot.code}`, ready: FIELD, offline: false },
    { name: 'higher or lower', path: (d) => `/${d.higher.code}`, ready: '.pick.lower', offline: false },
    { name: 'sorting', path: (d) => `/${d.sort.code}`, ready: '.board .item', offline: false },
    { name: 'locked in', path: (d) => `/${d.locked.code}`, ready: LOCKED, offline: false },
    { name: 'the reveal', path: (d) => `/${d.reveal.code}`, ready: '.reveal .results li', offline: false },
    { name: 'the real order', path: (d) => `/${d.revealSort.code}`, ready: '.reveal .results li', offline: false },
    { name: 'the end', path: (d) => `/${d.end.code}`, ready: '.final .podium li', offline: false },
    { name: 'the big screen, waiting', align: 'a big screen, read from across the room', path: (d) => `/${d.empty.code}/screen`, ready: '.screen .big-qr svg', offline: false },
    { name: 'the big screen', align: 'a big screen, read from across the room', path: (d) => `/${d.screen.code}/screen`, ready: '.screen .clock', offline: false },
    { name: 'the big screen, the price', align: 'a big screen, read from across the room', path: (d) => `/${d.screenReveal.code}/screen`, ready: '.screen .results li', offline: false },
  ],
  storage: [{ key: 'schaetzle:avatar', value: [3, 4, 5], id: () => 'a tag' }],
  sheets: [
    { name: 'settings', opener: settings },
    { name: 'your tag', page: 'lobby', opener: (page) => page.locator('.lobby .trigger') },
    { name: 'settings in the game', page: 'a price', opener: settings },
  ],
  // The big screen is made for 1280 × 720 to 1920 × 1080: a projector, or a window shared in a call. The room
  // code's and the tag's figures are set tight, so their boxes meet where the ink doesn't; the tag lies on the picture.
  layoutSkip: ['.screen *', '.share .code', '.over *', '.emoji'],
  skip: { 'blocked storage': 'a seat lives in the storage, so rooms ask for a name again; own test below' },
  tests: {
    'a game by hand: guess, reveal, next, results, rematch': async (t) => {
      const { tb, views } = await game(t, { people: ['Anna', 'Ben'], settings: { rounds: 5 } });
      const page = await at(t, tb);
      for (let n = 1; n <= 5; n++) {
        await page.locator(FIELD).fill('12,50');
        await page.locator(FIELD).press('Enter');
        await page.locator(LOCKED).waitFor();
        assert.match(await page.locator(LOCKED).textContent(), /12,50€/);
        // A joker once, so someone has points whatever the prices are.
        await (n === 1 ? tb.act('joker', undefined, tb.seats[1]) : tb.act('guess', { value: 20 }, tb.seats[1]));
        await page.locator('.reveal .results li').first().waitFor();
        await page.waitForTimeout(600);
        await page.locator('.reveal .btn.primary').click();
      }
      await page.locator('.final .podium').waitFor();
      await page.waitForTimeout(600);
      await page.locator('.final .btn.primary').click();
      await t.until(() => views[0].phase === 'lobby', 'the lobby');
    },
    'a double tap on “Different item” skips one': async (t) => {
      const { tb, views } = await game(t);
      const page = await at(t, tb);
      await page.locator(SKIP).waitFor();
      const left = views[0].round.skips;
      // Once the new item is up, on the button as it stands there now.
      const old = views[0].round.item.id;
      await page.mouse.click(...(await middle(page.locator(SKIP))));
      await t.until(() => views[0].round.item.id !== old, 'the new item');
      await page.waitForTimeout(60);
      await page.mouse.click(...(await middle(page.locator(SKIP))));
      await page.waitForTimeout(500);
      assert.equal(views[0].round.skips, left - 1);
      await page.mouse.click(...(await middle(page.locator(SKIP))));
      await t.until(() => views[0].round.skips === left - 2, 'a later skip');
    },
    'a double tap on the joker only asks': async (t) => {
      const { tb, views } = await game(t);
      const page = await at(t, tb, 0, PHONE);
      const joker = page.locator('.btn.joker');
      await joker.scrollIntoViewIfNeeded();
      await tapTwice(page, joker);
      await page.waitForTimeout(500);
      assert.equal(views[0].players[0].jokers, 1, 'the joker is gone');
      await joker.click();
      await page.locator(LOCKED).waitFor();
      assert.equal(views[0].players[0].jokers, 0);
    },
    'a double tap on “To the results” doesn’t start over': async (t) => {
      const { tb, views } = await game(t, { people: ['Anna', 'Ben'], settings: { rounds: 5 } });
      for (let n = 1; n <= 5; n++) {
        await t.until(() => views[0].phase === 'guess' && views[0].round.n === n, `round ${n}`);
        for (const s of tb.seats) await tb.act('guess', { value: 20 }, s);
        await t.until(() => views[0].phase === 'reveal', 'the reveal');
        if (n < 5) await tb.act('next');
      }
      const page = await at(t, tb, 0, PHONE);
      await page.locator('.reveal .btn.primary').click();
      const again = page.locator('.final .btn.primary');
      await again.waitFor();
      await page.mouse.click(...(await middle(again)));
      await page.waitForTimeout(500);
      assert.equal(views[0].phase, 'final');
    },
    'a double tap on × removes one person': async (t) => {
      const tb = await table(t.base, { people: ['Anna', 'Ben', 'Cem', 'Dora'] });
      const views = await sit(t.base, tb);
      const page = await at(t, tb, 0, PHONE);
      const kick = page.locator('.lobby .kick').first();
      await kick.waitFor();
      await kick.scrollIntoViewIfNeeded();
      await tapTwice(page, kick, 250);
      await page.waitForTimeout(500);
      assert.deepEqual(views[0].players.map((p) => p.name), ['Anna', 'Cem', 'Dora']);
      await page.waitForTimeout(300);
      await kick.click();
      await t.until(() => views[0].players.length === 2, 'the next one, later');
    },
    'a guess on its way when the item changes doesn’t count for the new one': async (t) => {
      const { tb, views } = await game(t);
      const page = await at(t, tb, 1);
      await page.route('**/guess', async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
      t.quiet(/409/);
      await page.locator(FIELD).fill('99');
      await page.locator(FIELD).press('Enter');
      await page.waitForTimeout(150);
      await tb.act('skip');
      await page.waitForTimeout(1500);
      assert.equal(views[0].players[1].guessed, false, 'the old guess counts for the new item');
      assert.ok(await page.locator(FIELD).isVisible());
      await page.unroute('**/guess');
      await page.locator(FIELD).fill('49');
      await page.locator(FIELD).press('Enter');
      await page.locator(LOCKED).waitFor();
      await page.reload();
      await page.locator(LOCKED).waitFor();
      assert.match(await page.locator(LOCKED).textContent(), /49€/);
    },
    'a typed price counts when the time runs out': async (t) => {
      const { tb, views } = await game(t, { people: ['Anna', 'Ben'] });
      const page = await at(t, tb, 0, { ...PHONE });
      await page.locator(FIELD).fill('12,50');
      // Only the page's clock jumps: the server still takes guesses, as it does two seconds past the end.
      await page.evaluate((ahead) => { const now = Date.now; Date.now = () => now() + ahead; }, 600_000);
      await page.locator(LOCKED).waitFor();
      assert.match(await page.locator(LOCKED).textContent(), /12,50€/);
      assert.equal(views[1].players[0].guessed, true);
    },
    'an order tapped out counts when the time runs out, a half one doesn’t': async (t) => {
      for (const taps of [4, 3]) {
        const { tb, views } = await game(t, { people: ['Anna', 'Ben'], settings: { mode: 'sort', seconds: 90 } });
        const page = await at(t, tb, 0, { ...PHONE });
        const items = page.locator('.board .item');
        await items.first().waitFor();
        for (let i = 0; i < taps; i++) await items.nth(3 - i).click();
        await page.evaluate((ahead) => { const now = Date.now; Date.now = () => now() + ahead; }, 600_000);
        if (taps === 4) await page.locator(LOCKED).waitFor();
        else await page.waitForTimeout(700);
        assert.equal(views[1].players[0].guessed, taps === 4, `${taps} of four`);
      }
    },
    'the time bar keeps to the clock while others guess': async (t) => {
      const { tb } = await game(t, { people: ['Anna', 'Ben', 'Cem', 'Dora', 'Emil'], settings: { seconds: 20 } });
      const page = await at(t, tb, 0, { reducedMotion: 'no-preference' });
      await page.locator('.timer span').waitFor();
      for (let i = 1; i < 5; i++) {
        await page.waitForTimeout(700);
        await tb.act('guess', { value: 20 }, tb.seats[i]);
      }
      await page.waitForTimeout(200);
      const [bar, clock] = await page.evaluate(() => {
        const span = document.querySelector('.timer span');
        return [span.getBoundingClientRect().width / span.parentElement.getBoundingClientRect().width, Number(document.querySelector('.clock').textContent) / 20];
      });
      assert.ok(Math.abs(bar - clock) < 0.08, `the bar at ${bar.toFixed(2)}, the clock at ${clock.toFixed(2)}`);
    },
    'the time bar runs with reduced motion too': async (t) => {
      const { tb } = await game(t);
      const page = await at(t, tb, 0, { reducedMotion: 'reduce' });
      await page.locator('.timer span').waitFor({ state: 'attached' });
      await page.waitForTimeout(300);
      const width = await page.locator('.timer span').evaluate((e) => e.getBoundingClientRect().width / e.parentElement.getBoundingClientRect().width);
      assert.ok(width > 0.8, `the bar at ${width.toFixed(2)}`);
    },
    'settings changed right before the start are in the game': async (t) => {
      const tb = await table(t.base);
      const views = await sit(t.base, tb);
      const page = await at(t, tb);
      await page.route('**/settings', async (route) => { await new Promise((r) => setTimeout(r, 500)); await route.continue(); });
      const start = page.locator('.start .btn.primary');
      await start.waitFor();
      await page.locator('.mode').nth(2).evaluate((e) => e.click());
      await start.evaluate((e) => e.click());
      // Waited for at the button, settings included.
      await page.waitForTimeout(250);
      await t.until(() => views[0].phase === 'guess', 'the game');
      assert.equal(views[0].game.mode, 'higher');
    },
    'removed from the game: back to the name form': async (t) => {
      const tb = await table(t.base);
      await sit(t.base, tb);
      const page = await at(t, tb, 1);
      await page.locator('.lobby .code').waitFor();
      await tb.act('kick', { player: tb.seats[1].player });
      await page.locator('.gone .btn.primary').click();
      await page.locator('#join-name').fill('Ben');
      await page.locator('.join .btn.primary').click();
      await page.locator('.lobby .code').waitFor();
    },
    'a slow server doesn’t cost you your seat': async (t) => {
      const { tb } = await game(t);
      const page = await t.page({ storage: seatOf(tb.seats[0]) });
      let times = 0;
      await page.route('**/join', (route) => (++times <= 2 ? route.fulfill({ status: 502, contentType: 'text/html', body: 'Bad gateway' }) : route.continue()));
      t.quiet(/502/);
      await page.goto(`${t.base}/${tb.code}`);
      await page.locator(FIELD).waitFor({ timeout: 12_000 });
    },
    'Back while a game opens stays on the page before': async (t) => {
      const { tb } = await game(t);
      const page = await t.page({ storage: seatOf(tb.seats[0]) });
      await page.goto(t.base);
      await page.locator('#code').waitFor();
      await page.route('**/join', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue().catch(() => {}); });
      await page.locator('#code').fill(tb.code);
      await page.locator('form.join .btn').click();
      await page.waitForTimeout(300);
      await page.goBack();
      await page.locator('.home form.create').waitFor();
      await page.waitForTimeout(2600);
      assert.equal(new URL(page.url()).pathname, '/');
      assert.ok(await page.locator('.home form.create').isVisible());
    },
    'Back, Forward and a reload at a table': async (t) => {
      const { tb } = await game(t);
      const page = await t.page({ storage: seatOf(tb.seats[0]) });
      await page.goto(t.base);
      await page.locator('#code').fill(tb.code);
      await page.locator('form.join .btn').click();
      await page.locator(FIELD).waitFor();
      await page.goBack();
      await page.locator('.home form.create').waitFor();
      await page.goForward();
      await page.locator(FIELD).waitFor();
      await page.reload();
      await page.locator(FIELD).waitFor();
    },
    'the connection drops and comes back, the typed price stays': async (t) => {
      const { tb } = await game(t);
      const gate = await t.gate();
      t.quiet(/^console: Failed to load resource/); // the cut stream itself
      const page = await at(t, tb, 0, { base: gate.base });
      await page.locator(FIELD).fill('45');
      gate.cut();
      await page.locator('ewo-connection[state=reconnecting]').waitFor({ state: 'attached', timeout: 8000 });
      gate.restore();
      await page.locator('ewo-connection[state=online]').waitFor({ state: 'attached', timeout: 20_000 });
      assert.equal(await page.locator(FIELD).inputValue(), '45');
    },
    'a game with the storage blocked': async (t) => {
      const page = await t.page({ prefs: false });
      await page.addInitScript(() => {
        for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) Object.defineProperty(window, name, { get: () => { throw new DOMException('e2e', 'SecurityError'); } });
      });
      await page.goto(t.base);
      await page.locator('#name').fill('Anna');
      await page.locator('.home .btn.primary').click();
      await page.locator('.lobby .code').waitFor();
    },
    'the host leaves, the game goes on; the next host ends it': async (t) => {
      const { tb } = await game(t);
      const [anna, ben] = [await at(t, tb, 0, PHONE), await at(t, tb, 1)];
      await ben.locator(FIELD).waitFor();
      await anna.locator(FIELD).waitFor();
      await settings(anna).click();
      // "Yes, end it" comes up where "End the game" was: a double tap only asks.
      await anna.waitForTimeout(600);
      await tapTwice(anna, anna.locator('ewo-sheet[open] .this-game .btn').first(), 60);
      await anna.waitForTimeout(700);
      assert.ok(await anna.locator(FIELD).isVisible());
      await anna.getByRole('button', { name: 'Keep playing' }).click();
      await anna.locator('ewo-sheet[open]').getByRole('button', { name: /Leave/ }).first().click();
      await anna.waitForTimeout(600);
      await anna.locator('ewo-sheet[open] .btn.primary').click();
      await anna.locator('.home form.create').waitFor();
      assert.equal(await kept(anna, `schaetzle:seat:${tb.code}`), null);
      await settings(ben).click();
      await ben.locator('ewo-sheet[open]').getByRole('button', { name: /End/ }).first().click();
      await ben.waitForTimeout(600);
      await ben.locator('ewo-sheet[open] .btn.primary').click();
      await ben.locator('.final').waitFor();
    },
    'a game that is gone says so': async (t) => {
      const page = await t.page({ storage: seatOf({ code: 'BCDF', player: 'x', token: 'y' }) });
      t.quiet(/404/);
      await page.goto(`${t.base}/BCDF`);
      await page.locator('.join .btn').click();
      await page.locator('.home form.create').waitFor();
    },
  },
};
