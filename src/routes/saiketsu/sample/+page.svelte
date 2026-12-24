<script lang="ts">
	// 採決のサンプル（Issue #295）。選んだ票は URL に入れて送るだけで、何も保存しない（スクリプトなしでも動く）
	import { page } from '$app/state';
	import SampleChanges from '#lib/components/SampleChanges.svelte';
	import SamplePage from '#lib/components/SamplePage.svelte';
	import { ja } from '#lib/copy/ja.ts';
	import { VOTE_CHOICES } from '#lib/domain/votes.ts';

	const s = ja.sample.vote;
	const chosen = $derived(VOTE_CHOICES.find((c) => c === page.url.searchParams.get('hyo')));
</script>

<SamplePage kind="vote" title={ja.sample.bill.title}>
	<p>{s.lead}</p>
	<h2>{ja.sample.bill.changesHeading}</h2>
	<SampleChanges />
	<h2 id="sample-vote">{ja.vote.yourVote}</h2>
	<form method="get" data-sveltekit-noscroll data-sveltekit-keepfocus data-sveltekit-replacestate>
		<div class="choices" role="radiogroup" aria-labelledby="sample-vote">
			{#each VOTE_CHOICES as choice (choice)}
				<label><input type="radio" name="hyo" value={choice} checked={choice === chosen} required />{ja.vote.choices[choice]}</label>
			{/each}
		</div>
		<button>{s.submit}</button>
	</form>
	{#if chosen}<p class="result" role="status">{s.done(ja.vote.choices[chosen])}</p>{/if}
	<p class="explain">{s.note}</p>
</SamplePage>

<style>
	.choices {
		display: grid;
		gap: 0.5rem;
		margin: 0.75rem 0;
	}

	label {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		min-height: var(--tap-primary);
		padding: 0.5rem 1rem;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-m);
	}

	input {
		width: 1.25rem;
		height: 1.25rem;
		margin: 0;
	}

	button {
		width: 100%;
		min-height: var(--tap-primary);
		border: 0;
		border-radius: var(--radius-m);
		background: var(--color-base);
		color: var(--color-bg);
		font: inherit;
		font-weight: bold;
	}

	.result {
		margin-top: 0.75rem;
		font-weight: bold;
	}
</style>
