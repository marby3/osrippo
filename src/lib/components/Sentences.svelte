<script lang="ts">
	// 説明の文。入りきらないときは、文と文のあいだで改行する（Issue #287）。1つの文が長ければ、その中で折り返す
	let { text }: { text: string } = $props();
	const sentences = $derived(text.match(/[^。]+。?/g) ?? []);
</script>

{#each sentences as sentence, i (i)}<span>{sentence}</span>{/each}

<style>
	span {
		display: inline-block;
	}
</style>
