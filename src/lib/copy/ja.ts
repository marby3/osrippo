// 画面の文言はすべてここに置く
import type { NameError, NameResetReason, NameSource } from '../domain/names';
import type { SuspensionCase, SuspensionSource } from '../domain/suspensions';
import type { Session } from '../domain/session';

/** 比べる画面の、改正前・改正後の版 */
type ComparedVersion = { date: string; title: string; scheduled: boolean };

/** "2023-06-01" → "2023年6月1日" */
export const jaDate = (iso: string) => {
	const [y, m, d] = iso.split('-').map(Number);
	return `${y}年${m}月${d}日`;
};

/** 認証の種類と記録の操作（Issue #157） */
const VERIFICATION_KIND_LABELS = { legislator: '議員', expert: '有識者' } as const;
const VERIFICATION_LOG_ACTIONS = { grant: '付けた', renew: '1年延ばした', revoke: '取り消した' } as const;

const jaMonth = (iso: string) => {
	const [y, m] = iso.split('-').map(Number);
	return `${y}年${m}月`;
};

/** ミリ秒 → 日本時間の「11月4日 9時05分」 */
export const jaDateTime = (ms: number) => {
	const d = new Date(ms + 9 * 60 * 60 * 1000);
	return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${d.getUTCHours()}時${String(d.getUTCMinutes()).padStart(2, '0')}分`;
};

/** ミリ秒 → 日本時間の「2026年11月4日」 */
export const jaDateOf = (ms: number) => {
	const d = new Date(ms + 9 * 60 * 60 * 1000);
	return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
};

/** ミリ秒 → 日本時間の「2026年11月4日 9時05分」 */
export const jaDateTimeFull = (ms: number) => {
	const d = new Date(ms + 9 * 60 * 60 * 1000);
	return `${d.getUTCFullYear()}年${jaDateTime(ms)}`;
};

/** ミリ秒 → 日本時間の「5月22日（水）」 */
const jaDay = (ms: number) => {
	const d = new Date(ms + 9 * 60 * 60 * 1000);
	return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日（${'日月火水木金土'[d.getUTCDay()]}）`;
};

/** ミリ秒 → 日本時間の「9時08分」 */
const jaTime = (ms: number) => {
	const d = new Date(ms + 9 * 60 * 60 * 1000);
	return `${d.getUTCHours()}時${String(d.getUTCMinutes()).padStart(2, '0')}分`;
};

/** カレンダーの月の会期は日付、開発用の分の会期は時刻 */
const sessionPoint = (s: Session, ms: number, withDay: boolean) =>
	s.month === null ? jaTime(ms) : withDay ? jaDay(ms) : jaDay(ms).replace(/（.）$/, '');

/** 期間の最後の日。at は次の期間の始まり（0時）なので、その前の日。開発用の分の会期は時刻のまま */
const lastDay = (s: Session, at: number) => sessionPoint(s, s.month === null ? at : at - 1, false);

/** 会期の段の名前 */
const STAGE_NAMES = { proposal: '発議', deliberation: '質疑と修正', vote: '採決' } as const;

/** "2027-05" → "2027年5月の会期"（開発用の短い会期の番号は、そのまま） */
const sessionOfKey = (key: string) => (/^\d{4}-\d{2}$/.test(key) ? `${jaMonth(key)}の会期` : key);

/** 投稿の種類の名前 */
const POST_KINDS = { question: '質疑', answer: '答弁', supplement: '補足' };

/** 法案の一覧のタブの名前 */
const BILL_TAB_NAMES = { shingi: '審議中', shitagaki: '下書き', owari: '終わった' } as const;

/** 変更点の見出しの番号と種類（ja.bill.page.changeHeading の部品） */
const changeNumber = (n: number) => `${n}. `;
const changeOp = (op: string) => ` ・ ${op}`;

/** β版のお約束の項目。1人1アカウントの項目だけ、招待コードが要るあいだと要らないあいだで違う */
const yakusokuItems = (account: string) => [
	'このサービスは、国会・政府とは関係のない非公式のゲームです。IF法律は架空のものです。',
	'β版です。期間は、2027年1月31日までを目標にしています。延びることがあります。予告なく仕様を変えたり、データを消したりすることがあります。',
	'あなたの投稿（課題・解決策・法案・質疑・答弁・補足・修正案・解説）は、CC BY 4.0 で公開されます。クレジットは「オープンソース立法府 投稿者一同」です。公開した投稿は、あとで消しても、すでにコピーされたものは取り消せません。',
	'人を傷つける投稿、個人を特定できる情報、他人の著作物の無断転載はしないでください。運営は投稿を非表示にできます。',
	account,
	'ここでの説明や結果は、法律の助言ではありません。',
	'β版を終えるときに、正式な利用規約とプライバシーポリシーに切り替え、あらためて同意をお願いします。'
];

/** 窓口のメールの宛先（公開してよいもの。届く先の個人のアドレスは秘密の値 CONTACT_TO） */
const CONTACT_ADDRESS = 'contact@os-rippo.jp';

/** ログインに使うサービスの名前 */
const PROVIDER_NAMES = { google: 'Google', line: 'LINE', github: 'GitHub', yahoo: 'Yahoo! JAPAN ID' } as const;
/** その提供元のアカウントの呼び方（Yahoo! は、ID そのものがアカウントの名前） */
const providerAccount = (p: keyof typeof PROVIDER_NAMES) => (p === 'yahoo' ? PROVIDER_NAMES[p] : `${PROVIDER_NAMES[p]}アカウント`);

/** 遊び方の文に出す、決まりの値 */
type GuideRules = {
	proposeUntil: number;
	deliberation: number;
	discussUntil: number;
	vote: number;
	waitDays: number;
	launchWaitDays: number;
	percent: number;
	min: number;
	assignments: number;
	quorumPercent: number;
	quorumMin: number;
};

const extrasName = (appdx: number, suppl: number) => [suppl && '附則', appdx && '別表'].filter(Boolean).join('と');
const extrasCount = (appdx: number, suppl: number) => [suppl && `附則${suppl}`, appdx && `別表${appdx}`].filter(Boolean).join('・');

