// /kanri で断った理由の出る所（Issue #231）。扱えない法案は一覧に出ないので、理由は上に出す。操作の流れは e2e/houan-tsuho.spec.ts
import { render } from 'svelte/server';
import { expect, test } from 'vitest';
import Page from './+page.svelte';

const MESSAGE = '断った理由';
const row = { id: 7, title: '法案', summary: null, status: 'visible', proposed: false, total: 1, counted: 1, attack: 1, spam: 0, other: 0, none: 0, afterRestore: 0, notes: [], later: [], copies: [] };
const empty = { rows: [], reviews: [], solutions: [], posts: [], amendments: [], commentaries: [], toben: [], merge: null, focus: null, suspensions: null };
const alerts = (bills: object[] | null) => {
	// 画面に要るデータだけを渡す
	const props = { data: { ...empty, bills }, form: { message: MESSAGE, billId: 7 }, params: {} } as never;
	return render(Page, { props }).body.split(MESSAGE).length - 1;
};

test.each([
	['一覧にある', [row]],
	['一覧にない（自分の法案、関わった法案）', [{ ...row, id: 8 }]],
	['一覧が空', []]
])('法案の操作を断った理由は、1回だけ出る：%s', (_, bills) => {
	expect(alerts(bills)).toBe(1);
});

