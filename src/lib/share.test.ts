// 共有したときに出る題名・説明（Issue #389）。画面は e2e/kyoyu.spec.ts
import { expect, test } from 'vitest';
import { ja } from './copy/ja.ts';
import { shareDescription, withShareTitle } from './share.ts';

test('説明：現実の法律は法律名、IF法律は「架空の法令です」、ほかは同じ文', () => {
	expect(shareDescription('/hourei/[lawId]', { law: { title: '民法' } })).toBe('民法の条文を読めます。');
	expect(shareDescription('/hourei/[lawId]/[num=articleNum]', { law: { title: '民法' } })).toBe('民法の条文を読めます。');
	expect(shareDescription('/if/hourei/[lawId]', { law: { title: '消費者契約法' } })).toMatch(/^架空の法令です。/);
	expect(shareDescription('/if/hourei/[lawId]', {})).toMatch(/^架空の法令です。/);
	for (const route of ['/', '/hourei', '/kadai/[id]', null]) expect(shareDescription(route, {})).toBe(ja.share.description);
	// 利用者が書いたものは、渡されても使わない
	expect(shareDescription('/kadai/[id]', { issue: { title: '題', body: '本文' }, law: { title: '利用者の文' } })).toBe(ja.share.description);
});

test('題名：ページの <title> と同じ文を1つだけ入れる。引用符で属性が切れない', () => {
	expect(withShareTitle('<head><title>民法｜サイト</title></head>')).toBe('<head><title>民法｜サイト</title><meta property="og:title" content="民法｜サイト" /></head>');
	expect(withShareTitle('<title>"&gt;&lt;script&gt;&amp;</title>')).toContain('content="&quot;&gt;&lt;script&gt;&amp;"');
	expect(withShareTitle('<title>$& $1</title>')).toContain('content="$& $1"');
	expect(withShareTitle('<p>題名のない続き</p>')).toBe('<p>題名のない続き</p>');
	expect(withShareTitle('<title>一</title><svg><title>図</title></svg>').match(/og:title/g)).toHaveLength(1);
});
