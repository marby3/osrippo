// 本番を上げる道具（scripts/launch-*.ts。設計書 docs/spec/203.md）と、退会の道具（scripts/taikai-sql.ts）が、ファイルを書き出す所。
// 秘密の値、招待コード、内部の番号が入るので、公開リポジトリには書かない
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/** 画面に出してよい文だけを持つ失敗。ほかの失敗は、文に秘密の値が混ざりうるので、中身を出さない */
export class ToolError extends Error {}

/** out が root の外か。「..x」のように「..」で始まる名前のフォルダは、中にある */
export function isOutside(root: string, out: string): boolean {
	const path = relative(root, out);
	return path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path);
}

/** リンクをたどった、本当の場所。まだないものは、ある親までさかのぼって見る */
function realOf(path: string): string {
	return existsSync(path) ? realpathSync(path) : join(realOf(dirname(path)), relative(dirname(path), path));
}

/** git の作業ツリーの中か（同じリポジトリの、ほかの作業ツリーにも書かないように） */
function inWorkTree(path: string): boolean {
	return existsSync(join(path, '.git')) || (dirname(path) !== path && inWorkTree(dirname(path)));
}

/** 使ってよい場所（リポジトリの外）なら、本当の場所を返す */
export function outsidePath(root: string, path: string): string {
	const real = realOf(resolve(path));
	if (!isOutside(realpathSync(root), real) || inWorkTree(real)) throw new ToolError('リポジトリの外の場所にしてください（公開リポジトリに入れてはいけない値を書くため）');
	return real;
}

/** 本人だけが読めるファイルを、まとめて作る。1つでもすでにあれば、何も書かない */
export function writePrivate(files: { path: string; body: string }[]): void {
	for (const { path } of files) if (existsSync(path)) throw new ToolError(`${path} がすでにあります。上書きしません。使い終わったものなら消すか、別の場所にしてください`);
	for (const { path, body } of files) {
		mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
		writeFileSync(path, body, { flag: 'wx', mode: 0o600 });
	}
}

/** 道具の本体を動かす。使い方の間違いと、書けないときは終了コード2 */
export async function runTool(usage: string, main: () => void | Promise<void>): Promise<void> {
	try {
		await main();
	} catch (e) {
		const code = (e as NodeJS.ErrnoException).code;
		// 引数の間違い（parseArgs）の文には、渡した文字が入る
		console.error(e instanceof ToolError ? e.message : code?.startsWith('ERR_PARSE_ARGS') ? '引数が違います' : `できませんでした（${code ?? '不明'}）`);
		console.error(usage);
		process.exitCode = 2;
	}
}

/** pnpm の「--」が残っていても読めるように */
export const toolArgs = () => process.argv.slice(2).filter((a, i) => !(i === 0 && a === '--'));
