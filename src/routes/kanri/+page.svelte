<script lang="ts">
	import { enhance } from '$app/forms';
	import AmendmentStatus from '#lib/components/AmendmentStatus.svelte';
	import ResultBadge from '#lib/components/ResultBadge.svelte';
	import { ja, jaDateTimeFull } from '#lib/copy/ja.ts';
	import { REVIEW_NOTE_MAX } from '#lib/domain/anomalies.ts';
	import {
		isHidden,
		HIDE_REASONS,
		HIDEABLE,
		needsWork,
		LISTED,
		RESTORABLE,
		REPORT_REASONS,
		type IssueStatus,
		type ReportReason
	} from '#lib/domain/reports.ts';
	import { VERIFICATION_NAME_MAX } from '#lib/domain/verification.ts';
	import { ELECTION_NAME_MAX } from '#lib/domain/election.ts';
	import { INVITE_BATCH_MAX, INVITE_USES_MAX } from '#lib/domain/invites.ts';
	import { SUSPENSION_NOTE_MAX, type SuspensionSource } from '#lib/domain/suspensions.ts';
	import NameResetLink from '#lib/components/NameResetLink.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const reasons = [...REPORT_REASONS, 'none'] as const;
	/** 操作の返事（断った理由か、済んだ印）が指しているもの。その項目は、対応が済んでも、いまの場所に残す */
	const answered = (...keys: string[]) => keys.map((k) => (form as Record<string, unknown> | null)?.[k]).find((v) => v != null) ?? null;
	const touched = $derived({
		issue: answered('issueId', 'done'),
		bill: answered('billId', 'doneBill'),
		solution: answered('solutionId', 'doneSolution'),
		post: answered('postId', 'donePost'),
		amendment: answered('amendmentId', 'doneAmendment'),
		commentary: answered('commentaryId', 'doneCommentary'),
		toben: answered('tobenId', 'doneToben'),
		name: answered('nameId', 'doneName')
	});
	/** その項目の操作を断った理由 */
	const alertOf = (key: string, id: number | string) => {
		const answer = form as Record<string, unknown> | null;
		return answer && 'message' in answer && answer[key] === id ? (answer.message as string) : undefined;
	};
	/** 通報を受けたものを、対応が要るもの（main）と、済んだか自分では対応できないもの（rest）に分ける。work は対応が要る数 */
	type Row = { status: IssueStatus; total: number; afterRestore: number; fresh: number; lastSeen: number | null; checkedAt: number | null; mine?: boolean };
	function split<T extends Row>(rows: readonly T[], keep: (row: T) => boolean) {
		const mustDo = (r: T) => !r.mine && needsWork(r);
		return { main: rows.filter((r) => mustDo(r) || keep(r)), rest: rows.filter((r) => !mustDo(r) && !keep(r)), work: rows.filter(mustDo).length };
	}
	const issues = $derived(split(data.rows, (r) => r.id === data.focus || r.id === touched.issue));
	const bills = $derived(split(data.bills ?? [], (r) => r.id === data.focusBill || r.id === touched.bill));
	const solutions = $derived(split(data.solutions, (r) => r.id === data.focusSolution || r.id === touched.solution));
	const posts = $derived(split(data.posts, (r) => r.id === data.focusPost || r.id === touched.post));
	const amendments = $derived(split(data.amendments.map((r) => ({ ...r, amendmentStatus: r.status, status: r.moderationStatus })), (r) => r.id === data.focusAmendment || r.id === touched.amendment));
	const commentaries = $derived(split(data.commentaries, (r) => r.id === touched.commentary));
	const toben = $derived(split(data.toben, (r) => `${r.kind}-${r.id}` === touched.toben));
	/** 断られた確認（開いたあとで関わったなど）は、理由が見えるように、折りたたみに入れない */
	const reviewStays = (r: { involved: boolean; billId: number }) => !r.involved || r.billId === answered('reviewBill');
	const reviews = $derived({ main: data.reviews.filter(reviewStays), rest: data.reviews.filter((r) => !reviewStays(r)), work: data.reviews.filter((r) => !r.involved).length });

	/** 名前の通報（docs/spec/290.md の Q）。投稿の通報とは分け、運営にだけ出す */
	const nameStays = (r: { kind: string; id: number; work: boolean }) => r.work || `${r.kind}-${r.id}` === touched.name;
	const names = $derived({ main: (data.nameReports ?? []).filter(nameStays), rest: (data.nameReports ?? []).filter((r) => !nameStays(r)), work: (data.nameReports ?? []).filter((r) => r.work).length });

	/** 種類の並び。法案の通報は、扱える人にだけ（docs/spec/231.md の B） */
	const kinds = $derived([
		{ key: 'issues', heading: ja.kanri.issuesHeading, list: issues },
		{ key: 'reviews', heading: ja.review.kanriHeading, list: reviews },
		...(data.bills ? [{ key: 'bills', heading: ja.kanri.billsHeading, list: bills }] : []),
		{ key: 'solutions', heading: ja.kanri.solutionsHeading, list: solutions },
		{ key: 'posts', heading: ja.kanri.postsHeading, list: posts },
		{ key: 'amendments', heading: ja.kanri.amendmentsHeading, list: amendments },
		{ key: 'commentary', heading: ja.commentary.kanriHeading, list: commentaries },
		{ key: 'toben-reported', heading: ja.toben.questions.kanriHeading, list: toben },
		...(data.nameReports ? [{ key: 'names', heading: ja.names.staff.reportsHeading, list: names }] : [])
	]);
	const work = $derived(kinds.filter((k) => k.list.work > 0));
	const restCount = $derived(kinds.reduce((sum, k) => sum + k.list.rest.length, 0));
	/** ふだんの作業（運営だけ） */
	const chores = $derived([
		...(data.suspensions ? [{ id: 'suspensions-heading', label: ja.kanri.choreCount(ja.suspension.staff.listHeading, data.suspensions.length) }] : []),
		...(data.invites ? [{ id: 'invite-heading', label: ja.invite.heading }] : []),
		...(data.elections ? [{ id: 'election-heading', label: ja.election.heading }] : []),
		...(data.verifications ? [{ id: 'verify-heading', label: ja.verification.heading }] : [])
	]);
