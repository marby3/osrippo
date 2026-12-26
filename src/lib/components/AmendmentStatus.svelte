<script lang="ts">
	// 修正案の結果。可決・否決は札、ほかは文字（Issue #366）
	import { ja } from '#lib/copy/ja.ts';
	import ResultBadge from './ResultBadge.svelte';

	let { status }: { status: keyof typeof ja.amendment.statuses } = $props();
</script>

{#if status === 'passed'}<ResultBadge outcome="passed" />{:else if status === 'failed'}<ResultBadge outcome="rejected" />{:else}{ja.amendment.statuses[status]}{/if}
