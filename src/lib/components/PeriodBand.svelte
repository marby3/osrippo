<script lang="ts">
	// いまの時期の1行の帯（Issue #365）。課題と法案の一覧の上に出す。リンクは、その画面でいまできること1つだけ
	import { ja } from '../copy/ja';
	import type { Session } from '../domain/session';

	let { session, link }: { session: Session; link?: { href: string; label: string } } = $props();
	const now = $derived(ja.period.now(session));
</script>

<section aria-label={ja.period.label}>
	<p><strong>{now[0]}</strong>{now[1]}</p>
	{#if link}<a href={link.href}>{link.label}</a>{/if}
</section>

<style>
	/* スマホは画面の左右の端まで（SpIssues・SpBills）、PC は角の丸い帯（PcIssues・PcBills） */
	section {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		column-gap: 0.5rem;
		margin: 0 -1rem;
		padding: 0 1rem;
		background: var(--color-surface);
		font-size: var(--font-size-sub);
	}

	p {
		margin: 0.375rem 0;
	}

	a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
	}

	@media (min-width: 64rem) {
		section {
			margin: 1rem 0;
			border-radius: var(--radius-m);
		}
	}
</style>
