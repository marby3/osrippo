<script lang="ts">
	// ログイン（Issue #275・#287、設計書 docs/spec/275.md）。はじめての方の登録は /touroku
	import { onMount } from 'svelte';
	import ProviderButtons from '#lib/components/ProviderButtons.svelte';
	import Sentences from '#lib/components/Sentences.svelte';
	import Turnstile from '#lib/components/Turnstile.svelte';
	import { ja } from '#lib/copy/ja.ts';
	import { PROVIDER_LOGOS } from '#lib/providers.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let token = $state('');
	let main: HTMLElement;
	// 断られて開いたときは、理由の文へ移す（開いたときからある文は、読み上げられないことがあるため）
	onMount(() => main.querySelector<HTMLElement>('[role="alert"][tabindex]')?.focus());
	/** 断って出し直しても行き先を失わないように、宛先にも付ける */
	const query = $derived(data.next === '/' ? '' : `&next=${encodeURIComponent(data.next)}`);
	const providers = $derived(data.providers.map((key) => ({ key, name: ja.login.providers[key], logo: PROVIDER_LOGOS[key] })));
	/** 提供元が1つなら、「次回も同じボタンを」は要らない */
	const several = $derived(providers.length > 1);
</script>

<svelte:head>
	<title>{ja.login.pageTitle}</title>
</svelte:head>

<main class="narrow" bind:this={main}>
	<h1>{ja.login.heading}</h1>
	<p><Sentences text={ja.login.lead} /></p>
	<!-- 登録を止めているあいだは、押す前に知らせる（Issue #230） -->
	{#if data.signupClosed}<p class="help"><Sentences text={ja.login.signupClosed} /></p>{/if}
	<form method="post">
		{#if form?.message}
			<p role="alert" tabindex="-1">{form.message}</p>
		{:else if data.failed}
			<p role="alert" tabindex="-1">{data.failed === 'closed' ? ja.login.signupRefused : ja.login.failed}</p>
		{/if}
		<input type="hidden" name="next" value={data.next} />
		<ProviderButtons
			{providers}
			action={(key) => `?/${key}${query}`}
			describedby={(key) => (several ? (key === 'line' ? 'same-button line-qr' : 'same-button') : undefined)}
			disabled={!token}
			last={data.last}
		/>
		<Turnstile siteKey={data.siteKey} action="login" size="flexible" bind:token />
	</form>
	{#if several || !data.signupClosed}
		<div class="notes">
			{#if !data.signupClosed}<p>{ja.login.newcomer(data.inviteRequired)}</p>{/if}
			<!-- 同じ人でも、ボタンごとに別のアカウントになる（docs/spec/23.md 決めたこと3） -->
			{#if several}<p><span id="same-button">{ja.login.sameButton}</span></p>{/if}
			{#if data.providers.includes('line')}<p id="line-qr"><span class="qr">{ja.login.lineQr}</span></p>{/if}
		</div>
	{/if}
</main>

<style>
	h1 {
		margin: 0 0 0.5rem;
		font-size: var(--font-size-page-title);
	}

	p {
		margin: 0;
	}

	.help,
	.notes {
		font-size: var(--font-size-sub);
		color: var(--color-text-sub);
	}

	.help {
		margin-top: 0.5rem;
	}

	form {
		display: grid;
		gap: 0.75rem;
		margin: 1.25rem 0 1rem;
	}

	.notes {
		padding-top: 1rem;
		border-top: 1px solid var(--color-divider);
	}

	.notes p + p:not(#line-qr) {
		margin-top: 0.5rem;
	}

	/* 隠しても、読み上げの説明（aria-describedby）に入らないように、段落ではなく中の文を隠す。すき間も中の文に付ける */
	.qr {
		display: none;
		margin-top: 0.5rem;
	}

	[role='alert'] {
		color: var(--color-caution);
	}

	/* QRコードの案内は、PC の幅のときだけ */
	@media (min-width: 64rem) {
		.qr {
			display: block;
		}
	}
</style>
