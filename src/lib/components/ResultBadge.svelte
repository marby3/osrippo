<script lang="ts">
	// 結果の札（Issue #366）：可決＝青の塗り、否決＝橙の塗りに斜線、廃案＝灰の枠。どの画面でも同じ形で出す
	import { ja } from '#lib/copy/ja.ts';
	import type { BillOutcome } from '#lib/domain/votes.ts';

	let { outcome }: { outcome: BillOutcome } = $props();
</script>

<span class="badge {outcome}" data-result={outcome}>{ja.result.words[outcome]}</span>

<style>
	.badge {
		display: inline-block;
		padding: 0 0.5rem;
		border: 1px solid;
		border-radius: var(--radius-s);
		font-size: var(--font-size-min);
		font-weight: bold;
		white-space: nowrap;
	}

	.passed {
		border-color: var(--color-support);
		background: var(--color-support);
		color: var(--color-bg);
	}

	/* 斜線は、結果のページの棒の反対と同じ */
	.rejected {
		border-color: var(--color-oppose);
		background: var(--color-oppose) repeating-linear-gradient(135deg, var(--color-oppose) 0 6px, var(--color-del-text) 6px 12px);
		background-origin: border-box;
		color: var(--color-bg);
	}

	.lapsed {
		border-color: var(--color-text-sub);
		color: var(--color-text-sub);
	}
</style>
