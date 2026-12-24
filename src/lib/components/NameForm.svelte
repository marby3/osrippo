<script lang="ts">
	// わたしの記録の「名前を付ける・変える」（Issue #290。設計書 docs/spec/290.md）。JS がなくても使えるよう details で開く
	import { enhance } from '$app/forms';
	import { ja, jaDateTimeFull } from '../copy/ja';
	import type { NameResetReason } from '../domain/names';

	let {
		state: name,
		closed,
		form
	}: {
		/** 自分で決めた名前か、次に変えられる時刻、運営に戻されて待っているときの理由 */
		state: { custom: boolean; nextAt: number | null; reset: NameResetReason | null };
		/** 運営に止められていて、変えられないか */
		closed: boolean;
		form: { nameError?: string; nameValue?: string; nameDone?: boolean } | null | undefined;
	} = $props();

	const t = ja.names.mine;
	// svelte-ignore state_referenced_locally
	let open = $state(form?.nameError !== undefined);
</script>

<div class="name-form">
	{#if form?.nameDone}<p role="status">{t.done}</p>{/if}
	{#if name.reset}
		<p>{t.reset(ja.names.resetReasons[name.reset])} <a href="/toiawase?shurui=igi">{ja.contact.appeal}</a></p>
	{/if}
	{#if name.nextAt !== null}
		<p class="help">{name.custom ? t.wait(name.nextAt) : t.resetWait(name.nextAt)}</p>
		{#if form?.nameError}<p role="alert">{form.nameError}</p>{/if}
	{:else if !closed}
		<details bind:open>
			<summary>{name.custom ? t.label.change : t.label.first}</summary>
			<form method="post" action="?/name" use:enhance={() => async ({ update }) => update({ reset: false })}>
				<label for="name">{name.custom ? t.label.change : t.label.first}</label>
				<p id="name-warning" class="warning">{t.warning}</p>
				<input
					id="name"
					name="name"
					value={form?.nameValue ?? ''}
					required
					autocomplete="off"
					aria-invalid={form?.nameError ? 'true' : undefined}
					aria-describedby={form?.nameError ? 'name-error name-warning name-help' : 'name-warning name-help'}
				/>
				{#if form?.nameError}<p id="name-error" role="alert">{form.nameError}</p>{/if}
				<p id="name-help" class="help">{t.help}</p>
				<button>{t.submit}</button>
			</form>
		</details>
	{:else if form?.nameError}
		<p role="alert">{form.nameError}</p>
	{/if}
</div>

<style>
	.name-form {
		margin-top: 0.75rem;
		padding-top: 0.5rem;
		border-top: 1px solid var(--color-divider);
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

	input {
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
