declare module 'hyphen/*' {
  export function hyphenateHTMLSync(html: string, opts?: { minWordLength?: number }): string;
}
