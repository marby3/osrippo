<script lang="ts">
	// お約束・利用規約・プライバシーポリシーへの同意と、票と立場の記録への同意の、2つのチェック（Issue #291、設計書 docs/spec/291.md）。
	// 登録の画面（/touroku）と、お約束の画面（/yakusoku）で使う。文書は別のタブで開き、入れたものを失わないようにする
	// checked でなく defaultChecked にする：checked だと、画面の準備が終わる前に入れたチェックを、ハイドレーションが初期値に戻してしまう（Issue #290）
	import { ja } from '#lib/copy/ja.ts';

	type Props = { version: string; agreed: boolean; records: boolean; agreeError: string | null; recordsError: string | null; here?: string };
	let { version, agreed, records, agreeError, recordsError, here }: Props = $props();
	const t = ja.agreement;
	/** 開いているページ（here）へのリンクは出さない */
	const docs = $derived(t.docs.filter((d) => d.href !== here));
</script>

<div class="field">
	<p id="agree-docs" class="docs">
		<span class="lead">{t.docsLead}</span>
		{#each docs as doc (doc.href)}<a href={doc.href} target="_blank" rel="noopener">{doc.name}</a>{/each}
	</p>
	<label>
		<input
			type="checkbox"
			name="agree"
			value={version}
			defaultChecked={agreed}
			aria-describedby={agreeError ? 'agree-docs agree-error' : 'agree-docs'}
			aria-invalid={agreeError ? 'true' : undefined}
		/>
		<span>{t.agreeLabel}</span>
	</label>
	{#if agreeError}<p id="agree-error" role="alert">{agreeError}</p>{/if}
</div>
<div class="field">
	<label>
		<input
			type="checkbox"
			name="records"
			value={version}
			defaultChecked={records}
			aria-describedby={recordsError ? 'records-help records-error' : 'records-help'}
			aria-invalid={recordsError ? 'true' : undefined}
		/>
		<span>{t.recordsLabel}</span>
	</label>
	<p id="records-help" class="help">{t.recordsHelp}</p>
	{#if recordsError}<p id="records-error" role="alert">{recordsError}</p>{/if}
</div>

<style>
	.field {
		display: grid;
		gap: 0.25rem;
		justify-items: start;
	}

	p {
		margin: 0;
	}

	.docs {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1rem;
		align-items: center;
		font-size: var(--font-size-sub);
	}

	/* 説明は1行目、リンクは2行目に並べる（狭い画面で、リンクの並びが途中で切れないように） */
	.lead {
		width: 100%;
	}

	.docs a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
	}

	/* チェックの欄は、文字ごと押せる大きさにする */
	label {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: var(--tap-min);
		font-weight: bold;
	}

	input {
		width: 1.25em;
		height: 1.25em;
		flex: none;
		margin: 0;
	}

	.help {
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	[role='alert'] {
		color: var(--color-caution);
	}
</style>
