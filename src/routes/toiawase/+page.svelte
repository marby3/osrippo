<script lang="ts">
	// 問い合わせの窓口（Issue #231 基準4。設計書 docs/spec/231-b.md の A〜H）。画面の案はないので、ログインの画面と書く画面にそろえる
	import { enhance } from '$app/forms';
	import Turnstile from '#lib/components/Turnstile.svelte';
	import { ja } from '#lib/copy/ja.ts';
	import { CONTACT_KINDS, CONTACT_MAX, type ContactErrors, type ContactField } from '#lib/domain/contact.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const failure = $derived(form?.values ? form : null);
	const errors = $derived<ContactErrors>(failure?.errors ?? {});
	const errorText = (field: ContactField) => (errors[field] ? ja.contact.errors[errors[field]] : '');
	// 送ったあとに断られても、書いたものを残す
	// svelte-ignore state_referenced_locally
	let kind = $state<string>(failure?.values.kind ?? data.kind ?? '');
	// value={…} だと、画面の準備が終わる前に書いた文が、準備のときに消える（Issue #308）。
	// textarea の defaultValue はサーバーの描画に出ないので、bind で受ける
	// svelte-ignore state_referenced_locally
	let email = $state(failure?.values.email ?? '');
	// svelte-ignore state_referenced_locally
	let target = $state(failure?.values.target ?? '');
	// svelte-ignore state_referenced_locally
	let body = $state(failure?.values.body ?? '');
	let token = $state('');
	let turnstile = $state<Turnstile>();
</script>

<svelte:head>
	<title>{ja.contact.pageTitle}</title>
</svelte:head>

<main>
	<h1>{ja.contact.heading}</h1>
	{#if form?.sent}
		<p role="status" class="sent">{ja.contact.sent}</p>
		<p>{ja.contact.sentNote}</p>
	{:else}
		<p>{ja.contact.lead}</p>
		<form
			method="post"
			use:enhance={() =>
				async ({ result, update }) => {
					await update({ reset: false });
					// 受け付けたら空にする。同じ画面をもう一度開いたときに、送ったものを残さない
					if (result.type === 'success') email = target = body = '';
					// 断られたときも、トークンはサーバーで使い終わっている
					turnstile?.reset();
				}}
		>
			<fieldset aria-describedby={errors.kind ? 'kind-error' : undefined}>
				<legend>{ja.contact.kind}</legend>
				{#each CONTACT_KINDS as value (value)}
					<label class="radio"><input type="radio" name="kind" {value} bind:group={kind} required /> {ja.contact.kinds[value]}</label>
				{/each}
			</fieldset>
			{#if errors.kind}<p id="kind-error" class="error">{errorText('kind')}</p>{/if}
			{#if data.name !== null}
				<p class="help">{ja.contact.withName(data.name)}</p>
			{:else if kind === 'taikai'}
				<p class="help">{ja.contact.loginFirst} <a href="/login?next={encodeURIComponent('/toiawase?shurui=taikai')}">{ja.contact.login}</a></p>
			{/if}

			<label for="email">{ja.contact.email}</label>
			<input id="email" name="email" type="email" bind:value={email} required maxlength={CONTACT_MAX.email} autocomplete="email" aria-invalid={errors.email ? 'true' : undefined} aria-describedby={errors.email ? 'email-error' : undefined} />
			{#if errors.email}<p id="email-error" class="error">{errorText('email')}</p>{/if}

			<label for="target">{ja.contact.target}</label>
			<input id="target" name="target" bind:value={target} required={kind === 'sakujo'} maxlength={CONTACT_MAX.target} aria-invalid={errors.target ? 'true' : undefined} aria-describedby={errors.target ? 'target-help target-error' : 'target-help'} />
			<p id="target-help" class="help">{ja.contact.targetHelp}</p>
			{#if errors.target}<p id="target-error" class="error">{errorText('target')}</p>{/if}

			<label for="body">{ja.contact.body}</label>
			<textarea id="body" name="body" bind:value={body} required maxlength={CONTACT_MAX.body} rows="8" aria-invalid={errors.body ? 'true' : undefined} aria-describedby={errors.body ? 'body-error' : undefined}></textarea>
			{#if errors.body}<p id="body-error" class="error">{errorText('body')}</p>{/if}

			<Turnstile siteKey={data.siteKey} action="toiawase" bind:token bind:this={turnstile} />
			{#if failure}<p role="alert" class="error">{failure.message}</p>{/if}
			<button disabled={!token}>{ja.contact.submit}</button>
		</form>
		<!-- 確認の仕組みが動かない環境でも頼めるように、メールの宛先をいつも出す -->
		<p class="help">{ja.contact.byMail}</p>
	{/if}
</main>

<style>
	main {
		max-width: 40rem;
		margin: 0 auto;
		padding: 1rem;
	}

	h1 {
		font-size: var(--font-size-page-title);
	}

	form {
		display: grid;
		gap: 0.5rem;
	}

	fieldset {
		margin: 0;
		padding: 0;
		border: 0;
	}

	legend,
	form > label {
		padding: 0;
		font-weight: bold;
	}

	form > label {
		margin-top: 0.5rem;
	}

	.radio {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: var(--tap-min);
	}

	form > input,
	textarea {
		box-sizing: border-box;
		width: 100%;
		min-height: var(--tap-min);
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-m);
		font: inherit;
	}

	.help {
		margin: 0;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	form + .help {
		margin-top: 1rem;
	}

	.error {
		margin: 0;
		color: var(--color-caution);
	}

	.sent {
		font-weight: bold;
	}

	button {
		min-height: var(--tap-primary);
		border: 0;
		border-radius: var(--radius-l);
		background: var(--color-base);
		color: var(--color-bg);
		font: inherit;
		font-weight: bold;
	}

	button:disabled {
		opacity: 0.5;
	}
</style>
