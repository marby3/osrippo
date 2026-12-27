<script lang="ts">
	// 本則だけを載せていることの断りと、附則と別表のページへのリンク（Issue #229）。まだ取り込んでいない法律では、あるとは言い切らない。
	// IF世界のページは架空の法令なので、原文へは直に送らず、ページの上の切り替えを案内する
	import { ja } from '#lib/copy/ja.ts';
	import { egovLawUrl } from '#lib/domain/law/display.ts';

	let {
		lawId,
		world = 'real',
		extras = null
	}: { lawId: string; world?: 'real' | 'if'; extras?: { appdx: number; suppl: number } | null } = $props();
	const some = $derived(extras !== null && extras.appdx + extras.suppl > 0);
</script>

<p class="scope">
	{#if world === 'if'}
		{ja.law.mainOnly.ifLead}
	{:else}
		{extras === null ? ja.law.mainOnly.lead : some ? ja.law.mainOnly.leadWithExtras(extras.appdx, extras.suppl) : ja.law.mainOnly.leadNoExtras}<a href={egovLawUrl(lawId)}>{ja.law.mainOnly.link}</a>
	{/if}
</p>
{#if world === 'real' && extras && some}<p class="scope"><a href="/hourei/{lawId}/fusoku">{ja.law.extras.open(extras.appdx, extras.suppl)}</a></p>{/if}

<style>
	.scope {
		margin: 0.5rem 0 0;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}
</style>
