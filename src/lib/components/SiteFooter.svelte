<script lang="ts">
	// フッター（Issue #291 基準7）。リンクは「きまり」と「このサイト」の2組。PC は横に並べ、スマホは組ごとに折り返す
	import { ja } from '#lib/copy/ja.ts';
	import { RULE_LINKS, SITE_LINKS } from '#lib/menu.ts';

	const groups = [
		{ id: 'footer-rules', heading: ja.footer.rules, links: RULE_LINKS },
		{ id: 'footer-site', heading: ja.footer.site, links: SITE_LINKS }
	];
</script>

<footer>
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
	</div>
</footer>

<style>
	footer {
		margin-top: 2rem;
		padding: 1rem 0;
		border-top: 1px solid var(--color-divider);
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	.groups {
		display: grid;
		gap: 0.5rem;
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
		margin: 0.5rem 0 0;
	}

	@media (min-width: 64rem) {
		.groups {
			display: flex;
			justify-content: space-between;
		}
	}
</style>
