// Keyboard / pointer interaction checks over HTTP (port of the approved manual QA, 220/220 on 2026-10-01).
// Every page shares the new header and footer (templates/_partes/, 2026-12-08): header keyboard order and focus rings,
// mobile menu (.menu-btn / #menu-cel), fixed bottom bar (.gd-barra) and the footer Privacy Policy link. On top of that:
// inline lightboxes, 404 and Privacy Policy specifics, and the Home's program tabs, "Pausar destaques", counters and
// the old #quemsomos / #servicos anchors.
'use strict';
const { MANIFEST, wait, isExpectedConsole } = require('../lib/common');

const PRIVACY_TITLE = 'Política de Privacidade | GDECOM';
const lbOpen = (pg) => pg.evaluate(() => { const d = document.querySelector('#gdecom-lightbox'); return !!d && d.classList.contains('is-open'); });

function consoleErrors(pg, entry) {
	const errs = [];
	pg.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !isExpectedConsole(m.text(), entry)) errs.push(m.text().slice(0, 140)); });
	pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message.slice(0, 140)));
	return errs;
}

// Header keyboard order: skip link first, then every header stop (logo, 5 links, 2 buttons) shows the yellow focus ring
async function headerKeyboard(R, pg, k) {
	const seq = [];
	for (let i = 0; i < 9; i++) {
		await pg.keyboard.press('Tab'); await wait(200);
		seq.push(await pg.evaluate(() => {
			const a = document.activeElement; const c = getComputedStyle(a);
			return { t: (a.textContent || a.getAttribute('aria-label') || '').trim().slice(0, 18), inHeader: !!a.closest('header') || /Pular/.test(a.textContent), ring: c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0 };
		}));
	}
	R.check(`[${k}] skip link is the first Tab stop`, /Pular/.test(seq[0].t), seq[0].t);
	const head = seq.filter((s) => s.inHeader);
	R.check(`[${k}] header links reachable by Tab (Programas … Quero apoiar)`, ['Programas', 'Nossa história', 'Contato', 'Quero apoiar'].every((t) => head.some((s) => s.t.startsWith(t))), seq.map((s) => s.t));
	R.check(`[${k}] visible focus ring on every header stop`, head.every((s) => s.ring), head.filter((s) => !s.ring).map((s) => s.t));
}

