<script lang="ts">
	// はじめて来た人への案内（Issue #398）。ログインしていない人のホームのいちばん上に出す
	import GameFigure from './figures/GameFigure.svelte';
	import { ja } from '../copy/ja';

	let { guest }: { guest: { inviteRequired: boolean; code: string | null } } = $props();
	const t = ja.welcome;
</script>

<div class="welcome" data-welcome>
	<section class="lead" aria-labelledby="welcome-heading">
		<h1 id="welcome-heading">{t.heading}</h1>
		<p class="what">{t.lead}</p>
		<p>{t.free}</p>
		<p class="note">{t.unofficial}</p>
		<div class="buttons">
			<a class="main" href="/asobikata">{t.howTo}</a>
			<a href="/hourei">{t.laws}</a>
		</div>
	</section>

	<section class="join" aria-labelledby="welcome-join">
		<h2 id="welcome-join">{t.join}</h2>
		<p>{guest.inviteRequired ? t.invite : t.joinFree}</p>
		{#if guest.code}
			<p class="code"><span>{t.code}</span> <code>{guest.code}</code></p>
			<p class="note">{t.codeNote}</p>
		{:else if guest.inviteRequired}
			<p>{t.noCode}</p>
		{/if}
		<a href="/login">{t.login}</a>
	</section>

	<div class="figure"><GameFigure /></div>
</div>

<style>
	.welcome {
		display: grid;
		gap: 1.5rem;
		margin-bottom: 2rem;
	}

	h1,
	h2,
	p {
		margin: 0;
	}

	h1 {
		font-size: var(--font-size-page-title);
	}

	h2 {
		font-size: var(--font-size-heading);
	}

	.lead,
	.join {
		display: grid;
		gap: 0.75rem;
		align-content: start;
	}

	.note {
		color: var(--color-text-sub);
		font-size: var(--font-size-sub);
	}

	.buttons {
		display: grid;
		gap: 0.75rem;
		margin-top: 0.5rem;
	}

	.buttons a {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: var(--tap-primary);
		padding: 0 1.5rem;
		border: 1px solid var(--color-base);
		border-radius: var(--radius-m);
		color: var(--color-base);
		font-weight: bold;
		text-decoration: none;
	}

	.buttons .main {
		background: var(--color-base);
		color: var(--color-bg);
	}

	.join {
		padding: 1rem;
		border: 1px solid var(--color-input-border);
		border-radius: var(--radius-l);
	}

	.join a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-min);
	}

	.code {
		display: grid;
	}

	.code span {
		font-size: var(--font-size-sub);
	}

	code {
		font-size: var(--font-size-heading);
		font-weight: bold;
		overflow-wrap: anywhere;
		user-select: all;
	}

	.figure :global(figure) {
		margin: 0;
	}

	@media (min-width: 64rem) {
		.welcome {
			grid-column: 1 / -1;
			grid-template-columns: minmax(0, 1fr) 20rem;
			gap: 1.5rem 2.5rem;
			margin: 1.5rem 0 1rem;
		}

		.lead {
			max-width: 40rem;
		}

		.buttons {
			grid-template-columns: max-content max-content;
		}

		.figure {
			grid-column: 1 / -1;
		}
	}
</style>
