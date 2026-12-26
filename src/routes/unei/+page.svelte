<script lang="ts">
	import { ja, jaDate, jaDateTimeFull } from '#lib/copy/ja.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	/** 記録は別々にページを送る。1つを送っても、ほかの位置を保つ */
	const hrefOf = (page: number, kakunin: number, shitsugi: number, ninsho = data.verifyPage, hirotta = data.hirottaPage, toben = data.tobenPage) => {
		const params = new URLSearchParams();
		if (page > 1) params.set('page', String(page));
		if (kakunin > 1) params.set('kakunin', String(kakunin));
		if (shitsugi > 1) params.set('shitsugi', String(shitsugi));
		if (ninsho > 1) params.set('ninsho', String(ninsho));
		if (hirotta > 1) params.set('hirotta', String(hirotta));
		if (toben > 1) params.set('toben', String(toben));
		const query = params.toString();
		return query ? `/unei?${query}` : '/unei';
	};
	const pageHref = (page: number) => hrefOf(page, data.reviewPage, data.postPage);
	const reviewHref = (kakunin: number) => hrefOf(data.page, kakunin, data.postPage);
	const postHref = (shitsugi: number) => hrefOf(data.page, data.reviewPage, shitsugi);
	const verifyHref = (ninsho: number) => hrefOf(data.page, data.reviewPage, data.postPage, ninsho);
	const hirottaHref = (hirotta: number) => hrefOf(data.page, data.reviewPage, data.postPage, data.verifyPage, hirotta);
	const tobenHref = (toben: number) => hrefOf(data.page, data.reviewPage, data.postPage, data.verifyPage, data.hirottaPage, toben);
	/** 記録のない節の見出し。記録ができた節は、今の順番の所に出す（Issue #368） */
	const none = $derived(
		[
			{ rows: data.rows, heading: ja.unei.logHeading },
			{ rows: data.inviteLogs, heading: ja.invite.log.heading },
			{ rows: data.reviews, heading: ja.review.logHeading },
			{ rows: data.postLogs, heading: ja.unei.postLogHeading },
			{ rows: data.verifyLogs, heading: ja.verification.logHeading },
			{ rows: data.hirottaLogs, heading: ja.hirotta.logHeading },
			{ rows: data.tobenLogs, heading: ja.toben.questions.logHeading }
		]
			.filter((s) => s.rows.length === 0)
			.map((s) => s.heading)
	);
</script>

<svelte:head>
	<title>{ja.unei.pageTitle}</title>
</svelte:head>

