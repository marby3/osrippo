// Issue #389：リンクを共有したときに出る、題名・説明・画像・URL。読む側はスクリプトを動かさないので、HTML だけを見る
import { expect, test, type APIRequestContext } from '@playwright/test';
import { createAmendBill, issueWithSolutions, newUser, ORIGIN, postIssue } from './helpers';

const SITE = '本物の法律を読んで、改正案を書き、みんなで採決する、非公式の立法ゲームです。国会・政府とは無関係です。';
const PAGES = ['/', '/kadai', '/houan', '/hourei', '/hourei/129AC0000000089', '/hourei/412AC0000000061', '/hourei/129AC0000000089/fusoku', '/if/hourei/412AC0000000061', '/toukei', '/kensaku?q=%E8%A7%A3%E7%B4%84', '/iinkai', '/asobikata', '/houan/kakikata', '/login', '/yakusoku', '/kiyaku', '/privacy', '/toiawase', '/koushin', '/unei', '/menu', '/kadai/sample', '/houan/sample', '/saiketsu/sample'];

async function shared(request: APIRequestContext, path: string) {
	const response = await request.get(path);
	expect(response.status(), path).toBe(200);
	const html = await response.text();
	const all = (attr: string, name: string) => [...html.matchAll(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`, 'g'))].map((m) => m[1]);
	const one = (attr: string, name: string) => {
		expect(all(attr, name), `${path} の ${name}`).toHaveLength(1);
		return all(attr, name)[0];
	};
	const titles = [...html.slice(0, html.indexOf('</head>')).matchAll(/<title>([^<]*)<\/title>/g)].map((m) => m[1]);
	expect(titles, `${path} の題名`).toHaveLength(1);
	expect(titles[0].trim(), path).not.toBe('');
	return { page: titles[0].replaceAll('"', '&quot;'), title: one('property', 'og:title'), description: one('property', 'og:description'), plain: one('name', 'description'), image: one('property', 'og:image'), url: one('property', 'og:url'), card: one('name', 'twitter:card') };
}

test('基準1・2：どのページにも、題名・説明・画像・URL が1つずつ入る', async ({ request }, info) => {
	test.skip(info.project.name !== 'pc', '画面の幅で変わらない');
	for (const path of PAGES) {
		const s = await shared(request, path);
		expect(s.title, path).toBe(s.page);
		expect(s.plain, path).toBe(s.description);
		expect(s.image, path).toBe(`${ORIGIN}/share.png`);
		expect(s.url, path).toBe(`${ORIGIN}${path.split('?')[0]}`);
		expect(s.card, path).toBe('summary_large_image');
	}
	expect(await shared(request, '/')).toMatchObject({ title: 'オープンソース立法府｜なれる！国会議員！', description: SITE });
	expect((await shared(request, '/hourei/129AC0000000089')).description).toBe('民法の条文を読めます。');
});

test('基準3・5：IF法律は「架空の法令です」で始まる。画像は 1280×640 の PNG', async ({ request }, info) => {
	test.skip(info.project.name !== 'pc', '画面の幅で変わらない');
	const s = await shared(request, '/if/hourei/412AC0000000061');
	expect(s.title).toContain('（IF法律）');
	expect(s.description).toMatch(/^架空の法令です。/);
	const image = await request.get(s.image);
	expect(image.status()).toBe(200);
	expect(image.headers()['content-type']).toBe('image/png');
	const bytes = await image.body();
	expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1280, 640]);
});

test('基準4：課題と法案の説明に、利用者が書いたものを入れない。題名の引用符で壊れない。法案の条文は、架空と書く', async ({ browser }, info) => {
	test.skip(info.project.name !== 'pc', '画面の幅で変わらない');
	const label = `kyoyu${Date.now() % 1e8}`;
	const { context, page } = await newUser(browser, { name: label, ip: `10.${info.workerIndex}.38.9`, days: 30 });
	const title = `"引用"と<b>の課題 ${label}`;
	const issue = `/kadai/${await postIssue(page, { title, affected: '書いた人の文', example: '書いた人の例' })}`;
	const s = await shared(page.request, issue);
	expect(s.description).toBe(SITE);
	expect(s.title).toContain(`&quot;引用&quot;と&lt;b>の課題 ${label}`);
	const { ids } = await issueWithSolutions(page, label, [`解決策 ${label}`]);
	const bill = await createAmendBill(page, `共有の法案 ${label}`, ids[0]);
	expect((await shared(page.request, bill)).description).toBe(SITE);
	for (const part of ['henkou', 'zenbun']) expect((await shared(page.request, `${bill}/${part}`)).description, part).toMatch(/^架空の条文です。/);
	await context.close();
});

test('エラーの画面には、開いた道を共有用の URL に出さない', async ({ request }, info) => {
	test.skip(info.project.name !== 'pc', '画面の幅で変わらない');
	const response = await request.get('/nai-page-kyoyu', { headers: { accept: 'text/html' } });
	expect(response.status()).toBe(404);
	const html = await response.text();
	expect(html).not.toContain('og:url');
	expect(html).toContain(`<meta property="og:description" content="${SITE}"`);
});
