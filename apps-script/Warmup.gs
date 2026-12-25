/**
 * The warm-up timer of the public document list, ended on 25 Dec 2026 with that list (AllUsers.gs).
 * A timer installed earlier still calls this function once more; it then removes itself.
 */
function warmPublicFeed_() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'warmPublicFeed_') ScriptApp.deleteTrigger(t);
  });
}
