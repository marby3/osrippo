// Issue #295 基準6・9・10：採決のタブのサンプルの入口と、議員に出すホームの「ほかにいまできること」。時刻と件数に左右されないよう、ここで描いて見る
import { render } from 'svelte/server';
import { beforeEach, expect, test, vi } from 'vitest';
import { sessionAt } from '#lib/domain/session.ts';
import MoreTodo from '#lib/components/MoreTodo.svelte';
import SaiketsuPage from './+page.svelte';

const state = vi.hoisted(() => ({ page: { url: new URL('https://example.com/saiketsu'), params: {}, data: {} as Record<string, unknown> } }));
vi.mock('$app/state', () => state);
beforeEach(() => void (state.page.data = {}));

const on = (day: number) => sessionAt(Date.UTC(2030, 4, day), null);
const html = (data: object) => render(SaiketsuPage, { props: { data, form: null, params: {} } as never }).body.replace(/<!--.*?-->/g, '');
const ENTRY = 'href="/saiketsu/sample"';

test('入口は、期間外にも、採決の期間中は割り当て法案の下にも出る。件数が届いたら出ない', () => {
	const closed = { session: on(3), open: false };
	expect(html({ ...closed, sample: true })).toContain(ENTRY);
	expect(html({ ...closed, sample: false })).not.toContain(ENTRY);
	const open = { session: on(25), open: true, rows: [{ id: 7, title: '割り当ての法案', voted: false }], eligible: true };
	const body = html({ ...open, sample: true });
	expect(body.indexOf(ENTRY)).toBeGreaterThan(body.indexOf('割り当ての法案'));
	expect(html({ ...open, sample: false })).not.toContain(ENTRY);
});

test('議員には、質疑の期間だけ質問への案内を出す。選挙期間中は出さない', () => {
	const body = (day: number, data: object) => {
		state.page.data = { legislator: true, ...data };
		return render(MoreTodo, { props: { session: on(day) } }).body.split('<!--').map((part, i) => (i ? part.slice(part.indexOf('-->') + 3) : part)).join('');
	};
	expect(body(16, {})).toContain('審議中の法案に質問する');
	expect(body(16, {})).not.toMatch(/修正案を出す|課題を書く/);
	expect(body(16, { electionStopped: true })).not.toContain('審議中の法案に質問する');
	expect(body(3, {})).toBe('');
});