// Issue #289 基準3〜5（設計書 docs/spec/289.md）。並びと件数。文言は運営の画面のものなので、そのまま確かめる
const bodyOf = (data: object, form: object | null = null) => render(Page, { props: { data: { ...empty, bills: [], ...data }, form, params: {} } as never }).body;
const text = (html: string) => html.replace(/<!--.*?-->/gs, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const issue = (id: number, over: object) => ({ id, title: `課題${id}`, status: 'visible', mergedInto: null, mine: false, total: 1, counted: 1, attack: 0, spam: 1, duplicate: 0, other: 0, none: 0, afterRestore: 0, notes: [], ...over });

test('基準3・4：何もないときは「いま対応が要るものはありません」とだけ出し、種類の見出しを並べない', () => {
	const seen = text(bodyOf({}));
	expect(seen).toContain('いま対応が要るものはありません');
	for (const word of ['通報を受けた', '結果を確認している', '対応が済んだもの', 'ふだんの作業']) expect(seen, word).not.toContain(word);
});

test('基準3・4：件数は対応が要るものだけを数え、済んだものと自分のものは折りたたむ。押すと移る先がある', () => {
	const html = bodyOf({ rows: [issue(1, { status: 'auto_hidden' }), issue(2, {}), issue(3, { status: 'hidden' }), issue(4, { mine: true }), issue(5, { status: 'restored' }), issue(6, { status: 'restored', afterRestore: 1 })] });
	const [, summary] = /<section class="summary[^>]*>(.*?)<\/section>/s.exec(html)!;
	expect(text(summary)).toMatch(/通報を受けた課題 3件/);
	expect(text(summary)).toContain('対応が要るものがない種類：結果を確認している法案、通報を受けた法案、通報を受けた解決策');
	expect(summary).toContain('href="#issues-heading"');
	expect(html).toContain('id="issues-heading"');
	const [main, rest] = html.split('<details');
	for (const id of [1, 2, 6]) expect([main.includes(`課題${id}<`), rest.includes(`課題${id}<`)], String(id)).toEqual([true, false]);
	for (const id of [3, 4, 5]) expect([main.includes(`課題${id}<`), rest.includes(`課題${id}<`)], String(id)).toEqual([false, true]);
	expect(text(rest)).toContain('対応が済んだもの、自分では対応できないもの（3件）');
});

test('開いたもの（?issue=）と、いま操作したものは、済んでいても折りたたまない', () => {
	const rows = [issue(1, { status: 'hidden' }), issue(2, { status: 'hidden' }), issue(3, { status: 'hidden' })];
	const [main, rest] = bodyOf({ rows, focus: 1 }, { done: 2 }).split('<details');
	expect([1, 2, 3].map((id) => main.includes(`課題${id}<`))).toEqual([true, true, false]);
	expect(rest).toContain('課題3<');
	expect(text(main)).toContain('いま対応が要るものはありません');
});

test('関わった法案の確認を断った理由は、折りたたみの外に1回だけ出る', () => {
	const review = { billId: 9, sessionKey: '2050-05', title: '関わった法案', signals: [], involved: true, counts: null, detail: null };
	const html = bodyOf({ reviews: [review, { ...review, billId: 10 }] }, { message: MESSAGE, reviewBill: 9 });
	const [main, rest] = html.split('<details');
	expect([main.split(MESSAGE).length - 1, rest.includes(MESSAGE)]).toEqual([1, false]);
	expect(text(main)).toContain('いま対応が要るものはありません');
});

test('見出しは、いちばん上から順に下がる（h1 → h2 → h3 → h4）', () => {
	const html = bodyOf({ rows: [issue(1, {}), issue(2, { status: 'hidden' })], suspensions: [] });
	const levels = [...html.matchAll(/<h([1-6])[^>]*>(.*?)<\/h/gs)].map(([, l, t]) => `${l} ${text(t).trim()}`);
	expect(levels.filter((l) => /^[123]/.test(l))).toEqual(['1 運営の画面', '2 いま対応が要るもの', '2 投稿と法案への対応', '3 通報を受けた課題', '2 対応が済んだもの、自分では対応できないもの（1件）', '3 通報を受けた課題（済んだもの、対応できないもの）', '2 ふだんの作業', '3 止めているアカウント']);
});

test('基準5・6：隠す → 止める の順に出し、止める欄は運営にだけ出す', () => {
	const rows = [issue(1, { status: 'auto_hidden' })];
	const op = text(bodyOf({ rows, suspensions: [] }));
	expect(op.indexOf('1. この投稿を隠す')).toBeGreaterThan(0);
	expect(op.indexOf('2. くり返すときは、アカウントを止める')).toBeGreaterThan(op.indexOf('1. この投稿を隠す'));
	expect(op).toContain('止めているアカウント');
	const mod = text(bodyOf({ rows }));
	expect(mod).toContain('この投稿を隠す');
	for (const word of ['1. この', 'アカウントを止める', 'ふだんの作業']) expect(mod, word).not.toContain(word);
});

test('非表示の理由は「選んでください」から始まり、選ぶまで送れない。どの種類の投稿でも同じ', () => {
	const row = { ...issue(1, { status: 'visible' }), body: '本文', billId: 1, billTitle: '法案', issueId: 1, issueTitle: '課題', summary: null, proposed: false, later: [], copies: [], reason: null, location: '第1条', moderationStatus: 'visible', eventId: 1, eventTitle: 'イベント', parentHidden: false, updatedAfterReport: false };
	const html = bodyOf({ rows: [row], bills: [row], solutions: [row], posts: [{ ...row, kind: 'question' }], amendments: [{ ...row, status: 'open' }], commentaries: [row], toben: [{ ...row, kind: 'question' }] });
	const selects = [...html.matchAll(/<select[^>]*name="reason"[^>]*>.*?<\/select>/gs)].map(([s]) => s);
	expect(selects).toHaveLength(7);
	for (const s of selects) {
		expect(s).toMatch(/^<select[^>]*\brequired\b/);
		expect(text(s).trim()).toMatch(/^選んでください /);
		expect(/<option[^>]*>/.exec(s)![0]).toContain('value=""');
	}
});

// Issue #290：名前の通報（設計書 docs/spec/290.md の Q）
test('名前の通報は、1つの種類として数え、行と「名前を戻す」だけを出す。済んだものは折りたたむ', () => {
	const report = (id: number, work: boolean) => ({ kind: 'bill', id, href: `/houan/${id}`, title: `法案${id}`, count: 2, work });
	const html = bodyOf({ nameReports: [report(7, true), report(8, false)] });
	const [, summary] = /<section class="summary[^>]*>(.*?)<\/section>/s.exec(html)!;
	expect(text(summary)).toMatch(/名前の通報 1件/);
	expect(html).toContain('id="names-heading"');
	const [main, rest] = html.split('<details');
	expect([main.includes('法案7<'), main.includes('法案8<'), rest.includes('法案8<')]).toEqual([true, false, true]);
	expect(main).toContain('/kanri/namae?kind=bill&amp;id=7');
	expect(html).not.toMatch(/hideBill|restoreBill|kanri\/teishi/);
	expect(text(bodyOf({ rows: [issue(1, {})] }))).not.toContain('名前の通報');
});

test('名前が出る投稿にだけ、運営に「名前を戻す」を出す', () => {
	const row = { ...issue(1, {}), body: '本文', billId: 1, billTitle: '法案', summary: null, proposed: false, later: [], copies: [], kind: 'question', eventId: 1, eventTitle: '回' };
	const links = (data: object) => [...bodyOf(data).matchAll(/\/kanri\/namae\?kind=(\w+)/g)].map(([, k]) => k);
	const data = { rows: [row], bills: [row], commentaries: [row], toben: [row] };
	expect(links({ ...data, suspensions: [] })).toEqual(['bill', 'commentary', 'toben_question']);
	expect(links(data)).toEqual([]);
});

test('認証した名前と同じ名前を、先に付けていた人がいることを、認証の一覧に出す', () => {
	const v = (userId: string, clash: number | null) => ({ userId, userName: '参加者1', kind: 'expert', name: '佐藤', field: '民法', lastDay: '2050-01-01', clash });
	const html = bodyOf({ verifications: [v('a', 12), v('b', null)] });
	const seen = text(html);
	expect(html.match(/kanri\/namae\?[^"]*/g)).toEqual(['kanri/namae?kind=verification&amp;id=12']);
	expect(seen.split('先に付けています').length - 1).toBe(1);
});
