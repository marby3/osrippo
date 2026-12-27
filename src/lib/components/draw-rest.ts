// 遅らせた条（base.css の .lazy）を、すき間をあけて少しずつ描き、そのあいだ、読んでいる所を留める（Issue #229。設計書 docs/spec/229.md の2）。
// 遅らせたままだと、まだ描いていない条が、読み上げの木に名前も本文もない形で入る（Chrome で確かめた）。
// 描くまでのあいだは、同じ文を代替テキストで読み上げに渡す（base.css の .lazy::after。Issue #272）。
// 全部を一度に描くと画面が固まるので、最初は見える所だけを描き、残りは分けて描いて、最後は遅らせないのと同じ形にする

import { stuckTop } from '../stuck.ts';

/**
 * 1回に並べる時間の目安（ミリ秒）と、条の数の上限。押しても、描いているあいだは気づけないので、短くする。
 * 並べるたびに、画面に出し直す時間もかかるので、短く刻みすぎると、描き終えるのが遅くなる。測った値は docs/spec/229.md
 */
const SLICE = 60;
const MOST = 60;
/** 次に描くまでのすき間（ミリ秒）。このあいだに、押したことや送ったことに答える */
const GAP = 100;
/** 触ったり送ったりしてから、これだけ（ミリ秒）たつまでは描かない（操作の邪魔をしない） */
const QUIET = 500;
const PRESSES = ['pointerdown', 'keydown'];
const INPUTS = [...PRESSES, 'wheel', 'touchmove'];

/**
 * 読んでいる所：画面の上端の条（id）と、その上端の位置（top）。高さは描くまで見込みなので、送った量では持てない。
 * 最初の条より上にいるときは、そこに遅らせるものはないので、id を null にして送った量を持つ
 */
export type Place = { id: string | null; top: number };

const topOf = (a: Element) => a.getBoundingClientRect().top;

/**
 * 画面に近づいてブラウザが描いた条に、data-shown を付ける。離れて、また描かなくなったら外す。
 * 付いているあいだは、読み上げに渡す代わりの文（base.css の .lazy::after）を出さない（Issue #272）
 */
export function markShown(root: HTMLElement) {
	const mark = (jo: Element, shown: boolean) => jo.closest('.lazy')?.toggleAttribute('data-shown', shown);
	const changed = (e: Event) => mark(e.target as Element, !(e as ContentVisibilityAutoStateChangeEvent).skipped);
	root.addEventListener('contentvisibilityautostatechange', changed, true);
	// 開いてからここまでに描かれた条の知らせは、もう過ぎている
	for (const jo of root.querySelectorAll('.lazy > .jo')) if (jo.firstElementChild?.checkVisibility({ contentVisibilityAuto: true })) mark(jo, true);
	return () => root.removeEventListener('contentvisibilityautostatechange', changed, true);
}

/** 文書を開いてから、まだ1度も条の並びを付けていないか */
let first = true;

