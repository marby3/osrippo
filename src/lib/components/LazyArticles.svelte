<script lang="ts">
	// 法令の条の並び。見える所から先に描き、読んでいる所を留める（Issue #229）。中の条には class="lazy" を付ける。
	// 戻ったときと読み直したときは、送った量ではなく、読んでいた条で位置を戻す（条の高さは、描くまで見込みのため）
	import { goto, snapshot } from '$app/navigation';
	import { navigating } from '$app/state';
	import type { Snippet } from 'svelte';
	import { createReading, markShown } from './draw-rest.ts';

	let { articles, children }: { articles: unknown; children: Snippet } = $props();
	const reading = createReading(() => navigating.to !== null);
	snapshot({ id: 'law-articles', capture: reading.capture, restore: reading.restore });

	/**
	 * 目次から条へ移る。同じページの # のリンクだけは、SvelteKit がブラウザに任せ、離れる所の snapshot を取らない。
	 * goto にすると、ほかの移動と同じ道を通り、「戻る」で読んでいた所へ戻れる
	 */
	function jump(event: MouseEvent) {
		if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
		if (!link || link.hash === location.hash || !reading.find(link.hash.slice(1))) return;
		event.preventDefault();
		void goto(link.href);
	}
</script>

<svelte:window onclickcapture={jump} />

<div {@attach reading.attach(articles)} {@attach markShown}>{@render children()}</div>
