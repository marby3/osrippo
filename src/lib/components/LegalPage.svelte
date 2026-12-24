<script lang="ts">
	// 利用規約とプライバシーポリシーのページ（Issue #291）。文は copy/kiyaku.ts・copy/privacy.ts
	import { ja } from '#lib/copy/ja.ts';
	import type { LegalDocument } from '#lib/copy/legal.ts';

	let { heading, text }: { heading: string; text: LegalDocument } = $props();
	const t = ja.agreement;
</script>

<svelte:head>
	<title>{t.pageTitle(heading)}</title>
</svelte:head>

<main class="frame">
	<h1>{heading}</h1>
	{#each text.lead as line}<p>{line}</p>{/each}
	{#each text.sections as section (section.heading)}
		<section>
			<h2>{section.heading}</h2>
			{#each section.blocks as block}
				{#if 'label' in block}<h3>{block.label}</h3>
				{:else if 'p' in block}<p>{block.p}</p>
				{:else if 'ol' in block}<ol>{#each block.ol as item}<li>{item}</li>{/each}</ol>
				{:else if 'ul' in block}<ul>{#each block.ul as item}<li>{item}</li>{/each}</ul>
				{:else}
					<table>
						<thead><tr>{#each block.head as cell}<th scope="col">{cell}</th>{/each}</tr></thead>
						<tbody>{#each block.rows as row}<tr>{#each row as cell}<td>{cell}</td>{/each}</tr>{/each}</tbody>
					</table>
				{/if}
			{/each}
		</section>
	{/each}
	<p class="date">{t.enactedOn}</p>
	<p><a href="/toiawase">{t.contact}</a></p>
</main>

<style>
	main {
		max-width: 40rem;
		padding-top: 1.5rem;
		padding-bottom: 2rem;
	}

	h1 {
		margin: 0 0 0.75rem;
		font-size: var(--font-size-page-title);
	}

	h2 {
		margin: 2rem 0 0.5rem;
		font-size: var(--font-size-heading);
	}

	h3 {
		margin: 1rem 0 0.25rem;
		font-size: var(--font-size-body);
	}

	p {
		margin: 0 0 0.75rem;
	}

	ol,
	ul {
		display: grid;
		gap: 0.5rem;
		margin: 0 0 0.75rem;
		padding-left: 1.5rem;
	}

	table {
		width: 100%;
		margin-bottom: 0.75rem;
		border-collapse: collapse;
		font-size: var(--font-size-sub);
	}

	th,
	td {
		padding: 0.5rem;
		border: 1px solid var(--color-divider);
		text-align: left;
		vertical-align: top;
		overflow-wrap: anywhere;
	}

	th {
		background: var(--color-surface);
	}

	.date {
		margin-top: 2rem;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
	}
</style>
