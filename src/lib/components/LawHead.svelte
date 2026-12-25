<script lang="ts">
	// 法律のページの上の部分（Issue #310）：パンくず → 法律名と「表示の設定」→ 法令番号の行 → 3つの見方のタブ。
	// 行き来しても位置が動かないよう、現実の法律・改正で変わったところ・IF法律で同じ部品を使う。ページごとの断りやリンクは、このあとに置く
	import { ja } from '../copy/ja';
	import Crumbs from './Crumbs.svelte';
	import DisplaySettings from './DisplaySettings.svelte';
	import LawSwitch from './LawSwitch.svelte';
	import LawTitle from './LawTitle.svelte';

	let {
		law,
		current,
		asOf = null,
		tabs = true
	}: {
		law: { id: string; title: string; titleKana: string | null; lawNum: string | null };
		current: 'real' | 'compare' | 'if';
		/** いま効力のある版の施行日。IF法律では、代わりに「架空の法令」を出す */
		asOf?: string | null;
		/** 新しくできたIF法律には、ほかの見方がない */
		tabs?: boolean;
	} = $props();
	const crumb = $derived(current === 'if' ? ja.menu.pages.ifLaw(law.title) : current === 'compare' ? ja.menu.pages.compare(law.title) : law.title);
</script>

<Crumbs current={crumb} />
<header>
	<!-- 法令名の行の右に「表示の設定」（Issue #129） -->
	<div class="title-row">
		<h1><LawTitle title={law.title} kana={law.titleKana} /></h1>
		<DisplaySettings />
	</div>
	<!-- スマホは2行、PC は1行。どのページでも高さが同じになるよう、2つ目は札でも日付でも1行に収める -->
	<p class="meta">
		{#if law.lawNum}<span>{law.lawNum}</span>{/if}{#if current === 'if'}<span class="fictional">{ja.ifLaw.fictional}</span>{:else if asOf}<span class="separator">{' ・ '}</span><span>{ja.law.asOf(asOf)}</span>{/if}
	</p>
</header>
{#if tabs}<LawSwitch lawId={law.id} {current} />{/if}

<style>
	.title-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
	}

	/* 長い読み仮名があっても縮める（縮まないと、「表示の設定」が右にはみ出す） */
	h1 {
		min-width: 0;
		margin: 0;
		font-size: var(--font-size-page-title);
		overflow-wrap: anywhere;
	}

	.meta {
		display: grid;
		justify-items: start;
		margin: 0.5rem 0;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
		line-height: 1.75;
	}

	.separator {
		display: none;
	}

	/* 枠は影で描き、行の高さを変えない */
	.fictional {
		padding: 0 0.5rem;
		border-radius: var(--radius-s);
		box-shadow: inset 0 0 0 1px var(--color-if);
		color: var(--color-if);
		font-weight: bold;
	}

	@media (min-width: 64rem) {
		.meta {
			display: flex;
		}

		.separator {
			display: inline;
			white-space: pre;
		}

		.meta span + .fictional {
			margin-left: 0.5rem;
		}
	}
</style>
