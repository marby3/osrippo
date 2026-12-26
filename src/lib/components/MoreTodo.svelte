<script lang="ts">
	// ホームの「ほかにいまできること」（Issue #365）。閉じた折りたたみに、いまの時期にできることのリンクを入れる
	import { page } from '$app/state';
	import { ja } from '../copy/ja';
	import type { Session } from '../domain/session';

	/** voteShown：すぐ上に割り当て法案へのボタンがある（同じ行き先のリンクを重ねない） */
	let { session, voteShown = false }: { session: Session; voteShown?: boolean } = $props();
	/** 議員は、課題・法案・賛同・投票ができない（docs/spec/158.md の 3）。選挙期間中は質問も止まる */
	const todo = $derived<{ href: string; label: string }[]>(
		page.data.legislator ? (page.data.electionStopped ? [] : ja.period.legislatorTodo[session.stage]) : ja.period.todo[session.stage]
	);
	const links = $derived(voteShown ? todo.filter((t) => t.href !== '/saiketsu') : todo);
</script>

{#if links.length}
	<details>
		<summary>{ja.period.more}</summary>
		<ul>
			{#each links as item (item.label)}<li><a href={item.href}>{item.label}</a></li>{/each}
		</ul>
		{#if !page.data.legislator && session.stage !== 'proposal'}<p>{ja.period.drafts}</p>{/if}
	</details>
{/if}

<style>
	summary {
		padding: 0.5rem 0;
		min-height: calc(var(--tap-min) - 1rem);
		color: var(--color-link);
		cursor: pointer;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
	}

	p {
		margin: 0;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}
</style>
