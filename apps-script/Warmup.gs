/**
 * Warm-up timer for the public document list.
 *
 * Every 5 minutes this rebuilds the saved (cached) copy of the public list, so a
 * visitor's request is answered from the cache instead of reading the Documents
 * sheet first. Any upload, edit or delete still clears the cache straight away
 * (clearPublicCache_ in Code.gs), so visitors never see a stale list for long.
 *
 * Uses getPublicData, clearPublicCache_, cacheGetLarge_, cachePutLarge_,
 * requireRole_ and APP from Code.gs.
 *
 * Set up once: open this file in the Apps Script editor, choose installWarmup in
 * the function list at the top, and press Run. Safe to run again.
 * To stop it: run removeWarmup.
 */
const WARMUP = {
  FN: 'warmPublicFeed_',
  MINUTES: 5,
  // A little longer than the timer, so the copy never runs out between two runs.
  CACHE_SECONDS: 900
};

/** Run by the timer. Never throws, so a bad run cannot send error emails in a loop. */
function warmPublicFeed_() {
  try {
    clearPublicCache_();
    getPublicData();   // reads the sheet and saves a fresh copy
    const base = cacheGetLarge_(APP.PUBLIC_CACHE_KEY);
    if (base) cachePutLarge_(APP.PUBLIC_CACHE_KEY, base, WARMUP.CACHE_SECONDS);
  } catch (err) {
    console.error('Warm-up failed: ' + (err && err.message ? err.message : err));
  }
}

/** Run ONCE from the editor (Administrator). Safe to run again. */
function installWarmup() {
  requireRole_(['Administrator']);
  removeWarmupTriggers_();
  ScriptApp.newTrigger(WARMUP.FN).timeBased().everyMinutes(WARMUP.MINUTES).create();
  warmPublicFeed_();
  Logger.log('Warm-up timer installed: the public list is refreshed every ' + WARMUP.MINUTES + ' minutes.');
}

/** Turns the warm-up timer off. */
function removeWarmup() {
  requireRole_(['Administrator']);
  removeWarmupTriggers_();
  Logger.log('Warm-up timer removed.');
}

function removeWarmupTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === WARMUP.FN) ScriptApp.deleteTrigger(t);
  });
}