// Footer Privacy Policy link: same look as the other footer links, yellow focus ring, opens the policy
async function footerPrivacy(R, pg, k, url) {
	await pg.goto(url); await wait(600);
	const fl = pg.locator('a.footer-privacidade');
	R.check(`[${k}] footer Privacy Policy link present`, (await fl.count()) === 1);
	if (!(await fl.count())) return;
	await fl.focus(); await wait(200);
	const st = await fl.evaluate((a) => {
		const c = getComputedStyle(a); const sib = [...a.closest('footer').querySelectorAll('a')].find((x) => x !== a && /Transparência/.test(x.textContent));
		return { fv: a.matches(':focus-visible'), outline: c.outlineStyle + ' ' + c.outlineColor, color: c.color, sibling: sib && getComputedStyle(sib).color };
	});
	R.check(`[${k}] footer link keeps the footer look and shows the yellow focus ring`, !!st.sibling && st.color === st.sibling && /solid rgb\(255, 210, 31\)/.test(st.outline), st);
	await Promise.all([pg.waitForURL(/\/politica-de-privacidade\//, { timeout: 10000 }).catch(() => {}), fl.click()]); await wait(400);
	R.check(`[${k}] footer link opens the Privacy Policy`, (await pg.title()) === PRIVACY_TITLE, await pg.title());
}

async function desktop(R, browser, origin, entry) {
	const k = entry.id;
	const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const pg = await ctx.newPage(); const errs = consoleErrors(pg, entry);
	await pg.goto(origin + entry.url); await wait(700); await pg.mouse.move(5, 890);
	await headerKeyboard(R, pg, k);
	if (entry.lightbox !== 'none') {
		await pg.goto(origin + entry.url); await wait(700);
		if (entry.lightbox === 'home-carousel') await homeCarousel(R, pg, k);
		else await inlineLightboxes(R, pg, k);
	}
	await footerPrivacy(R, pg, k, origin + entry.url);
	R.check(`[${k}] no console errors/warnings during desktop interactions`, errs.length === 0, errs);
	await ctx.close();
}

async function homeCarousel(R, pg, k) {
	await pg.locator('[data-id="56537ef"]').scrollIntoViewIfNeeded(); await wait(600);
	const hiddenFocusable = await pg.evaluate(() => document.querySelectorAll('[data-gdecom-lightbox] [aria-hidden="true"] [tabindex="0"]').length);
	R.check(`[${k}] carousel: no focusable trigger inside aria-hidden slides`, hiddenFocusable === 0, 'found ' + hiddenFocusable);
	const pick = async () => (await pg.evaluateHandle(() => [...document.querySelectorAll('[data-gdecom-lightbox] a[tabindex="0"]')].find((a) => { const r = a.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }))).asElement();
	let t = await pick();
	await t.focus(); const y0 = await pg.evaluate(() => Math.round(scrollY));
	await pg.keyboard.press('Enter'); await wait(500);
	R.check(`[${k}] carousel: Enter opens the lightbox`, await lbOpen(pg));
	const lbImg = await pg.evaluate(() => { const i = document.querySelector('#gdecom-lightbox img'); return { src: i.getAttribute('src') || '', w: i.naturalWidth }; });
	R.check(`[${k}] carousel lightbox shows the full original (not a reduced WebP)`, !/-(600|1050)\.webp$/.test(lbImg.src), lbImg.src);
	for (let i = 0; i < 4; i++) await pg.keyboard.press('Tab');
	R.check(`[${k}] carousel: focus stays trapped in the lightbox`, await pg.evaluate(() => document.querySelector('#gdecom-lightbox').contains(document.activeElement)));
	const before = await pg.evaluate(() => document.querySelector('#gdecom-lightbox img').getAttribute('src'));
	await pg.keyboard.press('ArrowRight'); await wait(250);
	R.check(`[${k}] carousel: ArrowRight shows the next image`, (await pg.evaluate(() => document.querySelector('#gdecom-lightbox img').getAttribute('src'))) !== before);
	await pg.keyboard.press('Escape'); await wait(500);
	R.check(`[${k}] carousel: Escape closes`, !(await lbOpen(pg)));
	R.check(`[${k}] carousel: focus returns to the trigger`, await pg.evaluate(() => !!document.activeElement.closest('[data-gdecom-lightbox]')));
	R.check(`[${k}] carousel: scroll position preserved`, Math.abs((await pg.evaluate(() => Math.round(scrollY))) - y0) <= 1);
	t = await pick(); await t.focus(); await pg.keyboard.press(' '); await wait(500);
	R.check(`[${k}] carousel: Space opens the lightbox`, await pg.evaluate(() => document.querySelector('#gdecom-lightbox').classList.contains('is-open')));
	await pg.keyboard.press('Enter'); await wait(500); // Enter on the focused close button
	R.check(`[${k}] carousel: close button (Enter) closes`, !(await lbOpen(pg)));
	t = await pick(); await t.focus();
	await pg.keyboard.down('Enter'); await wait(80); await pg.keyboard.down('Enter'); await pg.keyboard.down('Enter'); await pg.keyboard.up('Enter'); await wait(300);
	R.check(`[${k}] carousel: holding Enter does not close it again`, await lbOpen(pg));
	await pg.keyboard.press('Escape'); await wait(400);
	t = await pick(); const b = await t.boundingBox(); await pg.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await wait(500);
	R.check(`[${k}] carousel: click opens`, await lbOpen(pg));
	const x = await pg.locator('#gdecom-lightbox .gl-close').boundingBox(); await pg.mouse.click(x.x + x.width / 2, x.y + x.height / 2); await wait(500);
	R.check(`[${k}] carousel: X click closes`, !(await lbOpen(pg)));
}

async function inlineLightboxes(R, pg, k) {
	const n = await pg.locator('.zoom-wrap').count();
	R.check(`[${k}] inline lightbox triggers present`, n > 0, 'found ' + n);
	let ok = 0; const problems = [];
	for (let i = 0; i < n; i++) {
		const trig = await pg.locator('.zoom-wrap').nth(i).elementHandle();
		await trig.scrollIntoViewIfNeeded(); await trig.focus();
		const y = await pg.evaluate(() => Math.round(scrollY));
		const tabbable = await trig.evaluate((e) => e.tabIndex >= 0);
		await pg.keyboard.press('Enter'); await wait(450); const o1 = await lbOpen(pg);
		const lbSrc = await pg.evaluate(() => document.querySelector('#gdecom-lightbox img').getAttribute('src') || '');
		await pg.keyboard.press('Escape'); await wait(450); const c1 = !(await lbOpen(pg));
		const back = await trig.evaluate((e) => e === document.activeElement || e.contains(document.activeElement));
		const y2 = await pg.evaluate(() => Math.round(scrollY));
		await pg.keyboard.press(' '); await wait(450); const o2 = await lbOpen(pg); await pg.keyboard.press('Escape'); await wait(400);
		const bb = await trig.boundingBox(); await pg.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await wait(450); const o3 = await lbOpen(pg);
		const closeBtn = await pg.$('#gdecom-lightbox.is-open .lightbox-close'); if (closeBtn) { await closeBtn.click(); await wait(450); }
		const c3 = !(await lbOpen(pg));
		const good = tabbable && o1 && c1 && back && Math.abs(y - y2) <= 1 && o2 && o3 && !!closeBtn && c3 && !/-\d{3,4}\.webp$/.test(lbSrc);
		if (good) ok++; else problems.push({ i, tabbable, o1, c1, back, y, y2, o2, o3, closeBtn: !!closeBtn, c3, lbSrc });
	}
	R.check(`[${k}] inline lightboxes: Enter/Space/click open, Escape/X close, focus returns, scroll kept, original image (${ok}/${n})`, ok === n, problems.slice(0, 3));
}

// A point that is not a link/button/field/menu, to test "tap outside". Chrome's touch adjustment snaps a tap to a
// nearby clickable element, so every point within 32px must also be non-interactive.
async function neutralPoint(pg) {
	return pg.evaluate(() => {
		const bad = 'a,button,input,textarea,select,iframe,label,[role=button],[tabindex],nav,header,.zoom-wrap';
		const clear = (x, y) => { const el = document.elementFromPoint(x, y); return !el || !el.closest(bad); };
		const menu = document.getElementById('menu-cel'); const top = menu ? menu.getBoundingClientRect().bottom + 40 : 140;
		for (let y = Math.max(top, 140); y < innerHeight - 40; y += 12) for (let x = 40; x <= innerWidth - 40; x += 20) {
			if (!document.elementFromPoint(x, y)) continue;
			let ok = true;
			for (const dx of [-32, 0, 32]) for (const dy of [-32, 0, 32]) if (!clear(x + dx, y + dy)) ok = false;
			if (ok) return { x, y };
		}
		return null;
	});
}

// Mobile menu and fixed bottom bar (shared header/footer, every page)
async function mobileMenuAndBar(R, pg, k) {
	const tg = pg.locator('.menu-btn');
	const ae = () => tg.getAttribute('aria-expanded');
	const menuH = () => pg.evaluate(() => Math.round(document.getElementById('menu-cel').getBoundingClientRect().height));
	R.check(`[${k}] mobile menu: toggle visible, menu closed at start`, (await tg.isVisible()) && (await ae()) === 'false' && (await menuH()) === 0);
	await tg.focus(); await pg.keyboard.press('Enter'); await wait(300);
	R.check(`[${k}] mobile menu: Enter opens (aria-expanded, height)`, (await ae()) === 'true' && (await menuH()) > 100, await menuH());
	await pg.keyboard.press('Enter'); await wait(300);
	R.check(`[${k}] mobile menu: Enter closes (no double fire)`, (await ae()) === 'false' && (await menuH()) === 0);
	await pg.keyboard.press(' '); await wait(300);
	R.check(`[${k}] mobile menu: Space opens`, (await ae()) === 'true');
	await pg.keyboard.press('Escape'); await wait(300);
	R.check(`[${k}] mobile menu: Escape closes and returns focus to the toggle`, (await ae()) === 'false' && (await pg.evaluate(() => document.activeElement.classList.contains('menu-btn'))));
	await tg.tap(); await wait(300);
	R.check(`[${k}] mobile menu: tap opens`, (await ae()) === 'true');
	const pt = await neutralPoint(pg);
	if (R.check(`[${k}] mobile menu: neutral point found for tap-outside`, !!pt)) { await pg.touchscreen.tap(pt.x, pt.y); await wait(300); }
	R.check(`[${k}] mobile menu: tap outside closes`, (await ae()) === 'false', pt);
	// Fixed bottom bar: 3 shortcuts, each on one line
	const bar = await pg.evaluate(() => [...document.querySelectorAll('.gd-barra a')].map((a) => { const r = document.createRange(); r.selectNodeContents(a); return [a.textContent.trim(), r.getClientRects().length]; }));
	R.check(`[${k}] bottom bar: 3 shortcuts, each on one line`, bar.length === 3 && bar.every(([, lines]) => lines === 1), bar);
	// Last: choosing a menu item closes the menu and goes to the Home's #programas (navigates away on other pages)
	let navs = 0; const onNav = (f) => { if (f === pg.mainFrame()) navs++; }; pg.on('framenavigated', onNav);
	await tg.focus(); await pg.keyboard.press('Enter'); await wait(300);
	await pg.keyboard.press('Tab'); await wait(200);
	R.check(`[${k}] mobile menu: Tab from the toggle moves into the open menu`, await pg.evaluate(() => !!document.activeElement.closest('#menu-cel') && document.activeElement.tagName === 'A'));
	await pg.keyboard.press('Enter'); await wait(1200);
	R.check(`[${k}] mobile menu: choosing an item closes the menu and goes to it (once)`, (await ae()) === 'false' && /(\/|index\.html)#programas$/.test(pg.url()) && navs <= 1, { url: pg.url(), navs });
	pg.off('framenavigated', onNav);
}

async function mobile(R, browser, origin, entry) {
	const k = entry.id + '@390';
	const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
	const pg = await ctx.newPage(); const errs = consoleErrors(pg, entry);
	await pg.goto(origin + entry.url); await wait(700);
	await mobileMenuAndBar(R, pg, k);
	R.check(`[${k}] no console errors/warnings during mobile interactions`, errs.length === 0, errs);
	await ctx.close();
}

// ---- New Home (light style, "v5"): no Programas submenu and no carousel lightbox. It has a mobile menu
// (.menu-btn / #menu-cel), 7 program tabs (.aba) driving the mosaic highlight (.tl.grande), a "Pausar destaques"
// button (.pausa), counters (.conta[data-alvo]) and extra anchors kept for old links (#quemsomos, #servicos).
// The mosaic grid has no holes: the tiles' areas add up to the grid's area (checked for every highlight).
const mosaicHoles = (pg) => pg.evaluate(() => {
	const m = document.getElementById('mosaico'); const R = m.getBoundingClientRect(); const gap = parseFloat(getComputedStyle(m).rowGap) || 0;
	const tiles = [...m.querySelectorAll('.tl')].map((t) => t.getBoundingClientRect());
	// grow every tile by half a gap on each side, so tiles + gaps tile the grid exactly
	const area = tiles.reduce((a, t) => a + (t.width + gap) * (t.height + gap), 0);
	return Math.abs(area - (R.width + gap) * (R.height + gap)) > 4 * (R.width + R.height);
});
async function mosaicChecks(R, pg, k) {
	const n = await pg.locator('.aba').count(); const holes = [];
	for (let i = 0; i < n; i++) { await pg.locator('.aba').nth(i).evaluate((b) => b.click()); await wait(80); if (await mosaicHoles(pg)) holes.push(i); }
	R.check(`[${k}] programs: the mosaic grid closes without holes for every highlight`, holes.length === 0, holes);
}
const highlight = (pg) => pg.evaluate(() => { const g = document.querySelector('#mosaico .tl.grande'); return g ? g.dataset.i : null; });

async function homeDesktop(R, browser, origin, entry) {
	const k = entry.id;
	const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const pg = await ctx.newPage(); const errs = consoleErrors(pg, entry);
	await pg.goto(origin + entry.url); await wait(700); await pg.mouse.move(5, 890);
	await headerKeyboard(R, pg, k);

	// Program tabs: 7 tabs, each one (click and keyboard) highlights its own program, only one pressed
	const tabs = pg.locator('.aba'); const n = await tabs.count();
	R.check(`[${k}] programs: 8 tabs and 8 tiles`, n === 8 && (await pg.locator('#mosaico .tl').count()) === 8, { tabs: n });
	// Casa dos Anjos: photo card like the others, opens its own program page in the same tab
	const casa = await pg.evaluate(() => { const a = [...document.querySelectorAll('#mosaico .tl')].find((t) => /Casa dos Anjos/.test(t.textContent)); return a && { href: a.href, target: a.target, rel: a.rel, aria: a.getAttribute('aria-label'), img: a.querySelectorAll('img').length, tab: [...document.querySelectorAll('.aba')].find((b) => b.textContent === 'Casa dos Anjos')?.dataset.i, i: a.dataset.i }; });
	R.check(`[${k}] Casa dos Anjos card: opens its page in the same tab, with its photo, tab in the same position`, !!casa && /\/artigos\/casa-dos-anjos-acolhimento-cuidado-e-afeto-para-adolescentes\/index\.html$/.test(casa.href) && casa.target === '' && casa.aria === null && casa.img === 1 && casa.tab === casa.i, casa);
	await mosaicChecks(R, pg, k);
	const bad = [];
	for (let i = 0; i < n; i++) {
		const tab = tabs.nth(i); const want = await tab.getAttribute('data-i');
		if (i % 2) { await tab.focus(); await pg.keyboard.press('Enter'); } else await tab.click();
		await wait(120);
		const pressed = await pg.evaluate(() => [...document.querySelectorAll('.aba')].filter((a) => a.getAttribute('aria-pressed') === 'true').map((a) => a.dataset.i));
		const h = await highlight(pg);
		if (h !== want || pressed.length !== 1 || pressed[0] !== want) bad.push({ tab: i, want, h, pressed });
	}
	R.check(`[${k}] programs: each tab (click / Enter) highlights its program`, bad.length === 0, bad);

	// Automatic rotation and the "Pausar destaques" button
	await tabs.first().click(); await wait(100);
	const h0 = await highlight(pg); await wait(6500);
	R.check(`[${k}] programs: highlight rotates by itself`, (await highlight(pg)) !== h0);
	const pausa = pg.locator('.pausa');
	await pausa.click(); await wait(100);
	R.check(`[${k}] pause button: pressed state and "Retomar" label`, (await pausa.getAttribute('aria-pressed')) === 'true' && /Retomar/.test(await pausa.innerText()), await pausa.innerText());
	const h1 = await highlight(pg); await wait(6500);
	R.check(`[${k}] pause button: rotation stops while paused`, (await highlight(pg)) === h1);
	await pausa.click(); await wait(100);
	R.check(`[${k}] pause button: resumes ("Pausar" label)`, (await pausa.getAttribute('aria-pressed')) === 'false' && /Pausar/.test(await pausa.innerText()), await pausa.innerText());

	// Counters in "Nascemos na comunidade": start at 0, count up to their targets when scrolled into view
	await pg.goto(origin + entry.url); await wait(500);
	const c0 = await pg.evaluate(() => [...document.querySelectorAll('.conta')].map((c) => c.textContent));
	R.check(`[${k}] counters start at 0 before they are seen`, c0.length > 0 && c0.every((t) => t === '0'), c0);
	await pg.evaluate(() => document.querySelector('.conta').scrollIntoView({ block: 'center' })); await wait(2600);
	const c1 = await pg.evaluate(() => [...document.querySelectorAll('.conta')].map((c) => [c.textContent, c.dataset.alvo]));
	R.check(`[${k}] counters reach their targets`, c1.every(([t, a]) => t === a), c1);

	// Old links from the other pages still land on the right sections
	for (const [oldId, newId] of [['quemsomos', 'historia'], ['servicos', 'programas']]) {
		await pg.goto(origin + entry.url + '#' + newId); await wait(500); const yNew = await pg.evaluate(() => Math.round(scrollY));
		await pg.goto('about:blank'); await pg.goto(origin + entry.url + '#' + oldId); await wait(500);
		const yOld = await pg.evaluate(() => Math.round(scrollY));
		R.check(`[${k}] old anchor #${oldId} scrolls to #${newId}`, yOld > 0 && Math.abs(yOld - yNew) <= 2, { yOld, yNew });
	}

	await footerPrivacy(R, pg, k, origin + entry.url);

	R.check(`[${k}] no console errors/warnings during desktop interactions`, errs.length === 0, errs);
	await ctx.close();
}

async function homeMobile(R, browser, origin, entry) {
	const k = entry.id + '@390';
	const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
	const pg = await ctx.newPage(); const errs = consoleErrors(pg, entry);
	await pg.goto(origin + entry.url); await wait(700);
	await mobileMenuAndBar(R, pg, k);
	// Program tabs on the phone
	const tabs = pg.locator('.aba'); const bad = [];
	for (let i = 0; i < await tabs.count(); i++) { await tabs.nth(i).tap(); await wait(120); if ((await highlight(pg)) !== (await tabs.nth(i).getAttribute('data-i'))) bad.push(i); }
	R.check(`[${k}] programs: tapping each tab highlights its program`, bad.length === 0, bad);
	await mosaicChecks(R, pg, k);
	R.check(`[${k}] no console errors/warnings during mobile interactions`, errs.length === 0, errs);
	await ctx.close();
}

async function specials(R, browser, origin) {
	const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const pg = await ctx.newPage();
	// 404
	const e404 = MANIFEST.find((p) => p.id === '404');
	const r = await pg.goto(origin + e404.url); await wait(600);
	R.check('[404] nonexistent deep URL returns HTTP 404', r.status() === 404, r.status());
	R.check('[404] custom 404 page renders (H1 "Página não encontrada")', (await pg.locator('h1').innerText()).trim() === 'Página não encontrada');
	R.check('[404] robots = noindex', (await pg.getAttribute('meta[name="robots"]', 'content')) === 'noindex');
	const r2 = await pg.goto(origin + '/404.html'); R.check('[404] /404.html itself is served (200)', r2.status() === 200, r2.status());
	// Privacy Policy
	const ep = MANIFEST.find((p) => p.id === 'privacidade');
	await pg.goto(origin + ep.url); await wait(600);
	const txt = await pg.evaluate(() => document.querySelector('main').innerText);
	R.check('[privacidade] page exists with its title', (await pg.title()) === PRIVACY_TITLE, await pg.title());
	R.check('[privacidade] no visible update/publication date', !/(última atualização|atualizad[ao] em|publicad[ao] em|\b\d{1,2}º? de (janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro) de \d{4})/i.test(txt));
	R.check('[privacidade] no sentence referring to a date at the top of the page', !/(data da última|início desta página)/i.test(txt));
	R.check('[privacidade] no meta robots (indexable)', (await pg.locator('meta[name="robots"]').count()) === 0);
	await ctx.close();
}

async function run(R, { browser, origin }) {
	for (const entry of MANIFEST) {
		if (entry.type === 'home') { await homeDesktop(R, browser, origin, entry); await homeMobile(R, browser, origin, entry); }
		else { await desktop(R, browser, origin, entry); await mobile(R, browser, origin, entry); }
	}
	await specials(R, browser, origin);
}

module.exports = { run };