<main>
	<h1>{ja.unei.heading}</h1>

	<h2>{ja.unei.criteriaHeading}</h2>
	<ul>
		{#each ja.unei.criteria as line (line)}<li>{line}</li>{/each}
	</ul>

	<!-- 異議と削除依頼の窓口（docs/spec/231-b.md の H） -->
	<p>{ja.contact.uneiNote} <a href="/toiawase?shurui=igi">{ja.contact.appeal}</a> <a href="/toiawase?shurui=sakujo">{ja.contact.removal}</a></p>

	{#if data.rows.length}
		<h2>{ja.unei.logHeading}</h2>
		<table>
			<thead>
				<tr>
					{#each Object.values(ja.unei.columns) as column (column)}<th scope="col">{column}</th>{/each}
				</tr>
			</thead>
			<tbody>
				{#each data.rows as row (row.id)}
					<tr>
						<td data-label={ja.unei.columns.at}>{jaDateTimeFull(row.createdAt)}</td>
						<!-- 解決策の行は「#[課題] の解決策」。リンクは課題のページへ（解決策の番号は出さない。設計書 docs/spec/36.md 決めたこと6） -->
						<td data-label={ja.unei.columns.issue}
							><a href="/kadai/{row.issueId}">#{row.issueId}</a>{#if row.solutionId !== null}{' '}{ja.unei.solutionOf}{/if}</td
						>
						<td data-label={ja.unei.columns.action}>{ja.unei.actions[row.action]}</td>
						<td data-label={ja.unei.columns.actor}>{ja.unei.actors[row.actor]}</td>
						<td data-label={ja.unei.columns.reason}
							>{#if row.action === 'merge' && row.mergedInto !== null}<a href="/kadai/{row.mergedInto}"
									>{ja.merge.logReason(row.mergedInto)}</a
								>{:else if row.reason}{ja.hideReasons[row.reason]}{/if}</td
						>
						<td data-label={ja.unei.columns.note} class="note">{row.note ?? ''}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}

	{#if data.page > 1 || data.hasNext}
		<nav class="pages">
			{#if data.page > 1}<a href={pageHref(data.page - 1)}>{ja.unei.prevPage}</a>{/if}
			{#if data.hasNext}<a href={pageHref(data.page + 1)}>{ja.unei.nextPage}</a>{/if}
		</nav>
	{/if}

	<!-- アカウントの停止（Issue #231 基準3）。だれを、いつ、なぜ止めたかは出さない -->
	<h2>{ja.suspension.log.heading}</h2>
	<ul>
		{#each ja.suspension.log.criteria as line (line)}<li>{line}</li>{/each}
	</ul>
	{#if data.suspensions.length === 0}
		<p>{ja.suspension.log.empty}</p>
	{:else}
		<table>
			<thead>
				<tr>
					{#each Object.values(ja.suspension.log.columns) as column (column)}<th scope="col">{column}</th>{/each}
				</tr>
			</thead>
			<tbody>
				{#each data.suspensions as row (row.session)}
					<tr>
						<td data-label={ja.suspension.log.columns.session}>{row.session}</td>
						<td data-label={ja.suspension.log.columns.suspended}>{ja.suspension.log.count(row.suspended)}</td>
						<td data-label={ja.suspension.log.columns.lifted}>{ja.suspension.log.count(row.lifted)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}

	<!-- 名前を戻した件数（Issue #290 基準7）。だれのどの名前かは出さない -->
	<h2>{ja.names.log.heading}</h2>
	<p>{ja.names.log.lead}</p>
	{#if data.nameResets.length === 0}
		<p>{ja.names.log.empty}</p>
	{:else}
		<table>
			<thead>
				<tr>
					{#each Object.values(ja.names.log.columns) as column (column)}<th scope="col">{column}</th>{/each}
				</tr>
			</thead>
			<tbody>
				{#each data.nameResets as row (row.session)}
					<tr>
						<td data-label={ja.names.log.columns.session}>{row.session}</td>
						<td data-label={ja.names.log.columns.count}>{ja.names.log.count(row.count)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}

	<!-- 招待コードの切り替え（Issue #274）。コードと、使った人は出さない -->
	{#if data.inviteLogs.length}
		<section aria-labelledby="invite-log-heading">
			<h2 id="invite-log-heading">{ja.invite.log.heading}</h2>
			<table>
				<thead>
					<tr>
						{#each Object.values(ja.invite.log.columns) as column (column)}<th scope="col">{column}</th>{/each}
					</tr>
				</thead>
				<tbody>
					{#each data.inviteLogs as row (row.id)}
						<tr>
							<td data-label={ja.invite.log.columns.at}>{jaDateTimeFull(row.createdAt)}</td>
							<td data-label={ja.invite.log.columns.action}>{ja.invite.log.actions(row.required)}</td>
							<td data-label={ja.invite.log.columns.actor}>{ja.unei.actors.operator}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	{/if}

	{#if data.reviews.length}
		<h2>{ja.review.logHeading}</h2>
		<p>{ja.review.logCriteria}</p>
		<table>
			<thead>
				<tr>
					{#each Object.values(ja.review.logColumns) as column (column)}<th scope="col">{column}</th>{/each}
				</tr>
			</thead>
			<tbody>
				{#each data.reviews as row (`${row.billId}-${row.createdAt}`)}
					<tr>
						<td data-label={ja.review.logColumns.at}>{jaDateTimeFull(row.createdAt)}</td>
						<td data-label={ja.review.logColumns.bill}><a href="/houan/{row.billId}">{row.title}</a></td>
						<td data-label={ja.review.logColumns.kind}>{row.signals.map((s) => ja.review.signals[s]).join('、')}</td>
						<td data-label={ja.review.logColumns.status}>{ja.review.logStatus[row.status]}</td>
						<td data-label={ja.review.logColumns.decidedAt}>{row.decidedAt === null ? '' : jaDateTimeFull(row.decidedAt)}</td>
						<td data-label={ja.review.logColumns.actor}>{row.role ? ja.unei.actors[row.role] : ''}</td>
						<td data-label={ja.review.logColumns.note} class="note">{row.note ?? ''}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
	{#if data.reviewPage > 1 || data.reviewsHasNext}
		<nav class="pages" aria-label={ja.review.logPages}>
			{#if data.reviewPage > 1}<a href={reviewHref(data.reviewPage - 1)}>{ja.unei.prevPage}</a>{/if}
			{#if data.reviewsHasNext}<a href={reviewHref(data.reviewPage + 1)}>{ja.unei.nextPage}</a>{/if}
		</nav>
	{/if}

	{#if data.postLogs.length}
		<section aria-labelledby="post-log-heading">
			<h2 id="post-log-heading">{ja.unei.postLogHeading}</h2>
			<table>
				<thead>
					<tr>
						{#each Object.values(ja.unei.postColumns) as column (column)}<th scope="col">{column}</th>{/each}
					</tr>
				</thead>
				<tbody>
					{#each data.postLogs as row (row.id)}
						<tr>
							<td data-label={ja.unei.postColumns.at}>{jaDateTimeFull(row.createdAt)}</td>
							<td data-label={ja.unei.postColumns.bill}><a href={row.kind === 'commentary' || row.kind === 'bill' ? `/houan/${row.billId}` : `/houan/${row.billId}/${row.kind === 'amendment' ? 'shusei' : 'shitsugi'}`}>{row.title ?? ja.unei.billNo(row.billId)}</a></td>
							<td data-label={ja.unei.postColumns.kind}>{ja.unei.logKinds[row.kind]}</td>
							<td data-label={ja.unei.postColumns.action}>{ja.unei.actions[row.action]}</td>
							<td data-label={ja.unei.postColumns.actor}>{ja.unei.actors[row.actor]}</td>
							<td data-label={ja.unei.postColumns.reason}>{#if row.reason}{ja.hideReasons[row.reason]}{/if}</td>
							<td data-label={ja.unei.postColumns.note} class="note">{row.note ?? ''}</td>
						</tr>
					{/each}
				</tbody>
			</table>
			{#if data.postPage > 1 || data.postLogsHasNext}
				<nav class="pages" aria-label={ja.unei.postLogPages}>
					{#if data.postPage > 1}<a href={postHref(data.postPage - 1)}>{ja.unei.prevPage}</a>{/if}
					{#if data.postLogsHasNext}<a href={postHref(data.postPage + 1)}>{ja.unei.nextPage}</a>{/if}
				</nav>
			{/if}
		</section>
	{/if}

	<!-- 議員・有識者の認証の記録（設計書 docs/spec/157.md の 4）。だれが操作したかは出さない -->
	{#if data.verifyLogs.length}
		<section aria-labelledby="verify-log-heading">
			<h2 id="verify-log-heading">{ja.verification.logHeading}</h2>
			<ul class="verify-log">
				{#each data.verifyLogs as row (row.id)}
					<li>{ja.verification.logLine(row.kind, row.action, row.name, row.field, row.date)}</li>
				{/each}
			</ul>
			{#if data.verifyPage > 1 || data.verifyLogsHasNext}
				<nav class="pages" aria-label={ja.verification.logHeading}>
					{#if data.verifyPage > 1}<a href={verifyHref(data.verifyPage - 1)}>{ja.verification.logPrev}</a>{/if}
					{#if data.verifyLogsHasNext}<a href={verifyHref(data.verifyPage + 1)}>{ja.verification.logNext}</a>{/if}
				</nav>
			{/if}
		</section>
	{/if}

	<!-- 議員の反応の記録（Issue #150）。課題が非表示なら題名を出さない -->
	{#if data.hirottaLogs.length}
		<section aria-labelledby="hirotta-log-heading">
			<h2 id="hirotta-log-heading">{ja.hirotta.logHeading}</h2>
			<ul class="verify-log">
				{#each data.hirottaLogs as row (row.id)}
					<li>{ja.hirotta.logActions[`${row.kind}:${row.action}`]}・{row.name}・{#if row.title !== null}<a href="/kadai/{row.issueId}">{row.title}</a>{:else}{ja.hirotta.hiddenTitle}{/if}・{jaDate(row.date)}</li>
				{/each}
			</ul>
			{#if data.hirottaPage > 1 || data.hirottaLogsHasNext}
				<nav class="pages" aria-label={ja.hirotta.logHeading}>
					{#if data.hirottaPage > 1}<a href={hirottaHref(data.hirottaPage - 1)}>{ja.hirotta.logPrev}</a>{/if}
					{#if data.hirottaLogsHasNext}<a href={hirottaHref(data.hirottaPage + 1)}>{ja.hirotta.logNext}</a>{/if}
				</nav>
			{/if}
		</section>
	{/if}

	<!-- 答弁イベントへの対応（Issue #181）。通報した人や書いた人の名前は出さない -->
	{#if data.tobenLogs.length}
		<section aria-labelledby="toben-log-heading">
			<h2 id="toben-log-heading">{ja.toben.questions.logHeading}</h2>
			<table>
				<thead>
					<tr>
						{#each Object.values(ja.toben.questions.logColumns) as column (column)}<th scope="col">{column}</th>{/each}
					</tr>
				</thead>
				<tbody>
					{#each data.tobenLogs as row (row.id)}
						<tr>
							<td data-label={ja.toben.questions.logColumns.at}>{jaDateTimeFull(row.createdAt)}</td>
							<td data-label={ja.toben.questions.logColumns.event}><a href="/toben/{row.eventId}">{row.title}</a></td>
							<td data-label={ja.toben.questions.logColumns.kind}>{ja.toben.questions.kinds[row.kind]}</td>
							<td data-label={ja.toben.questions.logColumns.action}>{ja.unei.actions[row.action]}</td>
							<td data-label={ja.toben.questions.logColumns.actor}>{ja.unei.actors[row.actor]}</td>
							<td data-label={ja.toben.questions.logColumns.reason}>{#if row.reason}{ja.hideReasons[row.reason as keyof typeof ja.hideReasons]}{/if}</td>
							<td data-label={ja.toben.questions.logColumns.note} class="note">{row.note ?? ''}</td>
						</tr>
					{/each}
				</tbody>
			</table>
			{#if data.tobenPage > 1 || data.tobenLogsHasNext}
				<nav class="pages" aria-label={ja.toben.questions.logPages}>
					{#if data.tobenPage > 1}<a href={tobenHref(data.tobenPage - 1)}>{ja.unei.prevPage}</a>{/if}
					{#if data.tobenLogsHasNext}<a href={tobenHref(data.tobenPage + 1)}>{ja.unei.nextPage}</a>{/if}
				</nav>
			{/if}
		</section>
	{/if}

	{#if none.length}
		<section aria-labelledby="none-heading">
			<h2 id="none-heading">{ja.unei.noneHeading}</h2>
			<p>{ja.unei.none(none)}</p>
			{#if data.reviews.length === 0}<p class="sub"><strong>{ja.review.logHeading}</strong>：{ja.review.logCriteria}</p>{/if}
		</section>
	{/if}
</main>

<style>
	main {
		max-width: 72rem;
		margin: 0 auto;
		padding: 1rem;
	}

	h1 {
		font-size: var(--font-size-page-title);
	}

	h2 {
		font-size: var(--font-size-heading);
		margin-top: 1.5rem;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--font-size-sub);
	}

	th {
		color: var(--color-text-sub);
		font-weight: normal;
		text-align: left;
		border-bottom: 2px solid var(--color-text);
		padding: 0.5rem;
	}

	td {
		border-bottom: 1px solid var(--color-divider);
		padding: 0.5rem;
		vertical-align: top;
	}

	.sub {
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	.sub strong {
		color: var(--color-text);
	}

	.note {
		white-space: pre-wrap;
	}

	.pages {
		display: flex;
		justify-content: space-between;
		margin-top: 1rem;
	}

	.pages a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
	}

	/* スマホは表を縦に積む */
	@media (max-width: 40rem) {
		thead {
			display: none;
		}

		tr {
			display: block;
			border-bottom: 1px solid var(--color-divider);
			padding: 0.5rem 0;
		}

		td {
			display: block;
			border: none;
			padding: 0.125rem 0;
		}

		/* 見出しの代わりに、セルの前にラベルを出す。空のセルは出さない */
		td::before {
			content: attr(data-label) '：';
			color: var(--color-text-sub);
		}

		td:empty {
			display: none;
		}
	}
</style>
