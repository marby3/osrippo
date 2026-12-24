<script lang="ts">
	// 法律のあらましと、疑問から条へ（Issue #256。設計書 docs/spec/256.md）。スマホは目次と条の上、PC は目次の右の、条と同じ列に置く。
	// 開け閉めは details なので、スクリプトがなくても開き、読み上げにも伝わる。条へのリンクは目次と同じ形（#jo-N）
	import { snapshot } from '$app/navigation';
	import { ja } from '#lib/copy/ja.ts';
	import type { GuideView } from '#lib/domain/law/guide.ts';

	let { guide }: { guide: GuideView } = $props();

	/** 別のページから戻ったとき、開いた形を戻す（閉じると、下の条が上がって、読んでいた所がずれる） */
	let root: HTMLElement;
	const toggles = () => [...root.querySelectorAll('details')];
	snapshot({
		id: 'law-guide',
		capture: () => toggles().map((d) => d.open),
		restore: (open) => {
			const y = scrollY;
			toggles().forEach((d, i) => (d.open = open[i] ?? false));
			// 開いて下の条が下がった分を、ブラウザが自分で送って打ち消すので、元に戻す
			scrollTo({ top: y, behavior: 'instant' });
		}
	});
</script>

<section bind:this={root} class="guide" aria-labelledby="aramashi">
	<h2 id="aramashi">{ja.lawGuide.heading}</h2>
	{#if guide.about.length}
		<dl>
			{#each guide.about as a (a.key)}
				<dt>{ja.lawGuide[a.key]}</dt>
				<dd>{a.text}{#if a.stale}<span class="stale">{ja.lawGuide.stale}</span>{/if}</dd>
			{/each}
		</dl>
	{/if}
	{#if guide.chapters.length}
		<details>
			<summary>{ja.lawGuide.chapters}</summary>
			<dl class="chapters">
				{#each guide.chapters as c (c.title)}
					<dt><a href="#jo-{c.first}">{c.title}</a></dt>
					<dd>{c.text}{#if c.stale}<span class="stale">{ja.lawGuide.staleChapter}</span>{/if}</dd>
				{/each}
			</dl>
		</details>
	{/if}

	{#if guide.questions.length}
		<!-- スマホで画面1つに収まるよう、一覧もたたむ -->
		<details>
			<summary>{ja.lawGuide.questions(guide.questions.length)}</summary>
			<div class="questions">
				{#each guide.questions as q (q.q)}
					<details>
						<summary>{q.q}</summary>
						<p>{q.a}</p>
						{#if q.stale}<p class="stale">{ja.lawGuide.stale}</p>{/if}
						<ul aria-label={ja.lawGuide.articles}>
							{#each q.articles as a (a.num)}
								<li><a href="#jo-{a.num}">{a.label}{a.caption}</a></li>
							{/each}
						</ul>
					</details>
				{/each}
			</div>
		</details>
	{/if}
	<p class="note">{ja.lawGuide.note(guide.checkedOn)}</p>
</section>

<style>
	.guide {
		margin-bottom: 1.5rem;
		padding: 1rem;
		border-radius: var(--radius-l);
		background: var(--color-surface);
	}

	h2 {
		margin: 0 0 0.5rem;
		font-size: var(--font-size-heading);
	}

	dl,
	dd {
		margin: 0;
	}

	dt {
		font-weight: bold;
	}

	dd {
		margin-bottom: 0.75rem;
	}

	/* 押せる高さをとる。開いたかどうかは、ブラウザの三角の印で分かる */
	summary {
		padding: 0.5rem 0;
		min-height: calc(var(--tap-min) - 1rem);
		color: var(--color-link);
		cursor: pointer;
	}

	/* 中の疑問だと分かるように、少し下げる */
	.questions {
		margin: 0 0 0.75rem 1rem;
	}

	.questions details {
		border-top: 1px solid var(--color-divider);
	}

	.questions details:last-child {
		border-bottom: 1px solid var(--color-divider);
	}

	details p {
		margin: 0 0 0.5rem;
	}

	ul {
		margin: 0 0 0.75rem;
		padding: 0;
		list-style: none;
	}

	li a,
	.chapters a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
	}

	.stale {
		display: block;
		color: var(--color-caution);
		font-size: var(--font-size-sub);
		font-weight: bold;
	}

	/* 閉じた答えは紙に出ず、疑問だけが並ぶので、印刷では条文だけにする */
	@media print {
		.guide {
			display: none;
		}
	}

	.note {
		margin: 0.75rem 0 0;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}
</style>
