// Issue #229：法令のページに、本則だけであることと、e-Gov の原文へのリンクを出す。画面は e2e/yomeru.spec.ts
import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import IfPage from '../if/hourei/[lawId]/+page.svelte';
import Page from './[lawId]/+page.svelte';

// パンくずが、いまの URL を読む
vi.mock('$app/state', () => ({ page: { url: new URL('https://example.com/hourei/x'), params: {}, data: {} } }));

const NOTE = 'このページに載せているのは本則だけです。附則や別表があるときは、省いています。条文の中の図も、省いていることがあります。';
const law = (id: string) => ({ id, title: '試験法', titleKana: null, lawNum: '令和元年法律第一号' });
const article = { num: '1', label: '第1条', caption: '（目的）', paragraphs: [{ num: 1, text: '目的', items: [] }], band: null, lastAmended: null, enacted: null, changedBy: null, conflict: false };
const html = (page: typeof Page | typeof IfPage, data: object) => render(page as typeof Page, { props: { data, form: null, params: {} } as never }).body;

test.each([
	['遊べる法律', '337AC0000000134', { kind: 'playable', current: { enforcementDate: '2025-06-01' }, enforced: [], scheduled: [], enacted: null, today: '2026-12-23' }],
	['読める法律', '129AC0000000089', { kind: 'readable', lastAmended: '2020-04-01', promulgationDate: '1896-04-27' }],
	['読める法律（憲法）', '321CONSTITUTION', { kind: 'readable', lastAmended: null, promulgationDate: '1946-11-03' }]
])('%s：附則と別表の有無を言い切らない文と、その法律の原文へのリンクが、条より前に出る', (_, id, rest) => {
	const body = html(Page, { ...rest, law: law(id), articles: [article], toc: [] });
	expect(body.split(NOTE)).toHaveLength(2);
	expect(body).toContain(`href="https://laws.e-gov.go.jp/law/${id}"`);
	expect(body.indexOf(NOTE)).toBeLessThan(body.indexOf('id="jo-1"'));
});

test.each([
	['附則だけがある', { appdx: 0, suppl: 26 }, '附則と別表は、別のページで読めます。', '附則を読む（附則26）'],
	['両方がある', { appdx: 2, suppl: 5 }, '附則と別表は、別のページで読めます。', '附則と別表を読む（附則5・別表2）'],
	['どちらもない', { appdx: 0, suppl: 0 }, 'この法律に、附則と別表はありません。', null]
])('附則と別表を取り込んだ法律：%s', (_, count, note, link) => {
	const body = html(Page, { kind: 'readable', lastAmended: null, promulgationDate: '1896-04-27', law: law('129AC0000000089'), articles: [article], toc: [], extras: { preamble: null, count } });
	expect(body).toContain(note);
	expect(body).not.toContain(NOTE);
	if (link) expect(body).toMatch(new RegExp(`href="/hourei/129AC0000000089/fusoku"[^>]*>${link}<`));
	else expect(body).not.toContain('/fusoku');
});

test('IF世界：架空の法令から原文へ直に送らず、現実の法律への切り替えを案内する。同じ行き先のリンクは1つだけ。制定の新法には出さない', () => {
	const data = { law: law('337AC0000000134'), articles: [article], toc: [], repealedBy: null, enactedBy: null, ifBand: true };
	const real = html(IfPage, { ...data, real: true });
	expect(real).toContain('このページに載せているのは本則だけです。原文は、「現実の法律」に切り替えると、e-Gov法令検索へのリンクから読めます。');
	expect(real).not.toMatch(/附則|別表/);
	expect(real.match(/<a [^>]*href="\/hourei\/337AC0000000134"/g)).toHaveLength(1);
	expect(real).not.toContain('laws.e-gov.go.jp');
	const enacted = html(IfPage, { ...data, real: false });
	expect(enacted).not.toContain('本則だけ');
	expect(enacted).not.toContain('laws.e-gov.go.jp');
});

test('Issue #272：条の多い法律にだけ、開いてからしばらくは読み上げで条が抜けることがあると添える', () => {
	const DRAWING = '開いてからしばらくのあいだ、読み上げで一部の条が抜けることがあります。';
	const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...article, num: `${i + 1}`, label: `第${i + 1}条` }));
	const real = { kind: 'readable', lastAmended: null, promulgationDate: '1896-04-27', law: law('129AC0000000089'), toc: [] };
	expect(html(Page, { ...real, articles: many(8) })).not.toContain(DRAWING);
	expect(html(Page, { ...real, articles: many(9) })).toContain(DRAWING);
	const fake = { law: law('351AC0000000057'), toc: [], repealedBy: null, enactedBy: null, ifBand: true, real: true };
	expect(html(IfPage, { ...fake, articles: many(9) })).toContain(DRAWING);
});

test('#277：章の見出しは、その章の最初の条の中の、いちばん上に入る（目次から移ると、見出しから見える）。遅らせる部分と、枠の外に置く', () => {
	const banded = { ...article, band: ['第二編　物権', '第一章　総則'] };
	const pages = [
		html(Page, { kind: 'readable', lastAmended: null, promulgationDate: '1896-04-27', law: law('129AC0000000089'), articles: [banded], toc: [] }),
		html(Page, { kind: 'playable', current: { enforcementDate: '2025-06-01' }, enforced: [], scheduled: [], enacted: null, today: '2026-12-24', law: law('337AC0000000134'), articles: [banded], toc: [] }),
		html(IfPage, { law: law('337AC0000000134'), articles: [{ ...banded, changedBy: { id: 1, title: '法案' } }], toc: [], repealedBy: null, enactedBy: null, ifBand: true, real: true })
	];
	for (const body of pages) expect(body.replace(/<!--.*?-->/g, '')).toMatch(/<article id="jo-1"[^>]*>\s*<h2[^>]*>第二編　物権[^<]*第一章　総則<\/h2>\s*<div class="jo[ "]/);
});
