// Issue #290：自分で決める名前の決まり（設計書 docs/spec/290.md の D〜G）
import { describe, expect, test } from 'vitest';
import { checkName, nameKey, NAME_CHANGE_INTERVAL, NAME_LOG_KEEP, nextNameChangeAt, type NameError } from './names';

describe('基準1・2：使える名前', () => {
	test.each([
		['ひらがな', 'さくら', 'さくら'],
		['カタカナと長音', 'コーヒー', 'コーヒー'],
		['漢字', '山田太郎', '山田太郎'],
		['繰り返しの記号', '佐々木', '佐々木'],
		['英数字', 'Taro2027', 'Taro2027'],
		['混ぜたもの', 'ねこ好き_01', 'ねこ好き_01'],
		['中黒', 'アン・リー', 'アン・リー'],
		['2文字', '花子', '花子'],
		['12文字', 'あいうえおかきくけこさし', 'あいうえおかきくけこさし'],
		['前後の空白は除く', '  さくら　', 'さくら'],
		['全角の英数字は半角に', 'Ｔａｒｏ１', 'Taro1'],
		['半角のカナは全角に', 'ﾊﾟﾝﾀﾞ', 'パンダ'],
		['分かれた濁点は1文字に', 'か\u3099く', 'がく'],
		['「りじ」を含むだけの名前', 'きりじま', 'きりじま'],
		['「unei」を含むだけの名前', 'kuuneiru', 'kuuneiru']
	])('%s', (_, raw, value) => {
		expect(checkName(raw)).toEqual({ ok: true, value });
	});
});

describe('基準1・2：断る名前と理由', () => {
	test.each<[string, string | null, NameError]>([
		['空', '', 'tooShort'],
		['値なし', null, 'tooShort'],
		['空白だけ', ' 　 ', 'tooShort'],
		['1文字', 'あ', 'tooShort'],
		['13文字', 'あいうえおかきくけこさしす', 'tooLong'],
		['そろえると長くなる', '\u337f\u337f\u337f\u337f', 'tooLong'],
		['改行', 'さく\nら', 'newline'],
		['行の区切り', 'さく\u2028ら', 'newline'],
		['制御文字', 'さく\u0000ら', 'invisible'],
		['ゼロ幅の空白', 'さく\u200bら', 'invisible'],
		['ゼロ幅の接合子', 'さく\u200dら', 'invisible'],
		['向きを変える文字', 'さく\u202eら', 'invisible'],
		['見えないハングル', 'さく\u3164ら', 'invisible'],
		['字の形を選ぶ文字', '葛\u{e0100}城', 'invisible'],
		['途中の空白', '山田 太郎', 'space'],
		['途中の全角の空白', '山田　太郎', 'space'],
		['重ねる記号', 'a\u0301\u0301\u0301b', 'marks'],
		['重ねた濁点', 'あ\u3099\u3099い', 'marks'],
		['離れた濁点', 'あ\u309bい', 'marks'],
		['URL', 'https://a.jp', 'url'],
		['ドメイン', 'example.com', 'url'],
		['全角のドメイン', 'ｅｘ．ｃｏｍ', 'url'],
		['HTML', '<b>さくら', 'chars'],
		['メールの記号', 'a@b', 'chars'],
		['絵文字', 'さくら🌸', 'chars'],
		['キリル文字（а）', 't\u0430ro', 'chars'],
		['ハングル', '가나다', 'chars'],
		['部首だけの文字', '国\u2ea0', 'chars'],
		['数字だけ（電話番号）', '09012345678', 'letters'],
		['数字と記号だけ', '090-1234', 'letters'],
		['記号だけ', 'ーー', 'letters']
	])('%s', (_, raw, error) => {
		expect(checkName(raw)).toEqual({ ok: false, error });
	});
});

test.each([
	'運営', '運営です', '新運営局', '事務局', '議員', '国会議員A', '委員長', '副委員長', '理事', '理事長', '有識者', '退会した', '退会したユーザー1', '参加者', '参加者123456', '参加者１２３', '参加者一二三',
	// ほかの書き方
	'うんえい', 'ウンエイ', 'ｳﾝｴｲ', '運えい', 'うん営', '運・営', '運-営', '運ー営', '運營', '运营', '議员', 'ぎいん', 'ギイン1', 'りじ', 'リジ', '理亊', 'じむきょく', 'いいんちょう', 'イインチョウ', 'いいんちよう', 'ゆうしきしゃ', 'さんかしゃ12', 'たいかいした', '參加者99',
	'unei', 'UNEI', 'Ｕｎｅｉ', 'un-ei', 'unei01', 'giin', 'riji', 'jimukyoku', 'iincho', 'sankasha', 'admin', 'Adm1n', '0fficial', 'staff_1', '公式', '管理者', '管理人さん', 'スタッフ'
])('基準3：役や決まった表示とまぎらわしい名前を断る：%s', (raw) => {
	expect(checkName(raw)).toEqual({ ok: false, error: 'reserved' });
});

describe('基準1：同じとみなす書き方', () => {
	test.each([
		['大文字と小文字', 'Taro', 'tARO'],
		['全角と半角', 'Ｔａｒｏ', 'taro'],
		['半角のカナ', 'ﾊﾟﾝﾀﾞ', 'パンダ'],
		['分かれた濁点', 'か\u3099く', 'がく'],
		['0とO', 'k0ala', 'KOALA'],
		['1とlとI', 'be1l', 'beIl'],
		['カタカナのロと漢字の口', 'ロボ', '口ボ'],
		['カタカナのカと漢字の力', 'カメ', '力メ'],
		['ひらがなとカタカナのへ', 'へい', 'ヘい'],
		['小さいかな', 'きゃべつ', 'きやべつ'],
		['長音とハイフンと漢字の一', 'コーラ', 'コ一ラ']
	])('%s', (_, a, b) => {
		expect(nameKey(a)).toBe(nameKey(b));
	});
	test.each([['さくら', 'さくま'], ['たろう', 'タロウ'], ['Taro', 'Tara'], ['山田太郎', '山田太朗']])('違う名前：%s と %s', (a, b) => {
		expect(nameKey(a)).not.toBe(nameKey(b));
	});
});

test('基準5・6：30日に1回、前の名前は90日', () => {
	const DAY = 86_400_000;
	expect([NAME_CHANGE_INTERVAL, NAME_LOG_KEEP]).toEqual([30 * DAY, 90 * DAY]);
	expect(nextNameChangeAt(null, 5)).toBeNull();
	expect(nextNameChangeAt(1000, 1000 + 30 * DAY - 1)).toBe(1000 + 30 * DAY);
	expect(nextNameChangeAt(1000, 1000 + 30 * DAY)).toBeNull();
});
