// Issue #256：あらましと疑問を、いまの版の条と突き合わせる（設計書 docs/spec/256.md「古くなったときの見つけ方」）
import { expect, test } from 'vitest';
import { guideProblems, guideView, type LawGuide } from './guide';

const guide: LawGuide = {
	checkedOn: '2026-06-24',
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
const article = (num: string, lastAmended: string | null = null) => ({ num, label: `第${num}条`, caption: `（${num}）`, lastAmended });
const page = (over: object = {}) => ({
	current: { enforcementDate: '2026-06-24' },
	articles: ['1', '2', '3', '4_2'].map((n) => article(n)),
	toc: [
		{ title: '第一章　総則', first: '1' },
		{ title: '第二章　契約', first: '3' }
	],
	...over
});

test('いまの版と合っていれば、全部を出す。答えには、条の名前と見出しの付いたリンクの行き先が付く', () => {
	const view = guideView(guide, page());
	expect(view).toEqual({
		checkedOn: '2026-06-24',
		about: [
			{ key: 'purpose', text: '目的の文', stale: false },
			{ key: 'people', text: '関わる人の文', stale: false }
		],
		chapters: [
			{ title: '第一章　総則', first: '1', text: '一章の文' },
			{ title: '第二章　契約', first: '3', text: '二章の文' }
		],
		questions: [
			{ q: '疑問1', a: '答え1', stale: false, articles: [{ num: '3', label: '第3条', caption: '（3）' }, { num: '4_2', label: '第4_2条', caption: '（4_2）' }] },
			{ q: '疑問2', a: '答え2', stale: false, articles: [{ num: '4_2', label: '第4_2条', caption: '（4_2）' }] }
		]
	});
	expect(guideProblems(guide, page())).toEqual([]);
});

test('指す条がなくなれば、その疑問だけを出さず、知らせる', () => {
	const now = page({ articles: ['1', '2', '4_2'].map((n) => article(n)) });
	expect(guideView(guide, now)?.questions.map((q) => q.q)).toEqual(['疑問2']);
	expect(guideProblems(guide, now)).toEqual(['疑問「疑問1」：第3条がありません']);
});

test('書いたあとに指す条が変われば、文は出して印を付け、知らせる。書いた版の日の変更では付けない', () => {
	const now = page({ current: { enforcementDate: '2027-04-01' }, articles: [article('1', '2027-04-01'), article('2', '2026-06-24'), article('3'), article('4_2', '2027-04-01')] });
	const view = guideView(guide, now);
	expect(view?.about.map((a) => a.stale)).toEqual([true, false]);
	expect(view?.questions.map((q) => q.stale)).toEqual([true, true]);
	expect(guideProblems(guide, now)).toEqual(['目的：第1条が変わりました（2027-04-01）', '疑問「疑問1」：第4条の2が変わりました（2027-04-01）', '疑問「疑問2」：第4条の2が変わりました（2027-04-01）']);
});

test('章の名前が変わればその章を出さない。説明のない章も知らせる', () => {
	const now = page({ toc: [{ title: '第一章　総則', first: '1' }, { title: '第二章　新しい名前', first: '3' }] });
	expect(guideView(guide, now)?.chapters.map((c) => c.title)).toEqual(['第一章　総則']);
	expect(guideProblems(guide, now)).toEqual(['章「第二章　契約」がありません', '章「第二章　新しい名前」の説明がありません']);
});

test('書いた版より前の版が「いまの版」なら、何も出さない（まだ施行されていない決まりを説明しない）', () => {
	const now = page({ current: { enforcementDate: '2026-01-01' } });
	expect(guideView(guide, now)).toBeNull();
	expect(guideProblems(guide, now)).toEqual(['説明は2026-06-24施行の版で書いてありますが、いまの版は2026-01-01施行です']);
});
