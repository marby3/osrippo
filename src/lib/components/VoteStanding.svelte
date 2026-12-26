<script lang="ts">
	// 自分の票がどう数えられるかの案内（Issue #70 基準7）。採決の一覧・ホーム・投票の画面で共通。
	// 参考の票の説明の全文は、採決の一覧だけに出す。ほかは「参考の票」の札にし、「くわしく」を押すとその場で開く（brief。Issue #365）
	import { page } from '$app/state';
	import { ja } from '../copy/ja';

	let { eligible, total, done, brief = false }: { eligible: boolean; total: number; done: number; brief?: boolean } = $props();
	const parts = $derived(total === 0 ? ja.vote.noAssignment() : done < total ? ja.vote.pending(total) : ja.vote.finished());
	const reference = $derived(page.data.launch ? ja.vote.launchReference : ja.vote.reference);
</script>

{#if eligible}
	<p>{parts[0]}<strong>{parts[1]}</strong>{parts[2]}</p>
{:else if brief}
	<details>
		<summary><span class="badge">{ja.vote.referenceBadge}</span><span class="more">{ja.vote.referenceMore}</span></summary>
		<p>{reference}</p>
	</details>
{:else}
	<p>{reference}</p>
{/if}

<style>
	p {
		margin: 0;
		overflow-wrap: anywhere;
	}

	summary {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		width: fit-content;
		min-height: var(--tap-min);
		list-style: none;
		cursor: pointer;
	}

	summary::-webkit-details-marker {
		display: none;
	}

	.badge {
		padding: 0 0.5rem;
		border: 1px solid var(--color-text);
		border-radius: var(--radius-s);
		font-size: var(--font-size-min);
		font-weight: bold;
	}

	.more {
		color: var(--color-link);
		font-size: var(--font-size-sub);
		text-decoration: underline;
	}
</style>
