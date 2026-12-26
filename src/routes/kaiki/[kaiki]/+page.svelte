<script lang="ts">
	// 会期のリプレイ（SpReplay・PcReplay、Issue #170）。課題 → 法案と採決 → 質疑の要点 → IF世界で変わった条文の順（Issue #368）。
	// 採決は票の数だけ（個人の票と立場別の区分は出さない）。IF世界の条文の節には帯を付ける。変更点は色だけで示さない（DiffText）
	import CountLabel from '#lib/components/CountLabel.svelte';
	import Crumbs from '#lib/components/Crumbs.svelte';
	import DiffText from '#lib/components/DiffText.svelte';
	import IfBand from '#lib/components/IfBand.svelte';
	import PostHeading from '#lib/components/PostHeading.svelte';
	import ResultBadge from '#lib/components/ResultBadge.svelte';
	import VoteCounts from '#lib/components/VoteCounts.svelte';
	import { ja } from '#lib/copy/ja.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = ja.replay;
	const name = $derived(ja.toukei.session(data.session));
	/** 何もないときの文。結果を数え終わるまでは、「ありません」と言い切らない（Issue #311） */
	const none = (text: string) => (data.counting ? ja.result.counting : text);
	const sum = (c: { yes: number; no: number; abstain: number }) => c.yes + c.no + c.abstain;
	const keys = ['issues', 'votes', 'points', 'ifWorld'] as const;
</script>

