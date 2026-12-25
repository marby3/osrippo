// ログインのボタンに出す提供元のロゴ（ないものは、名前だけのボタンになる）。名前は copy/ja.ts、使えるかどうかは domain/auth.ts の openProviders
import githubLogo from './assets/github.svg';
import googleLogo from './assets/google.svg';
import lineLogo from './assets/line.svg';
import type { Provider } from './domain/auth';

// Yahoo! JAPAN のアイコンはリポジトリに入れない（docs/spec/253.md）。置いてあれば使う
const [yahooLogo] = Object.values(import.meta.glob<string>('./assets/yahoo.svg', { eager: true, query: '?url', import: 'default' }));

export const PROVIDER_LOGOS: Partial<Record<Provider, string>> = { google: googleLogo, line: lineLogo, github: githubLogo, ...(yahooLogo && { yahoo: yahooLogo }) };
