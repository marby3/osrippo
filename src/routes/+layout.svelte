<script lang="ts">
	import '#lib/styles/tokens.css';
	import '#lib/styles/base.css';
	import logo from '#lib/assets/logo.svg';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import IfBand from '#lib/components/IfBand.svelte';
	import LawCard from '#lib/components/LawCard.svelte';
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import { ja } from '#lib/copy/ja.ts';
	import { hidesTabsOnSp } from '#lib/menu.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	/**
	 * エラーの画面では、道の名前とページのデータで枠を変えない（Issue #287）。
	 * 変えると、見る権限のないページと、ないページを、タブや帯の有無で見分けられる
	 */
	const routeId = $derived(page.error ? null : page.route.id);
	const pageData = $derived(page.error ? {} : page.data);

	// ハイドレーションが済んだ印（画面のテストが待つ）
	onMount(() => {
		document.body.dataset.hydrated = '';
	});
</script>

<svelte:head>
	<link rel="icon" href={logo} />
	<!-- スマホのホーム画面のアイコン。logo.svg から node scripts/logo-icon.mjs で作る（Issue #282） -->
	<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
</svelte:head>

<!-- IF世界の帯はメニューより上（案 SpResult）。出すかはページの load が ifBand で決める -->
{#if pageData.ifBand}<IfBand />{/if}
<SiteHeader unread={data.menu.unread} hideTabsOnSp={hidesTabsOnSp(routeId)} legislatorName={data.legislatorName} kanri={page.error ? data.kanri : page.data.kanri} />

{@render children()}

<footer>
	<p>{ja.unofficial}</p>
	<!-- β版のお約束（Issue #200） -->
	<p><a href="/yakusoku">{ja.yakusoku.footerLink}</a></p>
	<!-- 問い合わせの窓口（Issue #231 基準4） -->
	<p><a href="/toiawase">{ja.contact.footerLink}</a></p>
	<!-- プログラムの公開先（Issue #232 基準2。AGPL-3.0 の13条） -->
	<p><a href={ja.program.url} rel="external noopener">{ja.program.footerLink}</a></p>
</footer>
<!-- 本文の「特商法9条」のリンクを押すと出る条のカード（Issue #165）。本文を出すページだけで使う -->
{#if pageData.lawRefs}<LawCard />{/if}
<!-- スマホ：下に固定したタブ（タブを隠す画面では、下に留めたボタンの帯）の高さの分を空け、最後の行が隠れないようにする -->
{#if !hidesTabsOnSp(routeId)}
	<div class="tab-space" class:bar={pageData.spBottomBar} aria-hidden="true"></div>
{:else if pageData.spBottomBar}
	<div class="tab-space input-bar" aria-hidden="true"></div>
{/if}

<style>
	footer {
		display: grid;
		gap: 0.25rem;
		padding: 1.5rem 1rem;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
		text-align: center;
	}

	footer p {
		margin: 0;
	}

	/* 下のタブの高さ（SiteHeader.svelte の nav a の 3.5rem と上の線 3px・区切り 1px）。片方を変えたらもう片方も */
	.tab-space {
		height: 3.75rem;
	}

	/* タブの上に留める帯（主ボタンと上下 0.5rem、区切り 1px。課題の一覧の .write-bar）の分も空ける */
	.tab-space.bar {
		height: calc(3.75rem + var(--tap-primary) + 1rem + 1px);
	}

	/* タブを隠す画面で、画面の下に留めるボタンの帯（ボタンと上下 0.5rem、区切り 1px。課題を書く画面の .buttons） */
	.tab-space.input-bar {
		height: calc(var(--tap-secondary) + 1rem + 1px);
	}

	@media (min-width: 64rem) {
		.tab-space {
			display: none;
		}
	}
</style>
