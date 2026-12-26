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

export const addLine = (body: string, line: string): string => (line.trim() ? `${body.replace(/\n+$/, '')}\n${line.trim()}` : body);

/** The line of the body that an offset into it falls on. */
export const lineAt = (body: string, offset: number): number => body.slice(0, Math.max(0, offset)).split('\n').length - 1;
