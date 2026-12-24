// Issue #290：「わたしの記録」の名前の欄に出すもの
import { render } from 'svelte/server';
import { expect, test } from 'vitest';
import NameForm from './NameForm.svelte';

const show = (state: object, closed = false) => render(NameForm, { props: { state: { custom: false, nextAt: null, reset: null, ...state }, closed, form: null } as never }).body;
const DROP = '?/dropName';
const NAME = '?/name';

test('名前を付ける欄に、前の名前を運営が90日見られることを出す', () => {
	const body = show({});
	expect(body).toContain(NAME);
	expect(body).toContain('変える前の名前は、荒らし対策のため、運営だけが90日間見られます。');
});

test('番号の名前に戻す欄は、自分で決めた名前の人にだけ、確かめを付けて出す。30日の間も、停止中も出す', () => {
	for (const body of [show({ custom: true }), show({ custom: true, nextAt: 1 }), show({ custom: true }, true)]) {
		expect(body).toContain(DROP);
		expect(body).toMatch(/<input[^>]*type="checkbox"[^>]*name="confirm"[^>]*required/);
	}
	for (const body of [show({}), show({ nextAt: 1 }), show({ nextAt: 1, reset: 'role' }), show({}, true)]) expect(body).not.toContain(DROP);
	expect(show({ custom: true }, true)).not.toContain(`"${NAME}"`);
});
