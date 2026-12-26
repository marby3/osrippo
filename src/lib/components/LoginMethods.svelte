<script lang="ts">
	// ログイン方法の一覧と「足す」（Issue #269）。「わたしの記録」と「はじめの設定」（Issue #349）で使う
	import { ja } from '../copy/ja';
	import type { Provider } from '../domain/auth';
	import { PROVIDER_LOGOS } from '../providers';

	let {
		login,
		suspended,
		query = ''
	}: {
		login: { using: Provider[]; addable: Provider[]; fresh: boolean };
		suspended: boolean;
		/** 送ったあとも残す検索文字列（"&next=…"） */
		query?: string;
	} = $props();
	const t = ja.watashi.login;
</script>

<!-- ログイン方法の名前。ロゴは飾り（読み上げは名前だけ） -->
{#snippet providerName(p: Provider)}
	<span class="provider"><span class="logo">{#if PROVIDER_LOGOS[p]}<img src={PROVIDER_LOGOS[p]} alt="" />{/if}</span>{ja.login.providers[p]}</span>
{/snippet}

<p class="sub">{t.lead}</p>
<form method="post" action="?/tasu{query}">
	<ul>
		{#each login.using as p (p)}<li>{@render providerName(p)}<span class="meta">{t.using}</span></li>{/each}
		{#each login.addable as p (p)}
			<li>{@render providerName(p)}{#if login.fresh && !suspended}<button name="provider" value={p} aria-label={t.addName(ja.login.providers[p])}>{t.add}</button>{/if}</li>
		{/each}
	</ul>
</form>
{#if login.addable.length && suspended}<p class="sub">{t.stopped}</p>
{:else if login.addable.length && !login.fresh}<p class="sub">{t.stale}</p>{/if}
<p class="sub">{t.noRemove}<a href="/toiawase">{t.unknown}</a></p>

<style>
	ul {
		margin: 0.5rem 0;
		padding: 0;
		list-style: none;
	}

	li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		min-height: var(--tap-min);
		padding: 0.25rem 0;
		border-bottom: 1px solid var(--color-divider);
	}

	button {
		min-height: var(--tap-min);
		padding: 0 1rem;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-m);
		background: var(--color-bg);
		color: var(--color-text);
		font: inherit;
	}

	/* 文字を大きくしても、ボタンの中では折らない */
	li > button,
	li > .meta {
		flex: none;
	}

	.provider {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}

	/* ロゴの幅が違っても、名前の頭をそろえる。大きさは文字に合わせる */
	.logo {
		display: flex;
		justify-content: center;
		width: 2.25em;
		flex: none;
	}

	.logo img {
		width: auto;
		height: 1.25em;
	}

	.sub,
	.meta {
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}
</style>
