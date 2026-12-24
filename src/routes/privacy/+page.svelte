<script lang="ts">
	import LegalPage from '#lib/components/LegalPage.svelte';
	import { ja } from '#lib/copy/ja.ts';
	import { privacy } from '#lib/copy/privacy.ts';
</script>

<LegalPage heading={ja.agreement.headings.privacy} text={privacy} />
