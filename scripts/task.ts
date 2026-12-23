// 取り込みのスクリプトの入口の、共通の所（Issue #203）。本物につなぐのは、ここの getPlatformProxy だけ
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';
import { readConfig } from '../src/lib/deploy/production';
import { runTask, type TaskName, type TaskDeps } from '../src/lib/deploy/target';

const root = join(import.meta.dirname, '..');

/** いまのコミット。git が使えなければ null */
function commitOf(): TaskDeps['commit'] {
	const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
	try {
		return { id: git('rev-parse', '--short=12', 'HEAD'), clean: git('status', '--porcelain') === '' };
	} catch {
		return null;
	}
}

export async function main(task: TaskName, work: Parameters<typeof runTask>[3]): Promise<void> {
	process.exitCode = await runTask(
		task,
		// pnpm の「--」が残っていても読めるように
		process.argv.slice(2).filter((a, i) => !(i === 0 && a === '--')),
		{
			config: readConfig(readFileSync(join(root, 'wrangler.jsonc'), 'utf8')),
			commit: commitOf(),
			batch: process.env.OSRIPPO_PRODUCTION_BATCH,
			print: (line) => console.log(line),
			now: Date.now,
			onInterrupt: (cleanup) => {
				const stop = () => {
					cleanup();
					process.exit(130);
				};
				process.once('SIGINT', stop).once('SIGTERM', stop);
				return () => void process.off('SIGINT', stop).off('SIGTERM', stop);
			},
			open: (options) => getPlatformProxy<{ DB: D1Database }>(options) as unknown as ReturnType<TaskDeps['open']>
		},
		work
	);
}
