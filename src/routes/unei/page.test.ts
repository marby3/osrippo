// 運営の記録の、記録のない節のまとめ方（Issue #368 基準7）。画面のテストの D1 には、ほかのテストの記録が入るので、ここで描いて見る
import { render } from 'svelte/server';
import { expect, test } from 'vitest';
import UneiPage from './+page.svelte';

const EMPTY = {
	suspensions: [], nameResets: [], inviteLogs: [],
	page: 1, rows: [], hasNext: false,
	reviewPage: 1, reviews: [], reviewsHasNext: false,
	postPage: 1, postLogs: [], postLogsHasNext: false,
	verifyPage: 1, verifyLogs: [], verifyLogsHasNext: false,
	hirottaPage: 1, hirottaLogs: [], hirottaLogsHasNext: false,
	tobenPage: 1, tobenLogs: [], tobenLogsHasNext: false
};
const html = (over: object = {}) => render(UneiPage, { props: { data: { ...EMPTY, ...over }, params: {} } as never }).body.split('<!--').map((part, i) => (i ? part.slice(part.indexOf('-->') + 3) : part)).join('');
const headings = (body: string) => [...body.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((m) => m[1]);
const NONE = ['対応の記録', '招待コードの切り替え', '採決の確認の記録', '法案と、その質疑・修正案・専門家の解説への対応', '認証の記録', '議員の反応の記録', '答弁イベントへの対応'];
const FIXED = ['非表示にする基準', 'アカウントの停止', '名前を戻した件数'];

test('#368 基準7：記録のない節は「まだ記録のないもの」の1つの段落にまとまり、記録ができた節は今の順番と見出しで出る', () => {
	const none = html();
	expect(headings(none)).toEqual([...FIXED, 'まだ記録のないもの']);
	expect(none).toContain(NONE.map((n) => `「${n}」`).join('・'));

	const at = Date.UTC(2027, 0, 10);
	const all = {
		rows: [{ id: 1, issueId: 5, solutionId: null, mergedInto: null, action: 'hide', actor: 'operator', reason: null, note: null, createdAt: at }],
		inviteLogs: [{ id: 1, required: true, createdAt: at }],
		reviews: [{ billId: 7, title: '法案', signals: [], status: 'open', role: null, note: null, createdAt: at, decidedAt: null }],
		postLogs: [{ id: 1, billId: 7, title: '法案', kind: 'question', action: 'hide', actor: 'operator', reason: null, note: null, createdAt: at }],
		verifyLogs: [{ id: 1, kind: 'legislator', action: 'grant', name: '議員', field: null, date: '2027-01-10' }],
		hirottaLogs: [{ id: 1, kind: 'considering', action: 'add', name: '議員', issueId: 5, title: '課題', date: '2027-01-10' }],
		tobenLogs: [{ id: 1, eventId: 3, title: '答弁', kind: 'question', action: 'hide', actor: 'operator', reason: null, note: null, createdAt: at }]
	};
	expect(headings(html(all))).toEqual(['非表示にする基準', NONE[0], 'アカウントの停止', '名前を戻した件数', ...NONE.slice(1)]);

	// 一部だけできたとき：できた節は元の所に、残りは段落に
	const some = html({ reviews: all.reviews });
	expect(headings(some)).toEqual([...FIXED, '採決の確認の記録', 'まだ記録のないもの']);
	expect(some).toContain(NONE.filter((n) => n !== '採決の確認の記録').map((n) => `「${n}」`).join('・'));
});
