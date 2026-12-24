<script lang="ts">
	// 質疑・修正案を書けない時期に、いつ書けるか（書けたか）と、いまできることを出す（Issue #295）
	import { ja } from '../copy/ja';
	import type { Session } from '../domain/session';
	import PeriodGuide from './PeriodGuide.svelte';

	let { kind, closed }: { kind: 'question' | 'amendment'; closed: { session: Session; current: Session; ended: boolean } } = $props();
</script>

<div>
	<p>{ja.period.window(kind, closed.session, closed.ended)}</p>
	<PeriodGuide session={closed.current} />
</div>

<style>
	p {
		margin: 0;
	}
</style>
