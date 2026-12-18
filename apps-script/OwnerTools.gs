/**
 * DIET Chamba WebSite - owner tools
 *
 * An "Owner tools" tab in Admin, shown only to the Google account that owns the website's
 * Documents folder (and only when that account is also an Administrator). It links to the
 * Apps Script project, the database spreadsheet and the Drive folders, and runs the one-time
 * maintenance tasks that would otherwise need the Apps Script editor.
 */

/** Maintenance tasks the owner may run from Admin. Only functions that exist are offered. */
const OWNER_TASKS = [
  { fn: 'organiseDriveFolders', label: 'Sort Drive files into category folders',
    note: 'Moves every file into its category folder and refreshes its Drive details. Safe to run again.' },
  { fn: 'refreshAccessListNow', label: 'Refresh who can sign in',
    note: 'Rebuilds the sign-in access list from the Staff, Members and DEO directory sheets.' },
  { fn: 'rebuildMembersIndex', label: 'Rebuild the Staff area list',
    note: 'Rewrites the list of Restricted documents that the Staff area shows.' },
  { fn: 'setupGroups', label: 'Set up user groups',
    note: 'Creates any missing group lists. Safe to run again.' },
  { fn: 'checkMissingFiles', label: 'Check for missing files',
    note: 'Lists documents whose Drive file is missing. Changes nothing.' },
  { fn: 'reportFileOwners', label: 'Show who owns the files',
    note: 'Counts the Drive files per owner. Changes nothing.' },
  { fn: 'lockSensitiveSheets', label: 'Protect the sensitive sheets',
    note: 'Makes Staff, Members and Categories editable only by you and Administrators.' },
  { fn: 'installWarmup', label: 'Install the site warm-up',
    note: 'Keeps the public site fast by refreshing its cache every 5 minutes. Safe to run again.' },
  { fn: 'installWebsiteBackup', label: 'Install the nightly backup',
    note: 'Sets up the daily Drive backup. Safe to run again.' }
];

/** The owner of the Documents folder, remembered for 6 hours. '' when it cannot be read. */
function websiteOwnerEmail_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('OWNER_EMAIL');
  if (cached) return cached;
  try {
    const owner = DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')).getOwner();
    const email = owner ? normaliseEmail_(owner.getEmail()) : '';
    if (email) cache.put('OWNER_EMAIL', email, 21600);
    return email;
  } catch (e) {
    return '';
  }
}

function isWebsiteOwner_(ctx) {
  return ctx.role === 'Administrator' && !!ctx.email &&
    normaliseEmail_(ctx.email) === websiteOwnerEmail_();
}

function requireOwner_() {
  const ctx = requireRole_(['Administrator']);
  if (!isWebsiteOwner_(ctx)) throw new Error('Only the owner of the website can use this.');
  return ctx;
}

const GLOBAL_ = typeof globalThis !== 'undefined' ? globalThis : this;

/** Links and tasks for the Owner tools tab, or null for everyone else. Never throws. */
function ownerTools_(ctx) {
  try {
    return isWebsiteOwner_(ctx) ? ownerToolsFor_() : null;
  } catch (e) {
    console.error('Owner tools unavailable: ' + e.message);
    return null;
  }
}

function ownerToolsFor_() {
  const props = PropertiesService.getScriptProperties();
  const scriptUrl = 'https://script.google.com/home/projects/' + ScriptApp.getScriptId();
  const folder = id => id ? 'https://drive.google.com/drive/folders/' + encodeURIComponent(id) : '';
  const links = [
    { label: 'Database spreadsheet', url: 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(prop_('DATABASE_ID')) + '/edit' },
    { label: 'Documents folder in Drive', url: folder(props.getProperty('ROOT_FOLDER_ID')) },
    { label: 'Restricted (Staff) folder', url: folder(props.getProperty('RESTRICTED_FOLDER_ID')) },
    { label: 'Drive inbox folder', url: folder(props.getProperty('INBOX_FOLDER_ID')) },
    { label: 'Backups folder', url: folder(props.getProperty('BACKUP_FOLDER_ID')) },
    { label: 'Apps Script project', url: scriptUrl + '/edit' },
    { label: 'Apps Script run history (Executions)', url: scriptUrl + '/executions' },
    { label: 'Apps Script triggers', url: scriptUrl + '/triggers' },
    { label: 'GitHub: put changes live (Actions)', url: 'https://github.com/atulchamba/DIET-Chamba-WebSite/actions' }
  ].filter(l => l.url);
  const tasks = OWNER_TASKS.filter(t => typeof GLOBAL_[t.fn] === 'function')
    .map(t => ({ fn: t.fn, label: t.label, note: t.note }));
  return { links: links, tasks: tasks };
}

/** Runs one of OWNER_TASKS for the owner and returns what it logged. */
function runOwnerTask(fn) {
  const ctx = requireOwner_();
  const task = OWNER_TASKS.find(t => t.fn === fn);
  if (!task || typeof GLOBAL_[task.fn] !== 'function') throw new Error('Unknown task.');
  Logger.clear();
  let error = '';
  try {
    GLOBAL_[task.fn]();
  } catch (e) {
    error = String(e && e.message ? e.message : e);
  }
  audit_(ctx.email, 'OWNER_TASK', '', task.fn + (error ? ' | failed: ' + error : ''));
  const log = String(Logger.getLog() || '').trim();
  return {
    ok: !error,
    message: error ? '"' + task.label + '" stopped with an error: ' + error : '"' + task.label + '" finished.',
    log: log.slice(-20000)
  };
}
