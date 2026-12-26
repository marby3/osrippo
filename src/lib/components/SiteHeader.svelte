<script lang="ts">
	// 全体のメニュー（案 PcHeader・SpNav、Issue #85）。PC は上の帯にタブを並べ、スマホはタブを画面の下に固定する
	import { page } from '$app/state';
	import logo from '../assets/logo.svg';
	import { ja } from '../copy/ja';
	import { safeNext } from '../domain/auth';
	import { PC_ONLY_TABS, TABS, tabOf, type Tab } from '../menu';

	/**
	 * unread：未読の数。ログインしていなければ null（ベルを出さない）。
	 * hideTabsOnSp：スマホで下のタブを隠す（入力・投票中。Issue #118）
	 * kanri：運営の画面を開ける人だけ。対応が要るものの件数（Issue #289）
	 * legislatorName：議員でログインしているときの氏名（「議員用」と「認証済み・氏名」。Issue #149）。
	 * fictional：IF法律を扱うページか（サイト名の下の1行を「架空の法律です」の紫の札に、下の線を紫の斜線にする。Issue #293）
	 */
	let {
		unread,
		hideTabsOnSp = false,
		legislatorName = null,
		kanri = undefined,
		fictional = false
	}: { unread: number | null; hideTabsOnSp?: boolean; legislatorName?: string | null; kanri?: { count: number }; fictional?: boolean } = $props();
	const onDashboard = $derived(page.url.pathname === '/giin');

	const current = $derived(tabOf(page.url.pathname));
	/** スマホの上の帯の見出し：タブの下のページはタブの名前、それ以外はサイト名 */
	const title = $derived(current === null || current === 'home' ? ja.siteName : ja.menu.tabs[current]);
	/** ログインの画面へ。いまのページに戻る（Issue #348）。ログインと登録の画面では、もとの行き先を引き継ぐ。ないページには戻さない */
	const loginHref = $derived.by(() => {
		const { pathname, search, searchParams, origin } = page.url;
		const next = page.error ? '/' : ['/login', '/touroku'].includes(pathname) ? safeNext(searchParams.get('next'), origin) : pathname + search;
		return next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`;
	});
</script>

{#snippet icon(key: Tab)}
	<svg viewBox="0 0 24 24" aria-hidden="true">
		{#if key === 'home'}
			<path d="M4 11 12 4l8 7v9h-5v-6h-6v6H4z" />
		{:else if key === 'kadai'}
			<path d="M5 5h14v10h-8l-4 4v-4H5z" />
		{:else if key === 'houan'}
			<path d="M7 3h7l4 4v14H7z" /><path d="M10 11h5M10 15h5" />
		{:else if key === 'saiketsu'}
			<path d="M5 5h14v14H5z" /><path d="m9 12 2 2 4-4" />
		{:else if key === 'toukei'}
			<path d="M5 20V10M12 20V4M19 20v-7" /><path d="M3 20h18" />
		{:else}
			<path d="M5 5a2 2 0 0 1 2-2h12v15H7a2 2 0 0 0-2 2z" /><path d="M5 20a2 2 0 0 0 2 1h12v-3" />
		{/if}
	</svg>
{/snippet}

<header data-site-header class:fictional class:legislator={legislatorName !== null} class:staff={kanri !== undefined}>
	<div class="bar frame">
		<a class="brand" href="/">
			<!-- 「立」の字が国会議事堂に見える形（Issue #282）。名前は右のサイト名で読み上げる -->
			<img class="mark" src={logo} alt="" />
			<span class="name">{ja.siteName}</span>
		</a>
		<!-- サイト名（スマホは見出し）の下の1行。どのページでも同じ場所と高さにして、ヘッダーの位置を動かさない -->
		<div class="words">
			<span class="title" data-menu-title>{title}</span>
			<span class="note" data-site-note data-if-band={fictional ? '' : undefined}>{fictional ? ja.siteNote.fictional : ja.siteNote.game}</span>
		</div>
		{#if legislatorName}<a class="giin" href="/giin" aria-current={onDashboard ? 'page' : undefined}>{ja.giin.headerLink}</a>{/if}

		<nav class:input={hideTabsOnSp} aria-label={ja.menu.label}>
			{#each TABS as tab (tab.key)}
				<a href={tab.href} class:pc-only={PC_ONLY_TABS.includes(tab.key)} aria-current={current === tab.key ? 'page' : undefined}>
					{@render icon(tab.key)}
					<span>{ja.menu.tabs[tab.key]}</span>
				</a>
			{/each}
		</nav>

		<div class="actions">
			{#if legislatorName && onDashboard}
				<!-- PC はヘッダーの右に「認証済み・氏名」（PcMember）。スマホはダッシュボードの帯に出す（SpMember） -->
				<span class="verified"
					><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 4 5v6c0 5.2 3.4 9.4 8 11 4.6-1.6 8-5.8 8-11V5z" /><path d="m8.5 12 2.5 2.5 4.5-5" /></svg
					>{ja.giin.verifiedPc(legislatorName)}</span
				>
			{/if}
			{#if kanri}
				<a class="kanri" href="/kanri" aria-label={ja.kanri.menuLabel(kanri.count)} aria-current={!page.error && page.url.pathname === '/kanri' ? 'page' : undefined}>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5H5v16h14V5h-4" /><path d="M9 3h6v4H9zM9 14l2 2 4-4" /></svg>
					<span class="kanri-label">{ja.kanri.heading}</span>
					{#if kanri.count > 0}<span class="count" aria-hidden="true">{kanri.count}</span>{/if}
				</a>
			{/if}
			{#if unread !== null}
				<!-- 先読みすると通知を開いたことになり、既読になってしまう -->
				<a class="bell" href="/tsuchi" aria-label={ja.notifications.entry(unread)} data-sveltekit-preload-data="off">
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4z" /><path d="M10 21h4" /></svg>
					{#if unread > 0}<span class="count" aria-hidden="true">{unread}</span>{/if}
				</a>
			{/if}
			<a class="mine" href={unread === null ? loginHref : '/watashi'}>
				<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
				<span class="mine-label">{unread === null ? ja.menu.login : ja.menu.mine}</span>
			</a>
		</div>
	</div>
</header>

<style>
	header {
		position: relative;
		border-bottom: 1px solid var(--color-divider);
		background: var(--color-bg);
	}

	/* IF法律を扱うページの印：下の線に重ねる紫の斜線。高さを変えないように、本文の上の余白に重ねる */
	header.fictional::after {
		content: '';
		position: absolute;
		top: 100%;
		right: 0;
		left: 0;
		height: 0.25rem;
		background-image: var(--pattern-if);
		pointer-events: none;
	}

	/* 送っても画面の上に残す。残す条件（低い画面では残さない）と高さは base.css の --stuck・--bar。重なりの順は前のタブと同じ：下に留める帯より上、「表示の設定」を開いた枠より下 */
	@media screen and (min-height: 30rem) {
		header {
			position: sticky;
			top: 0;
			z-index: 10;
		}
	}

	.bar {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		min-height: var(--bar);
	}

	a {
		color: var(--color-text);
		text-decoration: none;
	}

	svg {
		width: 1.5rem;
		height: 1.5rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.75;
		stroke-linejoin: round;
		stroke-linecap: round;
	}

	.brand {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		font-weight: 700;
	}

	.mark {
		width: 2.25rem;
		height: 2.25rem;
	}

	/* スマホ：サイト名は見出しで、「わたしの記録」（ログイン）は人のアイコンで代わりにする（リンクの読み上げの名前には残す） */
	.name,
	.kanri-label,
	.mine-label {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	/* 議員用（Issue #149。PcMember のロゴの右の枠） */
	.giin {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
		padding: 0 0.5rem;
		border: 1px solid currentColor;
		border-radius: var(--radius-s);
		font-size: var(--font-size-sub);
		font-weight: 700;
		white-space: nowrap;
	}

	/* 議員や運営の人がスマホで開いたとき：「議員用」や「運営の画面」の印が並んで幅が足りないので、ロゴ（ホームは下のタブにもある）を外して、印を切らさない。両方の人は「議員用」も外す */
	@media (max-width: 63.99rem) {
		.fictional:is(.legislator, .staff) .brand,
		.fictional.legislator.staff .giin {
			display: none;
		}

		.fictional:is(.legislator, .staff) .bar {
			gap: 0.375rem;
		}

		.fictional:is(.legislator, .staff) .note,
		.fictional.legislator .giin {
			padding-right: 0.25rem;
			padding-left: 0.25rem;
		}
	}

	/* 認証済み・氏名は PC だけ（スマホはダッシュボードの帯。SpMember） */
	.verified {
		display: none;
		gap: 0.25rem;
		align-items: center;
		font-size: var(--font-size-sub);
		white-space: nowrap;
	}

	.verified svg {
		width: 1.25rem;
		height: 1.25rem;
	}

	/* 1行に収める。折り返すとヘッダーが高くなり、上に空ける分（--stuck）と合わなくなる */
	.words {
		display: flex;
		flex: 1;
		flex-direction: column;
		align-items: flex-start;
		min-width: 0;
	}

	.title,
	.note {
		box-sizing: border-box;
		max-width: 100%;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.title {
		font-size: var(--font-size-heading);
		font-weight: 700;
		line-height: 1.625rem;
	}

	.note {
		height: 1.25rem;
		color: var(--color-text-sub);
		font-size: var(--font-size-min);
		line-height: 1.25rem;
	}

	/* 紫の札。色のほかに、文でも架空だと示す。印刷でも、白い文字が消えないように地の色を残す */
	.fictional .note {
		padding: 0 0.375rem;
		border-radius: var(--radius-s);
		background-image: var(--pattern-if);
		color: var(--color-bg);
		font-weight: 700;
		print-color-adjust: exact;
	}

	.actions {
		display: flex;
		gap: 0.25rem;
		align-items: center;
	}

	.bell,
	.kanri,
	.mine {
		display: inline-flex;
		position: relative;
		align-items: center;
		justify-content: center;
		min-width: var(--tap-min);
		min-height: var(--tap-min);
	}

	.count {
		position: absolute;
		top: 0.125rem;
		right: -0.25rem;
		min-width: 1.25rem;
		padding: 0 0.25rem;
		border: 2px solid var(--color-bg);
		border-radius: var(--radius-pill);
		background: var(--color-base);
		color: var(--color-bg);
		font-size: var(--font-size-min);
		font-weight: 700;
		line-height: 1.25rem;
		text-align: center;
	}

	/* スマホ：タブは画面の下に固定（SpNav）。いまのタブは太字と上の線 */
	nav {
		display: grid;
		position: fixed;
		z-index: 10;
		right: 0;
		bottom: 0;
		left: 0;
		grid-template-columns: repeat(5, 1fr);
		border-top: 1px solid var(--color-divider);
		background: var(--color-bg);
	}

	nav.input {
		display: none;
	}

	nav a {
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
		align-items: center;
		justify-content: center;
		/* 高さを変えたら +layout.svelte の .tab-space（.bar も）、質疑のタブの .write と課題の一覧の .write-bar の bottom も */
		min-height: 3.5rem;
		border-top: 3px solid transparent;
		color: var(--color-text-sub);
		font-size: var(--font-size-min);
	}

	nav a[aria-current='page'] {
		border-top-color: var(--color-base);
		color: var(--color-text);
		font-weight: 700;
	}

	/* 「データ」は PC だけ。スマホの下のタブは5つのまま（Issue #154） */
	nav a.pc-only {
		display: none;
	}

	@media (min-width: 64rem) {
		.verified {
			display: inline-flex;
		}

		.bar {
			gap: 1.5rem;
		}

		.name,
		.mine-label {
			position: static;
			width: auto;
			height: auto;
			overflow: visible;
			clip-path: none;
		}

		/* サイト名の下に、1行の分（.note の高さ）を空ける */
		.name {
			padding-bottom: 1.25rem;
			font-size: var(--font-size-heading);
			line-height: 1.625rem;
		}

		/* 1行は、ロゴの右、サイト名のすぐ下に重ねて置く（リンクの外なので、リンクの読み上げの名前は変わらない） */
		.words {
			position: absolute;
			top: calc((var(--bar) - 2.875rem) / 2 + 1.625rem);
			margin-left: 3rem;
			pointer-events: none;
		}

		.title {
			display: none;
		}

		/* PC：タブは上の帯に並べる（PcHeader）。いまのタブは太字と下の線。入力・投票中も隠さない */
		nav,
		nav.input {
			display: flex;
			position: static;
			flex: 1;
			align-self: stretch;
			gap: 0.25rem;
			border-top: 0;
		}

		nav a,
		nav a.pc-only {
			display: flex;
			flex-direction: row;
			padding: 0 0.875rem;
			border-top: 0;
			border-bottom: 3px solid transparent;
			color: var(--color-text);
			font-size: var(--font-size-body);
		}

		nav a[aria-current='page'] {
			border-bottom-color: var(--color-base);
		}

		nav svg {
			display: none;
		}

		.actions {
			gap: 1rem;
		}

		.mine {
			gap: 0.5rem;
			padding: 0 1rem;
			border: 1px solid var(--color-input-border);
			border-radius: var(--radius-m);
		}

		.mine svg {
			width: 1.25rem;
			height: 1.25rem;
		}

	}

	/* 運営の画面の名前は、上の帯に入る幅のときだけ出す（それより狭いときは印だけ。Issue #289） */
	@media (min-width: 75rem) {
		.kanri {
			gap: 0.375rem;
			white-space: nowrap;
		}

		/* 件数は、名前に重ねずに右へ並べる */
		.kanri .count {
			position: static;
		}

		.kanri-label {
			position: static;
			width: auto;
			height: auto;
			overflow: visible;
			clip-path: none;
		}
	}

	/* 印刷：下に固定したタブは、どのページでも本文に重なるので出さない（Issue #277） */
	@media print {
		nav,
		nav.input {
			display: none;
		}
	}
</style>
