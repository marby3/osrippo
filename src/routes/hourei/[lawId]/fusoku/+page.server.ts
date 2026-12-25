// 附則と別表のページ（Issue #229、設計書 docs/spec/207.md）。遊べる法律と読める法律の両方。附則も別表もない法律は 404
import { error, redirect } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { parsePage } from '#lib/domain/issues.ts';
import { lawIdOfAlias } from '#lib/domain/law/aliases.ts';
import { extrasPage } from '#lib/server/law.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url }) => {
	const canonical = lawIdOfAlias(params.lawId);
	if (canonical) redirect(301, `/hourei/${canonical}/fusoku${url.search}`);
	const page = parsePage(url.searchParams.get('page'));
	const found = page === null ? undefined : await extrasPage(drizzle(env.DB), params.lawId, page);
	if (!found) error(404);
	return found;
};
