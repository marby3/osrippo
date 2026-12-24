<script lang="ts">
	// 見つからないページと、失敗したときの画面（Issue #287、設計書 docs/spec/287.md）。文は番号だけで決め、失敗の中身は出さない。
	// 全体の枠から失敗したときは、ここではなく src/error.html が出る
	import { page } from '$app/state';
	import Sentences from '#lib/components/Sentences.svelte';
	import { ja } from '#lib/copy/ja.ts';

	const t = ja.errors;
	const text = $derived(t.of(page.status));
</script>

<svelte:head>
	<title>{t.pageTitle(text.heading)}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="narrow">
	<h1>{text.heading}</h1>
	<p><Sentences text={page.error?.detail ?? text.body} /></p>
	<p><a class="home" href="/">{t.home}</a></p>
	<ul>
		<li><a href="/hourei">{t.laws}</a></li>
		<li><a href="/kadai">{t.issues}</a></li>
		<li><a href="/toiawase">{t.contact}</a></li>
	</ul>
</main>

<style>
	h1 {
		margin: 0 0 0.5rem;
		font-size: var(--font-size-page-title);
	}

	p {
		margin: 0;
	}

	.home {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-primary);
		margin: 1.25rem 0 0.75rem;
		padding: 0 1.5rem;
		border-radius: var(--radius-l);
		background: var(--color-base);
		color: var(--color-bg);
		font-weight: bold;
		text-decoration: none;
	}

	ul {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.25rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
	}
</style>
