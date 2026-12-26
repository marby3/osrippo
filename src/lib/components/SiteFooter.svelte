<script lang="ts">
	// フッター（Issue #291 基準7・#365）。PC は3組を横に並べ、スマホは見出しなしの2つのリンクだけにする（PcFooter・SpFooter）。
	// スマホのほかのリンクは、メニューの画面にある
	import { ja } from '#lib/copy/ja.ts';
	import { OTHER_LINKS, RULE_LINKS, SITE_LINKS } from '#lib/menu.ts';

	/** hideOnSp：スマホでは出さない（書く画面） */
	let { hideOnSp = false }: { hideOnSp?: boolean } = $props();

	const groups = [
		{ id: 'footer-rules', heading: ja.footer.rules, links: RULE_LINKS },
		{ id: 'footer-site', heading: ja.footer.site, links: SITE_LINKS },
		{ id: 'footer-others', heading: ja.footer.others, links: OTHER_LINKS }
	];
</script>

<footer class:hide-on-sp={hideOnSp}>
	<div class="frame">
		<div class="groups">
			{#each groups as group (group.id)}
				<nav aria-labelledby={group.id}>
					<h2 id={group.id}>{group.heading}</h2>
					<ul>
						{#each group.links as link (link.href)}
							<li><a href={link.href} rel={link.external ? 'external noopener' : undefined}>{link.name}</a></li>
						{/each}
					</ul>
				</nav>
			{/each}
		</div>
		<p>{ja.unofficial}</p>
		<ul class="sp">
			<li><a href="/menu#menu-rules">{ja.footer.rules}</a></li>
			<li><a href="/toiawase" aria-label={ja.contact.footerLink}>{ja.footer.contactShort}</a></li>
		</ul>
	</div>
</footer>

<style>
	footer {
		margin-top: 2rem;
		padding: 0.75rem 0 0.25rem;
		border-top: 1px solid var(--color-divider);
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	.groups {
		display: none;
	}

	h2 {
		margin: 0;
		color: var(--color-text);
		font-size: var(--font-size-sub);
	}

	ul {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.25rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
	}

	p {
		margin: 0;
	}

	@media (max-width: 63.99rem) {
		.hide-on-sp {
			display: none;
		}
	}

	@media (min-width: 64rem) {
		footer {
			padding: 1rem 0;
		}

		.groups {
			display: flex;
			justify-content: space-between;
			gap: 1.25rem;
		}

		p {
			margin-top: 0.5rem;
		}

		.sp {
			display: none;
		}
	}
</style>
