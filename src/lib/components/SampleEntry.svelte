<script lang="ts">
	// サンプルへの入口（Issue #295）。本物の行と見分けられるよう、札と点線の枠にする
	import { ja } from '../copy/ja';

	let { kind }: { kind: 'issue' | 'bill' | 'vote' } = $props();
</script>

<aside data-sample-entry aria-label={ja.sample.badge}>
	<span class="badge">{ja.sample.badge}</span>
	<a href={ja.sample.steps[kind].href}>{ja.sample.entry[kind]}</a>
	<p>{ja.sample.notice}</p>
</aside>

<style>
	aside {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 0.75rem;
		margin: 1.5rem 0;
		padding: 0.75rem 1rem;
		border: 2px dashed var(--color-input-border);
		border-radius: var(--radius-l);
	}

	.badge {
		padding: 0.125rem 0.5rem;
		border-radius: var(--radius-s);
		background: var(--color-caution-bg);
		color: var(--color-caution);
		font-size: var(--font-size-sub);
		font-weight: bold;
	}

	a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
	}

	p {
		width: 100%;
		margin: 0;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}
</style>
