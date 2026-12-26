<script lang="ts">
	// 統計ページ（Issue #154）。会期の選択は JavaScript がなくても動く GET のフォーム。人数と「考えが変わった」の数は出さない
	import ResultBadge from '#lib/components/ResultBadge.svelte';
	import VoteBar from '#lib/components/VoteBar.svelte';
	import VoteMark from '#lib/components/VoteMark.svelte';
	import { ja } from '#lib/copy/ja.ts';
	import { RANK_SIZE } from '#lib/domain/toukei.ts';
	import { VOTE_CHOICES } from '#lib/domain/votes.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = ja.toukei;
	/** 法案ごとの「立場を超えた支持」。入っていない法案は、割合を出さない（Issue #368） */
	const ratios = $derived(new Map(data.bridges?.map((b) => [b.billId, b.ratio])));
	const ratioText = (billId: number) => {
		const ratio = ratios.get(billId);
		return ratio === undefined ? t.bridgeWithheld : ja.result.percent(ratio);
	};
</script>

<svelte:head>
	<title>{t.pageTitle}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="frame">
	<h1>{t.heading}</h1>
	<p class="lead">{t.lead}</p>

	{#if data.session === null}
		<p class="empty">{t.noSessions}</p>
	{:else}
		{#if data.options.length}
			<form method="get" class="choose">
				<label for="toukei-session">{t.sessionLabel}</label>
				<select id="toukei-session" name="kaiki">
					{#each data.options as key (key)}<option value={key} selected={key === data.session}>{t.session(key)}</option>{/each}
					{#if !data.options.includes(data.session)}<option value={data.session} selected>{t.session(data.session)}</option>{/if}
				</select>
				<button>{t.show}</button>
			</form>
		{/if}

		<section aria-labelledby="toukei-results">
			<h2 id="toukei-results">{t.resultsHeading(t.session(data.session))}</h2>
			<p class="replay"><a href="/kaiki/{data.session}">{t.replayLink}</a></p>
			{#if data.results?.length}
				<!-- スマホは法案ごとの並びにする。CSS で display を変えるので、表として読めるように role を明示する（冗長ではない） -->
				<!-- svelte-ignore a11y_no_redundant_roles -->
				<table role="table">
					<!-- svelte-ignore a11y_no_redundant_roles -->
					<thead role="rowgroup">
						<!-- svelte-ignore a11y_no_redundant_roles -->
						<tr role="row">
							<th role="columnheader" scope="col">{t.columns.title}</th>
							<th role="columnheader" scope="col">{t.columns.outcome}</th>
							{#each VOTE_CHOICES as choice (choice)}
								<th role="columnheader" scope="col" class="num vote"><VoteMark {choice} /> {t.columns[choice]}</th>
							{/each}
							<th role="columnheader" scope="col" class="num">{t.columns.bridge}</th>
						</tr>
					</thead>
					<!-- svelte-ignore a11y_no_redundant_roles -->
					<tbody role="rowgroup">
						{#each data.results as r (r.billId)}
							<!-- svelte-ignore a11y_no_redundant_roles -->
							<tr role="row">
								<td role="cell" class="title"><a href="/saiketsu/{r.billId}/kekka">{r.title}</a></td>
								{#if r.state === 'reviewing'}
									<td role="cell" class="outcome" colspan="4">{t.reviewing}</td>
								{:else}
									<td role="cell" class="outcome"><ResultBadge outcome={r.state} /></td>
									<!-- 四角は、スマホは数の前、PC は見出しに付ける -->
									{#each VOTE_CHOICES as choice (choice)}
										<td role="cell" class="num vote" data-label={t.columns[choice]}><span class="mark"><VoteMark {choice} /></span>{r[choice]}</td>
									{/each}
								{/if}
								<td role="cell" class="num bridge" data-label={t.columns.bridge}>
									<!-- 割合の棒は、どちらの幅でも票の数のすぐ下に見えるよう、CSS で置く -->
									{#if r.state !== 'reviewing'}<span class="bar"><VoteBar counts={r} /></span>{/if}{ratioText(r.billId)}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
				<p class="lead note">{t.bridgeNote}{#if ratios.size === RANK_SIZE && data.results.length > RANK_SIZE}{t.bridgeTop(RANK_SIZE)}{/if}</p>
			{:else}
				<p class="empty">{t.noBills}</p>
			{/if}
		</section>

		<section aria-labelledby="toukei-changed">
			<h2 id="toukei-changed">{t.changedHeading}</h2>
			<p class="lead">{t.changedNote}</p>
			{#if data.rethink?.length}
				<ol>
					{#each data.rethink as c (c.postId)}
						<li>
							<span class="kind">{t.changedKinds[c.kind]}</span>
							<a href="/houan/{c.billId}/shitsugi#shitsugi-{c.questionId}">{c.excerpt}</a>
							<span class="bill">{c.billTitle}</span>
						</li>
					{/each}
				</ol>
			{:else}
				<p class="empty">{data.results?.length ? t.changedNone : t.noBills}</p>
			{/if}
		</section>
	{/if}
</main>

<style>
	main {
		padding: 1rem;
	}

	h1 {
		font-size: var(--font-size-page-title);
	}

	h2 {
		margin-top: 2rem;
		font-size: var(--font-size-heading);
	}

	.lead,
	.empty,
	.bill {
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	.choose {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
	}

	select,
	button {
		min-height: var(--tap-min);
		padding: 0 0.75rem;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-m);
		background: var(--color-bg);
		color: var(--color-text);
		font: inherit;
	}

	select {
		max-width: 100%;
	}

	/* スマホ：法案の名前の下に、結果と票を1行、立場を超えた支持を1行 */
	table,
	tbody {
		display: block;
	}

	table {
		border-top: 2px solid var(--color-text);
		border-collapse: collapse;
		font-size: var(--font-size-sub);
	}

	thead {
		display: none;
	}

	tr {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.75rem;
		padding: 0.75rem 0;
		border-bottom: 1px solid var(--color-divider);
	}

	td {
		padding: 0.25rem 0 0;
		overflow-wrap: anywhere;
	}

	td.title {
		flex-basis: 100%;
		padding: 0;
		font-size: var(--font-size-body);
	}

	td.outcome {
		font-weight: bold;
	}

	/* 見出しの行を出さないので、数の前に見出しを出す */
	td[data-label]::before {
		content: attr(data-label);
		font-weight: normal;
	}

	td.vote,
	td.bridge {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.25rem;
	}

	td.vote {
		font-weight: bold;
	}

	td.bridge {
		flex-basis: 100%;
		padding: 0;
	}

	/* 四角は「賛成」の前、棒は「立場を超えた支持」の前の行 */
	.mark {
		order: -1;
		line-height: 1;
	}

	.bar {
		order: -1;
		flex-basis: 100%;
		margin-bottom: 0.25rem;
	}

	.num {
		font-variant-numeric: tabular-nums;
	}

	.note {
		max-width: 52rem;
	}

	@media (min-width: 64rem) {
		/* 名前と数が離れないよう、幅を絞って左に寄せる */
		table {
			display: table;
			width: 100%;
			max-width: 52rem;
			border-top: none;
		}

		thead {
			display: table-header-group;
		}

		tbody {
			display: table-row-group;
		}

		tr {
			display: table-row;
		}

		th,
		td,
		td.title,
		td.vote,
		td.bridge {
			display: table-cell;
			padding: 0.5rem 0.75rem 0.5rem 0;
			border-bottom: 1px solid var(--color-divider);
			font-size: var(--font-size-sub);
			font-weight: normal;
			text-align: left;
			vertical-align: top;
		}

		th {
			font-weight: bold;
			border-bottom: 2px solid var(--color-text);
			white-space: nowrap;
		}

		th.num,
		td.num {
			text-align: right;
		}

		/* 棒は「立場を超えた支持」の欄から左へ出し、票の3列の下に置く。列の幅を決めておき、3列分にする */
		th.vote,
		td.vote {
			box-sizing: border-box;
			width: 5rem;
		}

		td.vote {
			padding-bottom: 1.25rem;
		}

		td.bridge {
			position: relative;
		}

		.mark {
			display: none;
		}

		.bar {
			position: absolute;
			top: 1.75rem;
			right: calc(100% + 0.75rem);
			width: 13.5rem;
			margin: 0;
		}

		td[data-label]::before {
			content: none;
		}
	}

	ol {
		margin: 0.5rem 0 0;
		padding-left: 1.5rem;
	}

	li {
		padding: 0.5rem 0;
		border-bottom: 1px solid var(--color-divider);
		overflow-wrap: anywhere;
	}

	li a,
	td a,
	.replay a {
		color: var(--color-link);
	}

	.kind {
		display: inline-block;
		margin-right: 0.5rem;
		font-size: var(--font-size-sub);
		font-weight: bold;
	}

	.bill {
		display: block;
	}
</style>
