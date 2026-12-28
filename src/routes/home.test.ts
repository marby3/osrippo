// Issue #398：ログインしていない人のホーム。時刻と設定に左右されないよう、ここで描いて見る。並びと大きさは e2e/hajimemashite.spec.ts
import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import { sessionAt } from '#lib/domain/session.ts';
import Home from './+page.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('https://example.com/'), params: {}, data: {}, state: {} } }));

const CODE = 'ABCDEFGHJKLM';
const draw = (guest: object | null, now = Date.UTC(2027, 0, 5)) => {
	const data = { session: sessionAt(now, null), today: '2027-01-05', todayArticle: null, featured: [], assignment: guest ? null : { open: false }, guest };
	return render(Home, { props: { data, form: null, params: {} } as never }).body.replace(/<!--.*?-->/gs, '');
};
const guest = { inviteRequired: true, code: CODE, beforeLaunch: false };

test('基準1・2・4・5：名前、何をするゲームか、無料、登録不要、非公式、2つのボタン、図が、会期より上に出る', () => {
	const html = draw(guest);
	const session = html.indexOf('id="session-now"');
	for (const word of ['なれる！国会議員！', '架空の「IF法律」', '無料', '読むだけなら、登録はいりません', '国会・政府とは無関係', 'href="/asobikata"', 'href="/hourei"', 'data-figure']) {
		expect(html.indexOf(word), word).toBeGreaterThan(-1);
		expect(html.indexOf(word), word).toBeLessThan(session);
	}
	expect(html.match(/<h1/g)).toHaveLength(1);
	expect(html.match(/遊び方を?/g)!.length).toBe(1);
});

test('基準3：配っているコードがあれば載せる。なければ、ないと書く。コードが要らないときは案内を出さない', () => {
	expect(draw(guest)).toContain(CODE);
	expect(draw({ ...guest, code: null })).toContain('いま配っている招待コードはありません');
	const free = draw({ ...guest, inviteRequired: false, code: null });
	expect(free).not.toContain('招待コード');
	expect(free).toContain('href="/login"');
});

test('基準5：公開の前だけ、1月の会期の始まりを出す', () => {
	const LINE = '1月の会期は、1月1日（金）から始まります';
	expect(draw({ ...guest, beforeLaunch: true })).toContain(LINE);
	expect(draw(guest)).not.toContain(LINE);
});

test('基準6：ログインしている人には、初見の案内を出さず、遊び方の入口を残す', () => {
	const html = draw(null);
	expect(html).not.toContain('なれる！国会議員！');
	expect(html).not.toContain('招待コード');
	expect(html).toContain('はじめての方へ：遊び方（5分）');
});
