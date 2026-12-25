// Issue #290：自分で決める名前の説明が、プライバシーポリシーと利用規約にあり、動き（間隔、残す長さ）と合う
import { expect, test } from 'vitest';
import { AGREEMENT_VERSION } from '../domain/agreement';
import { DAY } from '../domain/limits';
import { NAME_CHANGE_INTERVAL, NAME_LOG_KEEP } from '../domain/names';
import { kiyaku } from './kiyaku';
import type { LegalDocument } from './legal';
import { privacy } from './privacy';

const section = (doc: LegalDocument, heading: RegExp) => JSON.stringify(doc.sections.find((s) => heading.test(s.heading)));
const [wait, keep] = [`${NAME_CHANGE_INTERVAL / DAY}日`, `${NAME_LOG_KEEP / DAY}日`];

test('プライバシーポリシー：任意でだれでも見られること、間隔、番号に戻せること、前の名前を運営だけが見ること、退会で消えることを書く', () => {
	expect(section(privacy, /集める情報/)).toMatch(new RegExp(`自分で決めた名前（任意）.*前の表示名.*${keep}`));
	expect(section(privacy, /公開される情報/)).toMatch(new RegExp(`だれでも見られます.*本名や連絡先.*${wait}に1回.*番号の名前には、${wait}を待たずに戻せます.*前の表示名.*運営だけ`));
	expect(section(privacy, /保存する期間/)).toMatch(new RegExp(`前の表示名：.*${keep}`));
	expect(section(privacy, /退会と削除/)).toMatch(/表示名と前の表示名.*すぐに消します/);
});

test('利用規約：名前の決まりと、運営が戻せることを書く', () => {
	expect(section(kiyaku, /同意と登録/)).toMatch(/表示名.*本名や連絡先.*ほかの人や団体、運営や議員などの役とまぎらわしい/);
	expect(section(kiyaku, /非表示と/)).toMatch(new RegExp(`表示名を、「参加者」と番号に戻す.*${wait}`));
});

test('文を変えたので、同意の版が上がっている', () => {
	expect(AGREEMENT_VERSION).toBe('beta-5');
});
