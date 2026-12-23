// Issue #256：あらましと疑問を、いまの版の条と突き合わせる（設計書 docs/spec/256.md「古くなったときの見つけ方」）
import { expect, test } from 'vitest';
import { guideProblems, guideView, type GuideChanges, type LawGuide } from './guide';

const guide: LawGuide = {
	checkedOn: '2026-06-24',
	revision: 'L_20260624_A',
	purpose: { text: '目的の文', refs: ['1'] },
	people: { text: '関わる人の文', refs: ['2'] },
	chapters: [
		{ title: '第一章　総則', text: '一章の文' },
		{ title: '第二章　契約', text: '二章の文' }
	],
	questions: [
		{ q: '疑問1', a: '答え1', refs: ['3', '4_2'] },
		{ q: '疑問2', a: '答え2', refs: ['4_2'] }
	]
};
const article = (num: string) => ({ num, label: `第${num}条`, caption: `（${num}）` });
/** 書いた版のあとに変わった条。何もなければ空 */
const since = (changed: Record<string, string> = {}, removed: { num: string; date: string }[] = []): GuideChanges => ({ changed: new Map(Object.entries(changed)), removed });
const page = (over: object = {}) => ({
	current: { enforcementDate: '2026-06-24' },
	articles: ['1', '2', '3', '4_2'].map(article),
	toc: [
		{ title: '第一章　総則', first: '1' },
		{ title: '第二章　契約', first: '3' }
	],
	...over
});

test('いまの版と合っていれば、全部を出す。答えには、条の名前と見出しの付いたリンクの行き先が付く', () => {
	const view = guideView(guide, page(), since());
	expect(view).toEqual({
		checkedOn: '2026-06-24',
		about: [
			{ key: 'purpose', text: '目的の文', stale: false },
			{ key: 'people', text: '関わる人の文', stale: false }
		],
		chapters: [
			{ title: '第一章　総則', first: '1', text: '一章の文', stale: false },
			{ title: '第二章　契約', first: '3', text: '二章の文', stale: false }
		],
		questions: [
			{ q: '疑問1', a: '答え1', stale: false, articles: [{ num: '3', label: '第3条', caption: '（3）' }, { num: '4_2', label: '第4_2条', caption: '（4_2）' }] },
			{ q: '疑問2', a: '答え2', stale: false, articles: [{ num: '4_2', label: '第4_2条', caption: '（4_2）' }] }
		]
	});
	expect(guideProblems(guide, page(), since())).toEqual([]);
});

test('指す条がなくなれば、その疑問だけを出さず、知らせる。前後の条の章にも印が付く', () => {
	const now = page({ articles: ['1', '2', '4_2'].map(article), toc: [{ title: '第一章　総則', first: '1' }, { title: '第二章　契約', first: '4_2' }] });
	const changes = since({}, [{ num: '3', date: '2027-04-01' }]);
	const view = guideView(guide, now, changes);
	expect(view?.questions.map((q) => q.q)).toEqual(['疑問2']);
	// 第3条は第二章の最初の条だったが、なくなったあとの形からは分からないので、前後の両方の章で知らせる
	expect(view?.chapters.map((c) => c.stale)).toEqual([true, true]);
	expect(guideProblems(guide, now, changes)).toEqual(['疑問「疑問1」：第3条がありません', '章「第一章　総則」：第3条がなくなりました（2027-04-01）', '章「第二章　契約」：第3条がなくなりました（2027-04-01）']);
});

test('書いたあとに指す条が変われば、文は出して印を付け、知らせる', () => {
	const changes = since({ '1': '2027-04-01', '4_2': '2027-04-01' });
	const view = guideView(guide, page(), changes);
	expect(view?.about.map((a) => a.stale)).toEqual([true, false]);
	expect(view?.questions.map((q) => q.stale)).toEqual([true, true]);
	expect(guideProblems(guide, page(), changes)).toEqual([
		'目的：第1条が変わりました（2027-04-01）',
		'疑問「疑問1」：第4条の2が変わりました（2027-04-01）',
		'疑問「疑問2」：第4条の2が変わりました（2027-04-01）',
		'章「第一章　総則」：第1条が変わりました（2027-04-01）',
		'章「第二章　契約」：第4条の2が変わりました（2027-04-01）'
	]);
});

test('どの文も指していない条が、変わったり増えたりしても、その章に印が付き、知らせる', () => {
	const now = page({ articles: ['1', '2', '2_2', '3', '4_2'].map(article) });
	const changes = since({ '2_2': '2027-04-01' });
	const view = guideView(guide, now, changes);
	expect(view?.chapters.map((c) => c.stale)).toEqual([true, false]);
	expect(view?.questions.some((q) => q.stale)).toBe(false);
	expect(guideProblems(guide, now, changes)).toEqual(['章「第一章　総則」：第2条の2が変わりました（2027-04-01）']);
});

test('章の名前が変わればその章を出さない。説明のない章も知らせる', () => {
	const now = page({ toc: [{ title: '第一章　総則', first: '1' }, { title: '第二章　新しい名前', first: '3' }] });
	expect(guideView(guide, now, since())?.chapters.map((c) => c.title)).toEqual(['第一章　総則']);
	expect(guideProblems(guide, now, since())).toEqual(['章「第二章　契約」がありません', '章「第二章　新しい名前」の説明がありません']);
});

test('書いた版より前の版が「いまの版」（変わった条を渡さない）なら、何も出さない。まだ施行されていない決まりを説明しない', () => {
	const now = page({ current: { enforcementDate: '2026-01-01' } });
	expect(guideView(guide, now, null)).toBeNull();
	expect(guideProblems(guide, now, null)).toEqual(['説明は2026-06-24施行の版で書いてありますが、いまの版は2026-01-01施行です']);
});