export const ja = {
	siteName: 'オープンソース立法府',
	/** リンクを共有したときに出る文（Issue #389）。画像は static/share.png */
	share: {
		homeTitle: 'オープンソース立法府｜なれる！国会議員！',
		description: '本物の法律を読んで、改正案を書き、みんなで採決する、非公式の立法ゲームです。国会・政府とは無関係です。',
		law: (title: string) => `${title}の条文を読めます。`,
		ifLaw: '架空の法令です。ゲームの中で改正された条文で、現実の法律ではありません。',
		/** 法案の変更点と、条文全体 */
		billText: '架空の条文です。ゲームの中の法案で変わる所を示したもので、現実の法律ではありません。',
		imageAlt: 'オープンソース立法府のロゴ。なれる！国会議員！　国会・政府とは関係のない、非公式のサービスです'
	},
	/** 見つからないページと、失敗したときの画面（Issue #287、設計書 docs/spec/287.md）。番号だけで決め、失敗の中身は出さない */
	errors: {
		pageTitle: (heading: string) => `${heading}｜オープンソース立法府`,
		of: (status: number): { heading: string; body: string } =>
			status === 404
				? { heading: 'ページが見つかりません', body: 'アドレスが違うか、ページがなくなったか、見る権限がないページです。' }
				: status === 403
					? { heading: 'この操作はできません', body: '権限がないか、いまはできない操作です。ログインしているかを確かめて、前の画面からやり直してください。' }
					: status < 500
						? { heading: '送られた内容を受け付けられませんでした', body: '前の画面に戻り、読み直してから、もう一度お試しください。' }
						: { heading: 'ページを表示できませんでした', body: 'こちらの不具合か、混み合っています。少し待ってから、読み直してください。続くときは、お問い合わせから知らせてください。' },
		home: 'ホームへ戻る',
		laws: '法律を探す',
		issues: '課題を見る',
		contact: 'お問い合わせ',
		reload: '読み直す',
		/** src/error.html と同じ文（全体の枠から失敗したとき。404 でも 500 でも合う文にする） */
		plain: { heading: 'ページを表示できませんでした', body: 'アドレスが違うか、一時的に応えられなくなっています。少し待ってから、読み直してください。' }
	},
	unofficial: '国会・政府とは無関係の非公式サービスです',
	/** フッターのリンク。サイトを動かしているプログラムを誰でも受け取れるようにする（Issue #232。AGPL-3.0 の13条） */
	program: { footerLink: 'このサイトのプログラム（GitHub）', url: 'https://github.com/marby3/osrippo' },
	/** β版のお約束（Issue #200。文は Issue #291 で確かめたもの。文を変えたら domain/agreement.ts の版を上げる） */
	yakusoku: {
		pageTitle: 'β版のお約束｜オープンソース立法府',
		heading: 'β版のお約束',
		lead: 'オープンソース立法府はβ版です。参加する前に、次のお約束を読んでください。',
		items: yakusokuItems('1人1アカウントです。招待コードを使って、1人で複数のアカウントを作らないでください。'),
		/** 招待コードが要らないあいだ（Issue #274）。言っていることは同じなので、版は分けない */
		itemsOpen: yakusokuItems('1人1アカウントです。1人で複数のアカウントを作らないでください。'),
		/** ログインしていて、いまの版に同意していない人 */
		ask: '書き込む前に、次の2つへの同意をお願いします。',
		agree: '同意する',
		backNote: '同意すると、元の画面に戻ります。同意しなくても、読むことはできます。',
		agreed: (at: number) => `${jaDateOf(at)}に、お約束と利用規約、プライバシーポリシーに同意しました。`,
		/** 送られた版が、いまの版と違う */
		unknownVersion: 'お約束が新しくなりました。読み直してから、もう一度同意してください。'
	},
	/** 3つの文書と、票と立場の記録への同意（Issue #291、設計書 docs/spec/291.md）。文書の文は copy/kiyaku.ts・copy/privacy.ts */
	agreement: {
		headings: { kiyaku: 'β版 利用規約', privacy: 'β版 プライバシーポリシー' },
		pageTitle: (heading: string) => `${heading}｜オープンソース立法府`,
		enactedOn: '制定日：2026年12月24日',
		contact: 'お問い合わせの窓口へ',
		/** フッターと、同意の欄のリンク */
		docs: [
			{ href: '/yakusoku', name: 'β版のお約束' },
			{ href: '/kiyaku', name: '利用規約' },
			{ href: '/privacy', name: 'プライバシーポリシー' }
		],
		docsLead: '同意の前に、読んでください（新しいタブで開きます）。',
		agreeLabel: 'β版のお約束と利用規約、プライバシーポリシーに同意します',
		agreeRequired: '3つの文書を読んで、チェックを入れてください。',
		recordsLabel: '票と立場の記録を集め、プライバシーポリシーの目的に使うことに同意します',
		recordsHelp: '法案への票と、賛成寄り・反対寄りなどの立場を、票の集計や不正の防止に使います。だれがどう投票したかは公開しません。',
		recordsRequired: 'この同意も要ります。チェックを入れてください。'
	},
	footer: {
		rules: 'きまり',
		site: 'このサイト',
		others: 'ほかの画面',
		asobikata: '遊び方',
		/** スマホで見せる短い字。読み上げの名前は PC と同じ */
		contactShort: 'お問い合わせ'
	},
	/** 更新履歴とこれからの予定（Issue #313）。更新と予定の文は koushin.ts */
	koushin: {
		pageTitle: '更新履歴｜オープンソース立法府',
		heading: '更新履歴',
		now: 'いまのバージョン',
		current: (version: string, date: string) => `${version}（${jaDate(date)}に更新）`,
		plans: 'これからの予定',
		plansNote: '予定は、変わったり、やめたりすることがあります。',
		making: '作っているもの',
		thinking: '考えているもの',
		updates: 'これまでの更新',
		version: (version: string, date: string) => `${version}（${jaDate(date)}）`,
		kinds: { added: '新しくできること', changed: '変わったこと', fixed: '直したこと' }
	},
	/** 問い合わせの窓口（Issue #231 基準4。設計書 docs/spec/231-b.md の A〜H） */
	contact: {
		pageTitle: 'お問い合わせ・削除依頼｜オープンソース立法府',
		heading: 'お問い合わせ・削除依頼',
		/** フッターのリンク */
		footerLink: 'お問い合わせ・削除依頼',
		lead: 'ログインしなくても送れます。自分のことが書かれた投稿の削除も、ここから依頼できます。',
		address: CONTACT_ADDRESS,
		kind: '種類',
		kinds: { toiawase: '問い合わせ', sakujo: '削除依頼', igi: '運営の対応への異議', taikai: '退会と個人データ' },
		email: 'メールアドレス',
		target: '対象のページ',
		targetHelp: 'ページの URL か、どの投稿かが分かる言葉を書いてください。削除依頼では必ず書いてください。',
		body: '内容',
		withName: (name: string) => `あなたの表示名（${name}）を添えて送ります。`,
		loginFirst: 'ログインしてから送ると、本人の確かめが早く済みます。',
		login: 'ログインする',
		submit: '送る',
		sent: '受け付けました',
		sentNote: `返事が要るものには、書いていただいたアドレスに返信します。1週間たっても返事がなければ、${CONTACT_ADDRESS} へメールでお送りください。`,
		byMail: `ここから送れないときは、${CONTACT_ADDRESS} へメールでお送りください。`,
		failed: `送れませんでした。お手数ですが、${CONTACT_ADDRESS} へメールでお送りください。`,
		tooMany: `いまは、ここからこれ以上送れません。お急ぎのときは、${CONTACT_ADDRESS} へメールでお送りください。`,
		invalid: '入力を確かめてください。',
		errors: {
			required: 'ここを入れてください。',
			newline: '改行は入れられません。',
			control: '使えない文字が入っています。',
			tooLong: '長すぎます。短くしてください。',
			format: 'メールアドレスの形を確かめてください。',
			invalid: '入力を確かめてください。'
		},
		/** 運営に届くメール */
		mail: {
			subject: (kind: string, sender: string) => `[オープンソース立法府] ${kind}（${sender}）`,
			member: (name: string) => `ログイン中：${name}`,
			guest: 'ログインなし',
			lead: '本人かどうかの印は、件名の「ログイン中」だけです。ここから下は、送り主が書いたものです。',
			noTarget: 'なし'
		},
		/** 運営へのメール：会期の終わりの処理の失敗（Issue #203） */
		cron: {
			subject: '[オープンソース立法府] 会期の終わりの処理に失敗しました',
			text: (at: number, sessionKey: string, failure: string) =>
				`会期の終わりの処理が失敗しました。次の日の 0時1分に、もう一度走ります。\n\n日時：${jaDateTimeFull(at)}\n実行した時点の1つ前の会期：${sessionKey}（それより前の会期や、委員長選挙の失敗のこともあります）\n失敗の種類：${failure}\n\n続けて届くときは、Cloudflare の記録（Workers の Logs）を見てください。`
		},
		/** 非表示の知らせと /unei のリンク */
		appeal: '異議を送る',
		removal: '削除を依頼する',
		uneiNote: '対応に納得できないときや、自分のことが書かれた投稿を消してほしいときは、お知らせください。'
	},
	/** アカウントの停止（Issue #231 基準3。事例は docs/teishi-kijun.md の表と同じ） */
	suspension: {
		cases: {
			spam: '宣伝や無関係な投稿の繰り返し',
			troll: '荒らし（悪質でないもの）',
			attack: '人への攻撃・差別',
			privacy: '他人の個人情報を書く',
			repeat: '非表示にした内容を書き直して繰り返す',
			exposure: '個人情報をさらす目的の投稿',
			multi: '複数のアカウントでの投票や評価',
			impersonation: 'なりすまし',
			threat: '脅迫や犯罪の予告',
			fraud: '組織的な不正投票',
			credential: '議員・有識者の認証をいつわる'
		} satisfies Record<SuspensionCase, string>,
		days: (n: number) => `${n}日`,
		/** 書き込みを断るとき */
		refused: (reason: SuspensionCase, until: number): string => `運営があなたのアカウントを止めています（理由：${ja.suspension.cases[reason]}）。${jaDateTime(until)}まで書き込めません。異議は、お問い合わせから送れます。`,
		/** わたしの記録 */
		mine: {
			heading: 'アカウントの停止',
			until: (at: number) => `${jaDateTimeFull(at)}まで、書き込みができません。読むことと、停止の前に割り当てられた法案への投票はできます。`,
			reason: (label: string) => `理由：${label}`,
			note: '運営から'
		},
		/** 運営の画面 */
		staff: {
			pageTitle: 'アカウントを止める｜オープンソース立法府',
			heading: 'アカウントを止める',
			link: '書いた人のアカウントを止める',
			source: 'もとの投稿',
			sources: { issue: '課題', solution: '解決策', bill: '法案', post: '質疑・答弁・補足', amendment: '修正案', commentary: '専門家の解説', toben_question: '答弁イベントの質問', toben_answer: '答弁イベントの答弁' } satisfies Record<SuspensionSource, string>,
			hidden: (n: number) => `この人の投稿で、いま非表示のもの：${n}件`,
			history: (n: number) => `これまでの停止：${n}回`,
			period: (from: string, to: string, days: string) => `${from}〜${to}（${days}）`,
			repeat: '前の停止が終わってから180日以内なので、目安は1つ上の長さです。',
			rules: ['軽い1回目は、止めずに、投稿の非表示だけにします。', '意見や立場、法案の中身は、止める理由にしません。', '自殺や犯罪の予告は、止める前に、警察などへの相談を考えます。', '回線が同じだけでは、複数のアカウントと決めません。', '自分が関わった争いは、できるだけ別の運営に任せます。運営が1人なら、運営用のメモにそのことを書きます。'],
			reason: '事例',
			choose: '選んでください',
			option: (label: string, days: number) => `${label}（目安 ${days}日）`,
			length: '長さ',
			note: '本人に見せるメモ（何がいけなかったか。通報した人のことは書かないでください）',
			staffNote: '運営用のメモ（本人にも公開の記録にも出ません）',
			staffNoteHelp: '目安と違う長さにするときは、理由を必ず書いてください。',
			submit: 'アカウントを止める',
			back: '運営の画面に戻る',
			isStaff: '運営か運営協力者のアカウントは止められません。先に役職を外してください。',
			activeUntil: (at: string) => `このアカウントは、すでに${at}まで止めています。`,
			toList: '止めているアカウントへ',
			errors: { invalid: '入力を確かめてください', staffNote: '目安と違う長さにする理由を、運営用のメモに書いてください', active: 'すでに止めています' },
			listHeading: '止めているアカウント',
			listEmpty: '止めているアカウントはありません',
			until: (at: string) => `${at}まで`,
			noteOf: (note: string) => `本人に見せるメモ：${note}`,
			staffNoteOf: (note: string) => `運営用のメモ：${note}`,
			liftNote: '解除するメモ（本人にも公開の記録にも出ません）',
			lift: '解除する',
			notActive: 'すでに解除したか、期限が来ています'
		},
		/** 運営の記録（公開） */
		log: {
			heading: 'アカウントの停止',
			criteria: [
				'決まりに反する投稿や不正な投票があると、運営がアカウントを1日・7日・30日・90日のどれかで止めます。無期限には止めません。',
				'1日：宣伝や荒らしの繰り返し。7日：人への攻撃・差別、他人の個人情報を書くこと、非表示にした内容の書き直し。30日：個人情報をさらす目的の投稿、複数のアカウントでの投票や評価、なりすまし。90日：脅迫や犯罪の予告、組織的な不正投票、議員・有識者の認証をいつわること。',
				'前の停止が終わってから180日以内の繰り返しは、1つ上の長さを目安にします。軽い1回目は止めず、投稿を非表示にするだけにします。',
				'意見や立場、法案の中身は、止める理由にしません。',
				'だれを止めたかは公開しません。会期が終わったあとに、件数だけを出します。'
			],
			columns: { session: '会期', suspended: '止めた件数', lifted: '期限の前に解除した件数' },
			empty: '終わった会期に、停止はありません',
			count: (n: number) => `${n}件`
		}
	},
	/** 自分で決める名前（Issue #290。設計書 docs/spec/290.md） */
	names: {
		/** 運営が戻す理由（本人にも出す） */
		resetReasons: {
			role: '役や決まった表示とまぎらわしい',
			impersonation: 'ほかの人や団体になりすましている',
			attack: '人への攻撃・差別',
			privacy: '本名や連絡先など、個人の情報が入っている',
			obscene: 'わいせつな言葉',
			ad: '宣伝や誘導'
		} satisfies Record<NameResetReason, string>,
		/** わたしの記録 */
		mine: {
			label: { first: '名前を付ける', change: '名前を変える' },
			warning: '本名や連絡先は書かないでください。だれでも見られます。',
			help: '2〜12文字。ひらがな、カタカナ、漢字、英数字が使えます。一度決めると、30日間は変えられません。変えると、前に書いたものの名前も変わります。',
			history: '変える前の名前は、荒らし対策のため、運営だけが90日間見られます。',
			submit: 'この名前にする',
			/** 番号の名前に戻す（いつでもできる） */
			drop: {
				label: '番号の名前に戻す',
				lead: '「参加者」と新しい6桁の番号になります。前に書いたものの名前も変わります。いまの名前は、荒らし対策のため、運営だけが90日間見られます。',
				wait: '次に名前を付けられるのは、最後に名前を付けた日から30日後です。戻しても、この日は変わりません。',
				confirm: '番号の名前に戻すことを確かめました',
				submit: '番号の名前に戻す',
				done: '番号の名前に戻しました',
				unconfirmed: '確かめの欄に印を付けてください',
				already: 'すでに番号の名前です'
			},
			done: '名前を変えました',
			wait: (at: number) => `次に変えられるのは、${jaDateTimeFull(at)}からです。`,
			reset: (reason: string) => `運営が、名前を「参加者」と番号に戻しました。理由：${reason}`,
			resetWait: (at: number) => `${jaDateTimeFull(at)}から、また付けられます。`
		},
		errors: {
			tooShort: '2文字以上で書いてください',
			tooLong: '12文字以内で書いてください',
			newline: '改行は使えません',
			invisible: '見えない文字や、文字の向きを変える文字が入っています',
			marks: '文字の上に重ねる記号は使えません',
			space: '空白は使えません',
			url: 'URL やドメインは使えません',
			chars: 'ひらがな、カタカナ、漢字、英数字と、「ー」「・」「-」「_」だけが使えます',
			letters: '数字や記号だけの名前は使えません',
			reserved: '運営や議員、委員長などの役や、「参加者」などの決まった表示とまぎらわしい名前は使えません',
			same: 'いまと同じ名前です',
			/** いま使われているのか、前に使われたのかは分けない */
			taken: 'この名前は使えません。ほかの名前にしてください'
		} satisfies Record<NameError | 'same' | 'taken', string>,
		/** 委員会のページの候補の下（候補は投稿ではないので、通報の欄がない） */
		candidates: '名前に問題があるときは、お問い合わせからお知らせください',
		/** 運営の画面 */
		staff: {
			pageTitle: '名前を戻す｜オープンソース立法府',
			heading: '名前を戻す',
			link: '名前を戻す',
			source: '名前が出ている所',
			sources: { bill: '法案', commentary: '専門家の解説', toben_question: '答弁イベントの質問', toben_answer: '答弁イベントの答弁', committee: '委員会', verification: '認証した名前と同じ名前' } satisfies Record<NameSource, string>,
			rules: ['戻すと「参加者」と新しい6桁の番号になり、前に書いたものの名前も変わります。', '本人には、理由を知らせます。30日のあいだ、付け直せません。', '意見や立場は、戻す理由にしません。', 'だれのどの名前かは公開しません。会期が終わったあとに、件数だけを出します。'],
			empty: 'ここに、戻せる名前はありません',
			verified: (name: string) => `${name}：認証した名前です。認証の画面で扱います。`,
			toVerifications: '認証の画面へ',
			/** 名前の通報（投稿の通報とは分ける） */
			reportsHeading: '名前の通報',
			reportCount: (n: number) => `名前に問題がある ${n}件`,
			/** 名前の通報の「問題なし」（Issue #297）。公開の記録には出ない */
			dismissHelp: '名前は見えたまま、対応が要るものから外れます。新しい通報が来たら、また出ます。',
			own: '自分の名前も出ている所です。ほかの運営が確かめます。',
			checked: (at: string, again: boolean) => `${at}に「問題なし」と確かめました。${again ? 'そのあと、また通報がありました' : ''}`,
			dismissStale: 'もう確かめてあります。いまの状態を見て、やり直してください。',
			/** 認証の一覧の行 */
			clash: 'この名前と同じか、見分けのつかない名前を、ほかの参加者が先に付けています。',
			past: '前の名前（90日で消えます）',
			pastRow: (name: string, at: string, reset: boolean) => `${name}（${at}まで${reset ? '。運営が戻した名前' : ''}）`,
			alreadyNumber: '番号の名前なので、戻す必要はありません',
			reason: '理由（本人に見せます）',
			choose: '選んでください',
			submit: '番号の名前に戻す',
			done: '名前を戻しました',
			back: '運営の画面に戻る',
			invalid: '理由を選んでください',
			changed: '名前がすでに変わっています。もう一度確かめてください'
		},
		/** 運営の記録（公開） */
		log: {
			heading: '名前を戻した件数',
			lead: '役とまぎらわしい名前、なりすまし、人への攻撃、個人の情報、わいせつな言葉、宣伝の名前は、運営が「参加者」と番号に戻します。だれのどの名前かは公開しません。会期が終わったあとに、件数だけを出します。',
			columns: { session: '会期', count: '戻した件数' },
			empty: '終わった会期に、戻した名前はありません',
			count: (n: number) => `${n}件`
		}
	},
	/** 全体のメニュー（PcHeader・SpNav、Issue #85） */
	menu: {
		label: 'メニュー',
		pageTitle: 'メニュー｜オープンソース立法府',
		search: '検索',
		/** メニューの画面（/menu、Issue #364）の組の見出し。「きまり」と「このサイト」はフッターと同じ */
		groups: { you: 'あなた', see: '見る', howto: '使い方' },
		asobikata: '遊び方（5分）',
		tabs: { home: 'ホーム', kadai: '課題', houan: '法案', saiketsu: '採決', hourei: '法律', toukei: 'データ' },
		mine: 'わたしの記録',
		/** ログインしていないとき、「わたしの記録」の代わりに出す（Issue #348） */
		login: 'ログイン',
		crumbs: 'いまいる場所',
		crumbSeparator: '／',
		/** パンくずの後ろ（そのページの名前）。中身が題名のページは題名を出す */
		pages: {
			issue: '課題の詳細',
			ifLaw: (title: string) => `${title}（IF法律）`,
			compare: (title: string) => `${title}（改正で変わったところ）`
		}
	},
	/** 法律の一覧と検索（/hourei、Issue #163。SpLaws・PcLaws） */
	laws: {
		pageTitle: '法律｜オープンソース立法府',
		heading: '法律',
		searchLabel: '法律を探す',
		searchPlaceholder: '法令名・読み・略称・番号',
		searchHint: '条文の言葉は3文字以上で探せます',
		playableHeading: 'いま遊べる法律',
		playableOf: (committees: string[]) => `${committees.map((c) => `${c}委員会`).join('、')}の対象`,
		categoryHeading: '分野から探す',
		categoryHeadingPc: '分野',
		categoryAll: 'すべて',
		categoryCount: (n: number) => `${n.toLocaleString('ja-JP')}本`,
		moreCategories: (n: number) => `ほかの分野（全${n}分野）`,
		sortLabel: '並び順',
		sorts: { kana: '五十音', kaisei: '最近の改正', nagai: '長く変わっていない' },
		kanaIndex: '五十音の索引',
		readableHeading: '読める法律',
		readableMeta: (category: string | null, total: number | null) =>
			[category ?? 'すべての分野', total === null ? null : `${total.toLocaleString('ja-JP')}本`, '最新の版だけ', '遊べる法律も含む']
				.filter((s) => s !== null)
				.join(' ・ '),
		columns: { title: '法令名', lawNum: '法令番号', amended: '最後の改正' },
		/** 法令名（略称） */
		titleWithAbbrev: (title: string, abbrev: string | null) => (abbrev ? `${title}（${abbrev}）` : title),
		amendedMonth: (iso: string) => jaMonth(iso),
		/** スマホの行は「2022年6月改正」（PC は「最後の改正」の列なので付けない） */
		amendedSuffix: '改正',
		sep: ' ・ ',
		/** 制定から改正のない法律（Issue #304） */
		enactedMonth: (iso: string) => `${jaMonth(iso)}制定`,
		unchangedYears: (years: number) => `${years}年変わっていない`,
		tags: { playable: '遊べる', ifChanged: 'IF法律で変更あり', deliberating: '審議中の法案あり' },
		range: (from: number, to: number) => `${from}〜${to}件目`,
		prevPage: '前の50件',
		nextPage: '次の50件',
		empty: '当てはまる法律はまだありません',
		none: '見つかりませんでした',
		noneByName: '法令名・読み・略称・番号では見つかりませんでした',
		articlesHeading: '条文から',
		articlesMore: 'ほかにも当てはまる条があります。言葉を足してしぼりこんでください',
		articlesShort: '2文字の言葉では、遊べる法律の条文だけを探しました。ほかの法律の条文は3文字以上で探せます'
	},
	law: {
		pageTitle: (title: string) => `${title}｜オープンソース立法府`,
		asOf: (date: string) => `${jaDate(date)}施行の版`,
		// 1年未満は年数を出さない（2026-11-02 決定）
		amended: (date: string, years: number) =>
			years < 1 ? `${jaMonth(date)}に改正` : `${jaMonth(date)}に改正・${years}年変わっていない`,
		// 2017年4月より後に制定された法令で、制定のあと変わっていない条（Issue #18。1年未満は年数を出さない）
		enacted: (date: string, years: number) =>
			years < 1 ? `${jaMonth(date)}に制定` : `${jaMonth(date)}に制定・${years}年変わっていない`,
		unchangedSinceBaseline: '2017年4月より前から変更なし',
		history: '改正履歴',
		enforced: '施行された改正',
		scheduled: '施行予定',
		beforeBaseline: '2017年4月より前の改正は準備中',
		compareLink: '改正で変わったところ',
		/** スマホのタブ。幅が足りないので短くする */
		compareShort: '改正の変更点',
		toc: '目次',
		openToc: '目次から探す',
		/** タブの下の注意書きをたたむ1行（Issue #368） */
		about: 'このページについて（省いているもの）',
		band: (titles: string[]) => titles.join('／'),
		openRecord: '変わった記録を見る',
		recordTitle: (label: string) => `${label}が変わった記録`,
		enforcedOn: (date: string) => `${jaDate(date)} 施行`,
		enactedOn: (date: string) => `${jaDate(date)} 制定`,
		enactment: '制定',
		then: (label: string) => `（当時は${label}）`,
		recordBeforeBaseline: '2017年4月より前',
		recordPreparing: '条文ごとの記録は準備中',
		recordFailed: '変わった記録を読み込めませんでした。もう一度押してください。',
		/** 本則だけを載せていることの断り（Issue #229）。何があるかは分からないので、あるとは言い切らない */
		mainOnly: {
			lead: 'このページに載せているのは本則だけです。附則や別表があるときは、省いています。条文の中の図も、省いていることがあります。',
			leadWithExtras: (appdx: number, suppl: number) => `このページに載せているのは本則です。${extrasName(appdx, suppl)}は、別のページで読めます。条文の中の図は、省いています。`,
			leadNoExtras: 'この法律に、附則と別表はありません。条文の中の図は、省いています。',
			link: '全文をe-Gov法令検索で読む',
			// 切り替え（LawSwitch）の「現実の法律」を指す。同じ行き先のリンクを2つ並べない
			ifLead: 'このページに載せているのは本則だけです。原文は、「現実の法律」に切り替えると、e-Gov法令検索へのリンクから読めます。'
		},
		/** 附則と別表のページ（Issue #229） */
		extras: {
			open: (appdx: number, suppl: number) => `${extrasName(appdx, suppl)}を読む（${extrasCount(appdx, suppl)}）`,
			heading: '附則と別表',
			pageTitle: (title: string, page: number) => `${title}の附則と別表${page > 1 ? `（${page}ページ目）` : ''}｜オープンソース立法府`,
			lead: '附則は、新しい順に並べています。図や様式は、省いています。',
			toc: (n: number) => `目次（${n}件）`,
			/** 附則の見出し。改正法の番号がないものは、法律ができたときの附則 */
			supplTitle: (title: string, lawNum: string | null) => `${title}　${lawNum ?? '制定時'}`,
			continued: '（つづき）',
			table: '表',
			omitted: '図や様式は、ここでは省いています。',
			omittedLink: 'e-Gov法令検索で見る',
			back: '本則を読む',
			page: (page: number, pages: number) => `${page} / ${pages} ページ`,
			prev: '前のページ',
			next: '次のページ',
			pager: 'ページの移動'
		},
		// 読める法律のページ（Issue #162 決めたこと4）。版の履歴がないので、改正の記録と比較は出さない
		readable: '読める法律（最新の版だけ）',
		/** 法令番号と最後の改正。改正がなければ「制定から改正なし」と公布日 */
		readableMeta: (lawNum: string, lastAmended: string | null, promulgated: string) =>
			`${lawNum} ・ ${lastAmended ? `最後の改正 ${jaDate(lastAmended)}施行` : `制定から改正なし（${jaDate(promulgated)}公布）`}`
	},
	/** 条だけのページ（Issue #164。画面の案 SpLawArticle・PcLawArticle） */
	lawArticle: {
		pageTitle: (lawTitle: string, label: string) => `${lawTitle} ${label}｜オープンソース立法府`,
		ifPageTitle: (lawTitle: string, label: string) => `${lawTitle} ${label}（IF法律）｜オープンソース立法府`,
		meta: (parts: string[]) => parts.join(' ・ '),
		real: '現実の法律',
		asOf: (date: string) => `${jaDate(date)}施行の版`,
		pager: '前後の条',
		prev: '前の条',
		next: '次の条',
		url: 'この条の URL',
		copy: 'コピー',
		copied: 'コピーしました',
		copyFailed: 'コピーできませんでした。URL を選んだので、そのままコピーしてください。',
		wholeLaw: '法律全体を読む',
		ifWholeLaw: 'IF法律全体を読む',
		toIf: 'IF法律のこの条を見る',
		toReal: '現実のこの条を見る',
		/** 条の「リンク元」（Issue #166）。法案の進みは bill.list.stages */
		backlinks: {
			heading: 'この条に触れている議論',
			bills: 'この条を変える法案',
			discussions: '課題・解決策・質疑',
			empty: 'まだありません',
			kinds: { issue: '課題', solution: '解決策', question: '質疑' },
			meta: (parts: string[]) => parts.join(' ・ '),
			/** "2027-08" → "2027年8月の会期"（開発用の短い会期の番号は、そのまま） */
			session: (key: string) => (/^\d{4}-\d{2}$/.test(key) ? `${jaMonth(key)}の会期` : key)
		}
	},
	/** 本文の「特商法9条」のリンクを押すと出る条のカード（Issue #165。画面の案 SpLawCard・PcLawCard） */
	lawCard: {
		real: '現実の法律',
		readable: '読める法律（最新の版だけ）',
		asOf: (iso: string) => `${jaMonth(iso)}時点`,
		firstOnly: (total: number) => `第1項だけ（全${total}項）`,
		meta: (parts: string[]) => parts.join(' ・ '),
		open: 'この条を開く',
		close: '閉じる',
		loading: '条文を読み込んでいます',
		failed: '条文を読み込めませんでした。「この条を開く」から読めます。'
	},
	/** 会期（Issue #44。画面の案 SpHome・PcHome） */
	session: {
		name: (s: Session) => (s.month === null ? `${jaTime(s.startsAt)}からの会期` : `${s.month}月の会期`),
		stages: STAGE_NAMES,
		now: 'いまは',
		week: (week: number) => `（${week}週目）`,
		progress: '会期の進み具合',
		/** スマホの棒の読み上げ */
		bar: (week: number, filled: boolean) => `${week}週目${filled ? '（済み）' : ''}`,
		/** スマホの次の段の始まり：[前, 日付, 後] */
		next: (s: Session): [string, string, string] =>
			s.stage === 'proposal'
				? ['質疑は', sessionPoint(s, s.deliberationAt, true), 'から']
				: s.stage === 'deliberation'
					? ['採決は', sessionPoint(s, s.voteAt, true), 'から']
					: ['次の会期は', sessionPoint(s, s.endsAt, true), 'から'],
		/** PC の 2:1:1 の区切り */
		segments: (s: Session) => ['1〜2週 発議', '3週 質疑・修正', `4週 採決（${sessionPoint(s, s.voteAt, false)}から）`]
	},
	/** いまの時期の帯と、いまできること（Issue #295・#365）。日付は会期の決まりの値から作る */
	period: {
		label: 'いまの時期',
		/** 一覧の帯：[太字, 後] */
		now: (s: Session): [string, string] => {
			const end = { proposal: s.deliberationAt, deliberation: s.voteAt, vote: s.endsAt }[s.stage];
			return [`いまは${STAGE_NAMES[s.stage]}`, `（${lastDay(s, end)}まで）`];
		},
		/** ホームの折りたたみの見出し */
		more: 'ほかにいまできること',
		/** 期間ごとにできること。「課題を書く」「課題に解決策を書く」は、どの期間でもできる */
		todo: {
			proposal: [
				{ href: '/houan/kaku', label: '法案を書く' },
				{ href: '/houan?tab=shitagaki', label: 'よいと思う法案に賛同する' },
				{ href: '/kadai/kaku', label: '課題を書く' },
				{ href: '/kadai', label: '課題に「わかる」を押す・解決策を書く' }
			],
			deliberation: [
				{ href: '/houan', label: '審議中の法案に質問する・修正案を出す' },
				{ href: '/kadai/kaku', label: '課題を書く' },
				{ href: '/kadai', label: '課題に「わかる」を押す・解決策を書く' },
				{ href: '/houan?tab=shitagaki', label: '法案の下書きに賛同する' }
			],
			vote: [
				{ href: '/saiketsu', label: '割り当て法案に投票する' },
				{ href: '/kadai/kaku', label: '課題を書く' },
				{ href: '/kadai', label: '課題に「わかる」を押す・解決策を書く' },
				{ href: '/houan?tab=shitagaki', label: '法案の下書きに賛同する' }
			]
		},
		/** 議員にできるのは、質疑の期間の質問だけ（docs/spec/158.md の 3） */
		legislatorTodo: { proposal: [], deliberation: [{ href: '/houan', label: '審議中の法案に質問する' }], vote: [] },
		/** 法案の一覧の帯のリンク（Issue #365）。先にあるものから、いま開いているタブでない1つを出す。スマホの1行に収まる長さにする */
		bills: {
			proposal: [{ href: '/houan/kaku', label: '法案を書く' }],
			deliberation: [
				{ href: '/houan?tab=shitagaki', label: '下書きに賛同する' },
				{ href: '/houan', label: '法案に質問する' }
			],
			vote: [
				{ href: '/houan?tab=shitagaki', label: '法案の下書きに賛同する' },
				{ href: '/saiketsu', label: '割り当て法案に投票する' }
			]
		},
		legislatorBills: { proposal: [], deliberation: [{ href: '/houan', label: '法案に質問する' }], vote: [] },
		/** 発議の期間のほかで出す */
		drafts: 'いま発議した法案は、次の会期で審議します。',
		/** 質疑・修正案のタブ。s はその法案を審議する会期 */
		window: (kind: 'question' | 'amendment', s: Session, ended: boolean) =>
			ended
				? `この法案の${kind === 'question' ? '質疑' : '修正案'}の受け付けは、${lastDay(s, s.voteAt)}で終わりました。`
				: `この法案に${kind === 'question' ? '質疑を書ける' : '修正案を出せる'}のは、${sessionPoint(s, s.deliberationAt, false)}から${lastDay(s, s.voteAt)}までです。`
	},
	/** サンプルの課題・法案・採決（Issue #295）。1つの話でつなぐ。変える法律は実在しないもの */
	sample: {
		badge: 'サンプル',
		notice: '書き方と見え方の例です。実際の投稿ではありません。',
		pageTitle: (title: string) => `サンプル：${title}｜オープンソース立法府`,
		order: 'サンプルの順番',
		steps: {
			issue: { href: '/kadai/sample', label: '課題のサンプル' },
			bill: { href: '/houan/sample', label: '法案のサンプル' },
			vote: { href: '/saiketsu/sample', label: '採決のサンプル' }
		},
		entry: { issue: '課題のサンプルを見る', bill: '法案のサンプルを見る', vote: '採決のサンプルで投票を試す' },
		issue: {
			title: 'ネットの定期購入をやめたいのに、電話がつながらない',
			affected: 'ネットで定期購入を申し込んだ人。とくに、平日の昼に電話をかけられない人。',
			example:
				'初回だけ安い化粧品をネットで申し込んだら、毎月届く定期購入でした。やめるには電話が必要ですが、受け付けは平日の昼だけで、何度かけてもつながりません。そのあいだに次の商品が届き、代金がかかりました。',
			supportNote: '実際の課題では、ここに「わかる」のボタンが出ます。同じことで困っていたら押します。',
			solution: 'ネットで申し込めるものは、ネットでもやめられるようにする。',
			solutionNote: '解決策は、だれでもふつうの文章で書けます。法案は、解決策をもとに書きます。'
		},
		bill: {
			title: 'サンプル定期購入法の一部を改正する法案',
			summary: ['いまは、定期購入をやめるには電話が必要です。', '申し込んだときと同じ方法でも、やめられるようにします。', 'お店が準備できるように、6か月後から始めます。'],
			changesHeading: '変更点',
			changesNote: 'サンプル定期購入法は、このサンプルのために作った架空の法律です。「−」と取り消し線が削除、「＋」と下線が追加です。',
			changes: [
				{
					heading: 'サンプル定期購入法 第5条（書きかえ）',
					parts: [{ value: '定期購入の解約は、電話' }, { value: 'により', removed: true }, { value: '又は申込みと同じ方法により、', added: true }, { value: '申し出ることができる。' }]
				},
				{ heading: '附則（新しく追加）', parts: [{ value: 'この法律は、公布の日から起算して六月を経過した日から施行する。', added: true }] }
			],
			sideEffects: '小さなお店には、やめる手続きの画面を作る費用がかかります。',
			next: '実際の法案では、賛同が集まると発議できます。そのあと、質疑と修正をへて、採決に進みます。'
		},
		vote: {
			lead: '採決の期間になると、くじで選ばれた法案に投票します。ここでは、投票のしかたを試せます。',
			submit: '投票を試す',
			done: (choice: string) => `「${choice}」を選びました。サンプルなので、票は数えません。`,
			note: '実際の採決では、票の数は締切まで誰にも見えません。結果は、月が変わると出ます。'
		}
	},
	/** はじめての方へ：遊び方（Issue #131）。中学生でも読める言葉で。日付は会期の決まりの値から渡す */
	asobikata: {
		entry: 'はじめての方へ：遊び方（5分）',
		/** 法案の書き方のページの冒頭から戻るリンク */
		back: 'はじめての方へ：遊び方',
		pageTitle: (n: number) => `遊び方（${n} / 5）｜オープンソース立法府`,
		stepsLabel: '遊び方のステップ',
		pager: '前後のステップへ',
		stepCount: (n: number) => `ステップ ${n} / 5`,
		prev: '前へ',
		next: '次へ',
		home: 'ホームへ',
		/** 文は Issue #294 で確かめたもの。label は進み具合の棒の下の短い名前。launch は公開月か（Issue #228） */
		steps: (d: GuideRules, launch: boolean) => [
			{
				label: 'はじめに',
				title: 'どんなゲーム？',
				when: null,
				body: [
					'参加者が議員のように法案を書き、話し合い、投票して、架空の法律を変えていくゲームです。',
					'変わるのは「IF法律」です。いまの日本の法律をもとにした、「もしも」の法律です。現実の法律は変わりません。',
					'1か月でひと回りします。毎月1日に始まり、月末に投票が終わります。',
					'読むだけなら登録はいりません。法律の知識がなくても、困りごとを書くところから参加できます。'
				],
				links: []
			},
			{
				label: '困りごと',
				title: '困りごとを出す',
				when: 'いつでも',
				body: [
					'暮らしの中で「これはおかしい」「困っている」と思うことを、「課題」として書きます。だれが、どんなときに困るかを書くと伝わります。',
					'例：「ネットの定期購入をやめたいのに、電話がつながらない」',
					'同じことで困っている課題を見つけたら、「わかる」を押します。',
					'よくする方法を思いついたら、「解決策」を書きます。ふつうの文章でかまいません。'
				],
				links: [{ href: '/kadai', label: '課題を見る' }]
			},
			{
				label: '法案',
				title: '法案を書いて、賛同を集める',
				when: `毎月${d.proposeUntil}日まで`,
				body: [
					'解決策をもとに、法律のどこをどう変えるかを書いたものが「法案」です。',
					launch
						? `1月は、登録から${d.launchWaitDays}日たつと法案を書けます（2月からは、登録から${d.waitDays}日たってからです）。`
						: `法案を書けるのは、登録から${d.waitDays}日たってからです。`,
					`今月の参加者の${d.percent}%（最低${d.min}人）が賛同すると、正式に提出できます。これを「発議」といいます。`,
					'自分で書かなくても、よいと思う法案に賛同して応援できます。'
				],
				links: [
					{ href: '/houan', label: '法案を見る' },
					{ href: '/houan/kakikata', label: '法案の書き方を見る' }
				]
			},
			{
				label: '質問',
				title: '質問して、法案をよくする',
				when: `毎月${d.deliberation}日〜${d.discussUntil}日`,
				body: [
					'法案の分からないところや心配なところを質問します。これを「質疑」といいます。法案を出した人たちが答えます。',
					'「ここをこう直したほうがよい」と思ったら、修正案を出せます。',
					'反対の立場でも、筋が通っていると思った意見は評価できます。'
				],
				links: []
			},
			{
				label: '投票',
				title: '投票して決める',
				when: `毎月${d.vote}日〜月末`,
				body: [
					`くじで選ばれた法案（${d.assignments}本まで）に、賛成・反対・棄権で投票します。選ばれた法案すべてに投票すると、あなたの票が結果に数えられます。`,
					launch
						? `1月は、1月${d.discussUntil}日までに登録して、投稿や賛同などをした人の票が、結果に数えられます。`
						: '結果に数えられるのは、前の月までに登録して、投稿や賛同などをした人の票です。',
					'途中の票数は見えません。月が変わると結果が出ます。',
					`賛成が反対より多ければ可決です。可決した法案は、IF法律になります。投票した人が足りないとき（今月の参加者の${d.quorumPercent}%、最低${d.quorumMin}人）は、廃案になります。`,
					'まずは、課題を読んで「わかる」を押すところから始めましょう。'
				],
				links: [{ href: '/saiketsu', label: '採決を見る' }]
			}
		]
	},
	/**
	 * 説明の画面の図（Issue #225）。図にしか書いていないことは作らない（本文で同じことがわかる）。
	 * label は読み上げ用の説明。日付は会期の決まりの値から渡す
	 */
	figures: {
		/** 遊び方 1 / 5 */
		game: {
			label: '図：困りごとを出し、法案を書き、話し合い、投票して決めます。1か月でひと回りします。',
			nodes: [
				{ icon: 'issue', title: '困りごと', caption: '課題を出す' },
				{ icon: 'draft', title: '法案', caption: '変え方を書く' },
				{ icon: 'talk', title: '話し合い', caption: '質問して直す' },
				{ icon: 'vote', title: '投票', caption: 'みんなで決める' }
			] as const
		},
		/** 遊び方 2 / 5 */
		issue: {
			label: '図：課題を書くと、同じことでこまっている人が「わかる」を押し、よくする案が解決策としてつながります。',
			nodes: [
				{ icon: 'issue', title: '課題', caption: '困りごとを書く' },
				{ icon: 'support', title: 'わかる', caption: '同じ困りごとなら押す' },
				{ icon: 'solution', title: '解決策', caption: 'よくする案を書く' }
			] as const
		},
		/** 遊び方 3 / 5・4 / 5 の会期の帯。法案の書き方の流れの図でも使う */
		session: {
			label: (d: { proposeUntil: number; deliberation: number; discussUntil: number; vote: number }, step: number, name: string) =>
				`図：1か月の会期。発議は毎月1日〜${d.proposeUntil}日、質疑は${d.deliberation}日〜${d.discussUntil}日、採決は${d.vote}日〜月末。ステップ${step}でやることは、${name}です。`,
			heading: '1か月の会期（毎月くり返す）',
			segments: (d: { proposeUntil: number; deliberation: number; discussUntil: number; vote: number }) => [
				{ title: '発議', days: `1〜${d.proposeUntil}日` },
				{ title: '質疑', days: `${d.deliberation}〜${d.discussUntil}日` },
				{ title: '採決', days: `${d.vote}日〜月末` }
			],
			here: (step: number) => `ステップ${step}でやること`
		},
		/** 遊び方 5 / 5 */
		ifWorld: {
			label: '図：可決した法案は、IF法律を変えます。IF法律は架空の法律で、現実の法律は変わりません。',
			passed: '可決した法案',
			ifLaw: 'IF法律',
			fictional: '架空',
			changes: '変わる',
			realLaw: '現実の法律',
			unchanged: '変わらない'
		},
		/** 法案の書き方「法案ができるまで」 */
		billFlow: {
			label: (d: { proposeUntil: number; deliberation: number; discussUntil: number; vote: number }) =>
				`図：法案ができるまで。いつでも、課題と解決策を、登録すればだれでも出せて、提出者が法案の下書きを書き、ほかの人が賛同します。賛同がそろったら、提出者が「発議する」を押します（毎月${d.proposeUntil}日まで。自動では発議されません）。発議のあとは、日付で自動で進みます。会期は1か月で、発議は1日〜${d.proposeUntil}日、質疑と修正案は${d.deliberation}日〜${d.discussUntil}日、採決は${d.vote}日〜月末です。採決の結果、可決すると、IF法律になります。否決・廃案になると、提出者が「出し直す」を押して、新しい下書きを作れます。`,
			anytime: 'いつでも（自分たちで進めます）',
			nodes: [
				{ icon: 'issue', title: '課題', caption: '登録すればだれでも' },
				{ icon: 'solution', title: '解決策', caption: '登録すればだれでも' },
				{ icon: 'draft', title: '下書き', caption: '提出者が書く' },
				{ icon: 'person', title: '賛同集め', caption: 'ほかの人が賛同する' }
			] as const,
			ready: '賛同がそろったら',
			propose: '提出者が「発議する」を押します',
			proposeNote: (until: number) => `毎月${until}日まで。自動では発議されません`,
			session: '会期（1か月）',
			auto: '発議のあとは、日付で自動で進みます',
			/** 会期の帯の区切り（発議・質疑・採決の順）に添えるひとこと */
			segmentNotes: ['', '修正案も', ''],
			result: '採決の結果',
			passed: '可決すると',
			ifLaw: 'IF法律',
			fictional: '架空',
			failed: '否決・廃案になると',
			retry: '提出者が「出し直す」を押して、新しい下書きに'
		},
		/** 法案の書き方「法案の種類」。変わるところは、削除は取り消し線と「−」、追加は下線と「＋」 */
		kinds: {
			label: '図：法案の種類。改正は条の文を書きかえ・追加・削除します。廃止は法令をまるごと廃止します。制定は新しい法律を作り、第1条に目的を書きます。',
			del: '−',
			ins: '＋',
			items: [
				{ kind: 'amend', title: '改正', caption: '条を書きかえる・追加・削除する', heading: '第5条', lines: [{ del: '期間は十日' }, { ins: '期間は二十日' }] },
				{ kind: 'repeal', title: '廃止', caption: '法令をまるごと廃止する', heading: '○○法', lines: [{ del: '第1条' }, { del: '第2条' }] },
				{ kind: 'enact', title: '制定', caption: '新しい法律を作る', heading: '△△法', lines: [{ ins: '第1条（目的）' }, { ins: '第2条' }] }
			] as { kind: 'amend' | 'repeal' | 'enact'; title: string; caption: string; heading: string; lines: ({ del: string } | { ins: string })[] }[]
		},
		/** 法案の書き方「変える条の書き方」の例。左の札は、その行が何にあたるか */
		article: {
			caption: '書き方の例（左は、その行が何にあたるか）',
			paragraph: (n: number) => `第${n}項`,
			item: (n: number) => `第${n}号`,
			/** 行頭の書き方の説明（最初の号と、2項目の項にだけ付ける） */
			itemNote: '「一」と全角の空白',
			paragraphNote: '半角の「2」と全角の空白'
		},
		/** β版のお約束の要点 */
		yakusoku: {
			label: '図：お約束の要点。国会・政府とは関係のない非公式のゲームです。投稿は CC BY 4.0 で公開されます。1人1アカウントです。',
			points: [
				{ icon: 'game', title: '非公式のゲーム', caption: '国会・政府とは無関係' },
				{ icon: 'open', title: 'CC BY 4.0', caption: '投稿は公開されます' },
				{ icon: 'person', title: '1人1アカウント', caption: '複数は作れません' }
			] as const
		}
	},
	/** ログインしていない人のホームの、はじめの案内（Issue #398） */
	welcome: {
		heading: 'なれる！国会議員！',
		lead: '暮らしの困りごとを課題に出し、法案を書き、話し合い、投票して、架空の「IF法律」を変えていくゲームです。',
		free: '無料です。読むだけなら、登録はいりません。',
		unofficial: '国会・政府とは無関係の、非公式のサービスです。',
		howTo: '遊び方を見る（5分）',
		laws: '法律を読んでみる',
		join: '参加するには',
		joinFree: '課題を書いたり、投票したりするには、登録が要ります。',
		invite: '課題を書いたり、投票したりするには、登録と招待コードが要ります。',
		code: 'いま使える招待コード',
		codeNote: '人数に上限があります。登録の画面で入れてください。',
		noCode: 'いま配っている招待コードはありません。次に配るときは、ここに載せます。',
		login: '登録・ログインへ',
		soon: '1月の会期は、1月1日（金）から始まります。いまは、法律やサンプルを読めます。'
	},
	/** ホームの「注目の課題」（Issue #130。SpHome・PcHome） */
	featured: {
		heading: '注目の課題',
		more: '課題をもっと見る',
		supports: 'わかる'
	},
	/** 表示の設定（Issue #129。法令のページ） */
	display: {
		open: '表示の設定',
		size: '文字の大きさ',
		sizes: { m: '標準', l: '大きい', xl: 'とても大きい' },
		ruby: 'ふりがな',
		rubyOn: '付ける',
		rubyOff: '付けない',
		save: '保存する'
	},
	/** 法令用語のかんたんな説明（Issue #143） */
	glossary: {
		disclaimer: '運営が書いたかんたんな説明です。正確な意味は条文で確かめてください。'
	},
	/** 法律のあらましと疑問（Issue #256）。法律ごとの文は copy/laws/ に置く */
	lawGuide: {
		heading: 'あらまし',
		purpose: '何のための法律か',
		people: 'だれに関わるか',
		chapters: '章ごとのあらまし',
		questions: (count: number) => `疑問から探す（${count}つ）`,
		/** 答えの根拠の条へのリンクの一覧（読み上げ） */
		articles: '根拠の条文',
		stale: 'この説明を書いたあとに、条文が変わりました。いまの条文で確かめてください。',
		staleChapter: 'この章の条文が変わりました。いまの条文で確かめてください。',
		note: (date: string) => `運営が書いたかんたんな説明です。ここに書いていない例外もあります。正確な意味は条文で確かめてください。（${jaDate(date)}施行の版で書きました）`,
		ifNote: 'この法律のあらましと疑問は、「現実の法律」に切り替えると読めます。'
	},
	/** ホームの「今日の条文」（Issue #128。SpHome・PcHome）。どれだけ変わっていないかは law の文を使う */
	today: {
		heading: '今日の条文',
		join: ' ・ '
	},
	/** ホームの「あなたの割り当て法案」（Issue #127。SpHome・PcHome）。採決の前は本数が決まっていない */
	assignment: {
		/** 本数は決まったあとで、0本でないときだけ付ける */
		heading: (n: number | null) => (n ? `あなたの割り当て法案 ${n}本` : 'あなたの割り当て法案'),
		before: '採決が始まると、くじで法案が割り当てられます（3本まで）。すべてに投票すると、あなたの票が数えた票になります。',
		progress: (done: number, total: number) => `投票済み ${done} / ${total}本`,
		open: '割り当て法案を見る',
		list: '採決の一覧へ'
	},
	/** 質疑・答弁・補足と自分の考え（Issue #66。SpBillQA・PcBillQA） */
	post: {
		kinds: POST_KINDS,
		reportOpen: { question: 'この質疑を通報する', answer: 'この答弁を通報する', supplement: 'この補足を通報する' },
		reportDone: '通報を受け付けました',
		reportAlready: '通報済みです',
		hiddenOp: '非表示の投稿には操作できません',
		hiddenHeading: '非表示の投稿',
		hiddenAuto: '通報により非表示になっています',
		hiddenStaff: (reason: string) => `運営か委員長の確認により非表示になっています（理由：${reason}）`,
		parentHidden: '質疑が非表示のため出ていません',
		mergedOp: 'この質疑は別の質疑にまとめられました',
		mergedCount: (n: number) => `同じ内容の質疑を${n}件まとめました`,
		mergedHeading: 'まとめられた質疑',
		mergedLink: 'まとめた先の質疑を見る',
		mergedTargetHidden: 'まとめた先の質疑は今は非表示です',
		staffLink: '運営として対応する',
		pageTitle: (title: string) => `${title}の質疑｜オープンソース立法府`,
		writePageTitle: (title: string) => `${title}の質疑を書く｜オープンソース立法府`,
		stanceHeading: 'あなたの今の考え',
		onlyYou: '自分だけに見えます',
		/** PC で「自分だけに見えます」と残りの回数をつなぐ */
		noteJoin: ' ・ ',
		stances: { for: '賛成寄り', undecided: '未定', against: '反対寄り' },
		stanceLeft: (n: number) => `この会期はあと${n}回変えられます`,
		stanceNone: 'この会期はもう変えられません',
		stanceLimit: 'この会期はもう考えを変えられません。',
		filters: '質疑の絞り込み',
		all: 'すべて',
		waitingCount: (n: number) => `答弁待ち ${n}`,
		waiting: '答弁待ち',
		withRelated: '関連法案も',
		fromBill: (title: string) => `「${title}」の質疑`,
		empty: '質疑はまだありません',
		emptyWaiting: '答弁待ちの質疑はありません',
		/** いまの場面と論点（Issue #168。SpBillQA・PcBillQA） */
		points: {
			sceneLabel: 'いまの場面',
			/** 週の分からない発議の段（締切のあとの発議で、次の会期を待っている）は段の名前だけ */
			scene: (week: number | null, stage: string) => (week === null ? stage : `${week}週目：${stage}`),
			count: (n: number) => (n === 0 ? '論点はまだありません' : `論点は${n}${n < 10 ? 'つ' : '個'}`),
			heading: (scene: string, count: string) => `${scene}。${count}`,
			no: (n: number) => `論点${n}`,
			note: '論点は委員長が立てます',
			closedSummary: (n: number) => `閉じた論点 ${n}`,
			close: '閉じる',
			closeLabel: (n: number) => `論点${n}を閉じる`,
			formHeading: '論点を立てる',
			formNote: '委員長と事務局だけに見えます',
			field: '論点の見出し',
			fieldHint: (max: number) => `${max}字まで`,
			submit: '論点を立てる',
			opened: '論点を立てました',
			closed: '論点を閉じました',
			errors: {
				required: '見出しを書いてください。',
				tooLong: '見出しが長すぎます。字数を減らしてください。',
				newline: '改行は入れられません。',
				control: '使えない文字が入っています。',
				invalid: '見出しを確かめてください。'
			},
			forbidden: '論点を立てて閉じられるのは、委員長と代行中の理事、運営だけです。関わった法案ではできません。',
			windowClosed: '論点を立てて閉じられるのは、発議から採決の締切までです。',
			missing: 'その論点はありません。',
			alreadyClosed: 'この論点はもう閉じています。'
		},
		more: (n: number) => `質疑をもっと見る（${n}件）`,
		writeQuestion: '質疑を書く',
		questionField: '質疑の内容',
		answer: '答弁する',
		answerField: '答弁の内容',
		supplement: '補足する',
		supplementField: '補足の内容',
		send: '送る',
		back: '質疑の一覧に戻る',
		roles: { author: '提出者', cosponsor: '共同提出者', supporter: '賛同者' },
		/**
		 * 発言の役のタグ（Issue #169）。見出しは「提出者の答弁」「消費者保護委員会 委員長（2027年5月の会期）の質疑」のように本文の前に読む。
		 * 太字にするのは役の名前だけ。有識者・議員は認証バッジが印なので、ここには入れない
		 */
		tags: {
			asker: '質問者',
			/** committee は委員会の表の名前（「消費者保護」）。委員会が2つ以上あるときは、委員長は全体で1人なので付けない（null） */
			chair: (committee: string | null, role: 'chair' | 'director') => `${committee === null ? '' : `${committee}委員会 `}${role === 'chair' ? '委員長' : '理事'}`,
			/** "2027-05" → "（2027年5月の会期）"（開発用の短い会期の番号は、そのまま） */
			term: (key: string) => `（${/^\d{4}-\d{2}$/.test(key) ? `${jaMonth(key)}の会期` : key}）`,
			separator: '・',
			of: (kind: keyof typeof POST_KINDS) => `の${POST_KINDS[kind]}`,
			/** タグも名前もない発言 */
			plain: (kind: keyof typeof POST_KINDS) => POST_KINDS[kind]
		},
		readAnswer: (role: string) => `${role}の答弁を読む`,
		readAnswers: (n: number) => `答弁を読む（${n}件）`,
		tooNew: (at: number) => `登録したばかりのあいだは、質疑や答弁を書いたり、評価したりできません。${jaDateTime(at)}からできます。`,
		closed: 'いまは書けない時期です。',
		notAnswerer: '答弁できるのは提出者と賛同者だけです。',
		ownQuestion: '自分の質疑には答弁できません。',
		answererSupplement: '提出者と賛同者は、補足ではなく答弁を書いてください。',
		evaluations: { reasonable: '筋が通っている', changed: '考えが変わった' },
		evaluationHint: '考えが違っても、筋が通っていると思えば「筋が通っている」を押してください。',
		ownPost: '自分の投稿には評価を付けられません。',
		evaluationClosed: 'いまは評価できない時期です。',
		evaluationGone: 'この投稿は評価できません。'
	},
	/** 採決（Issue #70。SpVoteList・PcVoteList・SpVote・PcVote）。「有効票」は「数えた票」、「参考票」は「参考の票」と書く */
	vote: {
		listPageTitle: '採決｜オープンソース立法府',
		otherPageTitle: 'ほかの法案の採決｜オープンソース立法府',
		pageTitle: (title: string) => `${title}の採決｜オープンソース立法府`,
		billLink: '投票する',
		heading: '採決',
		/** 開発用の分の会期は時刻、カレンダーの月は0時まで */
		deadline: (s: Session) => `締切 ${s.month === null ? jaTime(s.endsAt) : `${jaDay(s.endsAt)}0時`}`,
		ofVote: 'の採決',
		before: (s: Session) => `採決は${sessionPoint(s, s.voteAt, true)}から始まります。`,
		assigned: '割り当て法案',
		votedSuffix: '投票済み',
		voted: '投票済み',
		notYet: 'まだ',
		toVote: '投票する',
		other: 'ほかの法案にも投票する',
		otherHeading: 'ほかの法案',
		otherLead: '割り当てのほかに、この会期に採決する法案です。',
		otherEmpty: 'ほかに採決する法案はありません。',
		prevPage: '前のページ',
		nextPage: '次のページ',
		pages: 'ほかの法案のページ',
		position: (n: number, total: number) => `割り当て ${n} / ${total}`,
		/** [前, 強調, 後] */
		pending: (total: number): [string, string, string] => [total === 1 ? '割り当ての法案に投票すると、あなたの票が' : `${total}本すべてに投票すると、あなたの票が`, '数えた票', 'になります。'],
		finished: (): [string, string, string] => ['割り当ての法案はすべて投票済みです。あなたの票は', '数えた票', 'になります。'],
		noAssignment: (): [string, string, string] => ['今回は割り当ての法案がありません。あなたの票は', '数えた票', 'になります。'],
		reference: 'このアカウントの票は参考の票として数えます。会期が始まる前日までに登録し、それまでに参加したことのある人の票を、可否に使います。',
		/** 公開月だけ（Issue #228） */
		launchReference: 'このアカウントの票は参考の票として数えます。1月の採決では、1月21日までに登録し、それまでに参加したことのある人の票を、可否に使います。',
		/** ホームと投票の画面では、説明を折りたたむ（Issue #365） */
		referenceBadge: '参考の票',
		referenceMore: 'くわしく',
		changesCount: (n: number) => `変更点 ${n}か所`,
		changesOpen: 'を見る',
		yourVote: 'あなたの票',
		choices: { yes: '賛成', no: '反対', abstain: '棄権（どちらにも入れない）' },
		choose: '票を選んでください',
		submit: '投票する',
		checking: '確認しています',
		abstainHint: '棄権は、変更点の一覧を開くと選べます。',
		secret: '票の数は締切まで誰にも見えません',
		done: '投票しました。締切までは変えられます。',
		backToList: '採決の一覧へ',
		readQuestions: '質疑を読む',
		amendmentNotice: '修正案が可決すると本文が変わることがあります',
		amendmentLink: '修正案を見る',
		closed: 'いまはこの法案に投票できません。'
	},
	/** 採決の結果（Issue #71。SpResult・PcResult。設計書 docs/spec/71.md） */
	result: {
		pageTitle: (title: string) => `${title}の採決の結果｜オープンソース立法府`,
		crumb: (s: Session) => `${ja.session.name(s)}の結果`,
		link: '結果を見る',
		before: '結果は締切のあとに出ます',
		counting: '結果を集計しています',
		words: { passed: '可決', rejected: '否決', lapsed: '廃案' },
		passedNote: 'IF法律になりました',
		rejectedNote: 'IF法律にはなりません',
		lapsedNote: (quorum: number) => `数えた票が定足数（${quorum}票）に届きませんでした`,
		notice: 'ゲームの中の結果です。世論調査ではありません。',
		reversed: '数えた票と参考の票で、可否が逆になりました',
		same: '結果は数えた票と同じでした',
		counted: (n: number) => `数えた票 ${n}`,
		choices: { yes: '賛成', no: '反対', abstain: '棄権' },
		referenceHeading: '参考の票（可否には使いません）',
		referenceOpen: '参考の票を開く',
		referenceLine: (yes: number, no: number, abstain: number) => `賛成 ${yes} ・ 反対 ${no} ・ 棄権 ${abstain}`,
		amendmentsHeading: '本案より先に採決した修正案',
		/** 結果（AmendmentStatus）の前 */
		amendmentRow: (location: string) => `${location} ・ `,
		amendmentsLink: '修正案を見る',
		billLink: '法案のページへ',
		/** 立場別の分布（Issue #87）。人数は出さない */
		stance: {
			heading: '立場別の分布',
			lead: '締切の時点の考え（賛成寄り・未定・反対寄り）ごとの、数えた票の割合です。人数が10人に満たない区分は出しません。',
			rows: { for: '賛成寄りだった人', undecided: '未定だった人', against: '反対寄りだった人' },
			corner: '締切の時点の考え',
			omitted: '人数が少ない区分は出していません',
			none: '人数が少ないため、立場別の分布は出していません'
		},
		/** 会期中の考えの動き（Issue #87） */
		motion: {
			link: '会期中の考えの動きを見る',
			pageTitle: (title: string) => `${title}の会期中の考えの動き｜オープンソース立法府`,
			crumb: '考えの動き',
			heading: '会期中の考えの動き',
			lead: 'この法案に考えを選んだ人が、会期の各週の終わりにどの考えだったかの割合です。まだ選んでいない人は未定に数えます。',
			stances: { for: '賛成寄り', undecided: '未定', against: '反対寄り' },
			part: (stance: string, ratio: number) => `${stance} ${ratio}%`,
			week: (n: number) => `${n}週目`,
			corner: '週',
			/** 図と同じ値の表を開く（Issue #368） */
			openTable: '表で見る',
			none: '人数が少ないため、考えの動きは出していません',
			voided: 'この結果は無効になったため、考えの動きは出していません',
			resultLink: '採決の結果へ'
		},
		percent: (n: number) => `${n}%`
	},
	/** 票の偏りの確認（Issue #73。設計書 docs/spec/73.md）。「異常」「検知」「確認中」は画面に出さない */
	review: {
		reviewing: '結果を確認しています',
		voided: '確認の結果、この採決は無効になりました',
		voidedReason: (note: string) => `理由：${note}`,
		signals: { new_accounts: '新しいアカウントの票の集中', same_line: '同じ回線からの票の集中', same_run: '同じ票の連続' },
		kanriHeading: '結果を確認している法案',
		kanriDetail: (flagged: number, maxLine: number, longestRun: number, runSeconds: number) => `偏りのある票 ${flagged} ・ 1回線の最大 ${maxLine} ・ 最長の連続 ${longestRun}票（${runSeconds}秒）`,
		withoutLabel: '除いたときの結果：',
		counts: (yes: number, no: number, abstain: number) => `賛成 ${yes} ・ 反対 ${no} ・ 棄権 ${abstain}`,
		involved: '自分が関わった法案は確認できません',
		confirm: '結果を確定する',
		void: 'この採決を無効にする',
		voidNote: '無効にする理由',
		voidHint: '理由は公開します。個人が分かることは書かないでください。',
		invalid: '内容を確かめてください。',
		closed: 'すでに確認された法案です。',
		logHeading: '採決の確認の記録',
		logCriteria: '票の偏りが見つかり、結果を左右するときは、運営が確かめるまで結果を公開しません。回線や人数やアカウントは、ここには出しません。',
		logColumns: { at: '見つかった日時', bill: '法案', kind: '見つかった偏り', status: 'どうなったか', decidedAt: '対応した日時', actor: 'だれが', note: '理由' },
		logStatus: { noted: '可決かどうかを左右しないので保留していません', open: '結果を確認しています', confirmed: '結果を確定した', voided: '無効にした' },
		logPages: '採決の確認の記録のページ'
	},
	/** IF世界の法令と要調整（Issue #72。SpLaw・PcLaw。設計書 docs/spec/72.md）。「分岐」「反映」は画面に出さない */
	ifLaw: {
		pageTitle: (title: string) => `${title}（IF法律）｜オープンソース立法府`,
		fictional: '架空の法令',
		real: '現実の法律',
		ifWorld: 'IF法律',
		/** 同じ法律の3つの見方のタブ（Issue #310） */
		switchLabel: 'この法律の見方',
		changedBy: 'IF法律で変わりました：',
		enactedBy: 'IF法律として新しくできました：',
		repealedBy: 'IF法律では廃止されました：',
		toLaw: 'IF法律の条文を見る',
		/** 法令が2本以上の法案（Issue #53） */
		toLawNamed: (title: string) => `IF法律の条文を見る（${title}）`,
		formNote: 'ここに出る条文は IF法律の最新です（架空の法令）',
		lawRepealed: 'この法令は IF法律で廃止されたので、法案の対象にできません。',
		lawRepealedNamed: (title: string) => `${title}は IF法律で廃止されたので、法案の対象にできません。外すか、ほかの法令を選んでください。`,
		conflictsHeading: 'ぶつかった条文',
		conflictsHint: '基にしたあとで、次の条文が変わりました。いまの条文を確かめて、変更後の条文を見直してください。',
		confirmLabel: 'いまの条文を確かめました',
		confirmRequired: 'いまの条文を確かめて、チェックを入れてください。',
		proposeBlocked: {
			repealed: 'この法令は IF法律で廃止されたので、発議できません。',
			title: '同じ名前の法律が IF法律にできたので、発議できません。法令名を直してください。',
			hidden: '変える条の中に、運営が非表示にしている条があるので、発議できません。',
			stale: '基にしたあとで条文が変わりました。編集の画面でいまの条文を確かめてから、発議してください。'
		},
		locked: '要調整の法案は、題名と種類と対象の法令を変えられません。',
		fix: '直す',
		fixHeading: '要調整の法案を直す',
		fixSubmit: '直して質疑に戻す',
		applying: 'IF法律にする手続きをしています',
		adjusting: {
			article: '可決しましたが、先に変わった条と重なるので、調整が要ります。',
			title: '可決しましたが、同じ名前の法律が先にできたので、調整が要ります。'
		},
		repealedNote: '可決しましたが、対象の法令が先に廃止されたので、IF法律になりません。',
		expired: '調整の期限までに直されなかったので、廃案になりました',
		due: (at: number) => `直す期限：${jaDateTime(at)}まで`
	},
	/** 現実の改正の取り込み（設計書 docs/spec/95.md）。「リベース」「同期」は使わない */
	torikomi: {
		pageTitle: (title: string) => `${title}の現実の改正の取り込み（IF法律）｜オープンソース立法府`,
		heading: '現実の改正の取り込み',
		intro: '会期の終わりに、施行された現実の改正を IF法律に取り込みます。IF法律で変えた条は、そのまま残ります。',
		empty: '取り込んだ現実の改正はまだありません',
		enforced: (date: string) => `${jaDate(date)}施行`,
		noChange: '条文の変更はありません',
		amendment: (title: string, num: string | null) => (num ? `${title}（${num}）` : title),
		side: (world: string, label: string) => `${world}：${label}`,
		changedHeading: '変わった条',
		conflictsHeading: 'ぶつかった条文',
		real: '現実の法律',
		ifWorld: 'IF法律',
		realGone: '現実の法律ではなくなりました',
		ifDeleted: 'IF法律では削除されています',
		changes: { amended: '変わりました', renumbered: '番号が変わりました', added: '足されました', removed: 'なくなりました' },
		moved: (before: string, after: string) => `${before}→${after}`,
		changedBy: 'IF法律で変えた法案：',
		mark: '現実の改正とぶつかっています',
		back: 'IF法律に戻る',
		goneRow: 'この条はなくなりました。選び直してください。',
		goneBody: '現実の法律からなくなりました'
	},
	/** ヘッダーのサイト名（スマホは見出し）の下の1行。IF法律を扱うページだけ、紫の札に変わる（Issue #293） */
	siteNote: { game: '非公式の立法ゲーム', fictional: '架空の法律です', staging: '確認用' },
	/** 会期のリプレイの、IF法律の節の帯の札 */
	ifBand: { label: 'IF法律' },
	/** 修正案（設計書 docs/spec/68.md）。「先議」は使わず「本案より先に採決」と書く */
	amendment: {
		reportOpen: 'この修正案を通報する',
		hiddenOp: '非表示の修正案には操作できません',
		hiddenHeading: '非表示の修正案',
		pageTitle: (title: string) => `${title}の修正案｜オープンソース立法府`,
		writePageTitle: (title: string) => `${title}の修正案を出す｜オープンソース立法府`,
		write: '修正案を出す',
		update: '更新する',
		updateHeading: (label: string) => `${label}の修正案を更新する`,
		empty: '修正案はまだありません',
		more: (n: number) => `修正案をもっと見る（${n}件）`,
		back: '修正案の一覧に戻る',
		coDrafterNotice: '採用されると、共同起草者として名前が出ます。',
		articleField: '変える条',
		articlePlaceholder: '選んでください',
		bodyField: '変更後の条文',
		reasonField: '理由（任意）',
		before: 'もとの本案',
		currentBill: 'いまの本案の条文',
		after: '修正案',
		reason: '理由',
		accept: '取り込む',
		acceptDeadline: '取り込めるのは採決の24時間前までです',
		supportAdd: '賛同する',
		supportRemove: '賛同を取り消す',
		supportLine: (n: number, left: number) => (left > 0 ? `賛同 ${n}人（あと ${left}人で本案より先に採決します）` : `賛同 ${n}人（本案より先に採決します）`),
		needsUpdate: '更新が必要です',
		voting: '本案より先に採決します',
		notVoted: '採決されません',
		awaiting: '結果を待っています',
		statuses: {
			accepted: '取り込まれました',
			passed: '可決',
			failed: '否決',
			superseded: '可決しましたが、同じ条の修正案が先に可決しました',
			lapsed: '定足数に届きませんでした',
			unvoted: '採決されませんでした'
		},
		secret: '票の数は締切まで誰にも見えません',
		reference: '参考の票として数えます',
		choices: { yes: '賛成', no: '反対', abstain: '棄権' },
		vote: '投票する',
		tooNew: (at: number) => `登録したばかりのあいだは、修正案を出したり賛同したりできません。${jaDateTime(at)}からできます。`,
		closed: 'いまは修正案を出したり賛同したりできない時期です。',
		voteClosed: 'いまは修正案に投票できない時期です。',
		notVoting: 'この修正案は採決されません。',
		acceptClosed: 'いまは取り込めない時期です。取り込めるのは採決の24時間前までです。',
		invalid: '入力の形が正しくありません。もう一度お試しください。',
		author: '提出者は修正案を出せません。',
		notAuthor: '取り込めるのは提出者だけです。',
		ownSupport: '提案者と提出者は賛同できません。',
		notMine: '更新できるのは提案者だけです。',
		noUpdate: 'この修正案は更新できません。',
		stale: 'この修正案か本案が変わりました。読み直してください。',
		staleForm: '本案が変わりました。読み直してから書いてください。',
		unchanged: 'いまの本案と同じ本文です。',
		unchangedOnUpdate: 'いまの本案と同じ本文になっているので、更新は要りません。',
		sameAsBase: '基にした条文と同じです。変更をやめる修正案は出せません。',
		noArticles: 'この法案には、修正案で変えられる条がありません。'
	},
	/** 法案の下書きの誤り（設計書 docs/spec/45.md 決めたこと9。画面は #46・#47） */
	bill: {
		/** 運営が非表示にした法案（docs/spec/231.md） */
		hidden: {
			/** 題名の代わり */
			title: '運営が非表示にした法案',
			pageTitle: '運営が非表示にした法案｜オープンソース立法府',
			auto: 'この法案は通報により非表示になっています',
			staff: (reason: string) => `この法案は運営の確認により非表示になっています（理由：${reason}）`,
			op: '非表示の法案には操作できません',
			vote: '運営が非表示にした法案です。中身を見て決められないので、棄権も選べます。',
			label: '非表示',
			/** 通報（docs/spec/231.md の D） */
			report: 'この法案を通報する',
			/** IF世界の条文の代わり（docs/spec/231.md の M） */
			article: '運営が非表示にしました',
			/** 新法の法令名の代わり（同 R） */
			law: '運営が非表示にした法律',
			/** 隠した条を変えようとしたとき（同 P） */
			locked: 'この条は運営が非表示にしているので、変えられません',
			lockedOption: '（運営が非表示にしています）'
		},
		/** 名前を並べるときの区切り */
		nameSeparator: '、',
		errors: {
			required: 'ここを書いてください。',
			tooLong: '長すぎます。字数を減らしてください。',
			newline: '改行は入れられません。',
			control: '使えない文字が入っています。',
			invalid: '種類を選んでください。',
			summaryLines: '3行要約は3行までにしてください。',
			lawTitleSuffix: '法令名は「法」か「法律」で終わるようにしてください。',
			lawCount: '対象の法令は1〜5本にしてください。',
			lawShape: '対象の法令の選び方が、法案の種類に合っていません。',
			lawNotInCommittee: '改正や廃止ができる法令ではありません。',
			duplicateLaw: '同じ法令が2回選ばれています。',
			changeCount: '変える条は、法案全体で50条までにしてください。',
			solutionCount: '元になった解決策を1〜5つ選んでください。',
			duplicateSolution: '同じ解決策が2回選ばれています。',
			solutionHidden: '引用できない解決策が入っています。'
		},
		/** 変更後の条文の欄（何行目かを添える） */
		bodyErrors: {
			required: '条文を書いてください。',
			tooLong: '条文が長すぎます（1条あたり10000字まで）。',
			control: '使えない文字が入っています。',
			paragraphOrder: '項の番号が順になっていません（2、3、4…と続けてください）。',
			itemOrder: '号の番号は、前の号より後ろの番号にしてください。',
			empty: '項や号の本文が空です。'
		},
		bodyErrorAt: (line: number, message: string) => `${line}行目：${message}`,
		formInvalid: '送られた内容を読み取れませんでした。ページを読み直してください。',
		lawRequired: '対象の法令を選んでください。',
		committeeRequired: '審議する委員会を選んでください。',
		lawDuplicate: 'ほかの枠と同じ法令です。別の法令を選ぶか、この法令を外してください。',
		lawTitleExists: '同じ名前の法律があります。別の名前にしてください。',
		fixErrors: '入力を直してください。誤りはそれぞれの欄のそばに出しています。',
		baseChanged: '条文が新しくなりました。開き直してください。',
		stale: '別の画面で先に保存されました。開き直してください。',
		tooNew: (at: number) => `登録したばかりのあいだは、法案を書けません。${jaDateTime(at)}から書けます。`,
		/** 書く画面（Issue #46。キャンバスに案がないので SpBillChanges の形で組む） */
		write: {
			pageTitle: '法案を書く｜オープンソース立法府',
			editPageTitle: (title: string) => `${title}を直す｜オープンソース立法府`,
			heading: '法案を書く',
			editHeading: '法案の下書きを直す',
			start: '法案は、課題の解決策から書き始めます。課題のページで、解決策の「この解決策から法案を書く」を押してください。',
			toIssues: '課題の一覧へ',
			kind: '種類',
			kindFixed: '種類は、書き始めたあとは変えられません。',
			kindHint: '制定（新しい法律）なら、どんなテーマでも出せます。改正と廃止は、対象の法律だけです。',
			title: '題名',
			titleHint: '法案の中身がひと目でわかる名前にします。正式名は種類と法令から自動で付きます。',
			/** 委員会が2つ以上あるときだけ出す（Issue #251） */
			committee: '審議する委員会',
			committeeHint: '新しい法律は、どんなテーマでも出せます。中身にいちばん近い委員会を選んでください。',
			committeeOption: (name: string, laws: string[]) => `${name}委員会${laws.length ? `（${laws.join('、')}）` : ''}`,
			committeeOf: (name: string) => `この法案は、${name}委員会で審議します。`,
			law: '対象の法令',
			lawPlaceholder: '選んでください',
			changes: '変える条',
			changesHint: '条ごとに、書きかえ・新しく追加・削除を選びます。50条まで並べられます。',
			row: (n: number) => `変更 ${n}`,
			op: '変え方',
			target: '変える条',
			targetPlaceholder: '条を選んでください',
			num: '足す条の番号',
			numHint: '「第3条の2」のように、前の条の枝番で書きます。',
			caption: '見出し',
			body: '変更後の条文',
			bodyHint: '2項からは行頭に半角の「2」と全角の空白、号は「一」と全角の空白を付けます。',
			loading: '条文を読み込んでいます…',
			loadFailed: '条文を読み込めませんでした。法令を選び直してください。',
			chooseLawFirst: '先に対象の法令を選んでください。',
			addRow: '変える条を足す',
			removeRow: 'この変更を外す',
			repealNote: '廃止の法案は、選んだ法令をまるごと廃止します。変える条は選びません。',
			/** 2本以上の法令（Issue #53） */
			addLaw: 'ほかの法令も変える',
			removeLaw: 'この法令を外す',
			otherLaw: (n: number) => `ほかの法令 ${n}`,
			relatedLaw: (n: number) => `関連する法令 ${n}`,
			lawOnly: '法令',
			lawHint: {
				amend: '1本の法案で、この法令もまとめて改正します。',
				enact: '新しい法律の附則で、この法令を改正する形になります。',
				repeal: '廃止の法案の附則で、この法令を廃止するか、一部を改正する形になります。'
			},
			action: '扱い',
			actions: { repeal: '廃止する', amend: '一部を改正する' },
			/** ほかの課題の解決策を探す（Issue #53） */
			searchLabel: 'ほかの課題の解決策を探す',
			searchButton: '探す',
			searchResults: '探した結果',
			choose: '選ぶ',
			chosen: '選んだ解決策',
			noResults: '当てはまる解決策はありません。',
			moreResults: '多いので一部だけを出しています。言葉を足して絞ってください。',
			searchFailed: '探せませんでした。もう一度お試しください。',
			issueOf: (title: string) => `課題：${title}`,
			/** 制定（Issue #47） */
			newTitle: '法令名',
			newTitleHint: '末尾は「法」か「法律」にします。正式名は「法令名＋案」になります。',
			enactHeading: '新しい法律の条',
			enactHint: '第1条は目的です。条の番号は順に自動で付きます。',
			article: (n: number) => `第${n}条`,
			articleBody: '条文',
			addArticle: '条を足す',
			removeArticle: 'この条を外す',
			/** ひな形の本文。mark は書きかえてもらう印（domain/bills.ts の ENACT_PLACEHOLDER） */
			enactTemplateBody: (mark: string) => `この法律は、${mark}することを目的とする。`,
			affected: '誰が困っているか',
			sideEffects: '副作用',
			summary: '3行要約（任意）',
			summaryHint: '1行に1つ、3行まで書けます。',
			supplementary: '附則（任意）',
			supplementaryHint: 'いつから始めるかなどを書きます。',
			solutions: '元になった解決策',
			solutionsHint: '5つまで選べます。',
			solutionsDropped: (n: number) => `非表示になった解決策${n}件は、保存すると引用から外れます。`,
			noCandidates: '引用できる解決策がなくなったので、この下書きは保存できません。',
			submit: '下書きを保存する',
			cancel: 'やめる'
		},
		kinds: { amend: '改正', repeal: '廃止', enact: '制定' },
		ops: { amend: '書きかえ', add: '新しく追加', delete: '削除', supplementary: '新しく追加' },
		/** 法案のいまの進み（Issue #50。一覧の言葉は list.stages） */
		progress: { draft: '下書き', proposed: '発議', deliberation: '質疑', vote: '採決', lapsed: '廃案', withdrawn: '撤回', passed: '可決', rejected: '否決', counting: '集計中', adjusting: '要調整', reviewing: '結果を確認しています' },
		/** 賛同と発議（Issue #49） */
		support: {
			count: (n: number) => `賛同 ${n}人`,
			separator: ' ・ ',
			add: '賛同する',
			remove: '賛同を取り消す',
			propose: '発議する',
			remaining: (n: number) => `発議にはあと${n}人`,
			tooNew: (at: number) => `登録したばかりのあいだは、賛同と発議ができません。${jaDateTime(at)}からできます。`,
			stale: 'この法案は直されました。読み直してから賛同してください。',
			staleRemove: 'この法案は直されたので、前の賛同は数えていません。ページを読み直してください。',
			closed: 'この法案は発議されたので、賛同の受け付けを終えました。',
			author: '自分の法案には賛同できません。',
			notAuthor: '発議できるのは提出者だけです。',
			short: '賛同が足りないので、まだ発議できません。',
			resetNotice: (n: number) => `保存すると、いまの賛同 ${n}人は数えなくなります。集め直しになります。`
		},
		/** 法案の書き方のページ（Issue #59）。数はルールの値から渡す */
		howto: {
			pageTitle: '法案の書き方｜オープンソース立法府',
			heading: '法案の書き方',
			lead: '課題と解決策から法案を書き、発議して採決されるまでの流れと、書き方の決まりです。',
			toc: '目次',
			sections: {
				flow: '法案ができるまで',
				start: '書き始める',
				kinds: '法案の種類',
				articles: '変える条の書き方',
				laws: '2本以上の法令',
				propose: '発議まで',
				after: '発議のあと'
			},
			flow: (proposeUntil: number, deliberation: number, vote: number) => [
				'だれかが課題を出し、ほかの人が解決策を出します。',
				'解決策から、提出者が法案の下書きを書きます。',
				'ほかの人が、下書きに賛同します。',
				`賛同がそろったら、提出者が「発議する」を押します（毎月${proposeUntil}日まで。自動では発議されません）。`,
				`毎月${deliberation}日から質疑です。修正案も出せます。毎月${vote}日から月末まで採決です。日付が来ると自動で進みます。`,
				'可決すると、IF法律になります。否決・廃案になったら、提出者が「出し直す」を押して、新しい下書きから始められます（対象の法令がIF法律で廃止されたときは、出し直せません）。'
			],
			flowNote: '課題・解決策・法案の下書きは、いつでも書けます。会期は1か月です。月ごとに、発議から採決までの流れを繰り返します。',
			/** launch は公開月か（Issue #228） */
			start: (days: number, solutions: number, launch: boolean) => [
				'課題のページで、解決策の「この解決策から法案を書く」を押すと書き始められます。',
				launch ? `1月は、登録から1日たつと法案を書けます（2月からは、登録から${days}日たってからです）。` : `法案を書けるのは、登録から${days}日たってからです。`,
				`元になった解決策は${solutions}つまで選べます。ほかの課題の解決策も、書く画面で探して足せます。`
			],
			kinds: [
				'改正：いまの法令の条を、書きかえ・新しく追加・削除します。',
				'廃止：法令をまるごと廃止します。変える条は選びません。',
				'制定：新しい法律を作ります。法令名は「法」か「法律」で終わるようにし、第1条には目的を書きます（見出しは「（目的）」）。'
			],
			kindsNote: '制定（新しい法律）なら、どんなテーマでも出せます。改正と廃止は、対象の法律だけです。改正で選べる条文は、IF法律の最新の条文です（架空の条文を含みます）。',
			articles: [
				'条を選ぶと、いまの見出しと条文が欄に入ります。変えたいところだけを直します。',
				'1行目は第1項です。2項からは行頭に半角の「2」と全角の空白を、号は「一」と全角の空白を付けます（全角の「２」は前の項の続きになります）。'
			],
			articlesExample: '事業者は、契約を結ぶ前に、次の事項を示さなければならない。\n一　契約の期間\n二　解約の方法\n2　前項の事項は、分かりやすく示さなければならない。',
			articlesAdd: '新しく追加する条は、前の条の枝番で「第3条の2」のように番号を決めます。',
			laws: (laws: number, changes: number) => [
				`1本の法案で、法令を${laws}本まで扱えます。`,
				'改正の法案で「ほかの法令も変える」を押すと、まとめて改正できます（「○○法等の一部を改正する法律案」になります）。',
				'制定と廃止の法案では、附則で関連する法令を改正する形になります。',
				`変える条は、法案全体で${changes}条までです。`
			],
			propose: (percent: number, min: number, until: number) => [
				'下書きは何度でも直せます。共同提出者になった人も直せます。',
				`発議するには、今月の参加者の${percent}%（最低${min}人）の賛同が要ります。下書きを直すと、賛同は集め直しになります。`,
				`その月の審議に回るのは、毎月${until}日までに発議した法案です。${until + 1}日からの発議は、次の会期の審議に回ります。`
			],
			after: [
				'質疑の週に、ほかの人の質問に答弁します。ほかの人は、条ごとに修正案を出せます。',
				'採決の週に投票があり、結果が出ます。',
				'可決しても、先に変わった条とぶつかったときは、期限までに直すと次の会期に回ります。直さなければ廃案になります。'
			],
			startFrom: '法案は、課題の解決策から書き始めます。',
			toIssues: '課題の一覧へ'
		},
		/** 法案の一覧（SpBills・PcBills） */
		list: {
			pageTitle: '法案｜オープンソース立法府',
			heading: '法案',
			howto: '法案の書き方を見る',
			/** 委員会が2つ以上あるときだけ出す（Issue #251） */
			committees: '委員会で絞り込む',
			allCommittees: 'すべて',
			committee: (name: string) => `${name}委員会`,
			tabs: '法案のタブ',
			shingi: (n: number) => `${BILL_TAB_NAMES.shingi} ${n}`,
			shitagaki: (n: number) => `${BILL_TAB_NAMES.shitagaki} ${n}`,
			owari: BILL_TAB_NAMES.owari,
			/** タブの名前（数なし）。課題から生まれた法案の一覧の状態にも使う（Issue #125） */
			tabNames: BILL_TAB_NAMES,
			kind: '種類',
			bill: '法案',
			stage: '段階',
			stages: { draft: '下書き', proposed: '発議', deliberation: '質疑中', vote: '採決中', lapsed: '廃案', withdrawn: '撤回', passed: '可決', rejected: '否決', counting: '集計中', adjusting: '要調整', reviewing: '結果を確認しています' },
			support: '賛同',
			supportCell: (n: number) => `${n}人`,
			supportPrefix: ' ・ 賛同 ',
			empty: { shingi: '審議中の法案はありません。', shitagaki: '下書きはありません。', owari: '終わった法案はありません。' },
			pages: 'ページ送り',
			prevPage: '前のページ',
			nextPage: '次のページ'
		},
		staleRead: 'ほかの人が保存しました。読み直してください。',
		/** 共同提出者（設計書 docs/spec/76.md） */
		cosponsor: {
			heading: '共同提出者',
			names: '共同提出者',
			request: '共同提出者になりたいと申し出る',
			requestNote: '提出者が承認すると、この法案を一緒に編集し、答弁できます。承認されると賛同は外れます（賛同していたことが分かる場合があります）。承認のあとで抜けても、この法案には賛同も修正案もできません。',
			cancel: '申し出を取り下げる',
			accept: '承認する',
			decline: '断る',
			remove: '外す',
			removeConfirm: '外すと元に戻せません',
			leave: '共同提出者から抜ける',
			leaveConfirm: '抜けると元に戻せません。この法案には賛同も修正案もできなくなります',
			requestsHeading: '申し出',
			membersHeading: '共同提出者',
			none: '共同提出者の申し出はまだありません',
			more: (n: number) => `ほかに ${n} 件の申し出があります`,
			fullNote: '共同提出者は5人までです',
			leftNote: '共同提出者から抜けた法案です',
			declinedNote: '申し出は断られました',
			cosponsor: '共同提出者は賛同できません。',
			formerCosponsor: '共同提出者だった法案には賛同できません。',
			refused: {
				author: '提出者は申し出できません。',
				closed: '発議のあとは変えられません。読み直してください。',
				left: '共同提出者から抜けた法案には申し出できません。',
				declined: '申し出は断られました。',
				forbidden: 'この操作はできません。',
				full: '共同提出者は5人までです。'
			}
		},
		/** 撤回（設計書 docs/spec/76.md） */
		withdraw: {
			heading: '撤回',
			progress: (total: number, n: number) => `${total}人中${n}人が同意`,
			consent: '撤回に同意する',
			confirm: '撤回は元に戻せません。提出者と共同提出者の全員が同意すると撤回になります',
			cancel: '同意を取り消す',
			done: '撤回されました',
			result: 'この法案は撤回されました',
			closed: '採決が始まった法案や、撤回された法案は変えられません。',
			forbidden: '提出者と共同提出者だけが同意できます。'
		},
		/** 統合案（設計書 docs/spec/76.md） */
		merge: {
			heading: '統合案',
			start: '統合案を作る',
			create: '統合案を作る',
			withLabel: '相手の法案の番号',
			startNote: 'この法案を複製した統合案の下書きを作ります。元の法案の提出者と共同提出者の全員が同意すると発議でき、発議すると元の法案は撤回になります。',
			link: '統合案：',
			mergedInto: '統合案に統合されました：',
			separator: '、',
			waiting: '（同意待ち）',
			progress: (total: number, n: number) => `${total}人中${n}人が同意`,
			consent: '統合案に同意する',
			consentNote: '読んでいるこの版に同意します。同意すると統合案の共同提出者になり（賛同していれば外れます）、抜けてもこの統合案には賛同も修正案もできません。統合案を一緒に書くのは、普通の申し出と承認でできます。統合案が保存されると同意は集め直しになります。',
			consentConfirm: '発議されると、元の法案は撤回になります',
			revoke: '同意を取り消す',
			cancel: '統合案をやめる',
			merge: '元の法案の提出者全員の、いまの版への同意が要ります。',
			mergeClosed: '元の法案が取り下げられない状態になったので、統合案として発議できません。統合案をやめると普通の下書きに戻ります。',
			refused: {
				forbidden: 'この操作はできません。',
				closed: 'この組では統合案を作れないか、すでに変えられません。',
				stale: 'ほかの人が保存しました。読み直してください。',
				full: '共同提出者は5人までです。'
			}
		},
		/** 出し直し（設計書 docs/spec/75.md） */
		resubmit: {
			button: '出し直す',
			note: '中身を複製した新しい下書きを作ります。賛同は集め直します。',
			open: '出し直した法案を開く',
			origin: '元の法案：',
			fromResult: '法案のページで出し直す',
			notAuthor: '提出者だけが出し直せます。',
			closed: 'この法案は出し直せません。'
		},
		/** 法案のページ（SpBillSummary・SpBillChanges・PcBillSummary・PcBillChanges） */
		page: {
			pageTitle: (title: string) => `${title}｜オープンソース立法府`,
			changesPageTitle: (title: string) => `${title}の変更点｜オープンソース立法府`,
			tabs: '法案のページ',
			summaryTab: '概要',
			changesTab: (n: number) => `変更点 ${n}`,
			questionsTab: (n: number) => `質疑 ${n}`,
			amendmentsTab: (n: number) => `修正案 ${n}`,
			relatedHeading: '関連法案',
			relatedNote: '同じ条文を変える法案です',
			now: 'いま：',
			stagesHeading: 'いまの段階',
			stages: ['下書き', '発議', '委員会へ', '質疑', '採決', '結果'],
			here: '（いまここ）',
			/** スマホの「いま：」の次の行（docs/spec/50.md 決めたこと6） */
			nextLine: (name: string, s: Session, at: number) => `${name}は${sessionPoint(s, at, false)}から`,
			/** PC の段の日付（PcBillSummary） */
			stageFrom: (name: string, s: Session, at: number) => `${name}（${sessionPoint(s, at, false)}から）`,
			summaryHeading: '3行でいうと',
			affected: '誰が困っているか',
			sideEffects: '副作用',
			solutions: '元になった解決策',
			hiddenSolution: 'この解決策は非表示になっています',
			/** 名前は PersonName で後ろに並べる（認証のバッジを付けるため。Issue #157） */
			author: '提出者',
			coDrafters: '共同起草者',
			edit: '編集する',
			legendDel: '−消す',
			legendIns: '＋足す',
			place: '場所',
			after: '変更後',
			before: 'いま',
			none: '（なし）',
			deleted: '削除',
			supplementary: '附則',
			/** 変更点の見出し「1. 第1条 ・ 書きかえ」。番号・場所・種類に分けて組み立てる（PC の表は場所だけを見せる。Issue #122） */
			changeHeading: (n: number | null, location: string, op: string) => `${n === null ? '' : changeNumber(n)}${location}${changeOp(op)}`,
			changeNumber,
			changeOp,
			repeal: (title: string) => `${title}をまるごと廃止します。`,
			/** 条文全体のなかで見る（Issue #54） */
			fullTextLink: '条文全体のなかで見る',
			fullTextTitle: (bill: string, law: string) => `${law}（${bill}）の条文全体｜オープンソース立法府`,
			fullTextCrumb: '条文全体',
			fullTextNote: 'この法案が基にした条文に、変更点を重ねて出しています（架空の条文を含みます）。',
			fullTextBack: '変更点に戻る',
			fullTextLaws: '法令',
			fullTextChanged: '変わる条',
			fullTextRow: (location: string, op: string) => `${location} ・ ${op}`
		},
		changeErrors: {
			unknownProvision: 'この法令にない条です。',
			numMismatch: '条の番号が合っていません。',
			unchanged: 'いまの条文から変わっていません。',
			bodyMissing: '条文を書いてください。',
			captionTooLong: '見出しが長すぎます（100字まで）。',
			captionInvalid: '見出しに改行や使えない文字が入っています。',
			deleteDeleted: 'この条はもう削除されています。',
			deleteHasBody: '削除する条には条文を書けません。',
			addNotBranch: '新しい条は「第3条の2」のように、前の条の枝番にしてください。',
			addExists: 'その番号の条はもうあります。',
			addNoParent: '枝番の元になる条がありません。',
			duplicate: '同じ条に2つの変更があります。',
			enactNotAdd: '新しい法律では、条を書き足すことだけができます。',
			enactNumOrder: '新しい法律の条は、第1条から順に番号を付けてください。',
			enactPurpose: '新しい法律には、見出しが「（目的）」の第1条が要ります。',
			enactPlaceholder: '「○○」を書きかえてください。',
			amendEmpty: '変える条を1つ以上選んでください。',
			repealHasChanges: '廃止する法令には、変える条を書けません。'
		}
	},
	login: {
		pageTitle: 'ログイン｜オープンソース立法府',
		heading: 'ログイン',
		lead: 'お使いのアカウントで入れます。パスワードはいりません。読むだけなら、ログインもいりません。',
		/** 登録していない人へ。次の画面は ja.touroku。invite は、招待コードが要るあいだか（Issue #274） */
		newcomer: (invite: boolean) => `はじめての方も、このボタンから始めてください。${invite ? '登録には招待コードが要ります。' : '次の画面で登録します。'}`,
		providers: PROVIDER_NAMES,
		/** 提供元のボタン（3つ以上のときは、読み上げの名前だけに使う。Issue #287） */
		with: (name: string) => `${name}でログイン`,
		/** 隠している提供元に送られた（Issue #230・#266、設計書 docs/spec/230.md） */
		closed: (name: string) => `いま、${name}ではログインできません。`,
		sameButton: '次回も同じボタンを使ってください。ほかのボタンは、「わたしの記録」で足すまで、別のアカウントになります。',
		/** 前回使ったボタンの札（Issue #339） */
		lastUsed: '前回使用',
		/** PC の幅のときだけ出す */
		lineQr: 'パソコンのLINEは、QRコードログインが簡単です。',
		/** 新しい登録を止めているあいだ */
		signupClosed: 'いま、新しい登録を止めています。すでにアカウントのある方は、いままでどおりログインできます。',
		signupRefused: '新しい登録を止めているため、登録できませんでした。',
		failed: 'ログインできませんでした。もう一度お試しください。'
	},
	/** はじめての方の登録（Issue #275、設計書 docs/spec/275.md）。招待コードが要るかは、運営が切り替える */
	touroku: {
		pageTitle: 'はじめての方の登録｜オープンソース立法府',
		heading: 'はじめての方の登録',
		notYet: (provider: keyof typeof PROVIDER_NAMES) => `この${providerAccount(provider)}は、まだ登録されていません。`,
		how: (invite: boolean) => (invite ? '招待コードを入れると、参加できます。' : 'β版のきまりに同意すると、参加できます。'),
		/** 前回と違う方法で来た人に、登録の前に知らせる（Issue #339） */
		lastUsed: (last: keyof typeof PROVIDER_NAMES, closed: boolean) =>
			`このブラウザでは、前回${PROVIDER_NAMES[last]}でログインしています。登録済みの方は、${PROVIDER_NAMES[last]}でログインしてください。ほかの方法は、「わたしの記録」で足せます。${closed ? '' : 'このまま登録すると、別のアカウントになります。'}`,
		backToLast: (last: keyof typeof PROVIDER_NAMES) => `${PROVIDER_NAMES[last]}でログインする`,
		inviteLabel: '招待コード',
		inviteHelp: '配られた12文字の英数字です。',
		inviteMissing: '招待コードを入れてください。',
		inviteInvalid: '招待コードの形が違います。12文字の英数字を確かめてください。',
		inviteRefused: '招待コードが使えませんでした。コードを確かめてください。',
		agreeRefused: '同意を確かめられませんでした。2つのチェックを入れて、もう一度お試しください。',
		submit: (provider: keyof typeof PROVIDER_NAMES) => `${PROVIDER_NAMES[provider]}で登録する`,
		failed: '登録できませんでした。もう一度お試しください。',
		other: '別の方法でログインする',
		readHeading: (invite: boolean) => (invite ? '招待コードをお持ちでない方' : '登録しないで読む方'),
		readBody: '法律、課題、法案、採決の結果は、登録しなくても読めます。',
		read: '登録せずに読む'
	},
	/** はじめの設定（/hajimete。登録した直後に1回だけ。Issue #349、設計書 docs/spec/349.md） */
	hajimete: {
		pageTitle: 'はじめの設定｜オープンソース立法府',
		heading: 'はじめの設定',
		lead: '下の2つは、しなくても進めます。あとから「わたしの記録」でもできます。',
		name: '名前',
		now: (name: string) => `いまの名前は「${name}」です。`,
		next: '次へ'
	},
	/** 書き込みの前の確かめ（設計書 docs/spec/25.md） */
	guard: {
		/** 議員にできない書き込み（Issue #158） */
		legislator: '議員のアカウントではできません。閲覧と質疑ができます。',
		/** 議員だけの書き込み（Issue #150） */
		onlyLegislator: '議員のアカウントだけができます。',
		outsideJapan: '日本国内からのみ参加できます。見ることは国外からもできます。',
		turnstileFailed: '確認できませんでした。もう一度お試しください。',
		/** 送られた本文が大きすぎるか、大きさが分からない（Issue #329） */
		tooLarge: '文が長すぎて、受け付けられませんでした。短くしてから、もう一度お試しください。',
		lengthRequired: '送られた内容を受け付けられませんでした。ページを読み直してから、もう一度お試しください。',
		turnstileUnavailable: '確認の仕組みを読み込めませんでした。ページを読み直してください。',
		banned: (until: number) =>
			`制限を何度も超えたため、${jaDateTime(until)}まで、課題や解決策の投稿、「わかる」「考えが変わった」、通報ができません。法案の下書きを作ること、保存すること、賛同、発議、質疑、修正案、投票もできません。`,
		refusals: {
			'post-account': '課題は24時間に5件まで書けます。しばらくしてからお試しください。',
			'post-new': (retryAt: number, max: number) =>
				`登録したばかりのあいだは、課題は24時間に${max}件まで書けます。${jaDateTime(retryAt)}から次の課題を書けます。`,
			'post-ip': 'この回線から書ける課題の数を超えました。しばらくしてからお試しください。',
			// 課題の「わかる」と解決策の「わかる」「考えが変わった」は合わせて数える（設計書 docs/spec/34.md 決めたこと5）
			'support-day': '「わかる」と「考えが変わった」は、合わせて24時間に50回まで押せます。しばらくしてからお試しください。',
			'support-burst': '短いあいだに「わかる」や「考えが変わった」を何度も押しました。しばらくしてからお試しください。',
			'support-ip': 'この回線からは、この課題にこれ以上「わかる」を付けられません。',
			'report-day': '通報は24時間に10件までできます。しばらくしてからお試しください。',
			'solution-account': '解決策は24時間に10件まで書けます。しばらくしてからお試しください。',
			'solution-new': (retryAt: number) =>
				`登録したばかりのあいだは、解決策は24時間に3件まで書けます。${jaDateTime(retryAt)}から次の解決策を書けます。`,
			'solution-ip': 'この回線から書ける解決策の数を超えました。しばらくしてからお試しください。',
			'reaction-ip': 'この回線からは、この解決策にこれ以上押せません。',
			'bill-draft-account': '法案の下書きは24時間に3件まで作れます。しばらくしてからお試しください。',
			'bill-draft-ip': 'この回線から作れる法案の下書きの数を超えました。しばらくしてからお試しください。',
			'bill-save-account': '法案の下書きの保存は24時間に60回までです。しばらくしてからお試しください。',
			'question-day': '質疑は24時間に10件まで書けます。しばらくしてからお試しください。',
			'answer-day': '答弁は24時間に30件まで書けます。しばらくしてからお試しください。',
			'supplement-day': '補足は24時間に10件まで書けます。しばらくしてからお試しください。',
			'bill-post-burst': '短いあいだに質疑や答弁を何度も書きました。しばらくしてからお試しください。',
			'bill-post-ip': 'この回線から書ける質疑や答弁の数を超えました。しばらくしてからお試しください。',
			'evaluation-day': '評価は24時間に100回まで押せます（取り消しも1回に数えます）。しばらくしてからお試しください。',
			'evaluation-burst': '短いあいだに評価を何度も押しました。しばらくしてからお試しください。',
			'evaluation-ip': 'この回線からは、この投稿にこれ以上評価を付けられません。',
			'amendment-account': '修正案は24時間に5件まで出せます（更新も数えます）。しばらくしてからお試しください。',
			'amendment-ip': 'この回線から出せる修正案の数を超えました。しばらくしてからお試しください。',
			'vote-day': '票を入れたり変えたりできるのは24時間に100回までです。しばらくしてからお試しください。',
			'vote-burst': '短いあいだに票を何度も入れました。しばらくしてからお試しください。',
			'vote-ip': 'この回線から入れられる票の数を超えました。しばらくしてからお試しください。',
			'chair-vote-ip': 'この回線からは、この選挙にこれ以上票を入れられません。',
			'recall-ip': 'この回線からは、この解任動議にこれ以上署名できません。',
			'want-day': '「わたしも聞きたい」は、24時間に50回まで押せます。しばらくしてからお試しください。',
			'want-burst': '短いあいだに「わたしも聞きたい」を何度も押しました。しばらくしてからお試しください。',
			'want-ip': 'この回線からは、この質問にこれ以上「わたしも聞きたい」を付けられません。',
			'amendment-support-day': '修正案への賛同は24時間に30回まで押せます（取り消しも1回に数えます）。しばらくしてからお試しください。',
			'amendment-support-burst': '短いあいだに修正案への賛同を何度も押しました。しばらくしてからお試しください。',
			'amendment-support-ip': 'この回線からは、この修正案にこれ以上賛同できません。',
			'bill-cosponsor-day': '共同提出者の申し出は24時間に30回までです。しばらくしてからお試しください。',
			'bill-support-day': '賛同は24時間に30回まで押せます（取り消しも1回に数えます）。しばらくしてからお試しください。',
			'bill-support-burst': '短いあいだに賛同を何度も押しました。しばらくしてからお試しください。',
			'bill-support-ip': 'この回線からは、この法案にこれ以上賛同できません。'
		}
	},
	/** 通報（設計書 docs/spec/28.md） */
	report: {
		open: 'この課題を通報する',
		legend: '通報の理由（選ばなくてもかまいません）',
		reasons: {
			attack: '人への攻撃・差別',
			spam: '宣伝・荒らし',
			duplicate: '同じ課題がほかにある',
			name: '名前に問題がある',
			other: 'その他',
			none: '理由なし'
		},
		/** 名前が出る投稿（法案、解説、答弁イベント）だけ */
		nameHelp: '「名前に問題がある」は、投稿が見えなくなる数には入れず、運営が名前を確かめます。',
		noteLabel: 'その他の説明（200字まで）',
		criteria: '登録から24時間たった別々の3人から通報があると、運営か委員長が確認するまで一時的に見えなくなります。',
		/** 質疑・答弁・補足の通報の欄 */
		postCriteria: '登録から24時間たった別々の3人から通報があると、運営か委員長が確認するまで一時的に見えなくなります。その法案の提出者、賛同者、共同提出者の通報は数えません。',
		/** 修正案の通報の欄 */
		amendmentCriteria: '登録から24時間たった別々の3人から通報があると、運営か委員長が確認するまで一時的に見えなくなります（採決の24時間前から結果が出るまでは自動で見えなくなりません）。その法案の提出者、賛同者、共同提出者と、同じ法案に修正案を出した人、賛同している人の通報は数えません。',
		/** 法案の通報の欄（docs/spec/231.md の D・E） */
		billCriteria: '発議の前の法案は、登録から24時間たった別々の3人から通報があると、運営が確認するまで一時的に見えなくなります（発議の締切の24時間前から締切までは自動で見えなくなりません）。発議された法案は、運営が確認して決めます。その法案の提出者、賛同者、共同提出者の通報は数えません。',
		criteriaLink: '非表示にする基準と運営の記録',
		submit: '通報する',
		done: '通報を受け付けました',
		already: 'この課題は通報済みです',
		hiddenIssue: '非表示の課題には操作できません'
	},
	/** 解決策（設計書 docs/spec/34.md） */
	solution: {
		heading: '解決策',
		count: (n: number) => `${n}件`,
		write: '解決策を書く',
		all: (n: number) => `解決策をすべて見る（${n}件）`,
		support: (n: number) => `わかる ${n}`,
		changed: (n: number) => `考えが変わった ${n}`,
		/** 課題そのものの「わかる」と区別する、読み上げだけの前置き */
		srPrefix: 'この解決策に',
		empty: 'まだ解決策はありません',
		fromSimilar: '「わかる」を付けました。考えがあれば、解決策として書いてください',
		listPageTitle: (title: string) => `${title}の解決策｜オープンソース立法府`,
		listHeading: '解決策の一覧',
		writePageTitle: '解決策を書く｜オープンソース立法府',
		label: '解決策',
		submit: '投稿する',
		cannotWrite: 'この課題には解決策を書けません',
		hiddenOp: '非表示の解決策には操作できません',
		reportOpen: 'この解決策を通報する',
		reportDone: '通報を受け付けました',
		reportAlready: 'この解決策は通報済みです',
		hiddenHeading: '非表示の解決策',
		toBill: 'この解決策から法案を書く',
		hiddenAuto: 'この解決策は通報により非表示になっています',
		hiddenStaff: (reason: string | null) =>
			reason === null
				? 'この解決策は運営か委員長の確認により非表示になっています'
				: `この解決策は運営か委員長の確認により非表示になっています（理由：${reason}）`,
		showHidden: '非表示の解決策を見る',
		staffLink: 'この解決策に運営として対応する',
		ownSolution: '自分の解決策には押せません',
		prevPage: '前の50件',
		nextPage: '次の50件'
	},
	/** 全文検索（設計書 docs/spec/38.md） */
	search: {
		pageTitle: '探す｜オープンソース立法府',
		heading: '探す',
		label: '探す言葉',
		submit: '探す',
		placeholder: '例：自転車',
		issueLabel: '課題を探す',
		errors: {
			short: '2文字以上で入力してください',
			long: '60字まで、言葉は5つまでで入力してください',
			control: '使えない文字が入っています'
		},
		sections: { laws: '法令', jobun: '条文', kadai: '課題', kaiketsu: '解決策' },
		count: (n: number) => `${n}件`,
		/** 件数を数えきらずに止めたとき（条文は並べる上限か、読める法律の索引の窓まで数える） */
		countOver: (n: number) => `${n}件以上`,
		none: '見つかりませんでした',
		more: (count: string) => `もっと見る（${count}）`,
		capped: '1000件を超えました。言葉を足してしぼりこんでください',
		supports: (n: number) => `わかる ${n}`,
		back: '探した結果のすべてへ',
		prevPage: '前の50件',
		nextPage: '次の50件'
	},
	/** 似た課題（設計書 docs/spec/30.md） */
	similar: {
		heading: '似た課題があります',
		lead: '同じ困りごとなら、「わかる」を付けるだけで十分です。',
		supports: (n: number) => `わかる ${n}`,
		supportThis: 'これに「わかる」を付ける',
		nextDifferent: 'どれとも違うので、次へ',
		failed: '「わかる」を付けられませんでした。もう一度お試しください。'
	},
	/** 統合（設計書 docs/spec/30.md） */
	merge: {
		sourcesHeading: 'この課題にまとめた課題',
		mergedInto: (id: number) => `この課題は #${id} にまとめられました`,
		pageTitle: (id: number) => `この課題は #${id} にまとめられました｜オープンソース立法府`,
		mergedOp: '統合された課題には操作できません',
		target: '統合先の課題の番号',
		check: '確かめる',
		confirm: (sourceId: number, source: string, targetId: number, target: string) =>
			`#${sourceId}「${source}」を #${targetId}「${target}」に統合します。`,
		irreversible: '統合は取り消せません。',
		supports: (n: number) => `合算したあとの「わかる」 ${n}`,
		note: '統合のメモ（公開されます。個人情報は書かないでください）',
		submit: '統合する',
		self: '同じ課題には統合できません',
		sourceNotListed: '非表示か統合済みの課題は統合できません',
		targetInvalid: '統合先が非表示か統合済みか、ありません',
		status: (id: number) => `統合した（#${id}）`,
		logReason: (id: number) => `#${id} にまとめた`
	},
	/** 非表示の課題の見え方 */
	hidden: {
		/** 題名の代わり（知らせの一覧） */
		title: '非表示の課題',
		pageTitle: '非表示の課題｜オープンソース立法府',
		heading: '非表示の課題',
		auto: 'この課題は通報により非表示になっています',
		staff: (reason: string) => `この課題は運営か委員長の確認により非表示になっています（理由：${reason}）`,
		toLog: 'くわしくは運営の記録へ',
		staffLink: '運営として対応する'
	},
	/** 非表示の理由（記録と課題のページで使う） */
	hideReasons: {
		reports: '通報が3件',
		attack: '人への攻撃・差別',
		spam: '宣伝・荒らし',
		other: 'その他'
	},
	notifications: {
		pageTitle: '通知｜オープンソース立法府',
		heading: '通知',
		entry: (n: number) => `通知（未読 ${n}件）`,
		empty: 'まだ通知はありません。',
		unread: '未読',
		nextPage: '次のページ',
		at: (ms: number) => jaDateTime(ms),
		kinds: {
			bill_proposed: (t: string) => `法案「${t}」が発議されました。`,
			bill_passed: (t: string) => `法案「${t}」は可決されました。`,
			bill_rejected: (t: string) => `法案「${t}」は否決されました。出し直せるかは法案のページで確かめられます。`,
			bill_lapsed: (t: string) => `法案「${t}」は定足数に届かず廃案になりました。出し直せるかは法案のページで確かめられます。`,
			bill_reviewing: (t: string) => `法案「${t}」の結果を確認しています。`,
			bill_voided: (t: string) => `法案「${t}」の結果は無効になりました。`,
			bill_adjustment: (t: string) => `可決された法案「${t}」は、ほかの変更とぶつかりました。期限までに直す必要があります。`,
			bill_law_repealed: (t: string) => `可決された法案「${t}」は、対象の法律がすでに廃止されたので、IF法律になりません。`,
			bill_adjusted: (t: string) => `賛同した法案「${t}」が、ぶつかったところを直して発議し直されました。賛同はそのまま数えます。`,
			bill_conflict: (t: string) => `法案「${t}」は、発議のあとの変更とぶつかっています。可決しても、そのままではIF法律になりません。`,
			cosponsor_requested: (t: string) => `法案「${t}」に共同提出者の申し出がありました。`,
			cosponsor_left: (t: string) => `法案「${t}」の共同提出者が抜けました。`,
			cosponsor_accepted: (t: string) => `法案「${t}」の共同提出者になりました。`,
			cosponsor_declined: (t: string) => `法案「${t}」への共同提出者の申し出は断られました。`,
			cosponsor_removed: (t: string) => `法案「${t}」の共同提出者から外れました。`,
			withdraw_requested: (t: string) => `法案「${t}」の撤回に同意を求められています。`,
			bill_withdrawn: (t: string) => `法案「${t}」は撤回されました。`,
			merge_requested: (t: string) => `統合案「${t}」に同意を求められています。`,
			merge_proposed: (t: string) => `統合案「${t}」が発議されました。`,
			account_suspended: () => '運営があなたのアカウントを止めました。理由と期限は「わたしの記録」で読めます。',
			account_restored: () => 'アカウントの停止が解除されました。',
			account_login_added: (t: string) => `あなたのアカウントに、ログイン方法「${t}」が足されました。覚えがなければ、「わたしの記録」の下のほうから知らせてください。`,
			account_name_reset: () => '運営があなたの名前を「参加者」と番号に戻しました。理由は「わたしの記録」で読めます。',
			bill_hidden: () => 'あなたの法案が非表示になりました。理由は法案のページで読めます。',
			bill_restored: (t: string) => `あなたの法案「${t}」が表示に戻りました。`,
			bill_edited: (t: string) => `賛同や同意をした法案「${t}」が直されました。賛同や同意はもう一度必要です。`,
			mind_changed_post: (t: string) => `法案「${t}」のあなたの投稿に「考えが変わった」が付きました。`,
			mind_changed_solution: (t: string) => `課題「${t}」のあなたの解決策に「考えが変わった」が付きました。`,
			issue_considered: (t: string) => `課題「${t}」に議員が「検討中」を付けました。`,
			issue_questioned: (t: string) => `課題「${t}」を議員が質問で取り上げました。`,
			commentary_hidden: (t: string) => `法案「${t}」のあなたの専門家の解説が見えなくなりました。`,
			toben_answered: (t: string) => `答弁イベント「${t}」で、あなたの質問に議員が答弁しました。`,
			toben_question_hidden: (t: string) => `答弁イベント「${t}」のあなたの質問が見えなくなりました。`,
			toben_question_restored: (t: string) => `答弁イベント「${t}」のあなたの質問が表示に戻りました。`,
			toben_answer_hidden: (t: string) => `答弁イベント「${t}」のあなたの答弁が見えなくなりました。`,
			toben_answer_restored: (t: string) => `答弁イベント「${t}」のあなたの答弁が表示に戻りました。`,
			commentary_restored: (t: string) => `法案「${t}」のあなたの専門家の解説が表示に戻りました。`,
			issue_hidden: (t: string) => `あなたの課題「${t}」が非表示になりました。理由は課題のページで読めます。`,
			issue_restored: (t: string) => `あなたの課題「${t}」が表示に戻りました。`,
			issue_merged: (t: string) => `あなたの課題「${t}」は、似た課題に統合されました。`,
			solution_hidden: (t: string) => `課題「${t}」のあなたの解決策が非表示になりました。`,
			solution_restored: (t: string) => `課題「${t}」のあなたの解決策が表示に戻りました。`,
			post_hidden: (t: string) => `法案「${t}」のあなたの投稿が非表示になりました。理由は質疑のタブで読めます。`,
			post_restored: (t: string) => `法案「${t}」のあなたの投稿が表示に戻りました。`,
			question_merged: (t: string) => `法案「${t}」のあなたの質疑がまとめられました。まとめた先は質疑のタブで分かります。`,
			amendment_hidden: (t: string) => `法案「${t}」のあなたの修正案が非表示になりました。理由は修正案のタブで読めます。`,
			amendment_restored: (t: string) => `法案「${t}」のあなたの修正案が表示に戻りました。`,
			chair_elected: () => '委員長選挙で委員長に選ばれました。',
			director_elected: () => '委員長選挙で理事に選ばれました。',
			chair_recalled: () => '委員長が解任されました。',
			chair_vote_removed: () => '投票した候補が立候補を取り下げました。もう一度投票できます。',
			vote_open: () => '採決が始まりました。',
			election_open: () => '委員長選挙が始まりました。',
			/** 1月の委員長の選挙（Issue #278） */
			launch_candidacy_open: () => '1月の委員長の立候補を受け付けています。1月7日までです。',
			launch_voting_open: () => '1月の委員長の投票が始まりました。1月14日までです。',
			my_bill_deliberation: (t: string) => `法案「${t}」の質疑が始まりました。`,
			my_bill_vote: (t: string) => `法案「${t}」の採決が始まりました。`,
			my_bill_expired: (t: string) => `法案「${t}」は、期限までに直されなかったので廃案になりました。`,
			acting: () => '委員長の不在が7日続いたので、理事として通報や確認に対応できます。'
		}
	},
	chair: {
		pageTitle: '委員会｜オープンソース立法府',
		heading: '委員会',
		link: '委員会',
		/** 委員会が2つ以上あるときの一覧（Issue #251） */
		committees: '委員会と対象の法律',
		shared: '委員長と理事は、すべての委員会で共通です。',
		noLaws: 'いま改正できる法律はありません。',
		panelHeading: '委員長と理事',
		chair: '委員長',
		directors: '理事',
		none: '今月は委員長がいません。運営が事務局を務めています。',
		settling: '選挙の結果を集計しています。',
		recalled: '解任されました',
		acting: '理事が代行しています',
		backToOffice: '理事がいないので、運営が事務局を務めています。',
		manage: '通報と確認の対応の画面へ',
		loginHint: 'ログインすると、立候補、投票、解任の署名ができます。',
		login: 'ログインする',
		election: {
			heading: '次の会期の委員長選挙',
			before: (at: number) => `${jaDateTime(at)}から立候補と投票ができます。`,
			period: (candidacyEnd: number, ends: number) => `立候補は${jaDateTime(candidacyEnd)}まで、投票は${jaDateTime(ends)}までです。`,
			votingOnly: (ends: number) => `立候補は締め切りました。投票は${jaDateTime(ends)}までです。`,
			rule: '最も多く票が入った人が委員長に、次の3人までが理事になります。結果は委員長と理事の名前だけを公開します。',
			candidates: '候補',
			noCandidates: 'まだ候補はいません。',
			stand: '立候補する',
			standHelp: 'この会期に質疑か答弁を書いた人が立候補できます。',
			withdraw: '立候補を取り下げる',
			withdrawNote: '取り下げると、あなたに入った票も消えます。',
			vote: '投票する',
			checking: '確認しています',
			choose: '候補を選んでください',
			voted: '票を入れました。締切まで変えられます。',
			secret: 'だれがだれに入れたかは公開しません。',
			votedAgain: '候補を選び直すと、票を変えられます。'
		},
		/** 2027年1月だけ、1月の委員長を1月のはじめに選ぶ（Issue #278） */
		launch: {
			heading: '1月の委員長選挙',
			/** 2026年12月だけ */
			december: '12月は、委員長の選挙をしません。1月の委員長は、1月1日から立候補を受け付けて選びます。',
			about: (ends: number) => `1月は最初の会期なので、1月の委員長を1月のはじめに選びます。任期は${jaDateTime(ends)}から1月の終わりまでです。`,
			period: (candidacyEnd: number, voting: number, ends: number) => `立候補は${jaDateTime(candidacyEnd)}まで、投票は${jaDateTime(voting)}から${jaDateTime(ends)}までです。`,
			voters: '投票できるのは、1月7日までに登録し、それまでに投稿や「わかる」などをした人です。',
			rule: '入った票の合計が10票に届かないときは、1月は委員長も理事も置かず、運営が事務局を続けます。',
			standHelp: '1月に入ってから、課題や解決策の投稿、「わかる」などをした人が立候補できます。',
			next: '2月の委員長は、1月22日からの選挙で決めます。',
			waiting: (ends: number) => `1月の委員長は、${jaDateTime(ends)}のあとに決まります。それまでは運営が事務局を務めます。`,
			short: '入った票の合計が10票に届かなかったので、1月は委員長と理事を置きません。運営が事務局を続けます。'
		},
		blocks: {
			closed: 'いまはこの操作ができません。',
			staff: '運営と運営協力者は、委員長の選挙と解任動議に関わりません。',
			consecutive: '委員長を2会期続けて務めたので、次の会期には立候補できません。',
			noPost: 'この会期に質疑か答弁を書いた人が立候補できます。',
			ineligible: '今回は投票できません。会期が始まる前に登録し、そのときまでに投稿や賛同などをしている人が投票できます。',
			/** 公開月だけ（Issue #228） */
			launchIneligible: '今回は投票できません。1月の選挙では、1月21日までに登録し、それまでに投稿や賛同などをした人が投票できます。',
			/** 1月の委員長の選挙だけ（Issue #278） */
			noJoin: 'いまは立候補できません。1月に入ってから、課題や解決策の投稿、「わかる」などをすると立候補できます。',
			lateJoin: '今回は投票できません。1月の委員長の選挙では、1月7日までに登録し、それまでに投稿や「わかる」などをした人が投票できます。',
			launchRecallIneligible: '今回は署名できません。1月は、1月21日までに登録し、それまでに投稿や賛同などをした人が署名できます。',
			forbidden: '委員長と理事は署名できません。',
			noCandidate: 'その候補には入れられません。立候補を取り下げたかもしれません。',
			recallIneligible: '今回は署名できません。会期が始まる前に登録し、そのときまでに投稿や賛同などをしている人が署名できます。'
		},
		recall: {
			heading: '解任動議',
			rule: '今月の参加者の20%（最低10人）の署名が集まると、委員長は解任されます。解任は元に戻せません。',
			count: (signatures: number, required: number) => `署名 ${signatures}人／必要 ${required}人`,
			sign: '解任に署名する',
			cancel: '署名を取り消す',
			signed: '署名しました。解任の前なら取り消せます。',
			secret: 'だれが署名したかは公開しません。'
		},
		tooNew: (at: number) => `登録したばかりのあいだは、立候補、投票、解任の署名ができません。${jaDateTime(at)}からできます。`,
		invalid: '入力を確かめてください'
	},
	kanri: {
		pageTitle: '運営の画面｜オープンソース立法府',
		heading: '運営の画面',
		/** ヘッダーのリンクの読み上げの名前（Issue #289） */
		menuLabel: (count: number) => (count > 0 ? `運営の画面（対応が要るもの ${count}件）` : '運営の画面'),
		workHeading: 'いま対応が要るもの',
		workEmpty: 'いま対応が要るものはありません',
		workCount: (n: number) => `${n}件`,
		workNone: (kinds: string[]) => `対応が要るものがない種類：${kinds.join('、')}`,
		cardsHeading: '投稿と法案への対応',
		restHeading: (n: number) => `対応が済んだもの、自分では対応できないもの（${n}件）`,
		restOf: (kind: string) => `${kind}（済んだもの、対応できないもの）`,
		choresHeading: 'ふだんの作業',
		choreCount: (label: string, n: number) => (n > 0 ? `${label}（${n}件）` : label),
		/** 投稿への対応の欄。番号は、アカウントを止められる人（運営）にだけ付ける */
		steps: {
			dismiss: '見て問題がなければ',
			dismissHelp: '投稿は見えたまま、対応が要るものから外れます。新しい通報が来たら、また出ます。',
			hide: (numbered: boolean, done: boolean) => `${numbered ? '1. ' : ''}この投稿を隠す${done ? '（済み）' : ''}`,
			hideHelp: '見えなくなるのは、この投稿だけです。書いた人は、ほかの投稿を続けられます。あとで表示に戻せます。',
			restore: '問題がなければ、表示に戻す',
			stop: '2. くり返すときは、アカウントを止める',
			stopHelp: '決めた日数のあいだ、書いた人は新しく書き込めません。この投稿は自動では隠れないので、先に 1 で隠してください。',
			/** ほかの人の通報がなく、非表示でもない投稿 */
			stopClosed: 'アカウントを止める画面は、ほかの人からの通報があるか、非表示になっている投稿から開けます。',
			merge: '似た課題に統合する'
		},
		issuesHeading: '通報を受けた課題',
		solutionsHeading: '通報を受けた解決策',
		ownSolution: '自分の解決策には対応できません',
		postsHeading: '通報を受けた質疑・答弁・補足',
		postOf: (kind: string) => `の${kind}`,
		ownPost: '自分の投稿には対応できません',
		involvedPost: '関わった法案の投稿には対応できません',
		mergeHeading: '似た質疑をまとめる',
		mergeIrreversible: 'まとめると元に戻せません。元の質疑は一覧から消え、答弁と補足はまとめた先に移ります。',
		mergeTarget: 'まとめる先の質疑',
		mergeNote: 'まとめるメモ（公開されます。個人情報は書かないでください）',
		mergeSubmit: 'まとめる',
		mergeClosed: 'まとめられるのは、いまの会期の3週目と4週目の質疑だけです',
		mergeNoCandidates: 'まとめられる質疑がほかにありません',
		mergeDone: '質疑をまとめました',
		mergeInvalid: 'まとめる先が同じ法案と会期の表示中の質疑でないか、通報を受けて確認を待っています',
		billsHeading: '通報を受けた法案',
		ownBill: '自分の法案には対応できません',
		involvedBill: '関わった法案には対応できません',
		/** 発議したか（自動で見えなくなるのは発議の前だけ） */
		billStages: { draft: '発議の前', proposed: '発議のあと' },
		billLater: 'あとで同じ条を変えた法案（隠した文が残っていないか確かめてください）',
		billCopies: 'この法案を写した法案（出し直しと統合案。別に隠すまで見えています）',
		amendmentsHeading: '通報を受けた修正案',
		amendmentOf: (location: string) => `の修正案（${location}）`,
		ownAmendment: '自分の修正案には対応できません',
		involvedAmendment: '関わった法案の修正案には対応できません',
		updatedAfterReport: '最後の通報のあとに本文が更新されました',
		statuses: { visible: '表示中', auto_hidden: '自動で非表示', hidden: '非表示', restored: '表示に戻した', merged: '統合した' },
		reportCount: (total: number, counted: number) => `通報 ${total}件（数えたもの ${counted}件）`,
		afterRestore: (n: number) => `表示に戻したあとの通報 ${n}件`,
		notes: 'その他の説明',
		hideReason: '非表示にする理由',
		hideReasonChoose: '選んでください',
		hideNote: '非表示にするメモ（公開されます。個人情報は書かないでください）',
		hide: '非表示にする',
		dismiss: '問題なしにする',
		dismissNote: '問題なしにするメモ（なくてもよい。公開されます。個人情報は書かないでください）',
		/** 「問題なし」にした時刻と、そのあとの通報の数（Issue #297） */
		checked: (at: string, fresh: number) => `${at}に「問題なし」と確かめました。${fresh > 0 ? `そのあとの通報 ${fresh}件` : 'そのあとの通報はありません'}`,
		dismissStale: 'もう確かめてあるか、ほかの人が隠しました。いまの状態を見て、やり直してください。',
		restoreNote: '表示に戻すメモ（公開されます。個人情報は書かないでください）',
		restore: '表示に戻す',
		alreadyHidden: 'すでに非表示です',
		alreadyShown: '表示されています',
		ownIssue: '自分の課題には対応できません',
		invalid: '入力を確かめてください'
	},
	/** 答弁イベント（Issue #153） */
	toben: {
		listTitle: '答弁イベント｜オープンソース立法府',
		pageTitle: (title: string) => `${title}｜答弁イベント｜オープンソース立法府`,
		heading: '答弁イベント',
		lead: '議員が、課題や法案について答弁する回です。',
		upcoming: 'これから',
		live: '開催中',
		ended: '終わった',
		empty: 'ありません',
		states: { upcoming: '告知中', live: '開催中', ended: '終わりました', cancelled: '取り消しました', stopped: '選挙期間のため中止' },
		/** 同じ日なら終了は時刻だけ、日をまたぐなら日付も出す */
		when: (startsAt: number, endsAt: number) =>
			`${jaDateTimeFull(startsAt)}〜${jaDateTime(startsAt).replace(/ .*$/, '') === jaDateTime(endsAt).replace(/ .*$/, '') ? jaDateTime(endsAt).replace(/^.*日 /, '') : jaDateTime(endsAt)}`,
		target: { issue: '課題', bill: '法案' },
		targetMissing: '（対象は表示していません）',
		announceLink: '答弁イベントを告知する',
		announceTitle: '答弁イベントを告知する｜オープンソース立法府',
		announceLead: '開始は告知の3日あと以降、長さは2時間までです。開始の前なら取り消せます。',
		kindLegend: '対象',
		targetLabel: '対象の番号',
		titleLabel: '題',
		startsLabel: '開始',
		endsLabel: '終了',
		announce: '告知する',
		cancel: '取り消す',
		forTarget: '答弁イベント',
		toList: '答弁イベントの一覧',
		legislator: '議員',
		dateLabel: '日時',
		endedCap: '終わったイベントは、新しい50件を出しています。',
		errors: {
			kind: '対象を選んでください',
			target: '対象の番号を入れてください',
			titleRequired: '題を入れてください',
			titleTooLong: '題は60字以内で書いてください',
			titleInvalid: '題に使えない文字が入っています',
			time: '開始と終了の日時を正しく入れてください',
			length: '終了は開始から2時間までにしてください',
			notice: '開始は告知の3日あと以降にしてください',
			missing: '対象の課題・法案が見つかりません',
			election: '選挙期間にかかるので告知できません',
			started: '始まったイベントは取り消せません',
			cancelled: 'このイベントは取り消してあります',
			forbidden: '告知した議員だけが取り消せます'
		},
		/** 質問と答弁（Issue #181） */
		questions: {
			heading: '質問',
			lead: '告知から開始までは、参加者が質問を書けます（1人1件）。ほかの人の質問には「わたしも聞きたい」を付けられ、多い順に並びます。開催中に議員が答弁します。',
			empty: 'まだ質問はありません',
			bodyLabel: '質問の内容',
			bodyNote: '書いた質問は、あとから直したり消したりできません。',
			send: '質問を送る',
			asked: '質問を書きました。質問は1人1件です。',
			login: 'ログイン',
			loginNote: 'すると、質問を書いたり「わたしも聞きたい」を付けたりできます。',
			tooNew: (at: number) => `登録したばかりのあいだは、答弁イベントに質問を書けません。${jaDateTime(at)}から書けます。`,
			legislator: '議員は質問を書けません。',
			closed: '質問の受け付けは終わりました',
			notOpen: 'このイベントには、質問を書けません。',
			want: 'わたしも聞きたい',
			wantCount: (n: number) => `わたしも聞きたい ${n}`,
			hiddenMine: 'この質問は、いま見えなくなっています。運営が確認するまで、ほかの人には出ません。',
			answerHeading: '答弁',
			answerLabel: '答弁の内容',
			answerSend: '答弁を送る',
			answerEdit: '答弁を直す',
			edited: (date: string) => `直しました（${jaDate(date)}）`,
			answerHiddenMine: 'この答弁は、いま見えなくなっています。運営が確認するまで、ほかの人には出ません。',
			reportQuestion: '質問を通報する',
			reportAnswer: '答弁を通報する',
			reportSend: '通報を送る',
			reportDone: '通報を受け付けました',
			reportAlready: '通報済みです',
			reportLegend: '通報の理由',
			reportNote: '説明（任意。200字まで）',
			errors: {
				already: '質問は1人1件です。',
				closed: '質問の受け付けは終わりました',
				notOpen: 'このイベントには、質問を書けません。',
				wantOwn: '自分の質問には付けられません',
				wantClosed: '開始のあとは「わたしも聞きたい」を付け外しできません',
				answerClosed: '答弁を書けるのは、開催中だけです',
				answerForbidden: '告知した議員だけが答弁を書けます',
				answerHidden: 'この答弁は、いま直せません。',
				missing: '質問が見つかりません',
				reportOwn: '自分の書いたものは通報できません',
				reportHidden: 'これは、いま見えなくなっています'
			},
			kanriHeading: '通報を受けた答弁イベントの質問と答弁',
			kinds: { question: '質問', answer: '答弁' },
			own: '自分の書いたものと、自分の質問への答弁は扱えません',
			logHeading: '答弁イベントへの対応',
			logPages: '答弁イベントへの対応のページ',
			logColumns: { at: '日時', event: '答弁イベント', kind: '何か', action: '何をしたか', actor: 'だれが', reason: '理由', note: 'メモ' }
		}
	},
	/** 専門家の解説（Issue #152） */
	commentary: {
		heading: '専門家の解説',
		lead: '有識者が、専門の立場から法案を解説します。評価の対象にはしません。',
		empty: 'まだ解説はありません',
		bodyLabel: '解説の内容',
		send: '解説を送る',
		edit: '解説を直す',
		edited: (date: string) => `直しました（${jaDate(date)}）`,
		hiddenMine: 'この解説は、いま見えなくなっています。運営が確認するまで、ほかの人には出ません。',
		onlyExpert: '有識者のアカウントだけが解説を書けます。',
		electionStopped: '選挙期間中は、解説を書けません',
		closed: 'この法案には、いま解説を書けません（発議から採決の締切まで書けます）。',
		cannotEdit: 'この解説は、いま直せません。',
		report: '通報する',
		reportSend: '通報を送る',
		reportDone: '通報を受け付けました',
		reportAlready: '通報済みです',
		reportLegend: '通報の理由',
		reportNote: '説明（任意。200字まで）',
		reportOwn: '自分の解説は通報できません',
		reportHidden: 'この解説は、いま見えなくなっています',
		ownCommentary: '自分の解説は扱えません',
		involvedCommentary: '関わった法案の解説は扱えません',
		kanriHeading: '通報を受けた専門家の解説'
	},
	/** 選挙期間（Issue #151） */
	election: {
		heading: '選挙期間',
		name: '選挙の名前',
		notice: '公示日',
		vote: '投票日',
		add: '選挙を登録する',
		remove: '取り消す',
		empty: '登録した選挙はありません',
		period: (notice: string, vote: string) => `${jaDate(notice)}〜${jaDate(vote)}`,
		candidateLabel: '立候補した有識者の表示名',
		candidateAdd: '印を付ける',
		candidates: (names: string[]) => `立候補した有識者：${names.join('、')}`,
		errors: {
			nameRequired: '選挙の名前を入れてください',
			nameTooLong: '選挙の名前は40字以内で書いてください',
			nameInvalid: '選挙の名前に使えない文字が入っています',
			date: '公示日と投票日を正しく入れてください',
			order: '投票日は公示日と同じか、あとの日にしてください',
			started: '始まった選挙は取り消せません',
			noElection: 'その選挙は登録されていません',
			noExpert: 'その表示名の有識者はいません'
		},
		stopped: '選挙期間中は、議員の機能が止まっています',
		hiddenName: '議員（選挙期間中のため名前を出していません）',
		/** 立候補した有識者（表示名も出さない） */
		hiddenPerson: '（選挙期間中のため名前を出していません）'
	},
	/** 「拾った」ステータス（Issue #150） */
	hirotta: {
		heading: '議員の反応',
		yourReaction: 'あなたの反応',
		considering: '検討中',
		consider: '検討中にする',
		unconsider: '検討中を外す',
		questioned: '質問で取り上げた',
		unquestion: '質問で取り上げたを外す',
		urlLabel: '会議録の URL',
		urlHint: '国会会議録検索システムの会議録の URL（https://kokkai.ndl.go.jp/txt/ で始まるもの）を入れます。',
		record: '会議録',
		/** 「検討中：氏名（認証済み議員）」 */
		line: (kind: 'considering' | 'questioned', name: string, hidden = false) => `${kind === 'considering' ? '検討中' : '質問で取り上げた'}：${name}${hidden ? '' : '（認証済み議員）'}`,
		urlInvalid: '国会会議録検索システムの会議録の URL を入れてください',
		urlNotFound: '会議録が見つかりませんでした',
		urlUnreachable: '会議録を確かめられませんでした。しばらくしてからお試しください',
		hiddenIssue: '表示していない課題には付けられません',
		hiddenTitle: '（表示していない課題）',
		logHeading: '議員の反応の記録',
		logActions: { 'considering:add': '検討中を付けた', 'considering:remove': '検討中を外した', 'questioned:add': '質問で取り上げた', 'questioned:remove': '質問で取り上げたを外した' },
		logPrev: '新しい記録',
		logNext: '前の記録'
	},
	/** 議員ダッシュボード（Issue #149、SpMember・PcMember） */
	giin: {
		pageTitle: '議員ダッシュボード｜オープンソース立法府',
		headerLink: '議員用',
		verifiedPc: (name: string) => `認証済み・${name}`,
		verifiedSp: (name: string) => `認証済み議員・${name}`,
		heading: '市民の課題と解決策',
		lead: '閲覧・質疑・答弁ができます。投票と評価はできません。',
		footnote: '選挙期間中は、議員の機能が自動で止まります ・ 反応はすべて記録して公開されます',
		tabsLabel: 'ダッシュボードのタブ',
		tabs: { kadai: (n: number) => `課題 ${n}`, houan: (n: number) => `法案 ${n}`, kaketsu: (n: number) => `可決（IF法律） ${n}` },
		filtersLabel: '絞り込み',
		filters: { all: 'すべて', kaiketsu: '解決策あり', houan: '法案になった' },
		sortLabel: '並び順',
		sorts: { bridge: '立場を超えた支持が多い順', support: 'わかるが多い順', new: '新しい順' },
		columns: { issue: '課題', supports: 'わかる', bridge: '立場を超えた支持', solution: 'いちばんの解決策', bill: '法案', stage: 'いま', origin: '元の課題', session: '可決した会期', laws: '対象の法令' },
		ratio: (ratio: number | null) => (ratio === null ? '—' : `${ratio}%`),
		/** 割合を出せないときの読み上げ */
		ratioNone: '人数が足りないので出していません',
		none: 'まだありません',
		empty: 'まだありません',
		more: 'もっと見る',
		/** "2041-05" → "2041年5月の会期"（開発用の短い会期の番号は、そのまま） */
		session: (key: string) => (/^\d{4}-\d{2}$/.test(key) ? `${jaMonth(key)}の会期` : key)
	},
	/** 議員・有識者の認証（Issue #157、設計書 docs/spec/157.md） */
	verification: {
		heading: '議員・有識者の認証',
		target: '表示名',
		kind: '種類',
		kinds: VERIFICATION_KIND_LABELS,
		name: '表示する名前（議員は氏名、有識者は実名か肩書）',
		field: '専門分野（有識者だけ）',
		grant: '認証を付ける',
		renew: '1年延ばす',
		revoke: '取り消す',
		listHeading: 'いま認証のある人',
		empty: '認証のある人はいません',
		/** 一覧の行の表示名（運営が誰か分かるように） */
		account: (name: string) => `表示名 ${name}`,
		until: (date: string) => `${jaDate(date)}まで`,
		errors: {
			noUser: 'その表示名の利用者はいません',
			staff: '運営・運営協力者のアカウントには付けられません',
			active: 'すでに認証があります',
			inactive: 'この認証はもう有効ではありません',
			kind: '種類を選んでください',
			nameRequired: '表示する名前を入れてください',
			nameTooLong: '表示する名前は40字以内で書いてください',
			nameInvalid: '表示する名前に使えない文字が入っています',
			fieldRequired: '有識者は専門分野を入れてください',
			fieldTooLong: '専門分野は40字以内で書いてください',
			fieldInvalid: '専門分野に使えない文字が入っています'
		},
		logHeading: '認証の記録',
		/** 「議員の認証を付けた・試験 太郎・2036年4月3日」。日付は操作した日 */
		logLine: (kind: 'legislator' | 'expert', action: 'grant' | 'renew' | 'revoke', name: string, field: string | null, date: string) =>
			`${VERIFICATION_KIND_LABELS[kind]}の認証を${VERIFICATION_LOG_ACTIONS[action]}・${name}${field ? `（${field}）` : ''}・${jaDate(date)}`,
		logPrev: '新しい記録',
		logNext: '前の記録',
		badges: { legislator: '認証済み議員', expert: (field: string | null) => (field ? `有識者（${field}）` : '有識者') }
	},
	/** 運営の画面の招待コード（Issue #199・#274、設計書 docs/spec/274.md） */
	invite: {
		heading: '招待コード',
		/** いまの決まり（要る・要らない） */
		now: (required: boolean) => (required ? 'いまは、招待コードを持っている人だけが新しく登録できます。' : 'いまは、だれでも招待コードなしで新しく登録できます。'),
		switchConfirm: (required: boolean) => (required ? 'コードを持っていない人も登録できるようになることを確かめました' : 'コードを持っていない人は登録できなくなることを確かめました'),
		switchNote: '切り替えは、すぐに効きます。日時と一緒に、公開の「運営の記録」に残ります。すでに登録した人は変わりません。',
		switchTo: (required: boolean) => (required ? '招待コードを要るようにする' : '招待コードを要らなくする'),
		switched: '切り替えました。',
		count: '作る数（1〜20）',
		maxUses: '1つのコードで登録できる人数（1〜1000）',
		/** ホームに載せる（Issue #398）。だれでも使えるようになるので、そう書く */
		onHome: 'ホームに載せる（だれでも見られます。載るのは、使えるもののうち、いちばん新しい1つです）',
		homeShown: 'ホームに載せるコード',
		create: '招待コードを作る',
		created: (codes: string[]) => `作りました：${codes.join('、')}`,
		listHeading: '作った招待コード',
		empty: 'まだ招待コードはありません',
		createdAt: (ms: number) => `作った日：${jaDateOf(ms)}`,
		uses: (used: number, max: number) => `使った人数：${used}人／${max}人`,
		usable: '使えます',
		full: '上限の人数に達しました',
		revoked: (ms: number) => `止めた日：${jaDateOf(ms)}`,
		revoke: 'このコードを止める',
		/** 公開の「運営の記録」 */
		log: {
			heading: '招待コードの切り替え',
			columns: { at: '日時', action: '何をしたか', actor: 'だれが' },
			actions: (required: boolean) => (required ? '新しい登録に、招待コードを要るようにした' : '新しい登録に、招待コードを要らなくした')
		},
		errors: {
			count: '作る数は1から20までの数で入れてください',
			maxUses: '登録できる人数は1から1000までの数で入れてください',
			invalid: '招待コードの形が違います',
			gone: '上限の人数に達したか、もう止めてあります',
			confirm: '確かめたしるしにチェックを入れてください',
			already: 'すでに切り替わっています。画面を読み直してください'
		}
	},
	unei: {
		pageTitle: '運営の記録｜オープンソース立法府',
		heading: '運営の記録',
		criteriaHeading: '非表示にする基準',
		criteria: [
			'登録から24時間たった別々の3人から通報があると、課題や解決策は、運営か委員長が確認するまで一時的に見えなくなります。',
			'法案の質疑、答弁、補足、修正案も同じです。ただし、その法案の提出者、賛同者、共同提出者の通報は数えません。修正案は、同じ法案に修正案を出した人と賛同している人の通報も数えません。',
			'法案は、発議の前だけ、同じように通報で見えなくなります。確認するのは運営だけです。発議の締切の24時間前から締切までと、発議されたあとの法案は、通報では自動で見えなくなりません。運営が確認して決めます。',
			'修正案は、採決の24時間前から結果が出るまで、通報では自動で見えなくなりません。非表示のまま採決の締切を過ぎた修正案は採決されません。',
			'「同じ課題がほかにある」の通報では見えなくなりません。',
			'運営か委員長が確認して問題がないとした投稿は、そのあと通報があっても自動では見えなくなりません。',
			'運営や委員長が見えなくするのは、人への攻撃・差別、宣伝・荒らしなど、投稿として扱えないものだけです。理由はこの記録に残します。',
			'通報した人や書いた人の名前は、ここには出しません。'
		],
		logHeading: '対応の記録',
		postLogHeading: '法案と、その質疑・修正案・専門家の解説への対応',
		postLogPages: '法案と、その質疑・修正案・専門家の解説への対応のページ',
		/** 法案そのものへの対応の行。題名は出さない */
		billNo: (id: number) => `法案 #${id}`,
		logKinds: { ...POST_KINDS, bill: '法案', amendment: '修正案', commentary: '専門家の解説', point: '論点' },
		postColumns: { at: '日時', bill: '法案', kind: '何か', action: '何をしたか', actor: 'だれが', reason: '理由', note: 'メモ' },
		columns: { at: '日時', issue: '課題', action: '何をしたか', actor: 'だれが', reason: '理由', note: 'メモ' },
		actions: { auto_hide: '自動で非表示', hide: '非表示', restore: '表示に戻した', dismiss: '通報を確かめて、問題なし', merge: '統合', point_open: '論点を立てた', point_close: '論点を閉じた' },
		actors: { auto: '自動', moderator: '運営協力者', operator: '運営', chair: '委員長', director: '理事' },
		/** 記録のない節を、1つの段落にまとめる（Issue #368） */
		noneHeading: 'まだ記録のないもの',
		none: (headings: string[]) => headings.map((h) => `「${h}」`).join('・'),
		/** 解決策への対応の行で、課題の番号のあとに付ける */
		solutionOf: 'の解決策',
		prevPage: '前の50件',
		nextPage: '次の50件'
	},
	issue: {
		listPageTitle: '課題｜オープンソース立法府',
		heading: '課題',
		write: '課題を書く',
		filterLabel: '表示する課題',
		filterAll: 'すべて',
		filterTopic: '今回のお題',
		filterSolutions: '解決策あり',
		filterBills: '法案あり',
		sortLabel: '並び',
		sortLabelPc: '並び順',
		sorts: { bridge: '立場を超えた支持順', support: '「わかる」の多い順', new: '新しい順', rising: '最近「わかる」が増えている順' },
		/** 立場を超えた支持順で、グループの人数が足りないとき（Issue #126） */
		bridgeFallback: '人数が足りないので、いまは「わかる」の多い順に並べています',
		columnTitle: '課題',
		columnSupports: 'わかる',
		columnTopic: 'お題',
		columnSolutions: '解決策',
		columnBills: '法案',
		/** 行の印（Issue #125）。スマホは「法案あり」（法案のある課題だけ）、PC は「法案」の列に「あり」「なし」 */
		bills: '法案',
		billsYes: 'あり',
		billsNo: 'なし',
		solutions: '解決策',
		supports: 'わかる',
		topicMark: (name: string) => `お題：${name}`,
		/** 事務局の行が書いた課題の札（Issue #399） */
		office: '運営が用意した課題',
		/** 課題を書く画面。運営にだけ出す（Issue #403） */
		asOffice: '事務局として出す（「運営が用意した課題」の札が付き、あなたの名前は出ません）',
		officeOnly: '事務局として出せるのは、運営だけです。',
		empty: 'まだ課題がありません',
		emptyTopic: '今回のお題の課題はまだありません',
		emptySolutions: '解決策のある課題はまだありません',
		emptyBills: '法案のある課題はまだありません',
		/** 課題のページの「この課題から生まれた法案 N本 ›」と、その一覧（Issue #125） */
		billsRow: (n: number) => `この課題から生まれた法案 ${n}本`,
		billsHeading: 'この課題から生まれた法案',
		billsEmpty: 'この課題から生まれた法案はまだありません。',
		billsPageTitle: (title: string) => `${title}から生まれた法案｜オープンソース立法府`,
		prevPage: '前の50件',
		nextPage: '次の50件',
		pageTitle: (title: string) => `${title}｜オープンソース立法府`,
		affected: '困っている人',
		example: '具体的には',
		support: 'わかる',
		supportHint: '同じことで困っていたら押してください',
		writePageTitle: '課題を書く｜オープンソース立法府',
		steps: ['タイトル', 'くわしく', '確認'],
		stepsLabel: '課題を書く段',
		stepCount: (n: number, total: number) => `ステップ ${n} / ${total}`,
		titleLabel: '何に困っていますか？',
		affectedLabel: '困っている人',
		exampleLabel: '具体的には',
		topicLegend: (name: string) => `今回のお題（${name}）に関係ありますか`,
		topicYes: (name: string) => `関係ある（${name}）`,
		topicNo: 'ほかの話題',
		next: '次へ',
		back: '戻る',
		cancel: 'やめる',
		confirmLead: 'この内容で投稿します。',
		submit: '投稿する',
		errors: {
			required: '入力してください',
			tooLong: (max: number) => `${max}字以内で書いてください`,
			newline: '改行は使えません',
			control: '使えない文字が入っています',
			invalid: 'どちらかを選んでください'
		}
	},
	/** わたしの記録（/watashi）。キャラクターシート（Issue #171。SpRecord・PcRecord）。得票・順位・票・立場は出さない */
	watashi: {
		pageTitle: 'わたしの記録｜オープンソース立法府',
		heading: 'わたしの記録',
		logout: 'ログアウト',
		/** ログイン方法（Issue #269） */
		login: {
			heading: 'ログイン方法',
			lead: '足しておくと、どの方法で入っても、同じアカウントになります。',
			using: '使っています',
			add: '足す',
			addName: (name: string) => `${name}を足す`,
			added: (name: string) => `${name}を足しました。次から、${name}でもログインできます。`,
			failed: {
				used: 'ログイン方法を足せませんでした。そのアカウントは、このサイトの別のアカウントで使われています。2つのアカウントを1つにまとめることはできません。',
				other: 'ログイン方法を足せませんでした。もう一度お試しください。'
			},
			stale: '足せるのは、ログインしてから10分以内です。ログアウトして、もう一度ログインしてから足してください。',
			stopped: 'アカウントが止められているあいだは、足せません。',
			noRemove: '足した方法を外す機能は、まだありません。',
			unknown: '覚えのない方法があるときは、お問い合わせへ'
		},
		onlyYou: '自分だけに見えます',
		membership: '所属',
		committee: (name: string) => `${name}委員会`,
		/** 委員会が2つ以上あるとき（所属は分けない。Issue #251） */
		allCommittees: 'すべての委員会',
		notMember: 'まだ所属していません',
		memberHelp: 'この会期に課題や解決策、法案、賛同、質疑、答弁、投票などをすると、委員会に所属します。',
		role: 'いまの役',
		roles: { chair: '委員長', director: '理事' },
		/** "理事（2027年5月の会期）"。解任された委員長は後ろに「解任されました」 */
		roleIn: (role: string, key: string, recalled: boolean) => `${role}（${sessionOfKey(key)}）${recalled ? ' ・ 解任されました' : ''}`,
		noRole: 'なし',
		registered: '登録',
		/** ミリ秒 → 日本時間の「2027年3月」 */
		registeredMonth: (ms: number) => {
			const d = new Date(ms + 9 * 60 * 60 * 1000);
			return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月`;
		},
		bills: {
			heading: '起草した法案',
			bill: '法案',
			role: '役',
			now: 'いま',
			roles: { author: '提出者', cosponsor: '共同提出者' },
			/** "可決（2027年5月の会期）" の、段階のあと。会期が終わっていない法案は段階だけ */
			session: (key: string | null) => (key ? `（${sessionOfKey(key)}）` : ''),
			/** スマホで役と段階のあいだに入れる区切り */
			separator: ' ・ ',
			more: (n: number) => `新しい${n}件を出しています。`
		},
		amendments: {
			heading: '採用された修正案',
			more: (n: number) => `新しい${n}件を出しています。`,
			/** "消費者契約法 第2条 ・ 取り込まれました" の、結果（AmendmentStatus）の前 */
			meta: (lawTitle: string, location: string) => `${lawTitle ? `${lawTitle} ${location}` : location} ・ `
		},
		candidacy: {
			heading: '委員長に立候補できるまで',
			/** 次の会期（2027年6月）の委員長選挙 ・ 立候補は5月22日から5月25日 12時00分まで */
			lead: (next: Session, s: Session, end: number) => `次の会期（${next.month === null ? jaTime(next.startsAt) : jaMonth(next.key)}）の委員長選挙 ・ 立候補は${sessionPoint(s, s.voteAt, false)}から${jaDateTime(end)}まで`,
			done: '済み',
			notYet: 'まだ',
			steps: {
				// 要件の形で書く（前に「済み」「まだ」の札が付く）
				registered: '登録から7日たつ',
				/** 公開月だけ（Issue #228） */
				launchRegistered: '登録から1日たつ',
				post: 'この会期に、委員会の法案へ質疑か答弁を書く',
				consecutive: '委員長を2会期続けて務めていない',
				period: (s: Session) => `立候補の期間になる（${sessionPoint(s, s.voteAt, false)}から）`
			},
			closed: 'この会期の立候補は締め切りました。',
			/** 1月の委員長の選挙（Issue #278） */
			launch: {
				lead: (end: number) => `1月の委員長選挙 ・ 立候補は1月1日から${jaDateTime(end)}まで`,
				post: '1月に入ってから、課題や解決策の投稿、「わかる」などをする',
				period: '立候補の期間になる（1月1日から）',
				closed: '1月の委員長の立候補は締め切りました。2月の委員長の立候補は、1月22日からです。'
			},
			staff: '運営と運営協力者は、委員長に立候補できません。',
			link: '委員会のページで立候補する'
		},
		/** 中身のない節をまとめた1行（Issue #368）："起草した法案・採用された修正案は、まだありません" */
		none: (headings: string[]) => `${headings.join('・')}は、まだありません`,
		note: '賛否の傾向や自分の票は、ここには出しません。'
	},
	/** 統計ページ（/toukei、Issue #154、設計書 docs/spec/154.md）。人数と「考えが変わった」の数は出さない */
	toukei: {
		pageTitle: 'データ｜オープンソース立法府',
		heading: 'データ',
		lead: '終わった会期の結果と、立場を超えて支持された法案、考えが変わったと言われた質疑です。人数が10人に満たない区分は出しません。',
		noSessions: 'まだ終わった会期がありません',
		sessionLabel: '会期',
		show: '表示する',
		/** "2050-05" → "2050年5月の会期" */
		session: (key: string) => (/^\d{4}-\d{2}$/.test(key) ? `${Number(key.slice(0, 4))}年${Number(key.slice(5))}月の会期` : key),
		resultsHeading: (session: string) => `${session}の法案の結果`,
		columns: { title: '法案', outcome: '結果', yes: '賛成', no: '反対', abstain: '棄権', bridge: '立場を超えた支持' },
		reviewing: '結果を確認しています',
		noBills: 'この会期に採決した法案はありません',
		bridgeNote: '立場を超えた支持は、その法案に賛成寄りだった人と反対寄りだった人の、それぞれの賛成の割合のうち、低いほうです。人数が少なく、だれかの票が分かるおそれのある法案には出しません。',
		/** 割合を出せる法案が、出す数より多いとき */
		bridgeTop: (n: number) => `割合を出すのは、高いほうから${n}本までです。`,
		/** 割合を出さない法案の欄（Issue #368） */
		bridgeWithheld: '出しません',
		changedHeading: '考えが変わったと言われた質疑',
		changedNote: '10人以上が「考えが変わった」を付けた質疑と答弁を、多い順に出しています。',
		changedKinds: { question: '質疑', answer: '答弁' },
		changedNone: 'まだありません',
		/** 会期のリプレイへ（Issue #170） */
		replayLink: 'この会期のリプレイを読む'
	},
	/** 会期のリプレイ（Issue #170、SpReplay・PcReplay）。人数の区分と「考えが変わった」の数は出さない */
	replay: {
		pageTitle: (session: string) => `${session}のリプレイ｜オープンソース立法府`,
		crumb: '会期のリプレイ',
		jump: 'この会期の節',
		headings: { issues: '1. 課題', votes: '2. 法案と採決', points: '3. 質疑の要点', ifWorld: '4. 変わったIF法律の条文' },
		/** PC の上の、節へ移るボタン */
		jumps: { issues: '1. 課題', votes: '2. 法案と採決', points: '3. 質疑の要点', ifWorld: '4. IF法律' },
		supports: 'わかる',
		solutions: '解決策',
		noIssues: 'この会期の法案のもとになった課題はありません',
		billsSummary: (bills: number, amended: number) =>
			amended ? `${bills}本が採決され、${amended}本に修正案が取り込まれました。` : `${bills}本が採決されました。`,
		noBills: 'この会期に採決した法案はありません',
		pointsNote: '「考えが変わった」が10人以上から付いた質疑と答弁',
		pointKinds: { question: '質疑', answer: '答弁' },
		noPoints: 'この会期には、ありません',
		counted: '数えた票',
		reference: '参考の票',
		stanceNote: '立場別の分布は、それぞれの法案の結果のページにあります。',
		band: { short: '架空の法令です', long: '架空の法令です。現実の法律ではありません。' },
		noChanges: 'この会期に IF法律になった法案はありません',
		/** 条を出す法案の数を超えた分 */
		moreChanges: (n: number) => `ほか${n}本は、それぞれの結果のページで見られます。`
	},
	compare: {
		pageTitle: (title: string) => `${title}の改正で変わったところ｜オープンソース立法府`,
		/** 選ぶ欄は改正法の1つだけ。直前の版と比べる（Issue #191） */
		amendment: '改正法',
		submit: '見る',
		option: (date: string, title: string, scheduled: boolean) =>
			`${jaDate(date)}施行${scheduled ? '（施行予定）' : ''}　${title}`,
		/**
		 * 結果の上の、何と何を比べたかの1行。同じ日に施行された版どうしは日付で見分けられないので、
		 * 改正前の版にその改正法の名前を添える
		 */
		pair: (before: ComparedVersion, after: ComparedVersion) => {
			const side = (v: ComparedVersion, named: boolean) =>
				`${jaDate(v.date)}施行${v.scheduled ? '予定' : ''}${named && v.title ? `（${v.title}）` : ''}の版`;
			return `改正前：${side(before, before.date === after.date)} → 改正後：${side(after, false)}`;
		},
		beforeSide: '改正前',
		afterSide: '改正後',
		/** PC の新旧対照表のいちばん上の行（PcCompare）。消すところは取り消し線、足すところは下線なので「傍線」とは言わない */
		legend: '線を引いた部分がちがうところです',
		added: '新しく入った条',
		removed: 'なくなった条',
		renumbered: (label: string) => `（改正前は${label}）`,
		none: '変わった条はありません',
		/** 版が1つしかない法律 */
		noAmendments: '見られる改正はまだありません'
	}
};

/** 非表示の法案に出す文（docs/spec/231.md）。提出者と運営には本文と一緒に、ほかの人にはこれだけを出す */
export const hiddenBillMessage = (h: { status: string; reason: keyof typeof ja.hideReasons | null }) => (h.status === 'auto_hidden' ? ja.bill.hidden.auto : ja.bill.hidden.staff(ja.hideReasons[h.reason ?? 'other']));
