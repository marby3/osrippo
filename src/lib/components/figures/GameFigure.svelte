<script lang="ts">
	// 遊び方 1 / 5 の図（Issue #294）：困りごと → 法案 → 話し合い → 投票
	import { ja } from '#lib/copy/ja.ts';
	import Figure from './Figure.svelte';
	import NodeRow from './NodeRow.svelte';

	const t = ja.figures.game;
</script>

<Figure label={t.label}>
	<NodeRow nodes={t.nodes} />
</Figure>
