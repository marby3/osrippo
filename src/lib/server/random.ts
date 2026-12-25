/** くじの乱数（Issue #329。設計書 docs/spec/329.md の11）。次の値を当てられないように、暗号用の乱数から作る。0 以上 1 未満 */
export const secureRandom = (): number => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
