<script lang="ts">
	// 本則だけを載せていることの断り（Issue #229）。附則と別表の有無は取り込んでいないので、あるとは言い切らない。
	// IF世界のページは架空の法令なので、原文へは直に送らず、ページの上の切り替えを案内する
	import { ja } from '#lib/copy/ja.ts';
	import { egovLawUrl } from '#lib/domain/law/display.ts';

	let { lawId, count, world = 'real' }: { lawId: string; count: number; world?: 'real' | 'if' } = $props();

	/** 最初の1回で描く数（draw-rest.ts）。これより条が多いと、描き終えるまで読み上げで抜ける条がある（Issue #272。直したら断りごと消す） */
	const FIRST = 8;
</script>

<p class="scope">
	{#if world === 'if'}
		{ja.law.mainOnly.ifLead}
	{:else}
		{ja.law.mainOnly.lead}<a href={egovLawUrl(lawId)}>{ja.law.mainOnly.link}</a>
	{/if}
</p>
{#if count > FIRST}<p class="scope drawing">{ja.law.mainOnly.drawing}</p>{/if}

<style>
	.scope {
		margin: 0.5rem 0 0;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	/* 印刷では、条を遅らせない */
	@media print {
		.drawing {
			display: none;
		}
	}
</style>
