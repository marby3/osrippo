<script lang="ts">
	// 運営が名前を戻す画面（Issue #290 基準7）。その所に公開で出ている名前だけを並べる
	import { enhance } from '$app/forms';
	import { ja, jaDateTimeFull } from '#lib/copy/ja.ts';
	import { NAME_RESET_REASONS } from '#lib/domain/names.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const t = ja.names.staff;
	/** 理由を添えて断った名前。一覧にもうなければ、上に出す */
	const refused = $derived(form && 'message' in form ? { message: form.message, name: form.name } : null);
</script>

<svelte:head>
	<title>{t.pageTitle}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main>
	<h1>{t.heading}</h1>
	<p>{t.source}：{t.sources[data.kind]} #{data.id}</p>
	<ul class="rules">
		{#each t.rules as rule (rule)}<li>{rule}</li>{/each}
	</ul>
	{#if form && 'done' in form}<p role="status">{t.done}</p>{/if}
	{#if refused && !data.people.some((p) => p.custom && p.name === refused.name)}<p role="alert">{refused.message}</p>{/if}
	{#if data.people.length === 0 && data.verified.length === 0}<p>{t.empty}</p>{/if}
	{#if data.verified.length}
		<ul>
			{#each data.verified as name, i (i)}<li>{t.verified(name)}</li>{/each}
		</ul>
		<p><a href="/kanri#verify-heading">{t.toVerifications}</a></p>
	{/if}
	{#each data.people as person, i (person.name)}
		<article aria-labelledby="person-{i}">
			<h2 id="person-{i}">{person.name}</h2>
			{#if person.past.length}
				<h3>{t.past}</h3>
				<ul>
					{#each person.past as old, j (j)}<li>{t.pastRow(old.name, jaDateTimeFull(old.at), old.reset)}</li>{/each}
				</ul>
			{/if}
			{#if person.custom}
				<form method="post" action="?kind={data.kind}&id={data.id}" use:enhance>
					<input type="hidden" name="name" value={person.name} />
					<label for="reason-{i}">{t.reason}</label>
					<select id="reason-{i}" name="reason" required>
						<option value="">{t.choose}</option>
						{#each NAME_RESET_REASONS as reason (reason)}<option value={reason}>{ja.names.resetReasons[reason]}</option>{/each}
					</select>
					{#if refused?.name === person.name}<p role="alert">{refused.message}</p>{/if}
					<button>{t.submit}</button>
				</form>
			{:else}
				<p class="sub">{t.alreadyNumber}</p>
			{/if}
		</article>
	{/each}
	<p><a href="/kanri">{t.back}</a></p>
</main>

<style>
	main {
		max-width: 48rem;
		margin: 0 auto;
		padding: 1rem;
	}

	h1 {
		font-size: var(--font-size-page-title);
	}

	h2 {
		margin: 0;
		font-size: var(--font-size-heading);
		overflow-wrap: anywhere;
	}

	h3,
	.sub {
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	article {
		padding: 1rem 0;
		border-top: 1px solid var(--color-divider);
	}

	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.5rem;
		margin-top: 1rem;
	}

	select {
		min-height: var(--tap-min);
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-m);
		font: inherit;
	}

	button {
		justify-self: start;
		min-height: var(--tap-min);
		padding: 0 1.25rem;
		border: 1px solid var(--color-base);
		border-radius: var(--radius-m);
		background: var(--color-bg);
		color: var(--color-base);
		font: inherit;
		font-weight: bold;
	}

	[role='alert'] {
		color: var(--color-caution);
	}
</style>
