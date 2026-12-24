// 利用規約とプライバシーポリシーの文の形（Issue #291）
export type LegalBlock = { p: string } | { label: string } | { ol: string[] } | { ul: string[] } | { head: string[]; rows: string[][] };
export type LegalDocument = { lead: string[]; sections: { heading: string; blocks: LegalBlock[] }[] };
