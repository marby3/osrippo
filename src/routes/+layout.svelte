<script lang="ts">
	import '#lib/styles/tokens.css';
	import '#lib/styles/base.css';
	import logo from '#lib/assets/logo.svg';
	import logoStaging from '#lib/assets/logo-staging.svg';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import LawCard from '#lib/components/LawCard.svelte';
	import RefusedNotice from '#lib/components/RefusedNotice.svelte';
	import SiteFooter from '#lib/components/SiteFooter.svelte';
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import { ja } from '#lib/copy/ja.ts';
	import { hidesTabsOnSp, isWriting } from '#lib/menu.ts';
	import { shareDescription } from '#lib/share.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	/**
	 * エラーの画面では、道の名前とページのデータで枠を変えない（Issue #287）。
	 * 変えると、見る権限のないページと、ないページを、タブや帯の有無で見分けられる
	 */
	const routeId = $derived(page.error ? null : page.route.id);
	const pageData = $derived(page.error ? {} : page.data);

	const description = $derived(shareDescription(routeId, pageData));

	// ハイドレーションが済んだ印（画面のテストが待つ）
	onMount(() => {
		document.body.dataset.hydrated = '';
	});
</script>

<svelte:head>
	<link rel="icon" href={data.staging ? logoStaging : logo} />
	<!-- スマホのホーム画面のアイコン。logo.svg から node scripts/logo-icon.mjs で作る（Issue #282） -->
	<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
	<!-- リンクを共有したときに出るもの（Issue #389）。題名は、各ページの title から hooks.server.ts が写す。住所の ? より後ろは入れない -->
	<meta name="description" content={description} />
	<meta property="og:description" content={description} />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content={ja.siteName} />
	<meta property="og:locale" content="ja_JP" />
	<!-- エラーの画面には、開いた道を出さない（上の Issue #287 の決まり） -->
	{#if !page.error}<meta property="og:url" content="{page.url.origin}{page.url.pathname}" />{/if}
	<meta property="og:image" content="{page.url.origin}/share.png" />
	<meta property="og:image:width" content="1280" />
	<meta property="og:image:height" content="640" />
	<meta property="og:image:alt" content={ja.share.imageAlt} />
	<meta name="twitter:card" content="summary_large_image" />
</svelte:head>

<!-- IF法律を扱うページの印は、ヘッダーの中に出す（Issue #293）。出すかはページの load が ifBand で決める -->
<SiteHeader unread={data.menu.unread} hideTabsOnSp={hidesTabsOnSp(routeId)} legislatorName={data.legislatorName} kanri={page.error ? data.kanri : page.data.kanri} fictional={pageData.ifBand === true} staging={data.staging} />

<RefusedNotice />
{@render children()}

<SiteFooter hideOnSp={isWriting(routeId)} />
<!-- 本文の「特商法9条」のリンクを押すと出る条のカード（Issue #165）。本文を出すページだけで使う -->
{#if pageData.lawRefs}<LawCard />{/if}
<!-- スマホ：下に固定したタブ（タブを隠す画面では、下に留めたボタンの帯）の高さの分を空け、最後の行が隠れないようにする -->
{#if !hidesTabsOnSp(routeId)}
	<div class="tab-space" class:bar={pageData.spBottomBar} aria-hidden="true"></div>
{:else if pageData.spBottomBar}
	<div class="tab-space input-bar" aria-hidden="true"></div>
{/if}

<style>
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
