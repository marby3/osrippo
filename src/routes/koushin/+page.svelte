<script lang="ts">
	// 更新履歴とこれからの予定（Issue #313）。文は copy/koushin.ts
	import { ja } from '#lib/copy/ja.ts';
	import { CURRENT_VERSION, PLANS, UPDATES } from '#lib/copy/koushin.ts';

	const t = ja.koushin;
	const KINDS = ['added', 'changed', 'fixed'] as const;
</script>

<svelte:head>
	<title>{t.pageTitle}</title>
</svelte:head>

{#snippet list(items: string[])}
	<ul>{#each items as item}<li>{item}</li>{/each}</ul>
{/snippet}

<main class="frame">
	<h1>{t.heading}</h1>
	<section aria-labelledby="koushin-now">
		<h2 id="koushin-now">{t.now}</h2>
		<p>{t.current(CURRENT_VERSION, UPDATES[0].date)}</p>
	</section>
	<section aria-labelledby="koushin-plans">
		<h2 id="koushin-plans">{t.plans}</h2>
		<p>{t.plansNote}</p>
		<h3>{t.making}</h3>
		{@render list(PLANS.making)}
		<h3>{t.thinking}</h3>
		{@render list(PLANS.thinking)}
	</section>
	<section aria-labelledby="koushin-updates">
		<h2 id="koushin-updates">{t.updates}</h2>
		{#each UPDATES as update (update.version)}
			<h3>{t.version(update.version, update.date)}</h3>
			{#each KINDS as kind (kind)}
				{@const items = update[kind]}
				{#if items}
					<h4>{t.kinds[kind]}</h4>
					{@render list(items)}
				{/if}
			{/each}
		{/each}
	</section>
</main>

<style>
	main {
		max-width: 40rem;
		padding-top: 1.5rem;
		padding-bottom: 2rem;
	}

	h1 {
		margin: 0 0 0.75rem;
		font-size: var(--font-size-page-title);
	}

	h2 {
		margin: 2rem 0 0.5rem;
		font-size: var(--font-size-heading);
	}

	h3 {
		margin: 1.25rem 0 0.25rem;
		font-size: var(--font-size-body);
	}

	h4 {
		margin: 0.75rem 0 0.25rem;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	p {
		margin: 0 0 0.75rem;
	}

	ul {
		display: grid;
		gap: 0.5rem;
		margin: 0 0 0.75rem;
		padding-left: 1.5rem;
	}
</style>
