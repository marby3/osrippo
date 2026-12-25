<script lang="ts">
	// 提供元のログインのボタン（Issue #287、設計書 docs/spec/275.md「1列の形」）。形は、渡した一覧の数だけで決まる：
	// 2つまでは「〜でログイン」を縦に、3つ以上はロゴとサービス名だけで、PC は2列
	import { ja } from '../copy/ja';

	let {
		providers,
		action,
		describedby,
		disabled,
		last = null
	}: {
		providers: { key: string; name: string; logo?: string }[];
		/** そのボタンの宛先 */
		action: (key: string) => string;
		/** そのボタンの説明の id */
		describedby: (key: string) => string | undefined;
		disabled: boolean;
		/** 前回使ったもの（Issue #339） */
		last?: string | null;
	} = $props();
	const many = $derived(providers.length >= 3);
</script>

<div class="providers" class:many>
	{#each providers as p (p.key)}
		<!-- 読み上げの名前は、いつも「〜でログイン」 -->
		<button formaction={action(p.key)} {disabled} aria-describedby={[p.key === last && 'last-used', describedby(p.key)].filter(Boolean).join(' ') || undefined} aria-label={many || p.key === last ? ja.login.with(p.name) : undefined}
			>{#if p.logo}<img src={p.logo} alt="" aria-hidden="true" />{/if}<span>{many ? p.name : ja.login.with(p.name)}</span>{#if p.key === last}<span id="last-used" class="last">{ja.login.lastUsed}</span>{/if}</button
		>
	{/each}
</div>

<style>
	.providers {
		display: grid;
		gap: 0.75rem;
	}

	button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.75rem;
		min-height: var(--tap-primary);
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-l);
		background: var(--color-bg);
		color: var(--color-text);
		font: inherit;
		font-weight: bold;
	}

	/* 前回使ったもの。枠と文字で示す */
	.last {
		padding: 0 0.5rem;
		border: 1px solid currentColor;
		border-radius: var(--radius-pill);
		font-size: var(--font-size-min);
		white-space: nowrap;
	}

	button:disabled {
		opacity: 0.5;
	}

	/* ロゴは文字の大きさに合わせる（表示の設定で文字を大きくしたときも） */
	img {
		width: auto;
		height: 1.25em;
		flex: none;
	}

	@media (min-width: 64rem) {
		.many {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
