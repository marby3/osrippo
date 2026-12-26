<script lang="ts">
	// 解決策1件（設計書 docs/spec/34.md 決めたこと3〜5、docs/spec/36.md 決めたこと1・4・7）。課題のページと解決策の一覧で使う
	import { enhance } from '$app/forms';
	import { onMount } from 'svelte';
	import { ja } from '#lib/copy/ja.ts';
	import { SOLUTION_REPORT_REASONS } from '#lib/domain/reports.ts';
	import { REACTIONS } from '#lib/domain/solutions.ts';
	import LawRefText from './LawRefText.svelte';

	type Solution = {
		id: number;
		body: string;
		support: number;
		changed: number;
		mine?: boolean;
		pressed?: { support: boolean; changed: boolean };
	};
	let {
		solution,
		loggedIn,
		readonly = false,
		back,
		message,
		done,
		notice,
		reported = false,
		staff = false,
		legislator = false
	}: {
		solution: Solution;
		loggedIn: boolean;
		/** 非表示の課題・解決策を本人・運営が見るとき：ボタンの代わりに数だけ、通報のボタンも出さない */
		readonly?: boolean;
		/** 議員が見るとき：「わかる」などは数だけで、法案を書くリンクも出さない。通報はできる（docs/spec/158.md の 3） */
		legislator?: boolean;
		/** ログインしていないとき、ログインのあとに戻るパス */
		back: string;
		/** この解決策への操作を断った理由 */
		message?: string;
		/** 通報を受け付けた知らせ（断った理由とは分けて、警告ではない形で出す） */
		done?: string;
		/** 非表示になっていることの知らせ（本人・運営に見せるとき） */
		notice?: string;
		/** 見ている人が通報済みか */
		reported?: boolean;
		/** 見ている人が運営・運営協力者か */
		staff?: boolean;
	} = $props();

	const label = (kind: (typeof REACTIONS)[number]) =>
		kind === 'support' ? ja.solution.support(solution.support) : ja.solution.changed(solution.changed);

	/** JS がなければ通報の欄を最初から開いておく */
	let js = $state(false);
	let reportOpen = $state(false);
	let reasonChoice = $state('');
	onMount(() => {
		js = true;
	});
</script>

