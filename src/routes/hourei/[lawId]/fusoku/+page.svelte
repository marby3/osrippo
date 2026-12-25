<script lang="ts">
	// 附則と別表のページ（Issue #229、設計書 docs/spec/207.md）。別表、附則（新しい順）の順に、大きさの目安でページに分ける
	import Crumbs from '#lib/components/Crumbs.svelte';
	import DisplaySettings from '#lib/components/DisplaySettings.svelte';
	import ExtraBlocks from '#lib/components/ExtraBlocks.svelte';
	import LawTitle from '#lib/components/LawTitle.svelte';
	import { ja } from '#lib/copy/ja.ts';
	import { egovLawUrl } from '#lib/domain/law/display.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = ja.law.extras;
	const lawHref = $derived(`/hourei/${data.law.id}`);
	const pageHref = (n: number) => (n === 1 ? `${lawHref}/fusoku` : `${lawHref}/fusoku?page=${n}`);
	const name = (i: { kind: string; title: string; lawNum: string | null }) => (i.kind === 'suppl' ? t.supplTitle(i.title, i.lawNum) : i.title);
</script>

<svelte:head>
	<title>{t.pageTitle(data.law.title, data.page)}</title>
</svelte:head>

{#snippet pager()}
	{#if data.pages > 1}
		<nav class="pages" aria-label={t.pager}>
			{#if data.page > 1}<a href={pageHref(data.page - 1)} rel="prev">{t.prev}</a>{/if}
			<span>{t.page(data.page, data.pages)}</span>
			{#if data.page < data.pages}<a href={pageHref(data.page + 1)} rel="next">{t.next}</a>{/if}
		</nav>
	{/if}
{/snippet}

<main class="frame">
	<Crumbs current={t.heading} parent={{ href: lawHref, label: data.law.title }} />
	<header>
		<div class="title-row">
			<h1><LawTitle title={data.law.title} kana={data.law.titleKana} /><span class="of">{t.heading}</span></h1>
			<DisplaySettings />
		</div>
		<p class="sub">{t.lead}<a href={egovLawUrl(data.law.id)}>{ja.law.mainOnly.link}</a></p>
		<p class="sub"><a href={lawHref}>{t.back}</a></p>
	</header>

	{#if data.toc.length > 1}
		{#key data.page}
			<details>
				<summary>{t.toc(data.toc.length)}</summary>
				<ul>
					{#each data.toc as i (i.seq)}
						<li><a href="{i.page === data.page ? '' : pageHref(i.page)}#fu-{i.seq}">{name(i)}</a></li>
					{/each}
				</ul>
			</details>
		{/key}
	{/if}

	{@render pager()}
	{#each data.items as i (i.seq)}
		<section id="fu-{i.seq}" aria-labelledby="fu-title-{i.seq}">
			<h2 id="fu-title-{i.seq}">{name(i)}{#if i.continued}{t.continued}{/if}</h2>
			<ExtraBlocks blocks={i.blocks} lawId={data.law.id} />
		</section>
	{/each}
	{@render pager()}
</main>

<style>
	main {
		padding: 1rem;
	}

	.title-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
	}

	h1 {
		min-width: 0;
		margin: 0;
		font-size: var(--font-size-page-title);
		overflow-wrap: anywhere;
	}

	.of {
		display: block;
		font-size: var(--font-size-heading);
	}

	.sub {
		margin: 0.5rem 0 0;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	details {
		margin: 1rem 0;
	}

	summary {
		min-height: var(--tap-min);
		align-content: center;
		color: var(--color-link);
		cursor: pointer;
	}

	details ul {
		max-height: 60vh;
		margin: 0;
		padding: 0 0 0 1em;
		overflow-y: auto;
		list-style: none;
	}

	details li {
		padding: 0.25rem 0;
	}

	section {
		margin-bottom: 2rem;
	}

	h2 {
		margin: 1.5rem 0 1rem;
		padding: 0.5rem 0.75rem;
		border-left: 4px solid var(--color-base);
		background: var(--color-surface);
		font-size: var(--font-size-body);
	}

	.pages {
		display: flex;
		align-items: center;
		gap: 1rem;
	}

	.pages a {
		display: grid;
		place-items: center;
		min-height: var(--tap-min);
	}
</style>
