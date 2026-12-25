import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';
import { CSP_DIRECTIVES } from './src/lib/server/csp.ts';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			// ページの CSP。スクリプトの nonce は SvelteKit が足す（docs/spec/329.md の2）
			csp: { directives: CSP_DIRECTIVES }
		})
	],
	test: { include: ['src/**/*.test.ts'] }
});
