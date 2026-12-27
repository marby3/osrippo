<script lang="ts">
	// 読める法律のページ（Issue #162、設計書 docs/spec/162.md 決めたこと4）。最新の版の条文だけを出す。
	// 版の履歴がないので、改正の記録、比較へのリンク、条ごとの「N年変わっていない」、IF世界へのリンクは出さない
	import Crumbs from '#lib/components/Crumbs.svelte';
	import { ja } from '#lib/copy/ja.ts';
	import DisplaySettings from '#lib/components/DisplaySettings.svelte';
	import LawParagraphs from '#lib/components/LawParagraphs.svelte';
	import LazyArticles from '#lib/components/LazyArticles.svelte';
	import LawScope from '#lib/components/LawScope.svelte';
	import LawTitle from '#lib/components/LawTitle.svelte';
	import LawToc from '#lib/components/LawToc.svelte';
	import ExtraBlocks from '#lib/components/ExtraBlocks.svelte';
	import { spokenArticle } from '#lib/domain/law/display.ts';
	import { WHOLE_NUM } from '#lib/domain/law/parse.ts';
	import type { lawExtras, readableLawPage } from '#lib/server/law.ts';

	let { data }: { data: NonNullable<Awaited<ReturnType<typeof readableLawPage>>> & { extras?: Awaited<ReturnType<typeof lawExtras>> } } = $props();
	const preamble = $derived(data.extras?.preamble);
</script>

<main class="frame">
	<Crumbs current={data.law.title} />
	<header class="law-head">
		<div class="title-row">
			<h1><LawTitle title={data.law.title} kana={data.law.titleKana} /></h1>
			<DisplaySettings />
		</div>
		<p class="label">{ja.law.readable}</p>
		<p class="sub">{ja.law.readableMeta(data.law.lawNum, data.lastAmended, data.promulgationDate)}</p>
		<LawScope lawId={data.law.id} extras={data.extras?.count} />
	</header>

	{#if preamble}
		<section class="preamble" aria-label={preamble.title}><ExtraBlocks blocks={preamble.blocks} /></section>
	{/if}

	<div class="layout" class:with-toc={data.toc.length > 0}>
		{#if data.toc.length}<LawToc items={data.toc} />{/if}
		<LazyArticles articles={data.articles}>
			{#each data.articles as article (`${data.law.id} ${article.num}`)}
				<article id="jo-{article.num}" class="lazy" aria-label={article.label} data-yomi={spokenArticle(article, { numbered: article.num === WHOLE_NUM })}>
					{#if article.band}<h2 class="band">{ja.law.band(article.band)}</h2>{/if}
					<div class="jo">
						<h3><span>{article.label}</span><span class="caption">{article.caption}</span></h3>
						<LawParagraphs paragraphs={article.paragraphs} numbered={article.num === WHOLE_NUM} />
					</div>
				</article>
			{/each}
		</LazyArticles>
	</div>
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

	/* 長い読み仮名があっても縮める（縮まないと、「表示の設定」が右にはみ出す） */
	.title-row h1 {
		min-width: 0;
	}

	h1 {
		margin: 0;
		font-size: var(--font-size-page-title);
	}

	.law-head {
		margin-bottom: 1.5rem;
	}

	/* 「読める法律（最新の版だけ）」：色だけに頼らず、文字で示す */
	.label {
		display: inline-block;
		margin: 0.5rem 0 0;
		padding: 0.125rem 0.75rem;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-pill);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-sub);
	}

	.sub {
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	article,
	.preamble {
		margin-bottom: 1.5rem;
	}

	article h3 {
		margin: 0 0 0.25rem;
		font-size: var(--font-size-body);
	}

	.caption {
		margin-left: 0.5em;
		color: var(--color-text-sub);
		font-weight: normal;
	}

	/* 見出しの帯（遊べる法律のページと同じ） */
	.band {
		margin: 1.5rem 0 1rem;
		font-size: var(--font-size-body);
		padding: 0.5rem 0.75rem;
		border-left: 4px solid var(--color-base);
		background: var(--color-surface);
		font-weight: bold;
	}

	/* PC：目次は左の欄 */
	@media (min-width: 64rem) {
		/* 目次のない法律は、条文が目次の細い欄に入らないよう、欄を分けない（Issue #303） */
		.layout.with-toc {
			display: grid;
			grid-template-columns: 13rem minmax(0, 1fr);
			gap: 2.5rem;
			align-items: start;
		}
	}
</style>
