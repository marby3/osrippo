<script lang="ts">
	// いまの期間と、いまできること（Issue #295）。ホーム・課題・法案・採決と、期間外の質疑・修正案で、同じ言葉を出す
	import { page } from '$app/state';
	import { ja } from '../copy/ja';
	import type { Session } from '../domain/session';

	let { session }: { session: Session } = $props();
	const here = $derived(page.url.pathname + page.url.search);
	/** 議員は、課題・法案・賛同・投票ができない（docs/spec/158.md の 3）。選挙期間中は質問も止まる */
	const todo = $derived<{ href: string; label: string }[]>(
		page.data.legislator ? (page.data.electionStopped ? [] : ja.period.legislatorTodo[session.stage]) : ja.period.todo[session.stage]
	);
</script>

<section class="guide" aria-label={ja.period.label}>
	<p class="now">{ja.period.now(session)}</p>
	{#if todo.length}
		<ul>
			{#each todo as item (item.label)}
				<!-- いま開いているページは、リンクにしない -->
				<li>{#if item.href === here}<span>{item.label}</span>{:else}<a href={item.href}>{item.label}</a>{/if}</li>
			{/each}
		</ul>
	{/if}
	{#if !page.data.legislator && session.stage !== 'proposal'}<p class="note">{ja.period.drafts}</p>{/if}
</section>

<style>
	.guide {
		margin: 1rem 0;
		padding: 0.75rem 1rem;
		border-radius: var(--radius-m);
		background: var(--color-surface);
	}

	.now {
		margin: 0;
		font-weight: bold;
	}

	ul {
		display: flex;
		flex-wrap: wrap;
		column-gap: 1.25rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li > * {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
	}

	.note {
		margin: 0;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}
</style>
