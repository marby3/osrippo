// 自分で決める名前の決まり（Issue #290。設計書 docs/spec/290.md）。DB にも画面にも触れない
import { DAY } from './limits';

export const NAME_MIN = 2;
export const NAME_MAX = 12;
/** 変えられる間隔。運営が戻したあとも、同じだけ待つ */
export const NAME_CHANGE_INTERVAL = 30 * DAY;
/** 前の名前を残す長さ */
export const NAME_LOG_KEEP = 90 * DAY;

export type NameError = 'tooShort' | 'tooLong' | 'newline' | 'invisible' | 'marks' | 'space' | 'url' | 'chars' | 'letters' | 'reserved';

/** 次に変えられる時刻。いま変えられれば null */
export function nextNameChangeAt(changedAt: number | null, now: number): number | null {
	if (changedAt === null || changedAt + NAME_CHANGE_INTERVAL <= now) return null;
	return changedAt + NAME_CHANGE_INTERVAL;
}

/** 使える文字：ひらがな、カタカナ、漢字（部首や画だけの文字は除く）、半角の英数字、ー・-_ */
const KANA = '\\u3041-\\u3096\\u309d\\u309e\\u30a1-\\u30fa\\u30fd\\u30fe';
const HAN = '(?![\\u2e80-\\u2fdf\\u3021-\\u3029\\u3038-\\u303b\\u31c0-\\u31ef])\\p{Script=Han}';
const LETTER = new RegExp(`[${KANA}A-Za-z]|${HAN}`, 'u');
const ALLOWED = new RegExp(`^(?:[${KANA}A-Za-z0-9\\u30fc\\u30fb_-]|${HAN})+$`, 'u');

/** 小さいかな → 大きいかな */
const LARGE: Record<string, string> = Object.fromEntries([...'ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ'].map((c, i) => [c, [...'あいうえおつやゆよわかけアイウエオツヤユヨワカケ'][i]]));
const pairsOf = (pairs: string[]): Record<string, string> => Object.fromEntries(pairs.map((pair) => [...pair] as [string, string]));
/** カタカナ・長音と、形が同じに見える漢字や部首（1文字ずつの対） */
const KANA_KANJI = ['ロ口', 'ロ囗', 'カ力', 'ニ二', 'エ工', 'タ夕', 'ハ八', 'ト卜', 'チ千', 'オ才', 'ム厶', 'ノ丿', 'メ乂', 'ミ彡', 'イ亻', 'ヒ匕', 'ヌ又', 'ヨ彐', 'ネ礻', 'ン冫', 'リ刂', '\u30fc一'];
/** 形が同じに見える文字を、漢字と英字にそろえる */
const LOOKALIKE = pairsOf([...KANA_KANJI, 'ロ口', '囗口', 'ヘへ', 'ベべ', 'ペぺ', 'り刂', '-一', '〇o', '0o', '1l', 'il']);
/** 逆に、かなにそろえる（断る言葉の読みと比べるため） */
const TO_KANA = pairsOf([...KANA_KANJI.map((pair) => [...pair].reverse().join('')), '-\u30fc', 'ゐい', 'ゑえ', 'ヰイ', 'ヱエ']);
/** 断る言葉に使う漢字の、旧字、簡体字、異体字 */
const VARIANT = pairsOf(['營営', '营営', '运運', '议議', '義議', '员員', '贠員', '长長', '亊事', '务務', '识識', '參参', '叁参', '叄参', '叅参', '會会']);

const mapped = (text: string, map: Record<string, string>) => [...text].map((c) => map[c] ?? c).join('');

/** 比べるための形（一意の索引に入れる）。同じ形なら、同じ名前とみなす */
export const nameKey = (name: string): string => mapped(mapped(name.normalize('NFKC').toLowerCase(), LARGE), LOOKALIKE);

