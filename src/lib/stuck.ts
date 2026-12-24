/**
 * 送っても画面の上に残るヘッダーの高さ（px。残さない低い画面では0）。値は base.css の --stuck の1か所で決め、
 * 根の scroll-margin-top から読む（scroll-padding-top は、ヘッダーの中にフォーカスがあるあいだ 0 になる）。画面の位置を見る所（目次の「いまの章」、読んでいる条）は、この下を上端とみなす
 */
export const stuckTop = () => parseFloat(getComputedStyle(document.documentElement).scrollMarginTop) || 0;
