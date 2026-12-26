<script lang="ts">
	// わたしの記録の「名前を付ける・変える」（Issue #290。設計書 docs/spec/290.md）。JS がなくても使えるよう details で開く
	import { enhance } from '$app/forms';
	import { ja, jaDateTimeFull } from '../copy/ja';
	import type { NameResetReason } from '../domain/names';

	let {
		state: name,
		closed,
		form,
		start = false,
		query = ''
	}: {
		/** 自分で決めた名前か、次に変えられる時刻、運営に戻されて待っているときの理由 */
		state: { custom: boolean; nextAt: number | null; reset: NameResetReason | null };
		/** 運営に止められていて、変えられないか */
		closed: boolean;
		form: { nameError?: string; nameValue?: string; nameDone?: boolean; dropError?: string; dropDone?: boolean } | null | undefined;
		/** 名前を付ける欄を、折りたたまずに出すか（「はじめの設定」。Issue #349） */
		start?: boolean;
		/** 送ったあとも残す検索文字列（"&next=…"） */
		query?: string;
	} = $props();

	const t = ja.names.mine;
	// svelte-ignore state_referenced_locally
	let open = $state(form?.nameError !== undefined);
	// svelte-ignore state_referenced_locally
	let dropOpen = $state(form?.dropError !== undefined);
</script>

{#snippet nameField()}
	<form method="post" action="?/name{query}" use:enhance={() => async ({ update }) => update({ reset: false })}>
		<label for="name">{name.custom ? t.label.change : t.label.first}</label>
		<p id="name-warning" class="warning">{t.warning}</p>
		<input
			id="name"
			name="name"
			defaultValue={form?.nameValue ?? ''}
			required
			autocomplete="off"
			aria-invalid={form?.nameError ? 'true' : undefined}
			aria-describedby={form?.nameError ? 'name-error name-warning name-help' : 'name-warning name-help'}
		/>
		{#if form?.nameError}<p id="name-error" role="alert">{form.nameError}</p>{/if}
		<p id="name-help" class="help">{t.help} {t.history}</p>
		<button>{t.submit}</button>
	</form>
{/snippet}

<div class="name-form" class:start>
	{#if form?.nameDone}<p role="status">{t.done}</p>{:else if form?.dropDone}<p role="status">{t.drop.done}</p>{/if}
	{#if name.reset}
		<p>{t.reset(ja.names.resetReasons[name.reset])} <a href="/toiawase?shurui=igi">{ja.contact.appeal}</a></p>
	{/if}
	{#if name.nextAt !== null}
		<p class="help">{name.custom ? t.wait(name.nextAt) : t.resetWait(name.nextAt)}</p>
		{#if form?.nameError}<p role="alert">{form.nameError}</p>{/if}
	{:else if !closed}
		{#if start}{@render nameField()}
		{:else}
			<details bind:open>
				<summary>{name.custom ? t.label.change : t.label.first}</summary>
				{@render nameField()}
			</details>
		{/if}
	{:else if form?.nameError}
		<p role="alert">{form.nameError}</p>
	{/if}
	<!-- 番号の名前に戻す。30日の間も、停止中も出す（docs/spec/290.md の M3） -->
	{#if name.custom}
		<details bind:open={dropOpen}>
			<summary>{t.drop.label}</summary>
			<form method="post" action="?/dropName{query}" use:enhance>
				<p>{t.drop.lead}</p>
				<p class="help">{t.drop.wait}</p>
				<label class="check"><input type="checkbox" name="confirm" value="1" required /> {t.drop.confirm}</label>
				{#if form?.dropError}<p role="alert">{form.dropError}</p>{/if}
				<button>{t.drop.submit}</button>
			</form>
		</details>
	{:else if form?.dropError}
		<p role="alert">{form.dropError}</p>
	{/if}
</div>

<style>
	.name-form {
		margin-top: 0.75rem;
		padding-top: 0.5rem;
		border-top: 1px solid var(--color-divider);
	}

	.name-form.start {
		padding-top: 0;
		border-top: none;
	}

	p {
		margin: 0;
	}

	summary {
		display: flex;
		align-items: center;
		width: fit-content;
		min-height: var(--tap-min);
		color: var(--color-link);
		text-decoration: underline;
		cursor: pointer;
	}

	form {
		display: grid;
		gap: 0.5rem;
	}

	label,
	.warning {
		font-weight: bold;
	}

	.check {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		min-height: var(--tap-min);
		font-weight: normal;
	}

	.check input {
		flex: none;
	}

	#name {
		box-sizing: border-box;
		width: 100%;
		min-height: var(--tap-min);
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-m);
		background: var(--color-bg);
		color: var(--color-text);
		font: inherit;
	}

	.help {
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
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

	[role='alert'] {
		color: var(--color-caution);
	}
</style>
