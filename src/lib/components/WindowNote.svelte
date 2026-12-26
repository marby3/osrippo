<script lang="ts">
	// 質疑・修正案を書けない時期に、いつ書けるか（書けたか）を出す（Issue #295・#365）
	import { ja } from '../copy/ja';
	import type { Session } from '../domain/session';

	let { kind, closed }: { kind: 'question' | 'amendment'; closed: { session: Session; ended: boolean } } = $props();
</script>

<p>{ja.period.window(kind, closed.session, closed.ended)}</p>

<style>
	p {
		margin: 0;
	}
</style>
