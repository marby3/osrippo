<script lang="ts">
	// 会期のリプレイの、IF法律の節の帯（Tokens の紫の斜線。Issue #170）。スマホは短く、PC は長く書く。
	// ページ全体の印は、ヘッダーの中に出す（SiteHeader.svelte。Issue #293）
	import { ja } from '../copy/ja';

	let { short, long }: { short: string; long: string } = $props();
</script>

<div class="band" data-if-band>
	<span class="label">{ja.ifBand.label}</span>
	<span class="short">{short}</span>
	<span class="long">{long}</span>
</div>

<style>
	.band {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		justify-content: center;
		min-height: 2.75rem;
		padding: 0.5rem 1rem;
		background-image: var(--pattern-if);
		color: var(--color-bg);
		font-size: var(--font-size-sub);
		font-weight: bold;
	}

	.label {
		padding: 0 0.5rem;
		border: 1px solid var(--color-bg);
		border-radius: var(--radius-s);
		white-space: nowrap;
	}

	.long {
		display: none;
	}

	@media (min-width: 64rem) {
		.short {
			display: none;
		}

		.long {
			display: inline;
		}
	}
</style>