/** 含んでいれば断る言葉。漢字とかなを混ぜても見る。読みは、カタカナをひらがなに、小さいかなを大きくしたもの（かろ は、加 を カロ と書いたもの） */
const CONTAINS = new RegExp(
	[
		'(?:運|うん)(?:営|えい)',
		'(?:事|じ)(?:務|む)(?:局|きよく)',
		'議(?:員|いん)|ぎ員|(?:会|かい|しゆう|衆|さん|参)ぎいん',
		'(?:委|い)(?:員|いん)(?:長|ちよ(?:[うい]|$))',
		'理事|理じ(?:$|\\d|長|ちよう)|(?:り事|りじ)(?:長|ちよう)',
		'(?:有|ゆう)(?:識|しき)(?:者|しや)',
		'退会|(?:退かい|たい会)し|たいかいし(?:た|て)',
		'(?:参|さん)(?:加|かろ?)(?:者|しや)',
		'(?:管|かん)(?:理|り)(?:者|人|しや|にん)',
		'公(?:式|しき)',
		// サイトの名前（Issue #320）
		'立法府'
	].join('|')
);
/** 含んでいれば断る英字（latin でそろえたもの） */
const CONTAINS_LATIN = /jimukyoku|iinch|iintyo|yuu?shikisha|sankasha|taikaishita|kanri(?:sha|nin)|kokkaigiin|administrat|moderat|officiai|osrippo/;
/** 英字は、0 と 〇 と o、1 と l と i、rn と m の書き分けを除いて比べる */
const latin = (text: string) => text.replace(/[1l]/g, 'i').replace(/[0〇]/g, 'o').replaceAll('rn', 'm').replaceAll('vv', 'w');
/** それだけのとき（前後の数字と、付け足しの言葉は除く）に断る言葉。短いので、ほかの名前の一部に入りうる */
const EXACT = new Set(['りじ', 'り事', 'ぎいん', 'こうしき', 'こう式', 'すたつふ', 'あどみん', 'unei', 'uneikyoku', 'giin', 'riji', 'rijicho', 'admin', 'operator', 'staff'].map(latin));
/** 名前の前後の付け足し */
const PREFIX = /^(?:\d+|元|もと|現|げん|新|しん|副|ふく)/;
const SUFFIX = /(?:\d+|です|だよ|さん|さま|くん|ちやん|様|君|氏|san|desu)$/;

/** 役や決まった表示とまぎらわしいか */
function isReserved(name: string): boolean {
	const kana = mapped(name.toLowerCase(), TO_KANA).replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
	const text = mapped(mapped(kana, LARGE), VARIANT);
	const joined = text.replace(/[\u30fb_]/g, '');
	// 長音は、ないもの、「い」、「う」のどれとしても見る（うんえー、ゆーしきしゃ）
	const readings = ['', 'い', 'う'].map((vowel) => joined.replaceAll('\u30fc', vowel));
	if (readings.some((r) => CONTAINS.test(r) || CONTAINS_LATIN.test(latin(r)))) return true;
	return [...readings, ...text.split(/[\u30fb_\u30fc]/)].some((word) => [word, word.replace(PREFIX, ''), word.replace(SUFFIX, ''), word.replace(PREFIX, '').replace(SUFFIX, '')].some((w) => EXACT.has(latin(w))));
}

/** 名前を確かめ、保存する形（NFKC）にする。断るときは、画面に出す理由を1つ返す */
export function checkName(raw: string | null | undefined): { ok: true; value: string } | { ok: false; error: NameError } {
	const no = (error: NameError) => ({ ok: false as const, error });
	const text = (raw ?? '').trim();
	if (/[\r\n\v\f\u0085\u2028\u2029]/.test(text)) return no('newline');
	if (/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u.test(text)) return no('invisible');
	const value = text.normalize('NFKC');
	if (/\p{M}/u.test(value)) return no('marks');
	if (/\s/.test(value)) return no('space');
	if (/:\/\/|[^.]\.[a-z]{2,}/i.test(value)) return no('url');
	if (value && !ALLOWED.test(value)) return no('chars');
	// 文字数はコードポイントで数える
	const length = [...value].length;
	if (length < NAME_MIN) return no('tooShort');
	if (length > NAME_MAX) return no('tooLong');
	if (!LETTER.test(value)) return no('letters');
	return isReserved(value) ? no('reserved') : { ok: true, value };
}

/** 運営が名前を戻す理由 */
export const NAME_RESET_REASONS = ['role', 'impersonation', 'attack', 'privacy', 'obscene', 'ad'] as const;
export type NameResetReason = (typeof NAME_RESET_REASONS)[number];
export const parseNameResetReason = (raw: string | null): NameResetReason | null => NAME_RESET_REASONS.find((r) => r === raw) ?? null;

/** 名前が公開で出る所。運営はここから「名前を戻す」を開く。committee は、委員長・理事と、いまの選挙の候補。verification は、認証した名前と同じ名前を先に付けていた人（番号は、認証の記録の番号） */
export const NAME_SOURCES = ['bill', 'commentary', 'toben_question', 'toben_answer', 'committee', 'verification'] as const;
export type NameSource = (typeof NAME_SOURCES)[number];
export const parseNameSource = (raw: string | null): NameSource | null => NAME_SOURCES.find((k) => k === raw) ?? null;