<article id="kaiketsu-{solution.id}">
	{#if notice}<p class="notice">{notice}</p>{/if}
	<p id="kaiketsu-body-{solution.id}" class="body"><LawRefText text={solution.body} /></p>
	<div class="reactions">
		{#if solution.mine || readonly || legislator}
			<!-- 自分の解決策と、非表示のものには押せない。数だけを出す -->
			{#each REACTIONS as kind (kind)}<span class="count">{label(kind)}</span>{/each}
		{:else if !loggedIn}
			<!-- ログインしていなければ、押すとログインの画面へ（JS がなくても動く） -->
			<form method="get" action="/login">
				<input type="hidden" name="next" value={back} />
				{#each REACTIONS as kind (kind)}
					<button aria-pressed="false" aria-describedby="kaiketsu-body-{solution.id}"
						><span class="sr">{ja.solution.srPrefix}</span> {label(kind)}</button
					>
				{/each}
			</form>
		{:else}
			{#each REACTIONS as kind (kind)}
				<form method="post" action="?/react" use:enhance={() => async ({ update }) => update({ reset: false })}>
					<input type="hidden" name="solution" value={solution.id} />
					<input type="hidden" name="kind" value={kind} />
					<input type="hidden" name="op" value={solution.pressed?.[kind] ? 'remove' : 'add'} />
					<!-- 課題そのものの「わかる」と区別するため、読み上げだけ「この解決策に」を前に付け、本文を結び付ける -->
					<button aria-pressed={solution.pressed?.[kind] ?? false} aria-describedby="kaiketsu-body-{solution.id}"
						><span class="sr">{ja.solution.srPrefix}</span> {label(kind)}</button
					>
				</form>
			{/each}
		{/if}
	</div>
	{#if message}<p role="alert" class="refused">{message}</p>{/if}

	{#if staff}
		<p><a class="sub" href="/kanri?solution={solution.id}">{ja.solution.staffLink}</a></p>
	{/if}

	<!-- いちばん下の1行：左に法案を書くリンク、右の端に通報（SpIssue・PcIssue）。法案は解決策から書き始める（Issue #46）。
	     通報（設計書 docs/spec/36.md 決めたこと1）は、自分の解決策には出さない。非表示のものには、どちらも出さない -->
	{#if !readonly && !(solution.mine && legislator)}
		<div class="foot">
			{#if !legislator}<a class="to-bill" href="/houan/kaku?kaiketsu={solution.id}">{ja.solution.toBill}</a>{/if}
			{#if !solution.mine}
				{#if done}
					<p role="status" class="sub end">{done}</p>
				{:else if reported}
					<p class="sub end">{ja.solution.reportAlready}</p>
				{:else if !loggedIn}
					<form method="get" action="/login" class="end">
						<input type="hidden" name="next" value={back} />
						<!-- 見える文は短く、読み上げの名前は何を通報するかまで言う -->
						<button class="link" aria-label={ja.solution.reportOpen}>{ja.report.submit}</button>
					</form>
				{:else if js && !reportOpen}
					<button type="button" class="link end" aria-label={ja.solution.reportOpen} onclick={() => (reportOpen = true)}>{ja.report.submit}</button>
				{/if}
			{/if}
		</div>
		{#if !solution.mine && loggedIn && !done && !reported && (!js || reportOpen)}
			<form method="post" action="?/reportSolution" use:enhance class="report">
				<input type="hidden" name="solution" value={solution.id} />
				<fieldset>
					<legend>{ja.report.legend}</legend>
					{#each SOLUTION_REPORT_REASONS as reason (reason)}
						<label class="radio">
							<input type="radio" name="reason" value={reason} bind:group={reasonChoice} />
							{ja.report.reasons[reason]}
						</label>
					{/each}
				</fieldset>
				{#if !js || reasonChoice === 'other'}
					<label for="report-note-{solution.id}">{ja.report.noteLabel}</label>
					<textarea id="report-note-{solution.id}" name="note" maxlength="200" rows="3"></textarea>
				{/if}
				<p class="sub">{ja.report.criteria} <a href="/unei">{ja.report.criteriaLink}</a></p>
				<button class="submit">{ja.report.submit}</button>
			</form>
		{/if}
	{/if}
</article>

<style>
	article {
		display: grid;
		gap: 0.5rem;
	}

	/* スマホは1件ずつ枠つきのカード（SpIssue） */
	@media (max-width: 63.99rem) {
		article {
			margin-top: 0.75rem;
			padding: 1rem;
			border: 1px solid var(--color-input-border);
			border-radius: var(--radius-l);
		}
	}

	/* PC は本文が左、「わかる」「考えが変わった」が右。行のあいだに区切り線（PcIssue）。
	   断った理由・運営のリンクは本文の下、いちばん下の行と通報の欄は幅いっぱい */
	@media (min-width: 64rem) {
		article {
			grid-template-columns: minmax(0, 1fr) auto;
			column-gap: 1.5rem;
			padding: 1rem 0;
			border-bottom: 1px solid var(--color-divider);
		}

		article > * {
			grid-column: 1;
		}

		article > .notice,
		article > .foot,
		article > .report {
			grid-column: 1 / -1;
		}

		article > .reactions {
			grid-column: 2;
			align-self: start;
			flex-wrap: nowrap;
		}
	}

	.body {
		margin: 0;
		white-space: pre-wrap;
	}

	.notice {
		margin: 0;
		padding: 0.5rem 0.75rem;
		border-radius: var(--radius-m);
		background: var(--color-caution-bg);
		color: var(--color-caution);
		font-size: var(--font-size-sub);
	}

	.reactions,
	.reactions form {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.reactions button,
	.count {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
		padding: 0 1rem;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-pill);
		background: var(--color-bg);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-sub);
	}

	.count {
		border-style: dashed;
		color: var(--color-text-sub);
	}

	.reactions button[aria-pressed='true'] {
		border-color: var(--color-base);
		background: var(--color-base);
		color: var(--color-bg);
		font-weight: bold;
	}

	.refused {
		margin: 0;
		color: var(--color-caution);
		font-size: var(--font-size-sub);
	}

	.sub {
		margin: 0;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	.link {
		min-height: var(--tap-min);
		padding: 0;
		border: none;
		background: none;
		color: var(--color-text-sub);
		font: inherit;
		font-size: var(--font-size-sub);
		text-decoration: underline;
	}

	.report {
		display: grid;
		gap: 0.5rem;
		margin-top: 0.75rem;
		font-size: var(--font-size-sub);
	}

	fieldset {
		border: none;
		padding: 0;
	}

	legend {
		font-weight: bold;
	}

	.radio {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: var(--tap-min);
	}

	textarea {
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-m);
		font: inherit;
	}

	.submit {
		justify-self: start;
		min-height: var(--tap-min);
		padding: 0 1.25rem;
		border: 1px solid var(--color-base);
		border-radius: var(--radius-m);
		background: var(--color-bg);
		color: var(--color-base);
		font: inherit;
		font-weight: bold;
	}

	/* 押せる高さの分だけ下があくので、枠の下の余白を詰める */
	.foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		column-gap: 0.75rem;
		margin-bottom: -0.75rem;
	}

	.foot .end {
		margin-left: auto;
	}

	.foot .link {
		font-size: var(--font-size-min);
	}

	.to-bill {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
		font-size: var(--font-size-sub);
	}

	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}
</style>
