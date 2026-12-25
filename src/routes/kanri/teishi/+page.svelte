<script lang="ts">
	// アカウントを止める画面（Issue #231 基準3）。事例を選ぶと目安の長さが選ばれ、変えるときは運営用のメモに理由を書く（docs/teishi-kijun.md）
	import { enhance } from '$app/forms';
	import { ja, jaDateTimeFull } from '#lib/copy/ja.ts';
	import { SUSPENSION_CASE_KEYS, SUSPENSION_CASES, SUSPENSION_DAYS, SUSPENSION_NOTE_MAX, type SuspensionCase } from '#lib/domain/suspensions.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const s = ja.suspension.staff;
	// svelte-ignore state_referenced_locally
	let reason = $state(form?.values.reason ?? '');
	// svelte-ignore state_referenced_locally
	let days = $state(form?.values.days ?? '');
	// value={…} だと、画面の準備が終わる前に書いた文が、準備のときに消える（Issue #308）
	// svelte-ignore state_referenced_locally
	let note = $state(form?.values.note ?? '');
	// svelte-ignore state_referenced_locally
	let staffNote = $state(form?.values.staffNote ?? '');
	/** 事例の目安。繰り返しなら1つ上（サーバーの suggestedDays と同じ） */
	const guide = (key: SuspensionCase) => SUSPENSION_DAYS[Math.min(SUSPENSION_DAYS.indexOf(SUSPENSION_CASES[key]) + (data.repeat ? 1 : 0), SUSPENSION_DAYS.length - 1)];
	const suggested = $derived(SUSPENSION_CASE_KEYS.some((k) => k === reason) ? String(guide(reason as SuspensionCase)) : null);
	const differs = $derived(suggested !== null && days !== '' && days !== suggested);
</script>

<svelte:head>
	<title>{s.pageTitle}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main>
	<h1>{s.heading}</h1>
	<section aria-labelledby="source-heading">
		<h2 id="source-heading">{s.source}</h2>
		<p><a href={data.href}>{s.sources[data.kind]} #{data.id}</a></p>
		{#if data.text}<p class="body">{data.text}</p>{/if}
		<p>{s.hidden(data.hidden)}</p>
		<h3>{s.history(data.past.length)}</h3>
		<ul>
			{#each data.past as h, i (i)}
				<li>{s.period(jaDateTimeFull(h.createdAt), jaDateTimeFull(h.until), ja.suspension.days(h.days))}</li>
			{/each}
		</ul>
		{#if data.repeat}<p class="repeat">{s.repeat}</p>{/if}
	</section>

	{#if data.isStaff}
		<p role="alert">{s.isStaff}</p>
	{:else if data.activeUntil !== null}
		<p role="alert">{s.activeUntil(jaDateTimeFull(data.activeUntil))} <a href="/kanri#suspensions-heading">{s.toList}</a></p>
	{:else}
		<ul class="rules">
			{#each s.rules as rule (rule)}<li>{rule}</li>{/each}
		</ul>
		<form method="post" action="?kind={data.kind}&id={data.id}" use:enhance={() => async ({ update }) => update({ reset: false })}>
			<label for="reason">{s.reason}</label>
			<select id="reason" name="reason" bind:value={reason} onchange={() => (days = suggested ?? '')} required>
				<option value="">{s.choose}</option>
				{#each SUSPENSION_CASE_KEYS as key (key)}<option value={key}>{s.option(ja.suspension.cases[key], guide(key))}</option>{/each}
			</select>
			<label for="days">{s.length}</label>
			<select id="days" name="days" bind:value={days} required>
				<option value="">{s.choose}</option>
				{#each SUSPENSION_DAYS as d (d)}<option value={String(d)}>{ja.suspension.days(d)}</option>{/each}
			</select>
			<label for="note">{s.note}</label>
			<textarea id="note" name="note" bind:value={note} required maxlength={SUSPENSION_NOTE_MAX} rows="3"></textarea>
			<label for="staffNote">{s.staffNote}</label>
			<textarea id="staffNote" name="staffNote" bind:value={staffNote} required={differs} maxlength={SUSPENSION_NOTE_MAX} rows="3" aria-describedby="staffNote-help"></textarea>
			<p id="staffNote-help" class="help">{s.staffNoteHelp}</p>
			{#if form}<p role="alert">{form.message}</p>{/if}
			<button>{s.submit}</button>
		</form>
	{/if}
	<p><a href="/kanri">{s.back}</a></p>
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
		font-size: var(--font-size-heading);
	}

	h3 {
		font-size: var(--font-size-sub);
		color: var(--color-text-sub);
	}

	.body {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.repeat {
		font-weight: bold;
	}

	form {
		display: grid;
		gap: 0.5rem;
		margin-top: 1rem;
	}

	select,
	textarea {
		min-height: var(--tap-min);
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-m);
		font: inherit;
	}

	.help {
		margin: 0;
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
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
