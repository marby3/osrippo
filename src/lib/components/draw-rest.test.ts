// 描いているあいだに読んでいる所を留める計算（Issue #229。設計書 docs/spec/229.md の2）。画面での動きは e2e/yomeru.spec.ts
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { createReading as Create } from './draw-rest';

/** 「文書を開いて最初か」を覚えているので、テストごとに読み込み直す */
let createReading: typeof Create;

/** #jo-N で着いた条の上端が来る所 */
const LANDING = 57 + 16;

type Listener = (event: { type: string; target?: unknown }) => void;

/** 高さ160の条が20個、縦に並ぶ画面（高さ800）。最初の条の上に、見出しが400ある */
function fakePage(hash: string, startAt = 0, opened: 'navigate' | 'reload' = 'navigate') {
	const HEAD = 400;
	const heights = Array.from({ length: 20 }, () => 160);
	const listeners = new Map<string, Listener[]>();
	const listen = (type: string, f: Listener) => void listeners.set(type, [...(listeners.get(type) ?? []), f]);
	const fire = (type: string, target?: unknown) => (listeners.get(type) ?? []).forEach((f) => f({ type, target }));
	let resized = () => {};
	const g = globalThis as unknown as { scrollY: number };
	const topOf = (i: number) => HEAD + heights.slice(0, i).reduce((a, b) => a + b, 0) - g.scrollY;
	const articles = heights.map((_, i) => {
		const article = { id: `jo-${i + 1}`, dataset: {}, getBoundingClientRect: () => ({ top: topOf(i), bottom: topOf(i) + heights[i] }), closest: () => article };
		return article;
	});
	const style = new Set<string>();
	const move = ({ top }: { top: number }) => void (g.scrollY += top);
	const stubs = {
		scrollY: startAt,
		performance: { now: () => Date.now(), getEntriesByType: () => [{ type: opened }] },
		innerHeight: 800,
		location: { hash },
		document: { readyState: 'complete', documentElement: { style: { setProperty: (k: string) => style.add(k), removeProperty: (k: string) => style.delete(k) } } },
		CSS: { supports: () => true },
		// 上に残るヘッダーの分（57）は根の scroll-margin-top、余白（16）は条の scroll-margin-top
		getComputedStyle: (el: object) => ('getBoundingClientRect' in el ? { scrollMarginTop: '16px' } : { scrollMarginTop: '57px' }),
		scrollBy: move,
		scrollTo: ({ top }: { top: number }) => void (g.scrollY = top),
		addEventListener: listen,
		removeEventListener: () => {},
		requestAnimationFrame: (f: () => void) => setTimeout(f, 16),
		window: globalThis,
		ResizeObserver: class {
			constructor(f: () => void) {
				resized = f;
			}
			observe() {}
			disconnect() {}
		}
	};
	for (const [k, v] of Object.entries(stubs)) vi.stubGlobal(k, v);
	const root = { querySelectorAll: () => articles, addEventListener: listen, removeEventListener: () => {}, offsetHeight: 0 };
	return {
		attach: (leaving = () => false) => createReading(leaving).attach(null)(root as unknown as HTMLElement),
		/** 送った量が、自分の知らないうちに変わる */
		moveTo: (y: number) => {
			g.scrollY = y;
			fire('scroll');
		},
		at: () => g.scrollY,
		/** 条の外で触る */
		input: (type: string) => fire(type, { closest: () => null }),
		top: (num: number) => topOf(num - 1),
		press: (type: 'pointerdown' | 'keydown', num: number) => fire(type, articles[num - 1]),
		/** 条の高さが変わる（描いたか、中の欄が開いた） */
		grow: (num: number, by: number) => {
			heights[num - 1] += by;
			resized();
		},
		drawn: () => articles.filter((a) => 'drawn' in a.dataset).length,
		style
	};
}

