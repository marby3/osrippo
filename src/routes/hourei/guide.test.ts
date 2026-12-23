// Issue #256：法令のページに、あらましと疑問が条より前に出る。開け閉めと移動は e2e/aramashi.spec.ts
import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import IfPage from '../if/hourei/[lawId]/+page.svelte';
import Page from './[lawId]/+page.svelte';

// パンくずが、いまの URL を読む
vi.mock('$app/state', () => ({ page: { url: new URL('https://example.com/hourei/x'), params: {}, data: {} } }));

const law = { id: '412AC0000000061', title: '試験法', titleKana: null, lawNum: '令和元年法律第一号' };
const article = { num: '3_2', label: '第3条の2', caption: '（見出し）', paragraphs: [{ num: '1', text: '本文', items: [] }], band: null, lastAmended: null, enacted: null, changedBy: null, conflict: false };
const guide = {
	checkedOn: '2026-06-24',
	about: [{ key: 'purpose', text: '目的の文', stale: false }, { key: 'people', text: '人の文', stale: true }],
	chapters: [{ title: '第一章　総則', first: '3_2', text: '章の文', stale: true }],
	questions: [{ q: '疑問の文', a: '答えの文', stale: false, articles: [{ num: '3_2', label: '第3条の2', caption: '（見出し）' }] }]
};
const real = { kind: 'playable', law, articles: [article], toc: [], current: { enforcementDate: '2026-06-24' }, enforced: [], scheduled: [], enacted: null, today: '2026-12-23' };
const html = (page: typeof Page | typeof IfPage, data: object) => render(page as typeof Page, { props: { data, form: null, params: {} } as never }).body;
const STALE = 'この説明を書いたあとに、条文が変わりました。';
const IF_NOTE = 'この法律のあらましと疑問は、「現実の法律」に切り替えると読めます。';

test('あらましと疑問が条より前に出る。答えは条へのリンクになり、例外があることを断る。古くなった文にだけ印が付く', () => {
	const body = html(Page, { ...real, guide });
	for (const word of ['目的の文', '人の文', '章の文', '疑問の文', '答えの文', 'ここに書いていない例外もあります。', '運営が書いたかんたんな説明です。', '2026年6月24日施行の版']) {
		expect(body, word).toContain(word);
		expect(body.indexOf(word), word).toBeLessThan(body.indexOf('id="jo-3_2"'));
	}
	expect(body).toMatch(/<a [^>]*href="#jo-3_2"[^>]*>第3条の2（見出し）<\/a>/);
	expect(body.split(STALE)).toHaveLength(2);
	expect(body.split('この章の条文が変わりました。')).toHaveLength(2);
	// 疑問の一覧は1つにたたみ、出す疑問の数を見出しに書く
	expect(body).toMatch(/<summary[^>]*>疑問から探す（1つ）<\/summary>/);
	expect(body).not.toMatch(/<details[^>]* open/);
});

test('文のない法律には、見出しも出ない', () => {
	expect(html(Page, { ...real, guide: null })).not.toMatch(/あらまし|例外もあります/);
});

test('IF世界：現実の法律の説明なので出さず、切り替えを案内する。文がなければ案内もない', () => {
	const data = { real: true, law, articles: [article], toc: [], repealedBy: null, enactedBy: null, ifBand: true };
	const body = html(IfPage, { ...data, hasGuide: true });
	expect(body).toContain(IF_NOTE);
	expect(body).not.toContain('疑問の文');
	expect(body.match(/<a [^>]*href="\/hourei\/412AC0000000061"/g)).toHaveLength(1);
	expect(html(IfPage, { ...data, hasGuide: false })).not.toContain(IF_NOTE);
});
