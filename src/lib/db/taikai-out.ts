// 退会の SQL を書き出す先の確かめ（Issue #231 基準6）。内部の番号が入るので、公開リポジトリの中には書かない
import { isAbsolute, relative, sep } from 'node:path';

/** out が root の外か。「..x」のように「..」で始まる名前のフォルダは、中にある */
export function isOutside(root: string, out: string): boolean {
	const path = relative(root, out);
	return path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path);
}
