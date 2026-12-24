// ログインと登録の画面の、読み上げの手がかり（Issue #275 基準6）。流れは server/auth.test.ts、見た目とキーボードは e2e/login-mitame.spec.ts
import { render } from 'svelte/server';
import { expect, test } from 'vitest';
import { ja } from '#lib/copy/ja.ts';
import Login from '../login/+page.svelte';
import ProviderButtons from '#lib/components/ProviderButtons.svelte';
import Touroku from './+page.svelte';

const register = { next: '/', provider: 'google', failed: null, invite: '', agreed: false, agreementVersion: 'v', inviteRequired: true, signupClosed: false, siteKey: 'k' };
const login = { next: '/', failed: null, signupClosed: false, providers: ['google', 'line'], inviteRequired: true, siteKey: 'k' };
const html = (page: unknown, data: object, form: object | null = null) => render(page as never, { props: { data, form, params: {} } as never }).body;
const describedBy = (body: string, tag: RegExp) => /aria-describedby="([^"]*)"/.exec(tag.exec(body)?.[0] ?? '')?.[1];

test('コードの形の説明は、入れ始めても消えない文で、欄につながる。誤りがあれば、その理由もつながる', () => {
	const plain = html(Touroku, register);
	expect(plain).toMatch(new RegExp(`id="invite-help"[^>]*>${ja.touroku.inviteHelp}<`));
	expect(plain).not.toContain('placeholder=');
	expect(describedBy(plain, /<input[^>]*id="invite"[^>]*>/)).toBe('invite-help');
	expect(describedBy(html(Touroku, { ...register, failed: 'invite' }), /<input[^>]*id="invite"[^>]*>/)).toBe('invite-help invite-error');
});

test('欄のない失敗の理由は、開いたときにフォーカスを移せる', () => {
	const form = { message: ja.guard.turnstileFailed, inviteError: null, agreeError: null, recordsError: null, invite: '', agreed: false, records: false };
	const closed = { ...register, signupClosed: true, inviteRequired: false, failed: 'closed' };
	for (const body of [html(Touroku, register, form), html(Touroku, { ...register, failed: 'other' }), html(Touroku, closed), html(Login, login, { message: form.message }), html(Login, { ...login, failed: 'other' })]) {
		expect(body).toMatch(/<p[^>]*role="alert"[^>]*tabindex="-1"/);
	}
});

test('LINE の QR コードの案内は、LINE のボタンの説明だけに入る', () => {
	const body = html(Login, login);
	expect(describedBy(body, /<button[^>]*formaction="\?\/google"[^>]*>/)).toBe('same-button');
	expect(describedBy(body, /<button[^>]*formaction="\?\/line"[^>]*>/)).toBe('same-button line-qr');
	expect(/id="same-button"[^>]*>([^<]*)</.exec(body)?.[1]).toBe(ja.login.sameButton);
});

test('#287 基準2：提供元は一覧から描く。2つまでは「〜でログイン」、3つ以上はサービス名だけ。読み上げの名前は、どちらも「〜でログイン」', () => {
	const list = ['Google', 'LINE', 'GitHub', 'Yahoo! JAPAN'].map((name, i) => ({ key: `p${i}`, name, logo: 'data:,' }));
	const buttons = (n: number) => {
		const body = render(ProviderButtons as never, { props: { providers: list.slice(0, n), action: (key: string) => `?/${key}`, describedby: () => undefined, disabled: false } as never }).body;
		return [...body.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map(([, tag, inner]) => {
			const text = inner.replace(/<[^>]*>/g, '');
			return { text, name: /aria-label="([^"]*)"/.exec(tag)?.[1] ?? text, action: /formaction="([^"]*)"/.exec(tag)?.[1], many: /class="[^"]*\bmany\b/.test(body) };
		});
	};
	for (const n of [1, 2, 3, 4]) {
		const shown = buttons(n);
		expect(shown.map((b) => b.name)).toEqual(list.slice(0, n).map((p) => `${p.name}でログイン`));
		expect(shown.map((b) => b.text)).toEqual(list.slice(0, n).map((p) => (n >= 3 ? p.name : `${p.name}でログイン`)));
		expect(shown.map((b) => b.action)).toEqual(list.slice(0, n).map((p) => `?/${p.key}`));
		expect(shown.every((b) => b.many === n >= 3)).toBe(true);
	}
});

test('#287 基準1：説明 → ボタン → 補足の順。登録を止めているあいだの知らせは、押す前', () => {
	const at = (body: string, words: string[]) => words.map((w) => body.indexOf(w));
	const open = at(html(Login, login), ['お使いのアカウントで入れます。', 'Googleでログイン', 'LINEでログイン', 'はじめての方も、このボタンから始めてください。登録には招待コードが要ります。', ja.login.sameButton]);
	expect(open.every((i) => i >= 0)).toBe(true);
	expect([...open].sort((a, b) => a - b)).toEqual(open);
	const closed = html(Login, { ...login, signupClosed: true, inviteRequired: false });
	expect(closed.indexOf('いま、新しい登録を止めています。')).toBeGreaterThan(0);
	expect(closed.indexOf('いま、新しい登録を止めています。')).toBeLessThan(closed.indexOf('Googleでログイン'));
	expect(closed).not.toContain('はじめての方も');
	expect(html(Login, { ...login, inviteRequired: false })).not.toContain('招待コード');
});

test('#287 基準1：登録を止めている知らせも、文の切れ目で改行できる', () => {
	const sentences = ja.login.signupClosed.match(/[^。]+。/g)!;
	expect(sentences.length).toBeGreaterThan(1);
	for (const body of [html(Login, { ...login, signupClosed: true }), html(Touroku, { ...register, signupClosed: true })]) for (const s of sentences) expect(body).toMatch(new RegExp(`<span[^>]*>${s}</span>`));
});
