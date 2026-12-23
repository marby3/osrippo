// あとから足す法律のテストデータ（tests/fixtures/egov/parts_251.json。要る条だけを抜いたもの）を、足す道具が読む形で返す。
// 単体のテストと、画面のテストの3つの委員会のサーバー（scripts/preview-test.ts）が使う。Worker からは読まない
import { readFileSync } from 'node:fs';

/** 労働基準法と著作権法は、いまの版だけ。本文は1つの版の分を使う */
const TEXTS: [prefix: string, part: string][] = [
	['law_data_322AC0000000049_', 'rodo'],
	['law_data_345AC0000000048_', 'chosaku']
];

export function addedFixture(): (name: string) => unknown {
	const parts = JSON.parse(readFileSync(new URL('../../../tests/fixtures/egov/parts_251.json', import.meta.url), 'utf8')) as Record<string, unknown>;
	return (name) => {
		const text = TEXTS.find(([prefix]) => name.startsWith(prefix));
		if (text) return { revision_info: { law_revision_id: name.slice('law_data_'.length) }, law_full_text: parts[text[1]] };
		if (!parts[name]) throw new Error(`テストデータにない：${name}`);
		return parts[name];
	};
}
