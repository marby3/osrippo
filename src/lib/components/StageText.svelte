<script lang="ts">
	// 法案の段階。可決・否決・廃案は札、ほかは文字（Issue #366）。言葉は一覧と詳細で違うので、渡してもらう
	import { BILL_OUTCOMES, type BillOutcome, type BillStage } from '#lib/domain/votes.ts';
	import ResultBadge from './ResultBadge.svelte';

	let { stage, words }: { stage: BillStage; words: Record<BillStage, string> } = $props();
	const outcome = $derived(BILL_OUTCOMES.find((o): o is BillOutcome => o === stage));
</script>

{#if outcome}<ResultBadge {outcome} />{:else}{words[stage]}{/if}
