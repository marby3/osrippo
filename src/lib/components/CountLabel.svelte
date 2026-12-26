<script lang="ts">
	// 「わかる 11」の数（Issue #366）。数字を太く大きく、ラベルを小さい灰色に。押せるボタンに見えないよう、枠や地は付けない
	let { label, count }: { label: string; count: number } = $props();
</script>

<span class="count"><span class="label">{label}</span> <b>{count}</b></span>

<style>
	.count {
		white-space: nowrap;
	}

	.label {
		color: var(--color-text-sub);
		font-size: var(--font-size-min);
	}

	b {
		font-size: var(--font-size-heading);
		font-variant-numeric: tabular-nums;
	}
</style>
