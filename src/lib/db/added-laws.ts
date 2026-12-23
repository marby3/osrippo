// あとから足す委員会と法律（Issue #251。設計書 docs/spec/251.md「委員会を分ける」）。
// 最初に入れる対象3法（seed.ts の TARGET_LAWS）とは分けて持つ。足す SQL は src/lib/deploy/add-law.ts が作る
import { TARGET_LAWS } from './seed';

export type AddedLaw = {
	id: string;
	title: string;
	/**
	 * 内部IDの始まり（条・項・号と、その版の行）。法律ごとに100万ずつ空ける。
	 * 動いている DB の番号の続きにすると、作ってから流すまでに進んでぶつかるので、離れた決まった番号にする
	 */
	firstId: number;
	/** この日より前に施行された版が「現行」のあいだは、足さない（IF世界が古い条文から始まるため） */
	notBefore?: string;
};
export type AddedCommittee = { id: number; name: string; laws: AddedLaw[] };

export const ID_BLOCK = 1_000_000;

export const ADDED_COMMITTEES: readonly AddedCommittee[] = [
	{
		id: 2,
		name: 'はたらく・つくる',
		laws: [
			{ id: '322AC0000000049', title: '労働基準法', firstId: 1 * ID_BLOCK },
			{ id: '345AC0000000048', title: '著作権法', firstId: 2 * ID_BLOCK }
		]
	},
	{ id: 3, name: '政治とお金', laws: [{ id: '323AC1000000194', title: '政治資金規正法', firstId: 3 * ID_BLOCK, notBefore: '2027-01-01' }] }
];

/** 改正できる法律を並べる順（検索）。対象3法のあとに、足した順 */
export const PLAYABLE_ORDER: readonly string[] = [...TARGET_LAWS, ...ADDED_COMMITTEES.flatMap((c) => c.laws.map((l) => l.id))];
