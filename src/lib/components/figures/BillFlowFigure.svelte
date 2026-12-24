<script lang="ts">
	// 法案の書き方「法案ができるまで」の図（Issue #225、#280）：
	// いつでも進められる4つ → 提出者が発議する → 日付で進む1か月の会期 → 可決か、否決・廃案
	import { ja } from '#lib/copy/ja.ts';
	import Arrow from './Arrow.svelte';
	import Figure from './Figure.svelte';
	import IfLaw from './IfLaw.svelte';
	import NodeRow from './NodeRow.svelte';
	import SessionBand from './SessionBand.svelte';

	type Days = { proposeUntil: number; deliberation: number; discussUntil: number; vote: number };
	let { days }: { days: Days } = $props();
	const t = ja.figures.billFlow;
</script>

<Figure label={t.label(days)}>
	<p class="heading">{t.anytime}</p>
	<NodeRow nodes={t.nodes} />
	<div class="down"><Arrow down /><span>{t.ready}</span></div>
	<div class="action">
		<span class="title">{t.propose}</span>
		<span>{t.proposeNote(days.proposeUntil)}</span>
	</div>
	<div class="down"><Arrow down /></div>
	<p class="heading">{t.session}</p>
	<p class="auto">{t.auto}</p>
	<SessionBand {days} heading={false} notes={t.segmentNotes} />
	<!-- 出口は採決からつながる（矢印が発議の真下に来ても、発議の結果と読ませない） -->
	<p class="heading result">{t.result}</p>
	<div class="exits" data-boxes>
		<div class="exit" data-exit>
			<div class="down"><Arrow down /><span>{t.passed}</span></div>
			<IfLaw title={t.ifLaw} fictional={t.fictional} />
		</div>
		<div class="exit" data-exit>
			<div class="down"><Arrow down /><span>{t.failed}</span></div>
			<div class="retry" data-box>{t.retry}</div>
		</div>
	</div>
</Figure>

<style>
	.heading {
		margin: 0 0 0.5rem;
		color: var(--color-text-sub);
		font-weight: bold;
	}

	.result {
		margin: 0.75rem 0 0;
		text-align: center;
	}

	.auto {
		margin: 0 0 0.5rem;
	}

	.down {
		display: flex;
		gap: 0.25rem;
		align-items: center;
		justify-content: center;
		margin: 0.5rem 0;
		color: var(--color-text-sub);
	}

	/* 人が押すところ：会期の帯の区切りと同じ太い線で、いつでもの箱と分ける */
	.action {
		display: flex;
		flex-direction: column;
		align-items: center;
		max-width: 24rem;
		margin: 0 auto;
		padding: 0.625rem 0.5rem;
		border: 2px solid var(--color-base);
		border-radius: var(--radius-m);
		background: var(--color-bg);
		text-align: center;
	}

	.title {
		font-size: var(--font-size-body);
		font-weight: bold;
	}

	.exits {
		display: grid;
		grid-template-rows: auto 1fr;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		column-gap: 0.5rem;
	}

	/* 2つの出口の箱の、上の端と高さをそろえる（上の文が片方だけ折り返しても） */
	.exit {
		display: grid;
		grid-row: span 2;
		grid-template-rows: subgrid;
		min-width: 0;
	}

	.retry {
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0.625rem 0.5rem;
		box-sizing: border-box;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-m);
		background: var(--color-bg);
		text-align: center;
	}
</style>
