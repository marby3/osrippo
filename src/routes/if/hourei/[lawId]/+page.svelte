<script lang="ts">
	// IF世界の法令ページ（SpLaw・PcLaw）。全ページにヘッダーの印と「架空の法令」、noindex。
	// 改正履歴、変わった記録、2時点の比較は出さない（docs/spec/72.md の G）
	import LawParagraphs from '#lib/components/LawParagraphs.svelte';
	import LazyArticles from '#lib/components/LazyArticles.svelte';
	import LawScope from '#lib/components/LawScope.svelte';
	import { spokenArticle } from '#lib/domain/law/display.ts';
	import LawHead from '#lib/components/LawHead.svelte';
	import LawToc from '#lib/components/LawToc.svelte';
	import { ja } from '#lib/copy/ja.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{ja.ifLaw.pageTitle(data.law.title)}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="frame">
	<LawHead law={data.law} current="if" tabs={data.real} />
	<div class="notes">
		<!-- あらましと疑問は現実の条文の説明なので、ここには出さない（Issue #256） -->
		{#if data.hasGuide}<p class="sub">{ja.lawGuide.ifNote}</p>{/if}
		{#if data.repealedBy}<p class="notice">{ja.ifLaw.repealedBy}<a href="/houan/{data.repealedBy.id}">{data.repealedBy.title}</a></p>{/if}
		{#if data.enactedBy}<p class="notice">{ja.ifLaw.enactedBy}<a href="/houan/{data.enactedBy.id}">{data.enactedBy.title}</a></p>{/if}
		{#if data.real}<p class="torikomi"><a href="/if/hourei/{data.law.id}/torikomi">{ja.torikomi.heading}</a></p>{/if}
		{#if data.real}<LawScope lawId={data.law.id} world="if" />{/if}
	</div>

	<div class="layout" class:with-toc={data.toc.length > 0}>
		<!-- 目次は現実の法律と同じ部品（スマホは「目次から探す」で開く。Issue #124） -->
		{#if data.toc.length}<LawToc items={data.toc} />{/if}
		<LazyArticles articles={data.articles}>
			{#each data.articles as article (`${data.law.id} ${article.num}`)}
				<article id="jo-{article.num}" class="lazy" aria-label={article.label} data-yomi={spokenArticle(article, { before: article.conflict ? ja.torikomi.mark : '', after: article.changedBy ? ja.ifLaw.changedBy + article.changedBy.title : '' })}>
					{#if article.band}<h2 class="band">{ja.law.band(article.band)}</h2>{/if}
					<div class="jo" class:changed={article.changedBy}>
						<h3><span>{article.label}</span><span class="caption">{article.caption}</span></h3>
						{#if article.conflict}<p class="conflict-mark">{ja.torikomi.mark}</p>{/if}
						<LawParagraphs paragraphs={article.paragraphs} />
						{#if article.changedBy}
							<p class="changed-by">{ja.ifLaw.changedBy}<a href="/houan/{article.changedBy.id}">{article.changedBy.title}</a></p>
						{/if}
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

	.sub {
		margin: 0.25rem 0 0;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	.notice {
		margin: 0.75rem 0 0;
		padding: 0.75rem 1rem;
		border-radius: var(--radius-m);
		background: var(--color-if-bg);
		overflow-wrap: anywhere;
	}

	.torikomi {
		margin: 0.75rem 0 0;
		font-size: var(--font-size-sub);
	}

	.conflict-mark {
		display: inline-block;
		margin: 0 0 0.5rem;
		padding: 0 0.5rem;
		border: 1px solid var(--color-if);
		border-radius: var(--radius-s);
		color: var(--color-if);
		font-size: var(--font-size-sub);
		font-weight: bold;
	}

	.band {
		margin: 1.5rem 0 1rem;
		padding: 0.5rem 0.75rem;
		border-left: 4px solid var(--color-if);
		background: var(--color-surface);
		font-size: var(--font-size-body);
		font-weight: bold;
	}

	article {
		margin-top: 1.5rem;
		overflow-wrap: anywhere;
	}

	.changed {
		padding: 1rem;
		border: 2px solid var(--color-if);
		border-radius: var(--radius-l);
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

	.changed-by {
		margin: 0.5rem 0 0;
		font-size: var(--font-size-sub);
	}

	.layout {
		margin-top: 1rem;
	}

	@media (min-width: 64rem) {
		/* 目次のない法律は、条文が目次の細い欄に入らないよう、欄を分けない（Issue #303） */
		.layout.with-toc {
			display: grid;
			/* 目次の幅は現実の法律と同じ（Issue #310） */
			grid-template-columns: 13rem minmax(0, 1fr);
			gap: 2.5rem;
			margin-top: 1rem;
		}
	}
</style>
