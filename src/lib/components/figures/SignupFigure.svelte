<script lang="ts">
	// ログインのはじめての方への説明の図（Issue #225）：登録の3つの手順。招待コードが要らなくなると2つ（Issue #235）
	import { ja } from '#lib/copy/ja.ts';
	import Figure from './Figure.svelte';
	import NodeRow from './NodeRow.svelte';

	let { invite, line }: { invite: boolean; line: boolean } = $props();
	const t = $derived(invite ? ja.figures.signup(line) : ja.figures.signupOpen(line));
</script>

<Figure label={t.label}>
	<NodeRow nodes={t.steps} numbered />
</Figure>
