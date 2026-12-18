/**
 * Cadrel Reader runs this module with `reader: true`. The window can only show what Reader's capabilities allow, but the module
 * does not rely on that: every channel that writes, shares, exports or connects an AI is taken away here, so a page that tried to
 * call one would get "No handler registered" and nothing would happen. See `createWriteModule`.
 */
export const READER_BLOCKED_CHANNELS: readonly string[] = [
  // AI apps (the MCP server and its kit)
  'ai:server', 'ai:exportKit', 'ai:remote:get', 'ai:remote:set', 'ai:remote:reset',
  // changing files: a shared project is read-only here, notes travel in the review file (`review:save`)
  'fs:writeFile', 'fs:createFile', 'fs:createFolder', 'fs:renameNode', 'fs:trashNode', 'fs:importDocx', 'fs:importDocxReview', 'fs:importDocxApply',
  // export and its fonts
  'export:getDetails', 'export:readBook', 'export:saveDetails', 'export:setMarked', 'export:relink', 'export:plan', 'export:preview', 'export:printPreview', 'export:run', 'export:lorem', 'art:covers', 'art:coverPicture', 'export:open', 'export:pickCover', 'report:save',
  'fonts:installed', 'fonts:preview',
  // saved front and back matter sets
  'matter:save', 'matter:delete', 'matter:link',
  // making and managing the person's own projects
  'projects:create', 'projects:update', 'projects:rename', 'projects:duplicate', 'projects:delete', 'projects:convert', 'projects:addMissing', 'projects:move',
  // choosing any folder on the computer
  'dialog:pickFolder'
];
