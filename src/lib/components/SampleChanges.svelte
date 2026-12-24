<script lang="ts">
	// サンプルの法案の変更点（Issue #295）。本物の法案と同じ部品で、削除と追加を示す
	import { ja } from '../copy/ja';
	import DiffText from './DiffText.svelte';
</script>

{#each ja.sample.bill.changes as change (change.heading)}
	<h3>{change.heading}</h3>
	<DiffText parts={change.parts} />
{/each}

<style>
	h3 {
		margin: 0.75rem 0 0;
		font-size: var(--font-size-body);
	}
</style>
