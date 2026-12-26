<script lang="ts">
	// メニューの画面（Issue #364）。スマホのヘッダーの「メニュー」から開き、下のタブにない画面へのリンクを組ごとに並べる
	import { page } from '$app/state';
	import { ja } from '#lib/copy/ja.ts';
	import { loginHref, RULE_LINKS, SITE_LINKS, type MenuLink } from '#lib/menu.ts';
	import type { PageProps } from './$types';

	type Link = MenuLink & { noPreload?: boolean };

	let { data }: PageProps = $props();
	const unread = $derived(data.menu.unread);
	/** ログインしていなければ「ログイン」だけ。議員用と運営の画面は、使える人にだけ出す（スマホのヘッダーには印を出さない） */
	const you = $derived<Link[]>(
		unread === null
			? [{ href: loginHref(page.url), name: ja.menu.login }]
			: [
					{ href: '/watashi', name: ja.menu.mine },
					// 先読みすると通知を開いたことになり、既読になってしまう
					{ href: '/tsuchi', name: ja.notifications.entry(unread), noPreload: true },
					...(data.legislatorName ? [{ href: '/giin', name: ja.giin.headerLink }] : []),
					...(data.kanri ? [{ href: '/kanri', name: ja.kanri.menuLabel(data.kanri.count) }] : [])
				]
	);
	const groups = $derived<{ id: string; heading: string; links: Link[] }[]>([
		{ id: 'menu-you', heading: ja.menu.groups.you, links: you },
		{
			id: 'menu-see',
			heading: ja.menu.groups.see,
			links: [
				{ href: '/toukei', name: ja.menu.tabs.toukei },
				{ href: '/iinkai', name: ja.chair.link },
				{ href: '/kensaku', name: ja.menu.search }
			]
		},
		{
			id: 'menu-howto',
			heading: ja.menu.groups.howto,
			links: [
				{ href: '/asobikata', name: ja.menu.asobikata },
				{ href: '/houan/kakikata', name: ja.bill.howto.heading }
			]
		},
		{ id: 'menu-rules', heading: ja.footer.rules, links: RULE_LINKS },
		{ id: 'menu-site', heading: ja.footer.site, links: [...SITE_LINKS, { href: '/unei', name: ja.unei.heading }] }
	]);
</script>

<svelte:head>
	<title>{ja.menu.pageTitle}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="frame">
	<!-- スマホの見出しはヘッダーに出るので、読み上げにだけ残す -->
	<h1>{ja.menu.label}</h1>
	{#each groups as group (group.id)}
		<section aria-labelledby={group.id}>
			<h2 id={group.id}>{group.heading}</h2>
			<ul class:two={group.id === 'menu-you' && group.links.length > 2}>
				{#each group.links as link (link.href)}
					<li>
						<a href={link.href} rel={link.external ? 'external noopener' : undefined} data-sveltekit-preload-data={link.noPreload ? 'off' : undefined}
							>{link.name}<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"
								><path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round" /></svg
							></a
						>
					</li>
				{/each}
			</ul>
		</section>
	{/each}
	{#if unread !== null}
		<form method="post" action="/logout">
			<button>{ja.watashi.logout}</button>
		</form>
	{/if}
</main>

<style>
	main {
		padding-top: 0.75rem;
	}

	h1 {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: 0;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	/* 幅390px・高さ844px の1画面目に「お問い合わせ」の行までが入る間隔（基準9の「送らない」） */
	section {
		margin-bottom: 1rem;
	}

	h2 {
		margin: 0;
		padding-bottom: 0.25rem;
		border-bottom: 1px solid var(--color-divider);
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* 運営・議員の人は「あなた」の行が増えるので、2列にして、下の組の位置を変えない */
	.two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		column-gap: 1.5rem;
	}

	a {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		min-height: var(--tap-min);
		color: var(--color-text);
		text-decoration: none;
	}

	a:hover {
		text-decoration: underline;
	}

	svg {
		flex: none;
		color: var(--color-text-sub);
	}

	form {
		margin: 1.5rem 0 0;
	}

	button {
		width: 100%;
		min-height: var(--tap-min);
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-m);
		background: var(--color-bg);
		color: var(--color-text);
		font: inherit;
		cursor: pointer;
	}

	@media (min-width: 64rem) {
		main {
			padding-top: 2rem;
		}

		h1 {
			position: static;
			width: auto;
			height: auto;
			margin: 0 0 1rem;
			clip-path: none;
			font-size: var(--font-size-page-title);
		}
	}
</style>
