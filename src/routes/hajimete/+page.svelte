<script lang="ts">
	// はじめの設定（Issue #349、設計書 docs/spec/349.md）。登録した直後に1回だけ通る
	import LoginMethods from '#lib/components/LoginMethods.svelte';
	import LoginResult from '#lib/components/LoginResult.svelte';
	import NameForm from '#lib/components/NameForm.svelte';
	import Sentences from '#lib/components/Sentences.svelte';
	import { ja } from '#lib/copy/ja.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const t = ja.hajimete;
</script>

<svelte:head>
	<title>{t.pageTitle}</title>
</svelte:head>

<main class="narrow">
	<h1>{t.heading}</h1>
	<LoginResult login={data.login} {form} />
	<p><Sentences text={t.lead} /></p>

	<section aria-labelledby="hajimete-name">
		<h2 id="hajimete-name">{t.name}</h2>
		<p data-name>{t.now(data.name)}</p>
		<NameForm state={data.nameState} closed={data.suspended} {form} start query={data.query} />
	</section>

	<section aria-labelledby="hajimete-login">
		<h2 id="hajimete-login">{ja.watashi.login.heading}</h2>
		<LoginMethods login={data.login} suspended={data.suspended} query={data.query} />
	</section>

	<!-- 先読みしない：行き先が通知のとき、開く前に既読になる -->
	<a class="next" href={data.next} data-sveltekit-preload-data="off">{t.next}</a>
</main>

<style>
	main {
		display: grid;
		gap: 1.5rem;
	}

	h1,
	h2,
	p {
		margin: 0;
	}

	h1 {
		font-size: var(--font-size-page-title);
	}

	h2 {
		padding-bottom: 0.5rem;
		border-bottom: 1px solid var(--color-divider);
		font-size: var(--font-size-heading);
	}

	[data-name] {
		margin-top: 0.75rem;
		overflow-wrap: anywhere;
	}

	.next {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: var(--tap-primary);
		border-radius: var(--radius-l);
		background: var(--color-base);
		color: var(--color-bg);
		font-weight: bold;
		text-decoration: none;
	}
</style>
