<script lang="ts">
	// 運営が関わった法案の「名前に問題がある」の通報（Issue #290。設計書 docs/spec/290.md の Q）。法案の操作は出さない
	import { ja } from '../copy/ja';
	import type { NameReport } from '../server/name-staff';
	import NameResetLink from './NameResetLink.svelte';

	let { rows }: { rows: NameReport[] } = $props();
	const t = ja.names.staff;
</script>

{#if rows.length}
	<section aria-labelledby="name-reports-heading">
		<h2 id="name-reports-heading">{t.asideHeading}</h2>
		<p>{t.asideLead}</p>
		{#each rows as row (`${row.kind}-${row.id}`)}
			<article>
				<h3><a href="/houan/{row.billId}">{row.title}</a></h3>
				<p>{t.sources[row.kind]}・{t.asideCount(row.count)}</p>
				<NameResetLink kind={row.kind} id={row.id} />
			</article>
		{/each}
	</section>
{/if}

<style>
	h2 {
		font-size: var(--font-size-heading);
	}

	h3 {
		margin: 0;
		font-size: var(--font-size-body);
		overflow-wrap: anywhere;
	}

	article {
		padding: 0.75rem 0;
		border-top: 1px solid var(--color-divider);
	}
</style>
