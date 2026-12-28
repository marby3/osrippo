// Issue #399 基準1：「運営が用意した課題」の札。課題の一覧、課題のページ、ホームの「注目の課題」で見る
import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import { sessionAt } from '#lib/domain/session.ts';
import Home from '../+page.svelte';
import List from './+page.svelte';
import Issue from './[id]/+page.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('https://example.com/kadai'), params: {}, data: {}, state: {} } }));

const MARK = '運営が用意した課題';
const count = (html: string) => html.split(MARK).length - 1;
const session = sessionAt(Date.UTC(2030, 4, 3), null);
const row = (id: number, office: boolean) => ({ id, title: `課題${id}`, topicName: null, supports: 0, solutions: 0, bills: 0, office });

test('課題の一覧：運営の課題の行にだけ付く', () => {
	const query = { sort: 'new', topic: 'all', solutions: false, bills: false, q: '', page: 1 };
	const data = { session, query, topic: null, sample: false, hasNext: false, bridgeFallback: false, searchError: null, searching: false };
	const html = (rows: object[]) => render(List, { props: { data: { ...data, rows }, form: null, params: {} } as never }).body;
	expect(count(html([row(1, true), row(2, false)]))).toBe(1);
	expect(count(html([row(2, false)]))).toBe(0);
});

test('ホームの「注目の課題」：運営の課題の行にだけ付く', () => {
	const html = (featured: object[]) => render(Home, { props: { data: { session, today: '2030-05-03', todayArticle: null, featured, assignment: null }, form: null, params: {} } as never }).body;
	expect(count(html([row(1, true), row(2, false)]))).toBe(1);
	expect(count(html([row(2, false)]))).toBe(0);
});

test('課題のページ：運営の課題にだけ付く', () => {
	const html = (office: boolean) => {
		const issue = { ...row(1, office), affected: '人', example: '例', status: 'visible', statusReason: null, supported: false };
		const data = { view: 'full', issue, hidden: false, mine: false, staff: false, loggedIn: false, reported: false, sources: [], billCount: 0, solutions: [], solutionCount: 0, reportedSolutions: [], hiddenSolutions: false, lawRefs: {}, fromSimilar: false, hirotta: [], myHirotta: null, toben: [] };
		return render(Issue, { props: { data, form: null, params: {} } as never }).body;
	};
	expect(count(html(true))).toBe(1);
	expect(count(html(false))).toBe(0);
});
