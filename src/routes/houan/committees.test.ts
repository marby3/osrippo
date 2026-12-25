// 委員会が1つのときは何も出ず、2つ以上になると自動で出ること（Issue #251、設計書 docs/spec/251.md「委員会を分ける」）。
// 画面のテストの D1 は委員会が1つなので、分かれた形はここで描いて見る。1つのときの画面は e2e/iinkai-hitotsu.spec.ts
import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import { sessionAt } from '#lib/domain/session.ts';
import IinkaiPage from '../iinkai/+page.svelte';
import KaikiPage from '../kaiki/[kaiki]/+page.svelte';
import WatashiPage from '../watashi/+page.svelte';
import BillLayout from './[id]/(page)/+layout.svelte';
import KakuPage from './kaku/+page.svelte';
import ListPage from './+page.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('https://example.com/houan'), params: {}, data: {} } }));
vi.mock('$app/forms', () => ({ enhance: () => undefined }));

const THREE = [
	{ id: 1, name: '消費者保護', laws: [{ id: 'A', title: '消費者契約法' }] },
	{ id: 2, name: 'はたらく・つくる', laws: [{ id: 'B', title: '労働基準法' }, { id: 'C', title: '著作権法' }] },
	{ id: 3, name: '政治とお金', laws: [{ id: 'D', title: '政治資金規正法' }] }
];
const html = (page: unknown, data: object, extra: object = {}) =>
	render(page as typeof ListPage, { props: { data, form: null, params: {}, ...extra } as never }).body.replace(/<!--.*?-->/g, '');

test('法案の一覧：分かれていれば、絞り込みと、法案ごとの委員会の名前が出て、タブとページを移っても絞り込みが残る', () => {
	const row = { id: 7, kind: 'amend', title: '残業を減らす法案', supports: 1, stage: 'draft', committee: 'はたらく・つくる' };
	const data = { session: sessionAt(Date.UTC(2030, 4, 3), null), tab: 'shitagaki', page: 1, hasNext: true, counts: { shingi: 0, shitagaki: 1 } };
	const body = html(ListPage, { ...data, rows: [row], committees: THREE.map(({ id, name }) => ({ id, name })), committee: 2 });
	expect(body).toContain('aria-label="委員会で絞り込む"');
	expect(body).toMatch(/<a href="\/houan\?tab=shitagaki&amp;iinkai=2" aria-current="page"[^>]*>はたらく・つくる委員会<\/a>/);
	expect(body).toMatch(/<a href="\/houan\?tab=shitagaki"[^>]*>すべて<\/a>/);
	expect(body).toContain('href="/houan?iinkai=2"');
	expect(body).toContain('href="/houan?tab=shitagaki&amp;iinkai=2&amp;page=2"');
	expect(body).toMatch(/残業を減らす法案<\/a><span[^>]*>はたらく・つくる委員会<\/span>/);

	const one = html(ListPage, { ...data, rows: [{ ...row, committee: null }], committees: [], committee: null });
	expect(one).not.toContain('委員会');
	expect(one).not.toContain('iinkai=');
});

const values = { title: '', newTitle: '', law: '', base: '', extras: [], affected: '', sideEffects: '', summary: '', supplementary: '', solutions: [], rows: [] };
const kaku = (kind: string, committees: typeof THREE, over: object = {}) =>
	html(KakuPage, {
		view: 'form',
		laws: THREE.flatMap((c) => c.laws.map((l) => ({ ...l, committeeId: c.id }))),
		committees,
		candidates: [],
		back: '/kadai/1',
		initial: { ...values, kind, ...over },
		articles: [],
		siteKey: 'x'
	});

