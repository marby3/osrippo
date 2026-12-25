<script lang="ts">
	// はじめての方の登録（Issue #275、設計書 docs/spec/275.md）
	import { onMount } from 'svelte';
	import AgreeChecks from '#lib/components/AgreeChecks.svelte';
	import Sentences from '#lib/components/Sentences.svelte';
	import Turnstile from '#lib/components/Turnstile.svelte';
	import { ja } from '#lib/copy/ja.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const t = ja.touroku;
	let token = $state('');
	// 送って断られたときは form、提供元から断られて戻ったときは data の理由を出す
	const inviteError = $derived(form ? form.inviteError : data.failed === 'invite' ? t.inviteRefused : null);
	const agreeError = $derived(form ? form.agreeError : data.failed === 'agreement' ? t.agreeRefused : null);
	const recordsError = $derived(form?.recordsError ?? null);
	const message = $derived(form ? form.message : data.failed === 'closed' ? ja.login.signupRefused : data.failed === 'other' ? t.failed : null);
	const query = $derived(data.next === '/' ? '' : `next=${encodeURIComponent(data.next)}`);
	let main: HTMLElement;

	// 断られて出し直したときは、はじめの誤りの欄から始める。欄のない理由なら、その文へ移す（開いたときからある文は、読み上げられないことがあるため）
	onMount(() => (main.querySelector<HTMLElement>('[aria-invalid="true"]') ?? main.querySelector<HTMLElement>('[role="alert"][tabindex]'))?.focus());
</script>

<svelte:head>
	<title>{t.pageTitle}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="narrow" bind:this={main}>
	<div class="intro">
		<h1>{t.heading}</h1>
		{#if data.signupClosed}
			<p><Sentences text={ja.login.signupClosed} /></p>
		{:else}
			<p><Sentences text={t.notYet(data.provider) + t.how(data.inviteRequired)} /></p>
		{/if}
		<!-- 前回と違う方法で来たとき、別のアカウントを作る前に知らせる（Issue #339） -->
		{#if data.last}
			<div class="last">
				<p><Sentences text={t.lastUsed(data.last, data.signupClosed)} /></p>
				<a href="/login{query && `?${query}`}">{t.backToLast(data.last)}</a>
			</div>
		{/if}
	</div>
	<div class="act">
		<!-- 登録を止めているあいだは、登録の操作を出さない（送られて断った文は、上の知らせと同じなので出さない） -->
		{#if data.signupClosed}
			{#if data.failed === 'closed'}<p role="alert" tabindex="-1">{ja.login.signupRefused}</p>{/if}
		{:else}
			<form method="post" action="?p={data.provider}{query && `&${query}`}">
				{#if message}<p role="alert" tabindex="-1">{message}</p>{/if}
				{#if data.inviteRequired}
					<div class="field">
						<label for="invite">{t.inviteLabel}</label>
						<p id="invite-help" class="help">{t.inviteHelp}</p>
						<input
							id="invite"
							name="invite"
							defaultValue={form?.invite ?? data.invite}
							autocomplete="off"
							autocapitalize="characters"
							spellcheck="false"
							aria-describedby={inviteError ? 'invite-help invite-error' : 'invite-help'}
							aria-invalid={inviteError ? 'true' : undefined}
						/>
						{#if inviteError}<p id="invite-error" role="alert">{inviteError}</p>{/if}
					</div>
				{/if}
				<!-- 同意（Issue #200・#291）。運ぶ Cookie は2つともそろったときの1つなので、戻すときは両方に入れる -->
				<AgreeChecks version={data.agreementVersion} agreed={form?.agreed ?? data.agreed} records={form?.records ?? data.agreed} {agreeError} {recordsError} />
				<button disabled={!token}>{t.submit(data.provider)}</button>
				<Turnstile siteKey={data.siteKey} action="touroku" size="flexible" bind:token />
			</form>
		{/if}
		<a class="sub" href="/login{query && `?${query}`}">{t.other}</a>
	</div>
	<section class="read" aria-labelledby="read-heading">
		<h2 id="read-heading">{t.readHeading(data.inviteRequired)}</h2>
		<p>{t.readBody}</p>
		<a href="/">{t.read}</a>
	</section>
</main>

<style>
	main {
		display: grid;
		gap: 1rem;
	}

	h1 {
		margin: 0;
		font-size: var(--font-size-page-title);
	}

	p {
		margin: 0;
	}

	.intro,
	.act,
	form {
		display: grid;
		gap: 0.75rem;
		align-content: start;
	}

	.last {
		padding: 0.75rem 1rem 0.25rem;
		border: 1px solid var(--color-caution);
		border-radius: var(--radius-m);
		background: var(--color-caution-bg);
	}

	.field {
		display: grid;
		gap: 0.25rem;
		justify-items: start;
	}

	.field > label {
		font-weight: bold;
	}

	.help {
		font-size: var(--font-size-sub);
		color: var(--color-text-sub);
	}

	#invite {
		box-sizing: border-box;
		width: 100%;
		min-height: var(--tap-min);
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-m);
		font: inherit;
	}

	[role='alert'] {
		color: var(--color-caution);
	}

	.sub,
	.last a,
	.read a {
		display: inline-flex;
		align-items: center;
		justify-self: start;
		min-height: var(--tap-min);
	}

	.sub {
		font-size: var(--font-size-sub);
	}

	button {
		min-height: var(--tap-primary);
		border: none;
		border-radius: var(--radius-l);
		background: var(--color-base);
		color: var(--color-bg);
		font: inherit;
		font-weight: bold;
	}

	button:disabled {
		opacity: 0.5;
	}

	.read {
		padding: 1rem;
		border-radius: var(--radius-l);
		background: var(--color-surface);
	}

	.read h2 {
		margin: 0 0 0.25rem;
		font-size: var(--font-size-body);
	}

	.read p {
		font-size: var(--font-size-sub);
		color: var(--color-text-sub);
	}
</style>
