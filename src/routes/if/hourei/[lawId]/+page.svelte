<script lang="ts">
	// IF世界の法令ページ（SpLaw・PcLaw）。全ページにヘッダーの印と「架空の法令」、noindex。
	// 改正履歴、変わった記録、2時点の比較は出さない（docs/spec/72.md の G）
	import Crumbs from '#lib/components/Crumbs.svelte';
	import DisplaySettings from '#lib/components/DisplaySettings.svelte';
	import LawParagraphs from '#lib/components/LawParagraphs.svelte';
	import LazyArticles from '#lib/components/LazyArticles.svelte';
	import LawScope from '#lib/components/LawScope.svelte';
	import LawTitle from '#lib/components/LawTitle.svelte';
	import LawSwitch from '#lib/components/LawSwitch.svelte';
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
	<Crumbs current={ja.menu.pages.ifLaw(data.law.title)} />
	<!-- 切り替えは、スマホは法令名の上、PC は法令名の行の右（SpLaw・PcLaw、Issue #124） -->
	<div class="law-top">
		{#if data.real}<LawSwitch lawId={data.law.id} current="if" />{/if}
		<header>
			<p class="fictional">{ja.ifLaw.fictional}</p>
			<!-- 法令名の行の右に「表示の設定」（SpLaw・PcLaw、Issue #129） -->
			<div class="title-row">
				<h1><LawTitle title={data.law.title} kana={data.law.titleKana} /></h1>
				<DisplaySettings />
			</div>
			{#if data.law.lawNum}<p class="sub">{data.law.lawNum}</p>{/if}
			<!-- あらましと疑問は現実の条文の説明なので、ここには出さない（Issue #256） -->
			{#if data.hasGuide}<p class="sub">{ja.lawGuide.ifNote}</p>{/if}
			{#if data.repealedBy}<p class="notice">{ja.ifLaw.repealedBy}<a href="/houan/{data.repealedBy.id}">{data.repealedBy.title}</a></p>{/if}
			{#if data.enactedBy}<p class="notice">{ja.ifLaw.enactedBy}<a href="/houan/{data.enactedBy.id}">{data.enactedBy.title}</a></p>{/if}
			{#if data.real}<p class="torikomi"><a href="/if/hourei/{data.law.id}/torikomi">{ja.torikomi.heading}</a></p>{/if}
			{#if data.real}<LawScope lawId={data.law.id} count={data.articles.length} world="if" />{/if}
		</header>
	</div>

	<div class="layout" class:with-toc={data.toc.length > 0}>
		<!-- 目次は現実の法律と同じ部品（スマホは「目次から探す」で開く。Issue #124） -->
		{#if data.toc.length}<LawToc items={data.toc} />{/if}
		<LazyArticles articles={data.articles}>
			{#each data.articles as article (`${data.law.id} ${article.num}`)}
				<article id="jo-{article.num}" class="lazy" aria-labelledby="article-{article.num}">
					{#if article.band}<h2 class="band">{ja.law.band(article.band)}</h2>{/if}
					<div class="jo" class:changed={article.changedBy}>
						<h3><span id="article-{article.num}">{article.label}</span><span class="caption">{article.caption}</span></h3>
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

	main {
		padding: 1rem;
	}

	.fictional {
		display: inline-block;
		margin: 0;
		padding: 0 0.5rem;
		border: 1px solid var(--color-if);
		border-radius: var(--radius-s);
		color: var(--color-if);
		font-size: var(--font-size-sub);
		font-weight: bold;
	}

	h1 {
		margin: 0.5rem 0 0;
		font-size: var(--font-size-page-title);
		overflow-wrap: anywhere;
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
		/* 切り替えは法令名の行の右 */
		.law-top {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto;
			column-gap: 2rem;
			align-items: start;
		}

		/* 「架空の法令」の札の下の法令名の行にそろえるため、header の中身を表の行として並べる */
		header {
			display: contents;
		}

		/* 中には別の部品（LawScope）もある */
		header > :global(*) {
			grid-column: 1;
		}

		.fictional {
			justify-self: start;
		}

		.law-top > :global(nav) {
			grid-area: 2 / 2;
			align-self: center;
		}

		/* 目次のない法律は、条文が目次の細い欄に入らないよう、欄を分けない（Issue #303） */
		.layout.with-toc {
			display: grid;
			grid-template-columns: 15rem minmax(0, 1fr);
			gap: 2.5rem;
			margin-top: 1rem;
		}
	}
</style>
