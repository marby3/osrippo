<script lang="ts">
	// 課題のサンプル（Issue #295）
	import SamplePage from '#lib/components/SamplePage.svelte';
	import { ja } from '#lib/copy/ja.ts';

	const s = ja.sample.issue;
</script>

<SamplePage kind="issue" title={s.title}>
	<h2>{ja.issue.affected}</h2>
	<p>{s.affected}</p>
	<h2>{ja.issue.example}</h2>
	<p>{s.example}</p>
	<p class="explain">{s.supportNote}</p>
	<h2>{ja.issue.solutions}</h2>
	<p>{s.solution}</p>
	<p class="explain">{s.solutionNote}</p>
</SamplePage>
