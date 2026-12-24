<script lang="ts">
	// フッター（Issue #291 基準7）。リンクは「きまり」と「このサイト」の2組。PC は横に並べ、スマホは組ごとに折り返す
	import { ja } from '../copy/ja';

	const groups = [
		{ id: 'footer-rules', heading: ja.footer.rules, links: ja.agreement.docs.map((d) => ({ href: d.href, name: d.name })) },
		{
			id: 'footer-site',
			heading: ja.footer.site,
			links: [
				// 問い合わせの窓口（Issue #231 基準4）
				{ href: '/toiawase', name: ja.contact.footerLink },
				// プログラムの公開先（Issue #232 基準2。AGPL-3.0 の13条）
				{ href: ja.program.url, name: ja.program.footerLink, external: true }
			]
		}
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
							<li><a href={link.href} rel={'external' in link ? 'external noopener' : undefined}>{link.name}</a></li>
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

	@media print {
		footer nav {
			display: none;
		}
	}
</style>
