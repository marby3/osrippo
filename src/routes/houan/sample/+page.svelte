<script lang="ts">
	// 法案のサンプル（Issue #295）。変えるのは実在しない法律
	import SampleChanges from '#lib/components/SampleChanges.svelte';
	import SamplePage from '#lib/components/SamplePage.svelte';
	import { ja } from '#lib/copy/ja.ts';

	const s = ja.sample.bill;
</script>

<SamplePage kind="bill" title={s.title}>
	<h2>{ja.bill.page.summaryHeading}</h2>
	<ol>
		{#each s.summary as line (line)}<li>{line}</li>{/each}
	</ol>
	<h2>{s.changesHeading}</h2>
	<p class="explain">{s.changesNote}</p>
	<SampleChanges />
	<h2>{ja.bill.page.affected}</h2>
	<p>{ja.sample.issue.affected}</p>
	<h2>{ja.bill.page.sideEffects}</h2>
	<p>{s.sideEffects}</p>
	<h2>{ja.bill.write.solutions}</h2>
	<p>{ja.sample.issue.solution}</p>
	<p class="explain">{s.next}</p>
</SamplePage>

<style>
	ol {
		margin: 0.25rem 0;
		padding-left: 1.5rem;
	}
</style>