test('書く画面：分かれていれば、法律を委員会で区切り、新しい法律では委員会を選ぶ。最初は選ばれていない', () => {
	const amend = kaku('amend', THREE, { law: 'C' });
	expect(amend).toMatch(/<optgroup label="はたらく・つくる委員会"[^>]*>\s*<option value="B"[^>]*>労働基準法<\/option><option value="C"[^>]*>著作権法<\/option>/);
	expect(amend).toContain('この法案は、はたらく・つくる委員会で審議します。');
	expect(amend).not.toContain('id="bill-committee"');

	const enact = kaku('enact', THREE);
	expect(enact).toContain('審議する委員会');
	expect(enact).toContain('はたらく・つくる委員会（労働基準法、著作権法）');
	const select = /<select id="bill-committee"[\s\S]*?<\/select>/.exec(enact)?.[0] ?? '';
	expect(select.match(/<option/g)).toHaveLength(4);
	expect(select).not.toMatch(/<option value="\d" selected/);
	// 直すときは、前に選んだ委員会から始まる
	expect(/<select id="bill-committee"[\s\S]*?<\/select>/.exec(kaku('enact', THREE, { committee: '3' }))?.[0]).toMatch(/<option value="3" selected/);

	for (const body of [kaku('amend', [], { law: 'C' }), kaku('enact', [])]) {
		expect(body).not.toContain('委員会');
		expect(body).not.toContain('<optgroup');
	}
});

test('委員会のページ：分かれていれば、委員会と対象の法律を並べ、委員長が共通だと書く', () => {
	const data = {
		name: '消費者保護',
		panel: { settling: false, chair: null, directors: [], recalled: false, acting: false },
		election: { candidates: [], isCandidate: false, myVote: null, voteAt: 0, candidacyEnd: 0, endsAt: 0, candidacyOpen: false, open: false },
		recall: null,
		blocks: null,
		manage: false,
		loggedIn: false,
		siteKey: 'x'
	};
	const body = html(IinkaiPage, { ...data, committees: THREE });
	for (const c of THREE) expect(body).toContain(`${c.name}委員会</dt>`);
	expect(body).toContain('<a href="/hourei/D">政治資金規正法</a>');
	expect(body).toContain('委員長と理事は、すべての委員会で共通です。');
	const one = html(IinkaiPage, { ...data, committees: [] });
	expect(one).toMatch(/<p class="name[^"]*">消費者保護<\/p>/);
	expect(one).not.toContain('共通です');
});

test('ほかの画面：法案のページ、リプレイ、わたしの記録', () => {
	const bill = { id: 7, kind: 'amend', title: '法案', formalName: '労働基準法の一部を改正する法律案', changeCount: 1 };
	const layout = (committee: string | null) =>
		html(BillLayout, { bill, committee, hidden: null, origin: null, merge: { origins: [], merged: [], mergedInto: null }, stage: 'draft', progress: 'draft', next: null, adjustment: null, canEdit: false, questionCount: null, amendmentTotal: null }, { children: () => undefined });
	expect(layout('はたらく・つくる')).toMatch(/はたらく・つくる委員会<\/p>/);
	expect(layout(null)).not.toContain('委員会');

	const kaiki = (committee: string | null) => html(KaikiPage, { session: '2027-01', committee, issues: [], bills: [], points: [], votes: [], ifWorld: [], changes: [] });
	expect(kaiki('消費者保護')).toContain('消費者保護');
	expect(kaiki(null)).not.toMatch(/class="committee/);

	const watashi = (divided: boolean) =>
		html(WatashiPage, {
			name: '参加者', registeredAt: 0, unread: 0, suspension: null, login: { using: ['google'], addable: [], fresh: true, added: null, failed: null }, nameState: { custom: false, nextAt: null, reset: null }, committee: '消費者保護', divided, role: null, bills: { rows: [], more: false }, amendments: { rows: [], more: false },
			candidacy: { session: { key: '2027-01', voteAt: 0, endsAt: 0, startsAt: 0 }, next: { key: '2027-02', startsAt: 0 }, end: 0, staff: false, steps: [], closed: false }
		});
	expect(watashi(true)).toMatch(/data-membership[^>]*>すべての委員会</);
	expect(watashi(false)).toMatch(/data-membership[^>]*>消費者保護委員会</);
});
