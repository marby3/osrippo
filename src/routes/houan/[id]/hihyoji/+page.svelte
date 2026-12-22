<script lang="ts">
	// 非表示の法案の代わりに出すページ（docs/spec/231.md の F）。非表示の課題（docs/spec/28.md）にそろえる
	import Crumbs from '#lib/components/Crumbs.svelte';
	import { hiddenBillMessage, ja } from '#lib/copy/ja.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{ja.bill.hidden.pageTitle}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="frame">
	<Crumbs current={ja.bill.hidden.title} />
	<h1>{ja.bill.hidden.title}</h1>
	<p>{hiddenBillMessage(data.hidden)}</p>
	{#if data.reported}<p>{ja.post.reportAlready}</p>{/if}
	<p><a href="/unei">{ja.hidden.toLog}</a></p>
</main>

<style>
	main {
		padding: 1rem;
	}

	h1 {
		margin: 0;
		font-size: var(--font-size-page-title);
	}
</style>
