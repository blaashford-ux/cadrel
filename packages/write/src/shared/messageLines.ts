// The lines inside a text-message or stat-sheet element, changed by the right-click menu (docs/UX-PLAN.md step 25). No word is ever dropped.
const SPEAKER = /^([^:]{1,40}):\s*(.*)$/;

export const speakers = (body: string): string[] => [...new Set(body.split('\n').flatMap((l) => SPEAKER.exec(l)?.[1]?.trim() ?? []))];

/** Puts `name` as the sender of line `index`. */
export function sentBy(body: string, index: number, name: string): string {
  const lines = body.split('\n');
  if (index < 0 || index >= lines.length) return body;
  const said = SPEAKER.exec(lines[index]!)?.[2] ?? lines[index]!.trim();
  lines[index] = `${name.trim()}: ${said}`;
  return lines.join('\n');
}

/** The one other person in a message exchange, when there is exactly one besides “Me”. */
export const otherSpeaker = (body: string): string | null => {
  const others = speakers(body).filter((n) => n !== 'Me');
  return others.length === 1 && speakers(body).includes('Me') ? others[0]! : null;
};

/** Who is on which side changes: “Me” and the other person trade names. Every word stays where it was. */
export function swapSides(body: string): string {
  const other = otherSpeaker(body);
  if (!other) return body;
  return body.split('\n').map((l) => {
    const m = SPEAKER.exec(l);
    const who = m?.[1]?.trim();
    return who === 'Me' ? `${other}: ${m![2]}` : who === other ? `Me: ${m![2]}` : l;
  }).join('\n');
}

/** The alt text of a picture element's body (`![alt](src)`), and the body with another alt or picture. */
const PICTURE = /!\[([^\]]*)\]\(([^)]*)\)/;
export const pictureAlt = (body: string): string => PICTURE.exec(body)?.[1] ?? '';
export const withPictureAlt = (body: string, alt: string): string => body.replace(PICTURE, (_m, _a, src) => `![${alt.replace(/[\[\]]/g, '')}](${src})`);
export const withPicture = (body: string, src: string): string => (PICTURE.test(body) ? body.replace(PICTURE, (_m, a) => `![${a}](${src})`) : `![](${src})`);

export const addLine = (body: string, line: string): string => (line.trim() ? `${body.replace(/\n+$/, '')}\n${line.trim()}` : body);

/** The line of the body that an offset into it falls on. */
export const lineAt = (body: string, offset: number): number => body.slice(0, Math.max(0, offset)).split('\n').length - 1;
