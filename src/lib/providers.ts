// ログインのボタンに出す提供元のロゴ。名前は copy/ja.ts、使えるかどうかは domain/auth.ts の openProviders
import githubLogo from './assets/github.svg';
import googleLogo from './assets/google.svg';
import lineLogo from './assets/line.svg';
import type { Provider } from './domain/auth';

export const PROVIDER_LOGOS: Record<Provider, string> = { google: googleLogo, line: lineLogo, github: githubLogo };
