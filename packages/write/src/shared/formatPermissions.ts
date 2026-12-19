/**
 * Which Studio capabilities each of Write's format channels needs (docs/PERMISSIONS.md, the Format row). A person holding any one of a
 * channel's capabilities may use it. Saving a book's details and exporting also stay open to whoever may write the manuscript, so an
 * Author who formats their own book is not locked out; design sets, editions and the design link are for those who format.
 */
export const FORMAT_CHANNEL_CAPS: Readonly<Record<string, readonly string[]>> = {
  'export:saveDetails': ['format.edit', 'manuscript.write'],
  'export:setMarked': ['format.edit', 'manuscript.write'],
  'export:run': ['format.export', 'manuscript.write'],
  'export:lorem': ['format.export', 'manuscript.write'],
  'design:link': ['format.edit'],
  'editions:save': ['format.edit'],
  'format:apply': ['format.edit'],
  'format:firstVisit': ['format.edit'],
  'format:undo': ['format.edit'],
  'format:saveProfile': ['design.manage'],
  'format:deleteProfile': ['design.manage'],
  'format:setDefault': ['design.manage'],
  'design:save': ['design.manage'],
  'design:delete': ['design.manage'],
  'fonts:add': ['design.manage'],
  'fonts:remove': ['design.manage']
};

/** Whether `can` says yes to at least one of the capabilities. */
export async function anyCapability(caps: readonly string[], can: (capability: string) => Promise<boolean>): Promise<boolean> {
  for (const c of caps) if (await can(c)) return true;
  return false;
}

const WHAT: Record<string, string> = {
  'export:saveDetails': 'change this book’s format settings',
  'export:setMarked': 'change this book’s format settings',
  'export:run': 'make export files',
  'export:lorem': 'work out a page count for this book’s cover',
  'design:link': 'change this book’s design',
  'editions:save': 'change this book’s editions',
  'format:apply': 'apply a format profile to this book',
  'format:firstVisit': 'set up this book with its default format profile',
  'format:undo': 'undo a format change',
  'format:saveProfile': 'create or change format profiles',
  'format:deleteProfile': 'delete format profiles',
  'format:setDefault': 'set a Series’ default profile',
  'design:save': 'create or change design sets',
  'design:delete': 'delete design sets',
  'fonts:add': 'add fonts to the Studio font library',
  'fonts:remove': 'remove fonts from the Studio font library'
};

/** The message shown when a channel is refused. */
export const refusalFor = (channel: string): string => `Your role does not let you ${WHAT[channel] ?? 'do that'}.`;
