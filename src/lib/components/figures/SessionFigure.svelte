<script lang="ts">
	// 遊び方 3 / 5・4 / 5 の図（Issue #225・#294）：1か月の会期の帯。そのステップでやること（3 は発議、4 は質疑）を目立たせる
	import { ja } from '#lib/copy/ja.ts';
	import Figure from './Figure.svelte';
	import SessionBand from './SessionBand.svelte';

	type Days = { proposeUntil: number; deliberation: number; discussUntil: number; vote: number };
	let { days, step }: { days: Days; step: 3 | 4 } = $props();
	const t = ja.figures.session;
	const current = $derived(step - 3);
</script>

<Figure label={t.label(days, step, t.segments(days)[current].title)}>
	<SessionBand {days} current={{ index: current, note: t.here(step) }} />
</Figure>
