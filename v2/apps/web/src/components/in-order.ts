const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

/** Puts words in order: names as a Chinese reader looks for them, and "HK 2" before "HK 10". */
export const inOrder = (a: string, b: string): number => collator.compare(a, b);
