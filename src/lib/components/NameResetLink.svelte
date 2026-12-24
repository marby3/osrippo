<script lang="ts">
	// 運営の「名前を戻す」への入口（Issue #290 基準7）。名前が公開で出ている所からだけ開く（docs/spec/290.md の P）。運営かどうかは、呼ぶ側が見る
	import { ja } from '../copy/ja';
	import { parseNameSource } from '../domain/names';

	let { kind, id }: { kind: string; id: number } = $props();
</script>

{#if parseNameSource(kind)}<p><a href="/kanri/namae?kind={kind}&id={id}">{ja.names.staff.link}</a></p>{/if}
