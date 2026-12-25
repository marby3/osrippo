<script lang="ts">
	// 送った内容が大きすぎて、フォームの受け付けに届く前に断られたときの知らせ（Issue #329。設計書 docs/spec/329.md の8）。
	// どのフォームでも起こるので、全体の枠で1か所に出す。押したボタンから離れているので、出たらここへ移す
	import { page } from '$app/state';

	const message = $derived(typeof page.form?.refused === 'string' ? page.form.refused : null);
	let notice: HTMLParagraphElement | undefined = $state();

	$effect(() => {
		// 続けて断られたときも、もう一度移す（form は送るたびに新しくなる）
		if (page.form && message) notice?.focus();
	});
</script>

{#if message}<p role="alert" tabindex="-1" bind:this={notice}>{message}</p>{/if}

<style>
	p {
		max-width: 47rem;
		margin: 0 auto;
		padding: 1rem;
		font-weight: bold;
	}
</style>
