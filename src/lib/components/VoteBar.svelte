<script lang="ts">
	// 票の割合の棒（Issue #366）。数は文字で出してあるので、読み上げない。票がなければ出さない
	import { VOTE_CHOICES, type VoteCounts } from '#lib/domain/votes.ts';

	let { counts, big = false }: { counts: VoteCounts; big?: boolean } = $props();
</script>

{#if VOTE_CHOICES.some((c) => counts[c])}
	<span class="bar" class:big data-vote-bar aria-hidden="true">
		{#each VOTE_CHOICES as choice (choice)}
			{#if counts[choice]}<span class="vote-{choice}" style:flex-grow={counts[choice]}></span>{/if}
		{/each}
	</span>
{/if}

<style>
	.bar {
		box-sizing: border-box;
		display: flex;
		height: 0.625rem;
		margin-top: 0.375rem;
		overflow: hidden;
		border: 1px solid var(--color-text);
		border-radius: var(--radius-s);
	}

	.bar.big {
		height: 1.5rem;
		margin-top: 0.5rem;
	}

	.bar span {
		flex-basis: 0;
	}

	.bar span + span {
		border-left: 1px solid var(--color-text);
	}
</style>
