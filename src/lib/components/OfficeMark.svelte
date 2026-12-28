<script lang="ts">
	// 運営が用意した課題の札（Issue #399）。参加者の課題と、文字で見分けられるようにする
	import { ja } from '../copy/ja';
</script>

<span>{ja.issue.office}</span>

<style>
	span {
		display: inline-block;
		padding: 0.125rem 0.5rem;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-s);
		color: var(--color-text-sub);
		font-size: var(--font-size-min);
		font-weight: normal;
		white-space: nowrap;
	}
</style>
