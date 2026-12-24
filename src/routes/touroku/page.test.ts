// ログインと登録の画面の、読み上げの手がかり（Issue #275 基準6）。流れは server/auth.test.ts、見た目とキーボードは e2e/login-mitame.spec.ts
import { render } from 'svelte/server';
import { expect, test } from 'vitest';
import { ja } from '#lib/copy/ja.ts';
import Login from '../login/+page.svelte';
import Touroku from './+page.svelte';

const register = { next: '/', provider: 'google', failed: null, invite: '', agreed: false, agreementVersion: 'v', inviteRequired: true, signupClosed: false, siteKey: 'k' };
const login = { next: '/', failed: null, signupClosed: false, line: true, inviteRequired: true, siteKey: 'k' };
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
	const form = { message: ja.guard.turnstileFailed, inviteError: null, agreeError: null, invite: '', agreed: false };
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
