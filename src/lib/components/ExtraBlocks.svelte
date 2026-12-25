<script lang="ts">
	// 附則・別表・前文の中身（Issue #229、設計書 docs/spec/207.md）。表は表のまま出し、幅が足りなければ表の中だけを横に送る
	import { ja } from '../copy/ja';
	import { egovLawUrl } from '../domain/law/display';
	import type { Block } from '../domain/law/extras';
	import LawText from './LawText.svelte';

	/** lawId：省いた図の代わりに、原文へのリンクを出す法律。なければリンクは出さない（同じページの上にあるとき） */
	let { blocks, lawId }: { blocks: Block[]; lawId?: string } = $props();
</script>

{#each blocks as b, i (i)}
	{#if b.kind === 'title'}
		<h3>{b.text}</h3>
	{:else if b.kind === 'text'}
		<p style:--depth={b.depth ?? 0}>{#if b.num}<span class="num">{b.num}</span>{/if}<LawText text={b.text} /></p>
	{:else if b.kind === 'table'}
		<!-- 横に送れる所は、キーボードでも送れるようにする -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="scroll" role="region" aria-label={ja.law.extras.table} tabindex="0">
			<table>
				<tbody>
					{#each b.rows as row, r (r)}
						<tr>
							{#each row as c, n (n)}
								<svelte:element this={c.head ? 'th' : 'td'} colspan={c.cols} rowspan={c.rows}>{c.text}</svelte:element>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="omitted">{ja.law.extras.omitted}{#if lawId}<a href={egovLawUrl(lawId)}>{ja.law.extras.omittedLink}</a>{/if}</p>
	{/if}
{/each}

<style>
	h3 {
		margin: 1rem 0 0.25rem;
		font-size: var(--font-size-body);
	}

	p {
		margin: 0;
		padding-left: calc(var(--depth, 0) * 1em);
		line-height: var(--line-height-law);
		overflow-wrap: anywhere;
	}

	.num {
		margin-right: 1em;
	}

	.omitted {
		margin: 0.5rem 0;
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--color-divider);
		border-radius: var(--radius-m);
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	.scroll {
		margin: 0.5rem 0 1rem;
		overflow-x: auto;
	}

	table {
		border-collapse: collapse;
		font-size: var(--font-size-sub);
	}

	th,
	td {
		min-width: 5em;
		max-width: 28em;
		padding: 0.5rem;
		border: 1px solid var(--color-divider);
		text-align: left;
		vertical-align: top;
		white-space: pre-line;
	}

	th {
		background: var(--color-surface);
	}
</style>