/** 条の並び1つ分（LazyArticles.svelte が使う）。leaving は、ほかのページへ移っている途中か */
export function createReading(leaving: () => boolean) {
	let all: HTMLElement[] = [];
	let kept: { article: HTMLElement | null; top: number } = { article: null, top: 0 };
	/** 最後に自分が見た送った量。これと違えば、自分ではない誰か（読む人、ブラウザ、SvelteKit）が動かした */
	let seen = 0;
	/** 最後に落ち着いてから戻した分（新しい順、4回分まで）。そのあとで1度よそへ移れば、空にする */
	let shifts: number[] = [];
	/**
	 * 描いて戻すのと同じころに一番上へ送ると、ブラウザは、一番上から、戻した分だけ下に着かせる。
	 * 送ったことが届くまでに何回戻したかは分からないが、着く所は、新しいほうから足した合計のどれかとちょうど同じになる（記録は設計書）
	 */
	const pushedDown = () => {
		let sum = 0;
		return shifts.some((by) => Math.abs(scrollY - Math.abs((sum += by))) <= 1 && scrollY > 1);
	};

	/** #jo-N で着いた条の上端が来る位置（上に残るヘッダーの下に、scroll-margin-top の余白） */
	const head = () => stuckTop() + ((all.length && parseFloat(getComputedStyle(all[0]).scrollMarginTop)) || 0);
	/** 画面の上からこの線までに始まる、最後の条。何も渡さなければ、画面の上端の条 */
	const reading = (line = head() + 1): typeof kept => {
		// 条は上から順に並んでいる
		let [low, high] = [0, all.length];
		while (low < high) {
			const middle = (low + high) >> 1;
			if (topOf(all[middle]) <= line) low = middle + 1;
			else high = middle;
		}
		const article = all[low - 1] ?? null;
		return { article, top: article ? topOf(article) : scrollY };
	};
	const hold = () => {
		kept = reading();
		// 条の途中や真ん中へ移ったとき（ページ内検索など）は、真ん中の条を留める。上端の条だと、見えている条が描かれて伸びた分、目当てが下へ押し出される
		if (kept.article && Math.abs(kept.top - head()) > 1) kept = reading(innerHeight / 2);
		seen = scrollY;
	};
	/** 留めている所へ戻す */
	const put = () => {
		const moved = kept.article ? topOf(kept.article) - kept.top : kept.top - scrollY;
		if (Math.abs(moved) >= 1) {
			scrollBy({ top: moved, behavior: 'instant' });
			shifts = [moved, ...shifts].slice(0, 4);
		}
		seen = scrollY;
	};
	const go = (article: HTMLElement | null, top: number) => {
		kept = { article, top };
		put();
	};
	const find = (id: string) => all.find((a) => a.id === id);

	return {
		find,
		capture: (): Place => {
			const { article, top } = reading();
			return { id: article?.id ?? null, top: Math.round(top) };
		},
		restore: ({ id, top }: Place) => {
			const article = id === null ? null : find(id);
			if (article !== undefined) go(article, top);
		},
		/** 条を持つ要素に付ける。条の一覧が替われば、やり直す */
		attach: (_articles: unknown) => (root: HTMLElement) => {
			all = [...root.querySelectorAll<HTMLElement>('.lazy')];
			// 遅らせられないブラウザ（iOS 17 まで）は、はじめから全部を描くので、することがない
			if (!all.length || !CSS.supports('content-visibility', 'auto')) return;

			// ずれを自分で直すブラウザ（Safari にはない）では、送った量が勝手に変わり、読む人の移動と見分けられない。描き終えるまで切る
			const page = document.documentElement;
			page.style.setProperty('overflow-anchor', 'none');

			/** 読み込みが終わるまでは、ブラウザが # の条へ送り直すことがある。そのあいだに読む人が触っていなければ、目当てを留める */
			let aiming = false;
			let touched = -Infinity;
			/** 送った量が変わっていれば、読む人が動かしたので、覚え直すだけ。変わらずに条が動いていれば、描いたためなので、戻す */
			const check = () => {
				if (Math.abs(scrollY - seen) <= 1 || aiming) return put();
				touched = performance.now();
				if (pushedDown()) scrollTo({ top: 0, behavior: 'instant' });
				// 一番上に着いてから、次のフレームで下へ動かされることもあるので、一番上にいるあいだは忘れない
				else if (scrollY > 0) shifts = [];
				hold();
			};
			const touch = () => {
				touched = performance.now();
				aiming = false;
				// 一番上に着いてから新しく触ったなら、このあとの移動は読む人のもの。一番上へ送った入力そのものは、着く前に届くので、ここに来ない
				if (seen <= 0 && scrollY <= 0) shifts = [];
			};
			/**
			 * 条の中を押したら、その条を留める。「変わった記録」の欄は条の中に開くので、描いたのと同じく条が伸びる。
			 * ほかの条を留めていると、押したボタンが上へ逃げる。画面の外の条にフォーカスが残っているときは、見えている所のまま
			 */
			const press = (e: Event) => {
				const article = (e.target as Element).closest<HTMLElement>('.lazy');
				if (!article) return;
				const { top, bottom } = article.getBoundingClientRect();
				if (bottom <= stuckTop() || top >= innerHeight) return;
				kept = { article, top };
				seen = scrollY;
			};
			const loaded = () => requestAnimationFrame(() => (aiming = false));
			// ブラウザが、画面に近づいた条を自分で描いたとき。画面に出る前に呼ばれる
			const sizes = new ResizeObserver(check);
			for (const article of all) sizes.observe(article);
			for (const type of INPUTS) addEventListener(type, touch, { passive: true });
			for (const type of PRESSES) root.addEventListener(type, press, { passive: true });
			addEventListener('scroll', check, { passive: true });
			addEventListener('load', loaded);

			// # の条へ。条の id は英数字だけなので、デコードせずに比べる（壊れた # をデコードすると例外になる）。戻ったときと読み直したときは、このあと restore が、読んでいた所で上書きする
			// 読み直したときは、SvelteKit が送った量を戻しているので、# の条へは動かさない（覚えた所がないときに、一番上から飛ばさないように）
			const reopened = first && (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type !== 'navigate';
			first = false;
			const target = reopened ? undefined : find(location.hash.slice(1));
			if (target) {
				aiming = document.readyState !== 'complete';
				go(target, head());
			} else hold();

			let timer = 0;
			const stop = () => {
				clearTimeout(timer);
				sizes.disconnect();
				for (const type of INPUTS) removeEventListener(type, touch);
				for (const type of PRESSES) root.removeEventListener(type, press);
				removeEventListener('scroll', check);
				removeEventListener('load', loaded);
				page.style.removeProperty('overflow-anchor');
			};
			/** 1回に描く条の数。かかった時間に合わせて増減する（端末の速さと条の長さで、大きく違うため） */
			let size = 8;
			const draw = () => {
				check();
				// 移っている途中に描くと、移るのが遅れる（混んだ端末で数秒）
				if (leaving()) return void (timer = window.setTimeout(draw, GAP));
				const wait = touched + QUIET - performance.now();
				if (wait > 0) return void (timer = window.setTimeout(draw, wait));
				const started = performance.now();
				// 上の条を先に描く（上へ戻るときに、高さが変わらないように）。読んでいる所に近いものから
				const start = kept.article ? all.indexOf(kept.article) : 0;
				const rest = [...all.slice(0, start).reverse(), ...all.slice(start)].filter((a) => a.dataset.drawn === undefined);
				const now = rest.slice(0, Math.round(size));
				for (const article of now) article.dataset.drawn = '';
				// ここで並べさせて（put が位置を測る）、かかった時間を次の数に入れる
				put();
				size = Math.min(MOST, Math.max(4, size * Math.min(2, SLICE / Math.max(1, performance.now() - started))));
				if (now.length < rest.length) timer = window.setTimeout(draw, GAP);
				else stop();
			};
			timer = window.setTimeout(draw, GAP);
			return () => {
				stop();
				all = [];
			};
		}
	};
}