<svelte:head>
	<title>{t.pageTitle(name)}</title>
	<!-- 架空の条文を出すので検索に載せない -->
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="frame">
	<Crumbs current={t.crumb} />
	{#if data.committee}<p class="committee">{data.committee}</p>{/if}
	<h1>{name}</h1>

	<!-- PC だけ、節へ移るボタンを並べる（PcReplay） -->
	<nav class="jumps" aria-label={t.jump}>
		<ul>
			{#each keys as key (key)}<li><a href="#kaiki-{key}" class:if={key === 'ifWorld'}>{t.jumps[key]}</a></li>{/each}
		</ul>
	</nav>

	<section id="kaiki-issues" aria-labelledby="kaiki-issues-heading">
		<h2 id="kaiki-issues-heading">{t.headings.issues}</h2>
		{#if data.issues.length}
			<ul class="plain issues">
				{#each data.issues as issue (issue.id)}
					<li><a href="/kadai/{issue.id}">{issue.title}</a> <span class="counts"><CountLabel label={t.supports} count={issue.supports} /> <CountLabel label={t.solutions} count={issue.solutions} /></span></li>
				{/each}
			</ul>
		{:else}
			<p class="empty">{none(t.noIssues)}</p>
		{/if}
	</section>

	<section id="kaiki-votes" aria-labelledby="kaiki-votes-heading">
		<h2 id="kaiki-votes-heading">{t.headings.votes}</h2>
		{#if data.votes.length}
			<!-- 数え終わるまでは、そのときの本数を全体の本数のように出さない -->
			{#if !data.counting}<p>{t.billsSummary(data.votes.length, data.amended)}</p>{/if}
			<ul class="plain votes">
				{#each data.votes as vote (vote.billId)}
					<li>
						<a class="title" href="/saiketsu/{vote.billId}/kekka">{vote.title}</a>
						{#if vote.state === 'reviewing'}
							<p class="reviewing">{ja.toukei.reviewing}</p>
						{:else}
							{@const hasReference = sum(vote.reference) > 0}
							<!-- 参考の票がなければ、見出しは読み上げにだけ残す -->
							<div class="count">
								<VoteCounts counts={vote.counted}><ResultBadge outcome={vote.state} /> <span class:visually-hidden={!hasReference}>{t.counted}</span></VoteCounts>
							</div>
							{#if hasReference}<div class="count reference"><VoteCounts counts={vote.reference} bar={false}><span>{t.reference}</span></VoteCounts></div>{/if}
						{/if}
					</li>
				{/each}
			</ul>
			{#if data.counting}<p class="empty">{ja.result.counting}</p>{/if}
			<p class="note">{ja.result.notice}{t.stanceNote}</p>
		{:else}
			<p class="empty">{none(t.noBills)}</p>
		{/if}
	</section>

	<section id="kaiki-points" aria-labelledby="kaiki-points-heading">
		<h2 id="kaiki-points-heading">{t.headings.points}</h2>
		<p class="note">{t.pointsNote}</p>
		{#if data.points.length}
			<ul class="plain points">
				{#each data.points as point (point.postId)}
					<li>
						<!-- 役のタグがあれば「提出者の答弁」（Issue #169、SpReplay）。なければ種類だけ -->
						<p class="who">
							{#if point.tags.length}<PostHeading kind={point.kind} author={null} tags={point.tags} />{:else}<span class="kind">{t.pointKinds[point.kind]}</span>{/if} ・ {point.billTitle}
						</p>
						<a href="/houan/{point.billId}/shitsugi#shitsugi-{point.questionId}">{point.excerpt}</a>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="empty">{none(t.noPoints)}</p>
		{/if}
	</section>

	<section id="kaiki-ifWorld" class="if-world" aria-labelledby="kaiki-ifWorld-heading">
		<IfBand short={t.band.short} long={t.band.long} />
		<div class="if-body">
			<h2 id="kaiki-ifWorld-heading">{t.headings.ifWorld}</h2>
			{#each data.ifBills as bill (bill.billId)}
				{#each bill.changes as change, i (i)}
					<article>
						<h3>{change.location}</h3>
						{#if change.parts}<DiffText parts={change.parts} />{/if}
					</article>
				{/each}
				{#each bill.places as place (place.lawId)}
					<p class="to-law"><a href="/if/hourei/{place.lawId}">{bill.places.length > 1 ? ja.ifLaw.toLawNamed(place.title) : ja.ifLaw.toLaw}</a></p>
				{/each}
			{:else}
				<p class="empty">{none(t.noChanges)}</p>
			{/each}
			{#if data.ifMore}<p class="note">{t.moreChanges(data.ifMore)}</p>{/if}
		</div>
	</section>
</main>

<style>
	main {
		padding: 1rem;
	}

	.committee {
		margin: 0;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	h1 {
		margin: 0.25rem 0 0;
		font-size: var(--font-size-page-title);
	}

	section {
		margin-top: 2rem;
	}

	h2 {
		margin: 0 0 0.75rem;
		padding-bottom: 0.5rem;
		border-bottom: 2px solid var(--color-text);
		font-size: var(--font-size-heading);
	}

	h3 {
		margin: 1rem 0 0.25rem;
		font-size: var(--font-size-body);
	}

	a {
		color: var(--color-link);
		overflow-wrap: anywhere;
	}

	.plain {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.note,
	.empty {
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	.jumps {
		display: none;
	}

	.issues li {
		padding: 0.5rem 0;
	}

	.issues a {
		font-weight: bold;
	}

	.issues .counts {
		display: flex;
		gap: 1rem;
	}

	.points li {
		margin-top: 0.75rem;
		padding: 0.75rem 1rem;
		border-left: 4px solid var(--color-base);
		background: var(--color-surface);
	}

	.who {
		margin: 0 0 0.25rem;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	.kind {
		color: var(--color-text);
		font-weight: bold;
	}

	.votes li {
		padding: 0.75rem 0;
		border-bottom: 1px solid var(--color-divider);
	}

	.votes .title {
		font-weight: bold;
	}

	.reviewing {
		margin: 0.25rem 0 0;
		font-weight: bold;
	}

	.count {
		margin: 0.25rem 0 0;
	}

	.reference {
		color: var(--color-text-sub);
	}

	.if-world {
		overflow: hidden;
		border: 1px solid var(--color-if);
		border-radius: var(--radius-l);
	}

	.if-body {
		padding: 0 1rem 1rem;
	}

	.if-body h2 {
		margin-top: 1rem;
		border-bottom: none;
	}

	.to-law {
		margin: 0.5rem 0 0;
	}

	@media (min-width: 64rem) {
		.committee {
			margin-top: 0.5rem;
		}

		.jumps {
			display: block;
			margin-top: 2rem;
		}

		.jumps ul {
			display: grid;
			grid-template-columns: repeat(4, minmax(0, 1fr));
			gap: 0.5rem;
			margin: 0;
			padding: 0;
			list-style: none;
		}

		.jumps a {
			display: flex;
			align-items: center;
			justify-content: center;
			min-height: var(--tap-min);
			border: 1px solid var(--color-input-border);
			border-radius: var(--radius-m);
			color: var(--color-text);
			font-size: var(--font-size-sub);
			text-decoration: none;
		}

		.jumps a.if {
			border-color: var(--color-if);
			background: var(--color-if-bg);
			color: var(--color-if);
		}

		.issues li {
			padding: 0.25rem 0;
		}

		.issues .counts {
			display: inline-flex;
			margin-left: 0.5rem;
		}
	}
</style>
