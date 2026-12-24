<script lang="ts">
	// サンプルのページの枠（Issue #295）：いちばん上の知らせ、札の付いた題名、3つのサンプルの行き来。DB は読まない
	import type { Snippet } from 'svelte';
	import { ja } from '../copy/ja';
	import Crumbs from './Crumbs.svelte';

	let { kind, title, children }: { kind: 'issue' | 'bill' | 'vote'; title: string; children: Snippet } = $props();
	const steps = Object.entries(ja.sample.steps);
</script>

<svelte:head>
	<title>{ja.sample.pageTitle(title)}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="frame">
	<Crumbs current={ja.sample.badge} />
	<p class="notice" role="note"><strong>{ja.sample.badge}</strong> {ja.sample.notice}</p>
	<h1><span class="badge">{ja.sample.badge}</span> {title}</h1>
	{@render children()}
	<nav aria-label={ja.sample.order}>
		<ol>
			{#each steps as [key, step] (key)}
				<li>{#if key === kind}<strong aria-current="page">{step.label}</strong>{:else}<a href={step.href}>{step.label}</a>{/if}</li>
			{/each}
		</ol>
	</nav>
</main>

<style>
	main {
		padding: 1rem;
	}

	main > :global(*) {
		max-width: 50rem;
	}

	main :global(h2) {
		margin: 1.5rem 0 0.25rem;
		font-size: var(--font-size-heading);
	}

	main :global(p) {
		margin: 0.25rem 0;
		overflow-wrap: anywhere;
	}

	/* 実際のページで、ここに何が出るかの説明 */
	main :global(.explain) {
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	.notice {
		padding: 0.75rem 1rem;
		border: 2px dashed var(--color-caution);
		border-radius: var(--radius-m);
		background: var(--color-caution-bg);
	}

	h1 {
		margin: 1rem 0 0;
		font-size: var(--font-size-page-title);
		overflow-wrap: anywhere;
	}

	.badge {
		display: inline-block;
		padding: 0 0.5rem;
		border: 1px solid var(--color-caution);
		border-radius: var(--radius-s);
		color: var(--color-caution);
		font-size: var(--font-size-sub);
	}

	nav {
		margin-top: 2rem;
		border-top: 1px solid var(--color-divider);
	}

	ol {
		margin: 0.5rem 0 0;
		padding-left: 1.5rem;
	}

	li > * {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
	}
</style>
