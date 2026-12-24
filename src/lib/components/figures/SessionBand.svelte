<script lang="ts">
	// 1か月の会期の帯（Issue #225）。3つの箱は同じ幅にし、長さの違いは日付の文字で示す（Issue #294）。
	// current を渡すと、その区切りを色のほかに太字・塗り・上の文（note）で示し、ほかは点線にする。渡さなければ、どれも同じ実線。
	// notes は、区切りの順に添えるひとこと（空なら出さない。Issue #280）
	import { ja } from '#lib/copy/ja.ts';
	import FigureIcon from './FigureIcon.svelte';

	type Days = { proposeUntil: number; deliberation: number; discussUntil: number; vote: number };
	let { days, current = null, heading = true, notes = [] }: { days: Days; current?: { index: number; note: string } | null; heading?: boolean; notes?: string[] } = $props();
	const t = ja.figures.session;
	const segments = $derived(t.segments(days));
</script>

{#if heading}<p class="heading"><FigureIcon name="calendar" />{t.heading}</p>{/if}
<div class="band" class:marked={current !== null} data-boxes>
	{#if current}<span class="here" style:grid-column={current.index + 1}>{current.note}</span>{/if}
	{#each segments as s, i (s.title)}
		<div class="segment" data-segment data-box data-current={current?.index === i ? '' : undefined} style:grid-column={i + 1}>
			<span class="title">{s.title}</span>
			<span class="days">{s.days}</span>
			<!-- ひとことは最後に置き、名前と日付の高さを3つの箱でそろえる -->
			{#if notes[i]}<span>{notes[i]}</span>{/if}
		</div>
	{/each}
</div>

<style>
	.heading {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		margin: 0 0 0.5rem;
		color: var(--color-text-sub);
		font-weight: bold;
	}

	.band {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.25rem;
	}

	/* 目立たせる区切りの上に、線と文 */
	.here {
		grid-row: 1;
		align-self: end;
		padding-bottom: 0.125rem;
		border-bottom: 3px solid var(--color-base);
		color: var(--color-base);
		font-weight: bold;
		text-align: center;
		text-wrap: balance;
	}

	.segment {
		display: flex;
		grid-row: 2;
		flex-direction: column;
		align-items: center;
		min-width: 0;
		padding: 0.5rem 0.125rem;
		border: 2px solid var(--color-base);
		border-radius: var(--radius-m);
		background: var(--color-bg);
		color: var(--color-text);
		font-weight: normal;
		text-align: center;
		overflow-wrap: anywhere;
	}

	.marked .segment:not([data-current]) {
		border-style: dashed;
		border-color: var(--color-input-border);
	}

	.segment[data-current] {
		background: var(--color-base);
		color: var(--color-bg);
		font-weight: bold;
	}

	.title {
		font-size: var(--font-size-body);
	}
</style>