</script>

<!-- 投稿への対応の欄。順番は、1 投稿を隠す → 2 くり返すなら書いた人のアカウントを止める。
     送り先に query（?issue= など）を入れるのは、JS がなくても、送ったあとに同じものを開いたままにするため。
     止める画面へのリンク（Issue #231 基準3）は運営だけに出し、だれかは出さない -->
{#snippet moderation(prefix: string, query: string, suffix: string, fields: Record<string, string | number>, row: Row, source: SuspensionSource, id: number)}
	{@const status = row.status}
	<!-- 見えていて、まだ確かめていない通報があるときだけ（Issue #297）。自動で隠れたものは「表示に戻す」を使う -->
	{#if LISTED.includes(status) && row.fresh > 0 && row.lastSeen !== null}
		<h5>{ja.kanri.steps.dismiss}</h5>
		<p class="hint">{ja.kanri.steps.dismissHelp}</p>
		<form method="post" action="?{query}/dismiss" use:enhance>
			<input type="hidden" name="kind" value={source} />
			<input type="hidden" name="target" value={id} />
			<!-- いま見えている最後の通報まで。押すまでに来た通報は、確かめたことにならない -->
			<input type="hidden" name="seen" value={row.lastSeen} />
			<label for="{prefix}-dismiss-note-{id}">{ja.kanri.dismissNote}</label>
			<textarea id="{prefix}-dismiss-note-{id}" name="note" maxlength="200" rows="2"></textarea>
			<button>{ja.kanri.dismiss}</button>
		</form>
	{/if}
	<h5>{ja.kanri.steps.hide(data.suspensions != null, status === 'hidden')}</h5>
	<p class="hint">{ja.kanri.steps.hideHelp}</p>
	{#if HIDEABLE.includes(status)}
		<form method="post" action="?{query}/hide{suffix}" use:enhance>
			{#each Object.entries(fields) as [name, value] (name)}<input type="hidden" {name} {value} />{/each}
			<label for="{prefix}-hide-reason-{id}">{ja.kanri.hideReason}</label>
			<select id="{prefix}-hide-reason-{id}" name="reason" required>
				<!-- はじめは空にして、選ぶまで送れないようにする（サーバーでも断る） -->
				<option value="">{ja.kanri.hideReasonChoose}</option>
				{#each HIDE_REASONS as reason (reason)}
					<option value={reason}>{ja.hideReasons[reason]}</option>
				{/each}
			</select>
			<label for="{prefix}-hide-note-{id}">{ja.kanri.hideNote}</label>
			<textarea id="{prefix}-hide-note-{id}" name="note" required maxlength="200" rows="2"></textarea>
			<button>{ja.kanri.hide}</button>
		</form>
	{/if}
	{#if RESTORABLE.includes(status)}
		<h5>{ja.kanri.steps.restore}</h5>
		<form method="post" action="?{query}/restore{suffix}" use:enhance>
			{#each Object.entries(fields) as [name, value] (name)}<input type="hidden" {name} {value} />{/each}
			<label for="{prefix}-restore-note-{id}">{ja.kanri.restoreNote}</label>
			<textarea id="{prefix}-restore-note-{id}" name="note" required maxlength="200" rows="2"></textarea>
			<button>{ja.kanri.restore}</button>
		</form>
	{/if}
	{#if data.suspensions}
		<h5>{ja.kanri.steps.stop}</h5>
		<p class="hint">{ja.kanri.steps.stopHelp}</p>
		<!-- ほかの人の通報がなく、非表示でもない投稿からは、止める画面を開けない（Issue #320） -->
		{#if isHidden(status) || (row.total > 0 && !data.ownReportsOnly?.includes(`${source}-${id}`))}<p><a href="/kanri/teishi?kind={source}&id={id}">{ja.suspension.staff.link}</a></p>{:else}<p class="hint">{ja.kanri.steps.stopClosed}</p>{/if}
		<NameResetLink kind={source} {id} />
	{/if}
{/snippet}

<!-- 通報の数、理由、説明 -->
{#snippet reported(row: Row & { counted: number; notes: string[] } & Partial<Record<ReportReason | 'none', number>>)}
	<p>{ja.kanri.reportCount(row.total, row.counted)}</p>
	<ul class="reasons">
		{#each reasons as reason (reason)}
			{#if (row[reason] ?? 0) > 0}<li>{ja.report.reasons[reason]} {row[reason]}</li>{/if}
		{/each}
	</ul>
	{#if row.status === 'restored'}<p>{ja.kanri.afterRestore(row.afterRestore)}</p>{/if}
	{#if row.checkedAt !== null}<p>{ja.kanri.checked(jaDateTimeFull(row.checkedAt), row.fresh)}</p>{/if}
	{#if row.notes.length}
		<h5>{ja.kanri.notes}</h5>
		<ul class="notes">
			{#each row.notes as note, i (i)}<li>{note}</li>{/each}
		</ul>
	{/if}
{/snippet}

{#snippet issueCard(row: (typeof issues.main)[number])}
	<article>
		<h4><a href="/kadai/{row.id}">#{row.id} {row.title}</a></h4>
		<p class="status">
			{row.status === 'merged' && row.mergedInto !== null ? ja.merge.status(row.mergedInto) : ja.kanri.statuses[row.status]}
		</p>
		{#if alertOf('issueId', row.id)}<p role="alert">{alertOf('issueId', row.id)}</p>{/if}
		{@render reported(row)}

		<!-- 統合できないときの理由は、操作の欄を出さない課題（自分の課題、統合した課題）でも出す -->
		{#if data.merge && !data.merge.ok && data.focus === row.id}<p role="alert">{data.merge.error}</p>{/if}
		<!-- 自分の課題と、統合した課題には操作の欄を出さない -->
		{#if !row.mine && row.status !== 'merged'}
			{@render moderation('issue', `issue=${row.id}&`, '', { issue: row.id }, row, 'issue', row.id)}
			{#if LISTED.includes(row.status)}
				<!-- 統合は取り消せないので、まず確認の欄を開く（GET） -->
				<h5>{ja.kanri.steps.merge}</h5>
				<form method="get" action="/kanri">
					<input type="hidden" name="issue" value={row.id} />
					<label for="merge-target-{row.id}">{ja.merge.target}</label>
					<input id="merge-target-{row.id}" name="merge" inputmode="numeric" pattern="[1-9][0-9]*" required />
					<button>{ja.merge.check}</button>
				</form>
			{/if}
			{#if data.merge?.ok && data.focus === row.id}
				<form method="post" action="?issue={row.id}&merge={data.merge.targetId}&/merge" use:enhance class="confirm">
					<p>{ja.merge.confirm(row.id, data.merge.source, data.merge.targetId, data.merge.target)}</p>
					<p><strong>{ja.merge.irreversible}</strong></p>
					<p>{ja.merge.supports(data.merge.supports)}</p>
					<input type="hidden" name="issue" value={row.id} />
					<input type="hidden" name="target" value={data.merge.targetId} />
					<label for="merge-note-{row.id}">{ja.merge.note}</label>
					<textarea id="merge-note-{row.id}" name="note" required maxlength="200" rows="2"></textarea>
					<button>{ja.merge.submit}</button>
				</form>
			{/if}
		{/if}
	</article>
{/snippet}

{#snippet reviewCard(row: (typeof data.reviews)[number])}
	<article>
		<h4><a href="/houan/{row.billId}">{row.title}</a></h4>
		<ul class="reasons">
			{#each row.signals as signal (signal)}<li>{ja.review.signals[signal]}</li>{/each}
		</ul>
		{#if form && 'reviewBill' in form && form.reviewBill === row.billId}<p role="alert">{form.message}</p>{/if}
		{#if row.involved}
			<p>{ja.review.involved}</p>
		{:else if row.counts && row.detail}
			<p>{ja.review.counts(row.counts.yes, row.counts.no, row.counts.abstain)}</p>
			<p>{ja.review.kanriDetail(row.detail.flagged, row.detail.maxLine, row.detail.longestRun, row.detail.runSeconds)}</p>
			<p>{ja.review.withoutLabel}<ResultBadge outcome={row.detail.without} /></p>
			<form method="post" action="?/confirmReview" use:enhance>
				<input type="hidden" name="bill" value={row.billId} />
				<input type="hidden" name="session" value={row.sessionKey} />
				<button>{ja.review.confirm}</button>
			</form>
			<form method="post" action="?/voidReview" use:enhance>
				<input type="hidden" name="bill" value={row.billId} />
				<input type="hidden" name="session" value={row.sessionKey} />
				<label for="review-note-{row.billId}">{ja.review.voidNote}</label>
				<p class="hint">{ja.review.voidHint}</p>
				<textarea id="review-note-{row.billId}" name="note" required maxlength={REVIEW_NOTE_MAX} rows="2"></textarea>
				<button>{ja.review.void}</button>
			</form>
		{/if}
	</article>
{/snippet}

<!-- 通報を受けた法案（docs/spec/231.md の C・Q）。運営と運営協力者にだけ出す。扱えないもの（自分のもの、関わったもの）は出さない -->
{#snippet billCard(row: (typeof bills.main)[number])}
	<article>
		<h4><a href="/houan/{row.id}">#{row.id} {row.title}</a></h4>
		{#if row.summary}<p class="body">{row.summary}</p>{/if}
		<p class="status">{ja.kanri.statuses[row.status]}</p>
		<p>{ja.kanri.billStages[row.proposed ? 'proposed' : 'draft']}</p>
		{#if alertOf('billId', row.id)}<p role="alert">{alertOf('billId', row.id)}</p>{/if}
		{@render reported(row)}
		{#each [{ heading: ja.kanri.billLater, list: row.later }, { heading: ja.kanri.billCopies, list: row.copies }] as group (group.heading)}
			{#if group.list.length}
				<h5>{group.heading}</h5>
				<ul class="notes">
					{#each group.list as linked (linked.id)}<li><a href="/houan/{linked.id}">#{linked.id} {linked.title}</a></li>{/each}
				</ul>
			{/if}
		{/each}
		{@render moderation('bill', `bill=${row.id}&`, 'Bill', { bill: row.id }, row, 'bill', row.id)}
	</article>
{/snippet}

{#snippet solutionCard(row: (typeof solutions.main)[number])}
	<article>
		<h4><a href="/kadai/{row.issueId}">#{row.issueId} {row.issueTitle}</a> {ja.unei.solutionOf}</h4>
		<p class="body">{row.body}</p>
		<p class="status">{ja.kanri.statuses[row.status]}</p>
		{#if alertOf('solutionId', row.id)}<p role="alert">{alertOf('solutionId', row.id)}</p>{/if}
		{@render reported(row)}
		<!-- 自分の解決策には操作の欄を出さない -->
		{#if !row.mine}{@render moderation('sol', `solution=${row.id}&`, 'Solution', { solution: row.id }, row, 'solution', row.id)}{/if}
	</article>
{/snippet}

{#snippet postCard(row: (typeof posts.main)[number])}
	<article>
		<h4><a href="/houan/{row.billId}/shitsugi">{row.billTitle}</a> {ja.kanri.postOf(ja.post.kinds[row.kind])}</h4>
		<p class="body">{row.body}</p>
		<p class="status">{ja.kanri.statuses[row.status]}</p>
		{#if row.parentHidden}<p>{ja.post.parentHidden}</p>{/if}
		{#if alertOf('postId', row.id)}<p role="alert">{alertOf('postId', row.id)}</p>{/if}
		{@render reported(row)}
		{@render moderation('post', `post=${row.id}&`, 'Post', { post: row.id }, row, 'post', row.id)}
		<!-- 似た質疑をまとめる（?post= で指した質疑に、候補があるときだけ。docs/spec/104.md の決定V） -->
		{#if data.justMerged && data.focusPost === row.id}<p role="status">{ja.kanri.mergeDone}</p>{/if}
		{#if data.focusPost === row.id && row.kind === 'question' && LISTED.includes(row.status) && data.mergeCandidates.length === 0}
			<p>{data.mergeOpen ? ja.kanri.mergeNoCandidates : ja.kanri.mergeClosed}</p>
		{/if}
		{#if data.focusPost === row.id && data.mergeCandidates.length}
			<section aria-labelledby="merge-heading-{row.id}" class="merge">
				<h5 id="merge-heading-{row.id}">{ja.kanri.mergeHeading}</h5>
				<p><strong>{ja.kanri.mergeIrreversible}</strong></p>
				<form method="post" action="?post={row.id}&/mergeQuestion" use:enhance>
					<input type="hidden" name="post" value={row.id} />
					<fieldset>
						<legend>{ja.kanri.mergeTarget}</legend>
						{#each data.mergeCandidates as candidate (candidate.id)}
							<label class="candidate"><input type="radio" name="target" value={candidate.id} required /> {candidate.body}</label>
						{/each}
					</fieldset>
					<label for="merge-note-post-{row.id}">{ja.kanri.mergeNote}</label>
					<textarea id="merge-note-post-{row.id}" name="note" required maxlength="200" rows="2"></textarea>
					<button>{ja.kanri.mergeSubmit}</button>
				</form>
			</section>
		{/if}
	</article>
{/snippet}

{#snippet amendmentCard(row: (typeof amendments.main)[number])}
	<article>
		<h4><a href="/houan/{row.billId}/shusei">{row.billTitle}</a> {ja.kanri.amendmentOf(row.location)}</h4>
		<p class="body">{row.body}</p>
		{#if row.reason}<p class="body">{ja.amendment.reason}：{row.reason}</p>{/if}
		<p class="status">{ja.kanri.statuses[row.status]}</p>
		{#if row.amendmentStatus !== 'open'}<p><AmendmentStatus status={row.amendmentStatus} /></p>{/if}
		{#if row.updatedAfterReport}<p>{ja.kanri.updatedAfterReport}</p>{/if}
		{#if alertOf('amendmentId', row.id)}<p role="alert">{alertOf('amendmentId', row.id)}</p>{/if}
		{@render reported(row)}
		{@render moderation('amendment', `amendment=${row.id}&`, 'Amendment', { amendment: row.id }, row, 'amendment', row.id)}
	</article>
{/snippet}

<!-- 通報を受けた専門家の解説（Issue #152）。扱えないもの（自分のもの、関わった法案）は出さない -->
{#snippet commentaryCard(row: (typeof commentaries.main)[number])}
	<article>
		<h4><a href="/houan/{row.billId}">{row.billTitle}</a></h4>
		<p class="status">{ja.kanri.statuses[row.status]}</p>
		<p class="body">{row.body}</p>
		{#if alertOf('commentaryId', row.id)}<p role="alert">{alertOf('commentaryId', row.id)}</p>{/if}
		{@render reported(row)}
		{@render moderation('commentary', '', 'Commentary', { commentary: row.id }, row, 'commentary', row.id)}
	</article>
{/snippet}

<!-- 通報を受けた答弁イベントの質問と答弁（Issue #181）。自分のものは出さない -->
{#snippet tobenCard(row: (typeof toben.main)[number])}
	{@const key = `${row.kind}-${row.id}`}
	<article>
		<h4><a href="/toben/{row.eventId}">{row.eventTitle}</a></h4>
		<p class="status">{ja.toben.questions.kinds[row.kind]}・{ja.kanri.statuses[row.status]}</p>
		<p class="body">{row.body}</p>
		{#if alertOf('tobenId', key)}<p role="alert">{alertOf('tobenId', key)}</p>{/if}
		{@render reported(row)}
		{@render moderation(`toben-${row.kind}`, '', 'Toben', { kind: row.kind, target: row.id }, row, `toben_${row.kind}`, row.id)}
	</article>
{/snippet}

<!-- 名前の通報。投稿の操作は出さない（運営が関わった法案の分も入るため） -->
{#snippet nameCard(row: (typeof names.main)[number])}
	<article>
		<h4><a href={row.href}>{row.title}</a></h4>
		<p>{ja.names.staff.sources[row.kind]}・{ja.names.staff.reportCount(row.count)}</p>
		{#if alertOf('nameId', `${row.kind}-${row.id}`)}<p role="alert">{alertOf('nameId', `${row.kind}-${row.id}`)}</p>{/if}
		<!-- 投稿の「問題なし」と同じ形（Issue #297）。自分の名前も出ている所は、ほかの運営が確かめる -->
		{#if row.work && row.mine}
			<p class="hint">{ja.names.staff.own}</p>
		{:else if row.work}
			<h5>{ja.kanri.steps.dismiss}</h5>
			<p class="hint">{ja.names.staff.dismissHelp}</p>
			<form method="post" action="?/dismissName" use:enhance>
				<input type="hidden" name="kind" value={row.kind} />
				<input type="hidden" name="target" value={row.id} />
				<input type="hidden" name="seen" value={row.lastSeen} />
				<button>{ja.kanri.dismiss}</button>
			</form>
		{/if}
		{#if row.checkedAt !== null}<p>{ja.names.staff.checked(jaDateTimeFull(row.checkedAt), row.work)}</p>{/if}
		<NameResetLink kind={row.kind} id={row.id} />
	</article>
{/snippet}

<!-- 1つの種類の並び。part は、対応が要るもの（main）か、そのほか（rest） -->
{#snippet cards(key: string, part: 'main' | 'rest')}
	{#if key === 'issues'}{#each issues[part] as row (row.id)}{@render issueCard(row)}{/each}
	{:else if key === 'reviews'}{#each reviews[part] as row (row.billId)}{@render reviewCard(row)}{/each}
	{:else if key === 'bills'}{#each bills[part] as row (row.id)}{@render billCard(row)}{/each}
	{:else if key === 'solutions'}{#each solutions[part] as row (row.id)}{@render solutionCard(row)}{/each}
	{:else if key === 'posts'}{#each posts[part] as row (row.id)}{@render postCard(row)}{/each}
	{:else if key === 'amendments'}{#each amendments[part] as row (row.id)}{@render amendmentCard(row)}{/each}
	{:else if key === 'commentary'}{#each commentaries[part] as row (row.id)}{@render commentaryCard(row)}{/each}
	{:else if key === 'names'}{#each names[part] as row (`${row.kind}-${row.id}`)}{@render nameCard(row)}{/each}
	{:else}{#each toben[part] as row (`${row.kind}-${row.id}`)}{@render tobenCard(row)}{/each}{/if}
{/snippet}

<svelte:head>
	<title>{ja.kanri.pageTitle}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main>
	<h1>{ja.kanri.heading}</h1>
	<!-- 断った文言は、その課題・解決策のところに出す（どれか分からないときと、扱えなくて一覧にない法案のときだけ上に） -->
	{#if form && 'message' in form && !('suspension' in form) && !('verification' in form) && !('election' in form) && !('invite' in form) && !('commentaryId' in form && form.commentaryId) && !('tobenId' in form && form.tobenId) && !('issueId' in form && form.issueId) && !('solutionId' in form && form.solutionId) && !('postId' in form && form.postId) && !('amendmentId' in form && form.amendmentId) && !('billId' in form && form.billId && data.bills?.some((b) => b.id === form.billId)) && !('reviewBill' in form && form.reviewBill && data.reviews.some((r) => r.billId === form.reviewBill))}
		<p role="alert">{form.message}</p>
	{/if}

	<!-- いま対応が要るもの：種類と件数。押すと、その種類へ移る -->
	<section class="summary" aria-labelledby="work-heading">
		<h2 id="work-heading">{ja.kanri.workHeading}</h2>
		{#if work.length === 0}
			<p>{ja.kanri.workEmpty}</p>
		{:else}
			<ul>
				{#each work as kind (kind.key)}
					<li><a href="#{kind.key}-heading"><span>{kind.heading}</span> <strong>{ja.kanri.workCount(kind.list.work)}</strong></a></li>
				{/each}
			</ul>
			{#if work.length < kinds.length}<p class="hint">{ja.kanri.workNone(kinds.filter((k) => k.list.work === 0).map((k) => k.heading))}</p>{/if}
		{/if}
	</section>
	{#if chores.length}
		<nav class="chores" aria-label={ja.kanri.choresHeading}>
			<span>{ja.kanri.choresHeading}</span>
			{#each chores as chore (chore.id)}<a href="#{chore.id}">{chore.label}</a>{/each}
		</nav>
	{/if}

	<!-- 種類ごと。?issue= などで開いたものと、いま操作したものは、対応が済んでいてもここに出す -->
	{#if kinds.some((k) => k.list.main.length > 0)}
		<section class="group" aria-labelledby="cards-heading">
			<h2 id="cards-heading">{ja.kanri.cardsHeading}</h2>
			{#each kinds.filter((k) => k.list.main.length > 0) as kind (kind.key)}
				<section aria-labelledby="{kind.key}-heading">
					<h3 id="{kind.key}-heading" class="section">{kind.heading}</h3>
					{@render cards(kind.key, 'main')}
				</section>
			{/each}
		</section>
	{/if}

	{#if restCount}
		<details class="rest">
			<summary><h2>{ja.kanri.restHeading(restCount)}</h2></summary>
			{#each kinds.filter((k) => k.list.rest.length > 0) as kind (kind.key)}
				<section aria-labelledby="{kind.key}-rest-heading">
					<h3 id="{kind.key}-rest-heading">{ja.kanri.restOf(kind.heading)}</h3>
					{@render cards(kind.key, 'rest')}
				</section>
			{/each}
		</details>
	{/if}

	<!-- ふだんの作業。運営にだけ出す -->
	{#if chores.length}
		<section class="group" aria-labelledby="chores-heading">
			<h2 id="chores-heading">{ja.kanri.choresHeading}</h2>

		<!-- 止めているアカウント（Issue #231 基準3）。運営だけ。人の名前の一覧にはしない -->
		{#if data.suspensions}
			<section aria-labelledby="suspensions-heading">
				<h3 id="suspensions-heading" class="section">{ja.suspension.staff.listHeading}</h3>
				{#if form && 'suspension' in form && 'message' in form}<p role="alert">{form.message}</p>{/if}
				{#if data.suspensions.length === 0}<p>{ja.suspension.staff.listEmpty}</p>{/if}
				{#each data.suspensions as row (row.id)}
					<article>
						<h4>{#if row.open}<a href="/kanri/teishi?kind={row.sourceKind}&id={row.sourceId}">{ja.suspension.staff.sources[row.sourceKind]} #{row.sourceId}</a>{:else}{ja.suspension.staff.sources[row.sourceKind]} #{row.sourceId}{/if}</h4>
						<p class="status">{ja.suspension.cases[row.reason]} {ja.suspension.days(row.days)}</p>
						<p>{ja.suspension.staff.until(jaDateTimeFull(row.until))}</p>
						<p class="body">{ja.suspension.staff.noteOf(row.note)}</p>
						{#if row.staffNote}<p class="body">{ja.suspension.staff.staffNoteOf(row.staffNote)}</p>{/if}
						<form method="post" action="?/liftSuspension" use:enhance>
							<input type="hidden" name="suspension" value={row.id} />
							<label for="lift-note-{row.id}">{ja.suspension.staff.liftNote}</label>
							<textarea id="lift-note-{row.id}" name="note" required maxlength={SUSPENSION_NOTE_MAX} rows="2"></textarea>
							<button>{ja.suspension.staff.lift}</button>
						</form>
					</article>
				{/each}
			</section>
		{/if}

		<!-- 招待コード（Issue #199・#274、設計書 docs/spec/274.md）。運営にだけ出す。使った人は出さない -->
		{#if data.invites}
			<section class="verify" aria-labelledby="invite-heading">
				<h3 id="invite-heading" class="section">{ja.invite.heading}</h3>
				<p class="status">{ja.invite.now(data.invites.required)}</p>
				{#if form && 'invite' in form && 'message' in form}<p role="alert">{form.message}</p>{/if}
				{#if form && 'invite' in form && 'switched' in form}<p role="status">{ja.invite.switched}</p>{/if}
				<!-- 要る・要らないの切り替え。確かめのチェックを入れて送る -->
				<form method="post" action="?/inviteSwitch" use:enhance class="confirm">
					<input type="hidden" name="required" value={data.invites.required ? '0' : '1'} />
					<p>{ja.invite.switchNote}</p>
					<label class="choice"><input type="checkbox" name="confirm" value="1" required />{ja.invite.switchConfirm(data.invites.required)}</label>
					<button>{ja.invite.switchTo(!data.invites.required)}</button>
				</form>
				<form method="post" action="?/inviteCreate" use:enhance>
					<label for="invite-count">{ja.invite.count}</label>
					<input id="invite-count" name="count" type="number" min="1" max={INVITE_BATCH_MAX} value="1" required />
					<label for="invite-max">{ja.invite.maxUses}</label>
					<input id="invite-max" name="maxUses" type="number" min="1" max={INVITE_USES_MAX} value="1" />
					<label class="choice"><input type="checkbox" name="onHome" value="1" />{ja.invite.onHome}</label>
					<button>{ja.invite.create}</button>
				</form>
				{#if form && 'invite' in form && 'created' in form && form.created}<p role="status" class="created">{ja.invite.created(form.created)}</p>{/if}
				<h4>{ja.invite.listHeading}</h4>
				{#if data.invites.list.length === 0}
					<p>{ja.invite.empty}</p>
				{:else}
					<ul class="verified">
						{#each data.invites.list as v (v.code)}
							<li>
								<p><code>{v.code}</code></p>
								<p class="account">
									{ja.invite.createdAt(v.createdAt)} ・ {ja.invite.uses(v.usedCount, v.maxUses)} ・
									{#if v.revokedAt !== null}{ja.invite.revoked(v.revokedAt)}{:else if v.usedCount >= v.maxUses}{ja.invite.full}{:else}{ja.invite.usable}{#if v.onHome} ・ {ja.invite.homeShown}{/if}{/if}
								</p>
								{#if v.revokedAt === null && v.usedCount < v.maxUses}
									<form method="post" action="?/inviteRevoke" use:enhance>
										<input type="hidden" name="code" value={v.code} />
										<button>{ja.invite.revoke}</button>
									</form>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}

		<!-- 選挙期間（Issue #151）。運営にだけ出す -->
		{#if data.elections}
			<section class="verify" aria-labelledby="election-heading">
				<h3 id="election-heading" class="section">{ja.election.heading}</h3>
				{#if form && 'election' in form && 'message' in form && !form.electionId}<p role="alert">{form.message}</p>{/if}
				<form method="post" action="?/electionAdd" use:enhance>
					<label for="election-name">{ja.election.name}</label>
					<input id="election-name" name="name" maxlength={ELECTION_NAME_MAX} autocomplete="off" />
					<label for="election-notice">{ja.election.notice}</label>
					<input id="election-notice" name="notice" type="date" required />
					<label for="election-vote">{ja.election.vote}</label>
					<input id="election-vote" name="vote" type="date" required />
					<button>{ja.election.add}</button>
				</form>
				{#if data.elections.length === 0}
					<p>{ja.election.empty}</p>
				{:else}
					<ul class="verified">
						{#each data.elections as e (e.id)}
							<li>
								<p><strong>{e.name}</strong> {ja.election.period(e.notice, e.vote)}</p>
								{#if e.candidates.length}<p class="account">{ja.election.candidates(e.candidates)}</p>{/if}
								{#if form && 'election' in form && 'message' in form && form.electionId === e.id}<p role="alert">{form.message}</p>{/if}
								<form method="post" action="?/electionCandidate" use:enhance class="candidate-form">
									<input type="hidden" name="election" value={e.id} />
									<label for="candidate-{e.id}">{ja.election.candidateLabel}</label>
									<input id="candidate-{e.id}" name="target" required autocomplete="off" />
									<button>{ja.election.candidateAdd}</button>
								</form>
								{#if !e.started}
									<form method="post" action="?/electionRemove" use:enhance>
										<input type="hidden" name="election" value={e.id} />
										<button>{ja.election.remove}</button>
									</form>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}

		<!-- 議員・有識者の認証（設計書 docs/spec/157.md の 3）。運営にだけ出す -->
		{#if data.verifications}
			<section class="verify" aria-labelledby="verify-heading">
				<h3 id="verify-heading" class="section">{ja.verification.heading}</h3>
				{#if form && 'verification' in form && 'message' in form}<p role="alert">{form.message}</p>{/if}
				<form method="post" action="?/verifyGrant" use:enhance>
					<label for="verify-target">{ja.verification.target}</label>
					<input id="verify-target" name="target" required autocomplete="off" />
					<fieldset>
						<legend>{ja.verification.kind}</legend>
						<label class="choice"><input type="radio" name="kind" value="legislator" required />{ja.verification.kinds.legislator}</label>
						<label class="choice"><input type="radio" name="kind" value="expert" />{ja.verification.kinds.expert}</label>
					</fieldset>
					<label for="verify-name">{ja.verification.name}</label>
					<input id="verify-name" name="name" required maxlength={VERIFICATION_NAME_MAX} autocomplete="off" />
					<label for="verify-field">{ja.verification.field}</label>
					<input id="verify-field" name="field" maxlength={VERIFICATION_NAME_MAX} autocomplete="off" />
					<button>{ja.verification.grant}</button>
				</form>
				<h4>{ja.verification.listHeading}</h4>
				{#if data.verifications.length === 0}
					<p>{ja.verification.empty}</p>
				{:else}
					<ul class="verified">
						{#each data.verifications as v (v.userId)}
							<li>
								<p>
									<strong>{v.name}</strong>
									{ja.verification.kinds[v.kind]}{v.field ? `（${v.field}）` : ''} ・ {ja.verification.until(v.lastDay)}
								</p>
								<p class="account">{ja.verification.account(v.userName)}</p>
								{#if v.clash !== null}<p><strong>{ja.names.staff.clash}</strong></p><NameResetLink kind="verification" id={v.clash} />{/if}
								<div class="actions">
									<form method="post" action="?/verifyRenew" use:enhance>
										<input type="hidden" name="user" value={v.userId} />
										<button>{ja.verification.renew}</button>
									</form>
									<form method="post" action="?/verifyRevoke" use:enhance>
										<input type="hidden" name="user" value={v.userId} />
										<button>{ja.verification.revoke}</button>
									</form>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}
		</section>
	{/if}
</main>

<style>
	main {
		/* 投稿の本文やメモに、切れ目のない長い文字（URL など）があっても、横にはみ出さない */
		overflow-wrap: anywhere;
		max-width: 48rem;
		margin: 0 auto;
		padding: 1rem;
	}

	h1 {
		font-size: var(--font-size-page-title);
	}

	.merge fieldset {
		border: none;
		padding: 0;
	}

	.candidate {
		display: flex;
		gap: 0.5rem;
		align-items: flex-start;
		min-height: var(--tap-min);
		overflow-wrap: anywhere;
	}

	article {
		border-top: 1px solid var(--color-divider);
		padding: 1rem 0;
	}

	h2,
	.section {
		font-size: var(--font-size-heading);
	}

	h3 {
		margin: 2rem 0 0.5rem;
		font-size: var(--font-size-body);
	}

	h4 {
		margin: 0;
		font-size: var(--font-size-body);
	}

	h5 {
		margin: 1rem 0 0;
		font-size: var(--font-size-body);
	}

	.verify h4 {
		margin-top: 1.5rem;
	}

	.hint {
		margin: 0.25rem 0 0;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	/* いちばん上のまとめ */
	.summary {
		padding: 1rem;
		border: 2px solid var(--color-base);
		border-radius: var(--radius-l);
	}

	.summary h2,
	.summary p {
		margin: 0;
	}

	.summary p {
		margin-top: 0.5rem;
	}

	.summary ul {
		margin: 0.5rem 0 0;
		padding: 0;
		list-style: none;
	}

	.summary li a {
		display: flex;
		gap: 1rem;
		align-items: center;
		justify-content: space-between;
		min-height: var(--tap-min);
		border-bottom: 1px solid var(--color-divider);
	}

	.summary strong {
		flex: none;
	}

	.chores {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.25rem;
		align-items: center;
		margin-top: 0.75rem;
		font-size: var(--font-size-sub);
	}

	.chores a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
	}

	.rest {
		margin-top: 2rem;
		border-top: 1px solid var(--color-divider);
	}

	.rest summary {
		padding: 0.75rem 0;
		min-height: var(--tap-min);
		cursor: pointer;
	}

	.rest summary h2 {
		display: inline;
		margin: 0;
	}

	.group {
		margin-top: 2.5rem;
		padding-top: 1rem;
		border-top: 2px solid var(--color-text);
	}

	.group h2 {
		margin: 0;
	}

	.body {
		white-space: pre-wrap;
	}

	.status {
		font-weight: bold;
	}

	.verify form,
	.verify fieldset {
		display: grid;
		gap: 0.5rem;
	}

	.verify fieldset {
		border: none;
		padding: 0;
	}

	.choice {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		min-height: var(--tap-min);
	}

	.verified {
		list-style: none;
		padding: 0;
	}

	.verified li {
		border-top: 1px solid var(--color-divider);
		padding: 0.5rem 0;
	}

	code,
	.created {
		overflow-wrap: anywhere;
		font-size: var(--font-size-heading);
	}

	.account {
		font-size: var(--font-size-sub);
		color: var(--color-text-sub);
	}

	.actions {
		display: flex;
		gap: 0.5rem;
	}

	.reasons,
	.notes {
		font-size: var(--font-size-sub);
	}

	.notes li {
		white-space: pre-wrap;
	}

	form {
		display: grid;
		gap: 0.5rem;
		margin-top: 1rem;
	}

	input,
	select,
	textarea {
		min-height: var(--tap-min);
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-m);
		font: inherit;
	}

	button {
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

	.confirm {
		padding: 1rem;
		border-radius: var(--radius-m);
		background: var(--color-caution-bg);
	}

	[role='alert'] {
		color: var(--color-caution);
	}
</style>
