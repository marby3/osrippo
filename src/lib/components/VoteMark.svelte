<script lang="ts">
	// 賛成・反対・棄権の色の四角（Issue #366）。文字のとなりに置く。塗りは base.css の .vote-*
	import type { VoteChoice } from '#lib/domain/votes.ts';

	let { choice }: { choice: VoteChoice } = $props();
</script>

<span class="mark vote-{choice}" data-vote-mark aria-hidden="true"></span>

<style>
	.mark {
		display: inline-block;
		flex: none;
		width: 0.75rem;
		height: 0.75rem;
		border: 1px solid var(--color-text);
		vertical-align: -0.0625rem;
	}
</style>
