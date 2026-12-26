<script lang="ts">
	// ログイン方法を足した結果。提供元からすぐに戻ることがあるので、見出しのすぐ下に出す（docs/spec/269.md の6）
	import { onMount } from 'svelte';
	import { ja } from '../copy/ja';
	import type { Provider } from '../domain/auth';

	let { login, form }: { login: { added: Provider | null; failed: 'used' | 'other' | null }; form: object | null | undefined } = $props();
	const t = ja.watashi.login;
	// ほかの操作（名前の変更）をしたら、URL に残っている前の結果は出さない
	const error = $derived(form && 'tasuError' in form && form.tasuError ? String(form.tasuError) : !form && login.failed ? t.failed[login.failed] : null);
	const added = $derived(form ? null : login.added);
	let box = $state<HTMLElement>();
	// 開いたときからある文は、読み上げられないことがあるので、そこへ移す（ログインの画面と同じ）
	onMount(() => box?.focus());
</script>

{#if error}<p class="failed" role="alert" tabindex="-1" bind:this={box}>{error}</p>
{:else if added}<p role="status" tabindex="-1" bind:this={box}>{t.added(ja.login.providers[added])}</p>{/if}

<style>
	p {
		margin: 0;
		padding: 0.75rem 1rem;
		border: 2px solid var(--color-base);
		border-radius: var(--radius-l);
	}

	.failed {
		border-color: var(--color-caution);
		background: var(--color-caution-bg);
	}
</style>
