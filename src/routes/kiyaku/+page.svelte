<script lang="ts">
	import LegalPage from '#lib/components/LegalPage.svelte';
	import { ja } from '#lib/copy/ja.ts';
	import { kiyaku } from '#lib/copy/kiyaku.ts';
</script>

<LegalPage heading={ja.agreement.headings.kiyaku} text={kiyaku} />
