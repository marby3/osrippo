<script lang="ts">
	// ログイン（Issue #275、設計書 docs/spec/275.md）。はじめての方の登録は /touroku
	import { onMount } from 'svelte';
	import Turnstile from '#lib/components/Turnstile.svelte';
	import googleLogo from '#lib/assets/google.svg';
	import lineLogo from '#lib/assets/line.svg';
	import { ja } from '#lib/copy/ja.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let token = $state('');
	let main: HTMLElement;
	// 断られて開いたときは、理由の文へ移す（開いたときからある文は、読み上げられないことがあるため）
	onMount(() => main.querySelector<HTMLElement>('[role="alert"][tabindex]')?.focus());
	/** 断って出し直しても行き先を失わないように、宛先にも付ける */
	const query = $derived(data.next === '/' ? '' : `&next=${encodeURIComponent(data.next)}`);
</script>

<svelte:head>
	<title>{ja.login.pageTitle}</title>
</svelte:head>

<main bind:this={main}>
	<div class="intro">
		<h1>{ja.login.heading}</h1>
		<p>{ja.login.lead}</p>
		<!-- 登録を止めているあいだは、押す前に知らせる（Issue #230） -->
		<p class="help">{data.signupClosed ? ja.login.signupClosed : ja.login.newcomer}</p>
		{#if data.inviteRequired}<p class="help">{ja.login.inviteNeeded}</p>{/if}
	</div>
	<form method="post">
		{#if form?.message}
			<p role="alert" tabindex="-1">{form.message}</p>
		{:else if data.failed}
			<p role="alert" tabindex="-1">{data.failed === 'closed' ? ja.login.signupRefused : ja.login.failed}</p>
		{/if}
		<input type="hidden" name="next" value={data.next} />
		<button formaction="?/google{query}" disabled={!token} aria-describedby={data.line ? 'same-button' : undefined}><img class="logo" src={googleLogo} alt="" aria-hidden="true" /><span>{ja.login.google}</span></button>
		{#if data.line}
			<button formaction="?/line{query}" disabled={!token} aria-describedby="same-button line-qr"><img class="logo" src={lineLogo} alt="" aria-hidden="true" /><span>{ja.login.line}</span></button>
			<!-- 同じ人でも、ボタンごとに別のアカウントになる（docs/spec/23.md 決めたこと3） -->
			<p class="help"><span id="same-button">{ja.login.sameButton}</span><span id="line-qr"><span class="qr">{ja.login.lineQr}</span></span></p>
		{/if}
		<Turnstile siteKey={data.siteKey} size="flexible" bind:token />
	</form>
</main>

<style>
	main {
		display: grid;
		gap: 1.5rem;
		max-width: 28rem;
		margin: 0 auto;
		padding: 1rem;
	}

	h1 {
		margin: 0;
		font-size: var(--font-size-page-title);
	}

	p {
		margin: 0;
	}

	.intro,
	form {
		display: grid;
		gap: 0.75rem;
		align-content: start;
	}

	.help {
		font-size: var(--font-size-sub);
		color: var(--color-text-sub);
	}

	.qr {
		display: none;
	}

	[role='alert'] {
		color: var(--color-caution);
	}

	button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.75rem;
		min-height: var(--tap-primary);
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-l);
		background: var(--color-bg);
		color: var(--color-text);
		font: inherit;
		font-weight: bold;
	}

	button:disabled {
		opacity: 0.5;
	}

	/* ロゴは文字の大きさに合わせる（表示の設定で文字を大きくしたときも） */
	.logo {
		width: 1.25em;
		height: 1.25em;
		flex: none;
	}

	/* PC は、説明を左、操作を右の2列 */
	@media (min-width: 64rem) {
		main {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			gap: 3.5rem;
			max-width: 54rem;
			padding-top: 3.5rem;
		}

		.qr {
			display: inline;
		}
	}
</style>
