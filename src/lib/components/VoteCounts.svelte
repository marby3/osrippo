<script lang="ts">
	// 賛成・反対・棄権の数と、すぐ下の割合の棒（Issue #366）。children は数の前に置く札や見出し
	import type { Snippet } from 'svelte';
	import { ja } from '#lib/copy/ja.ts';
	import { VOTE_CHOICES, type VoteCounts } from '#lib/domain/votes.ts';
	import VoteBar from './VoteBar.svelte';
	import VoteMark from './VoteMark.svelte';

	let { counts, children }: { counts: VoteCounts; children?: Snippet } = $props();
</script>

<div class="line">
	{@render children?.()}
	{#each VOTE_CHOICES as choice (choice)}
		<span class="count"><VoteMark {choice} />{ja.result.choices[choice]} <b>{counts[choice]}</b></span>
	{/each}
</div>
<VoteBar {counts} />

<style>
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.75rem;
		font-size: var(--font-size-sub);
		font-variant-numeric: tabular-nums;
	}

	.count {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		white-space: nowrap;
	}
</style>