beforeEach(async () => {
	vi.resetModules();
	({ createReading } = await import('./draw-rest'));
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

test('描いて上の条が伸びても、# の条は動かない', () => {
	const page = fakePage('#jo-10');
	page.attach();
	expect(page.top(10)).toBe(LANDING);
	page.grow(3, 500);
	expect(page.top(10)).toBe(LANDING);
});

test('描いている途中に、条の中のボタンで欄を開いても、押した条は動かない（指でもキーでも）', () => {
	for (const type of ['pointerdown', 'keydown'] as const) {
		// 第5条の途中が画面の上端。真ん中の条は第7条
		const page = fakePage('', 1100);
		page.attach();
		const before = page.top(5);
		page.press(type, 5);
		page.grow(5, 300);
		expect(page.top(5), type).toBe(before);
	}
});

test('画面の外の条にフォーカスが残ったままキーを押しても、見えている条を留める', () => {
	const page = fakePage('', 1100);
	page.attach();
	const before = page.top(7);
	page.press('keydown', 1);
	page.grow(2, 300);
	expect(page.top(7)).toBe(before);
});

test('ヘッダーの裏に隠れた条にフォーカスが残っているときも、見えている条を留める', () => {
	// 第5条の下端が、ヘッダー（57）の裏の50にある
	const page = fakePage('', 400 + 160 * 5 - 50);
	page.attach();
	const before = page.top(8);
	page.press('keydown', 5);
	page.grow(6, 300);
	expect(page.top(8)).toBe(before);
});

test('壊れた # でも止まらず、最後まで描いて片づける', () => {
	for (const hash of ['#%', '#%E3%81', '#jo-%zz']) {
		const page = fakePage(hash);
		expect(() => page.attach(), hash).not.toThrow();
		vi.advanceTimersByTime(5000);
		expect(page.drawn(), hash).toBe(20);
		expect(page.style.size, hash).toBe(0);
	}
});

test('読み直したときは、# の条へ動かさない（覚えた所がなくても、一番上にいれば一番上のまま）', () => {
	const page = fakePage('#jo-10', 0, 'reload');
	page.attach();
	expect(page.at()).toBe(0);
	page.grow(3, 500);
	expect(page.at()).toBe(0);

	// そのあと、サイトの中で # 付きの法律へ移ったときは、その条へ
	const next = fakePage('#jo-10', 0, 'reload');
	next.attach();
	expect(next.top(10)).toBe(LANDING);
});

// 混んだ PC の記録（設計書）：条が伸びたときは、いきなり、戻した分とちょうど同じ所に出る。縮んだときは、一番上に着いた次のフレームで、そこへ動く
test('描いて戻すのと同じ瞬間に一番上へ送ると、戻した分とちょうど同じ所に出る。どれだけ遅くても、一番上へ戻す', () => {
	for (const by of [140, -140]) {
		const page = fakePage('#jo-10');
		page.attach();
		page.grow(3, by);
		vi.setSystemTime(Date.now() + 1300);
		if (by < 0) page.moveTo(0);
		page.moveTo(140);
		expect(page.at(), String(by)).toBe(0);
	}
});

test('ほかのページへ移っているあいだは、描かない', () => {
	const page = fakePage('');
	let leaving = true;
	page.attach(() => leaving);
	vi.advanceTimersByTime(5000);
	expect(page.drawn()).toBe(0);
	leaving = false;
	vi.advanceTimersByTime(5000);
	expect(page.drawn()).toBe(20);
});

test('戻したあとで1度よそへ移っていれば、戻した分と同じ所へ移っても、一番上へ送らない', () => {
	const page = fakePage('#jo-10');
	page.attach();
	page.grow(3, 140);
	page.moveTo(900);
	page.moveTo(140);
	expect(page.at()).toBe(140);
});

test('送ったことが届く前に2回戻していれば、2回分の合計の所に出る。それでも一番上へ戻す', () => {
	const page = fakePage('#jo-10');
	page.attach();
	page.grow(3, 1251);
	page.grow(4, -400);
	page.moveTo(851);
	expect(page.at()).toBe(0);
});

test('一番上に着いたあとで新しく触れば、そのあとの移動が、戻した分と同じ所に着いても、取り消さない', () => {
	for (const type of ['wheel', 'keydown', 'pointerdown', 'touchmove']) {
		const page = fakePage('#jo-10');
		page.attach();
		page.grow(3, 140);
		page.moveTo(0);
		page.input(type);
		page.moveTo(140);
		expect(page.at(), type).toBe(140);
	}
});

test('一番上へ送った入力が、着く前に届いても、戻した分は忘れない', () => {
	const page = fakePage('#jo-10');
	page.attach();
	page.grow(3, -140);
	page.input('wheel');
	page.moveTo(0);
	page.moveTo(140);
	expect(page.at()).toBe(0);
});
