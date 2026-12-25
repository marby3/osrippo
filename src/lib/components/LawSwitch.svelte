<script lang="ts">
	// 同じ法律の3つの見方のタブ：現実の法律／改正で変わったところ／IF法律（Issue #310）。いまのページは、太い線と aria-current でも示す
	import { ja } from '../copy/ja';

	let { lawId, current }: { lawId: string; current: 'real' | 'compare' | 'if' } = $props();
	const on = (key: typeof current) => (current === key ? 'page' : undefined);
</script>

<nav class="switch" aria-label={ja.ifLaw.switchLabel}>
	<a href="/hourei/{lawId}" aria-current={on('real')}>{ja.ifLaw.real}</a>
	<a href="/hourei/{lawId}/hikaku" aria-current={on('compare')}><span class="long">{ja.law.compareLink}</span><span class="short">{ja.law.compareShort}</span></a>
	<a href="/if/hourei/{lawId}" class="if" aria-current={on('if')}>{ja.ifLaw.ifWorld}</a>
</nav>

<style>
	.switch {
		display: flex;
		gap: 0.25rem;
		margin-bottom: 1rem;
		border-bottom: 1px solid var(--color-input-border);
	}

	a {
		display: grid;
		place-items: center;
		min-height: var(--tap-min);
		padding: 0 0.5rem;
		border-bottom: 4px solid transparent;
		color: var(--color-text-sub);
		font-weight: bold;
		text-align: center;
		text-decoration: none;
	}

	a.if {
		color: var(--color-if);
	}

	a[aria-current='page'] {
		border-bottom-color: var(--color-base);
		color: var(--color-base);
	}

	a.if[aria-current='page'] {
		border-bottom-color: var(--color-if);
		color: var(--color-if);
	}

	.long {
		display: none;
	}

	@media (min-width: 64rem) {
		a {
			padding: 0 1.25rem;
		}

		.long {
			display: inline;
		}

		.short {
			display: none;
		}
	}
</style>
