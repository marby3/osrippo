// 法律ごとの説明（Issue #256）。長いので ja.ts には入れず、サーバーだけで読む（src/lib/server/law-guide.ts）。
// 直すときは、その法律のファイルの文だけを替える。根拠の条と章の名前は laws.test.ts が確かめる
import type { LawGuide } from '../../domain/law/guide';
import { guide as rodo } from './322AC0000000049';
import { guide as seiji } from './323AC1000000194';
import { guide as keihyo } from './337AC0000000134';
import { guide as chosaku } from './345AC0000000048';
import { guide as tokusho } from './351AC0000000057';
import { guide as shohisha } from './412AC0000000061';

export const LAW_GUIDES: Record<string, LawGuide> = {
	'322AC0000000049': rodo,
	'323AC1000000194': seiji,
	'337AC0000000134': keihyo,
	'345AC0000000048': chosaku,
	'351AC0000000057': tokusho,
	'412AC0000000061': shohisha
};
