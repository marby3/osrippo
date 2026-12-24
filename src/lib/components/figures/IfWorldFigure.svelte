<script lang="ts">
	// 遊び方 5 / 5 の図（Issue #225）：可決 → IF世界の法律は変わる／現実の法律は変わらない（2本の道）
	import { ja } from '#lib/copy/ja.ts';
	import Arrow from './Arrow.svelte';
	import Figure from './Figure.svelte';
	import FigureIcon from './FigureIcon.svelte';
	import IfLaw from './IfLaw.svelte';

	const t = ja.figures.ifWorld;
</script>

<Figure label={t.label}>
	<div class="passed">
		<span class="icon"><FigureIcon name="vote" /></span>
		<span>{t.passed}</span>
	</div>
	<div class="lanes" data-boxes>
		<div class="lane">
			<span class="way" data-lane-mark><Arrow down /></span>
			<IfLaw title={t.ifLaw} fictional={t.fictional} note={t.changes} />
		</div>
		<div class="lane">
			<!-- 現実の側は、点線の道の先に×（届かない） -->
			<span class="way" data-lane-mark>
				<svg class="blocked" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
					<path class="road" d="M12 2v7" />
					<path d="M7 12l10 10M17 12L7 22" />
				</svg>
			</span>
			<div class="real" data-lane="real" data-box>
				<span class="title">{t.realLaw}</span>
				<span class="note">{t.unchanged}</span>
			</div>
		</div>
	</div>
</Figure>

<style>
	.passed {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		justify-content: center;
		width: fit-content;
		margin: 0 auto;
		padding: 0.5rem 1rem;
		border: 2px solid var(--color-base);
		border-radius: var(--radius-m);
		background: var(--color-bg);
		font-size: var(--font-size-body);
		font-weight: bold;
	}

	.icon {
		color: var(--color-base);
	}

	.lanes {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.75rem;
	}

	/* 2つの箱は同じ大きさ（Issue #294）。上の印は決まった高さ、残りを箱が埋める */
	.lane {
		display: grid;
		grid-template-rows: 1.5rem 1fr;
		gap: 0.375rem;
		padding-top: 0.375rem;
	}

	.way {
		justify-self: center;
		width: 1.5rem;
		height: 1.5rem;
	}

	.blocked {
		display: block;
		width: 1.5rem;
		height: 1.5rem;
		color: var(--color-text-sub);
		stroke-width: 2;
		stroke-linecap: round;
	}

	.road {
		stroke-dasharray: 2 3;
	}

	.way :global(.arrow) {
		display: block;
		width: 1.5rem;
		height: 1.5rem;
	}

	.real {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		align-items: center;
		justify-content: center;
		box-sizing: border-box;
		padding: 0.625rem 0.5rem;
		border: 2px solid var(--color-input-border);
		border-radius: var(--radius-m);
		background: var(--color-bg);
		text-align: center;
		overflow-wrap: anywhere;
	}

	.title {
		font-size: var(--font-size-body);
		font-weight: bold;
	}
</style>
