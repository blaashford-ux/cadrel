// The one list a file is picked from (docs/UX-PLAN.md step 7): this Book's files, then the Series' own, and the rest of the Studio only when
// asked for with "View all files". Picking from outside only chooses the file; nothing is saved there by picking it.
import { useState, type SelectHTMLAttributes } from 'react';
import { grouped, type PickItem } from './fileGroups';
export type { PickItem };
import { useScope } from './useScope';

const ALL = '__view-all';

export function FileSelect({ items, value, onPick, placeholder, ...select }: { items: PickItem[]; value: string; onPick(value: string): void; placeholder?: string } & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'>) {
  const scope = useScope();
  const [all, setAll] = useState(false);
  const g = grouped(items, scope);
  const nothingNear = g.book.length === 0 && g.series.length === 0;
  // a file already chosen from outside stays listed
  const showOther = all || nothingNear || g.other.some((i) => i.value === value);
  const option = (i: PickItem) => <option key={i.value} value={i.value}>{i.label ?? i.path}</option>;
  return (
    <select {...select} value={value} onChange={(e) => (e.target.value === ALL ? setAll(true) : onPick(e.target.value))}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {g.book.length > 0 && <optgroup label="This book">{g.book.map(option)}</optgroup>}
      {g.series.length > 0 && <optgroup label="The series">{g.series.map(option)}</optgroup>}
      {showOther && (nothingNear ? g.other.map(option) : <optgroup label="Other books and projects">{g.other.map(option)}</optgroup>)}
      {!showOther && g.other.length > 0 && <option value={ALL}>View all files…</option>}
    </select>
  );
}
