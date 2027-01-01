/**
 * DIET Chamba WebSite - staff sign-in
 *
 * Staff and members no longer run this script with their own Google account. Before, the
 * staff link ran "as the user accessing", so Google asked every staff member for every
 * permission this whole script uses (all of their Drive, all of their Sheets, sending email,
 * running when they are not present...).
 *
 * Now:
 * 1. A tiny separate Apps Script project, "DIET Chamba Staff Sign-in" (repo folder
 *    apps-script-signin/), runs as the person. It asks only for their email address and
 *    hands this script a Google-signed ID token that says who they are.
 * 2. This script, running as the website owner, checks that token with Google, starts a
 *    6-hour sign-in session and shows the Administration page or the Staff area.
 * 3. Every call from those pages carries the session (see staffRun() in Admin.html and
 *    Members.html), and currentUser_() returns the signed-in person for the role checks.
 *
 * The first time, the website owner must sign in once through the sign-in project: that
 * tells this script which sign-in project to trust (SIGNIN_CLIENT_ID) and where it is
 * (SIGNIN_URL). Owner tools > "Reset the staff sign-in" forgets both.
 */

/**
 * "Sign in with Google" on the website (staff.html): the OAuth client ID of that button.
 * Public, not a secret; must match SIGNIN.CLIENT_ID in staff.js. Empty = only the sign-in project.
 * Google's account chooser there works with several signed-in accounts, which the sign-in
 * project (a page that runs as the person on script.google.com) often does not.
 */
const WEBSITE_CLIENT_ID = '814788508853-om5m6u8ckok5ncdmj2b9mar91u418qlm.apps.googleusercontent.com';

const STAFF_SESSION = {
  PREFIX: 'STAFF_SESSION_',
  SECONDS: 6 * 60 * 60,           // CacheService keeps a value 6 hours at most
  CLIENT_PROP: 'SIGNIN_CLIENT_ID',
  URL_PROP: 'SIGNIN_URL'
};

/** The person this run is for, set by staffCall() from a checked session. */
let CURRENT_USER_ = '';

/**
 * The signed-in person's email, or ''.
 * From the Admin and Staff area pages: the person of the page's sign-in session.
 * From the Apps Script editor or a timer: the account Google runs the script as.
 */
function currentUser_() {
  if (CURRENT_USER_) return CURRENT_USER_;
  const email = normaliseEmail_(Session.getActiveUser().getEmail());
  const effective = normaliseEmail_(Session.getEffectiveUser().getEmail());
  return email && email === effective ? email : '';
}

/** The server functions the staff pages may call through staffCall(). Each checks the role itself. */
function staffApi_() {
  return {
    getAdminData: getAdminData, getAdminPage: getAdminPage, getAdminPeople: getAdminPeople, saveDocument: saveDocument,
    updateDocumentStatus: updateDocumentStatus, updateDocumentMetadata: updateDocumentMetadata,
    deleteDocument: deleteDocument, suggestDocumentMetadata: suggestDocumentMetadata,
    addAuthorisedStaff: addAuthorisedStaff, removeAuthorisedStaff: removeAuthorisedStaff, setStaffName: setStaffName,
    addCategory: addCategory, renameCategory: renameCategory,
    approveCategoryRequest: approveCategoryRequest, declineCategoryRequest: declineCategoryRequest,
    saveIntervention: saveIntervention, renameIntervention: renameIntervention,
    removeIntervention: removeIntervention, importInterventions: importInterventions,
    removeStaffOnlyCoordinator: removeStaffOnlyCoordinator,
    addMember: addMember, setMemberGroup: setMemberGroup, removeMember: removeMember,
    setBlocks: setBlocks, setMemberBlock: setMemberBlock,
    getDirectoryData: getDirectoryData, saveDirectoryEntry: saveDirectoryEntry,
    importDirectoryEntries: importDirectoryEntries, deleteDirectoryEntry: deleteDirectoryEntry,
    toggleLike: toggleLike, getMembersPageData: getMembersPageData,
    runOwnerTask: runOwnerTask,
    getMyLetters: getMyLetters, assignLetter: assignLetter, submitLetterAction: submitLetterAction,
    reviewLetterAction: reviewLetterAction,
    draftLetterWithAi: draftLetterWithAi, makeLetterPdf: makeLetterPdf, addAddressee: addAddressee,
    addEnclosure: addEnclosure, lookupDocumentsBySerial: lookupDocumentsBySerial, createNewLetter: createNewLetter,
    recordLetterIssue: recordLetterIssue, uploadFinalLetter: uploadFinalLetter, recordNewLetter: recordNewLetter, recordOwnLetter: recordOwnLetter, getOwnLetterFile: getOwnLetterFile, recordReply: recordReply, getUnsignedLetter: getUnsignedLetter, getUnsignedCopy: getUnsignedCopy, saveLetterForLater: saveLetterForLater, addSavedFile: addSavedFile, getSavedLetter: getSavedLetter, getOfficeLetterhead: getOfficeLetterhead, saveOfficeLetterhead: saveOfficeLetterhead, removeOfficeLetterhead: removeOfficeLetterhead, getSavedFile: getSavedFile, deleteSavedLetter: deleteSavedLetter, deleteLetterForm: deleteLetterForm, uploadSignedLetter: uploadSignedLetter, letterDraftForStamp: letterDraftForStamp, reportReceiptProblem: reportReceiptProblem, remarkLetter: remarkLetter, reassignLetter: reassignLetter,
    setDiaryNumber: setDiaryNumber, enterInOfficeDiary: enterInOfficeDiary,
    uploadPeopleSheet: uploadPeopleSheet,   // ExcelUpload.gs
    getSetupData: getSetupData, saveStaffRecord: saveStaffRecord, transferStaff: transferStaff, setSecondCharge: setSecondCharge, removeStaffRecord: removeStaffRecord,   // SetupPages.gs
    saveSchoolRecord: saveSchoolRecord, removeSchoolRecord: removeSchoolRecord, saveBlockRecord: saveBlockRecord, uploadSetupSheet: uploadSetupSheet,
    uploadSchoolsTab: uploadSchoolsTab,   // SchoolTabs.gs
    addPerson: addPerson, removePerson: removePerson, checkAccess: checkAccess,
    changePersonEmail: changePersonEmail,
    addSchoolStaff: addSchoolStaff, setSchoolInterventions: setSchoolInterventions, removeSchoolStaff: removeSchoolStaff,
    setOfficeHead: setOfficeHead, setBlockCharge: setBlockCharge, getSchoolGroups: getSchoolGroups, saveSchoolGroup: saveSchoolGroup, deleteSchoolGroup: deleteSchoolGroup, forwardLetter: forwardLetter, getForwardTo: getForwardTo, saveOfficeDocument: saveOfficeDocument, setOfficeDocument: setOfficeDocument,
    getSiteForEdit: getSiteForEdit, getSiteVersion: getSiteVersion, saveSite: saveSite, saveSitePhoto: saveSitePhoto, getSitePhoto: getSitePhoto,
    letterEmailData: letterEmailData, emailLetter: emailLetter,
    connectOfficeMail: connectOfficeMail, testOfficeMail: testOfficeMail, disconnectOfficeMail: disconnectOfficeMail,
    openDocument: openDocument,   // View: the file itself, for those who may open it (Viewer.gs)
    changeStamp: changeStamp,   // asked again and again by the staff pages (Fresh.gs)
    readLists: readLists   // several lists in one request (Fresh.gs)
  };
}

/** The one door from the staff pages to the server: checks the session, then runs fn as that person. */
function staffCall(session, fn, args) {
  const email = sessionEmail_(session);
  const api = staffApi_();
  if (!Object.prototype.hasOwnProperty.call(api, String(fn))) throw new Error('Unknown action.');
  CURRENT_USER_ = email;
  whatsAppReset_();
  keepRows_();         // the Staff and Interventions sheets are read once, outside the lock (Snapshot.gs)
  beginStaffCall_();   // a saved change is announced to the other staff pages when this ends (Fresh.gs)
  try {
    // Messages the action emailed are offered on WhatsApp too (WhatsApp.gs).
    return withWhatsApp_(api[fn].apply(null, Array.isArray(args) ? args : []));
  } finally {
    endStaffCall_();
    keepNoRows_();
    CURRENT_USER_ = '';
  }
}

/* ---------------- sessions ---------------- */

function startSession_(email) {
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  CacheService.getScriptCache().put(STAFF_SESSION.PREFIX + token, email, STAFF_SESSION.SECONDS);
  return token;
}

/** The email of a live session (and keeps it alive 6 more hours), or throws a plain message. */
function sessionEmail_(session) {
  const token = String(session || '');
  const cache = CacheService.getScriptCache();
  const email = /^[a-f0-9]{64}$/.test(token) ? cache.get(STAFF_SESSION.PREFIX + token) : null;
  if (!email) {
    throw new Error('Your sign-in has run out. Please open the website, press "Log in" and sign in again.');
  }
  cache.put(STAFF_SESSION.PREFIX + token, email, STAFF_SESSION.SECONDS);
  return email;
}

function endSession_(session) {
  const token = String(session || '');
  if (/^[a-f0-9]{64}$/.test(token)) CacheService.getScriptCache().remove(STAFF_SESSION.PREFIX + token);
}

/* ---------------- Google's ID token ---------------- */

/**
 * Checks the ID token from the sign-in project with Google and returns the verified email.
 * signinUrl is the sign-in page's own address; only the owner's sign-in may record it.
 */
function verifyIdToken_(idToken, signinUrl) {
  const token = String(idToken || '');
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) throw new Error('The sign-in did not come through. Please try again.');
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token),
    { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Google did not accept this sign-in. Please sign in again.');
  const info = JSON.parse(res.getContentText());

  if (['accounts.google.com', 'https://accounts.google.com'].indexOf(info.iss) === -1 ||
      Number(info.exp) * 1000 < Date.now() ||
      String(info.email_verified) !== 'true' || !info.aud) {
    throw new Error('Google did not accept this sign-in. Please sign in again.');
  }
  const email = normaliseEmail_(info.email);
  if (!email) throw new Error('Google did not share your email address. Please sign in again.');

  // A token from the website's "Sign in with Google" button.
  if (WEBSITE_CLIENT_ID && String(info.aud) === WEBSITE_CLIENT_ID) return email;

  const props = PropertiesService.getScriptProperties();
  const trusted = props.getProperty(STAFF_SESSION.CLIENT_PROP);
  const isOwner = email === websiteOwnerEmail_();
  const url = String(signinUrl || '');
  const goodUrl = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url) ? url : '';

  if (!trusted) {
    // First sign-in ever: only the website owner can decide which sign-in project to trust.
    if (!isOwner) throw new Error('Staff sign-in is being set up. Please try again later.');
    const next = {};
    next[STAFF_SESSION.CLIENT_PROP] = String(info.aud);
    if (goodUrl) next[STAFF_SESSION.URL_PROP] = goodUrl;
    props.setProperties(next);
  } else if (String(info.aud) !== trusted) {
    throw new Error('This sign-in did not come from the DIET Chamba sign-in page. Please use the website\'s "Log in" button.');
  } else if (isOwner && goodUrl && goodUrl !== props.getProperty(STAFF_SESSION.URL_PROP)) {
    props.setProperty(STAFF_SESSION.URL_PROP, goodUrl);   // the owner made a new sign-in link
  }
  return email;
}

/** Owner tools: forget the trusted sign-in project. The owner's next sign-in sets it again. */
function resetStaffSignIn() {
  requireOwner_();
  const props = PropertiesService.getScriptProperties();
  props.deleteProperty(STAFF_SESSION.CLIENT_PROP);
  props.deleteProperty(STAFF_SESSION.URL_PROP);
  Logger.log('Staff sign-in reset. Open the sign-in link once with the owner account to switch it on again.');
}

/* ---------------- pages ---------------- */

/**
 * The link to give people for signing in (emails, the Apps Script home page): the website's
 * "Sign in with Google" page when it is set up, else the sign-in project, else the staff link.
 */
function staffSignInLink_() {
  if (WEBSITE_CLIENT_ID) return PUBLIC_SITE_URL + 'staff.html';
  return signinUrl_() || LOGIN_URL;
}

function signinUrl_() {
  return PropertiesService.getScriptProperties().getProperty(STAFF_SESSION.URL_PROP) || '';
}

/** Address of this web app (the staff link without ?page=login). */
function staffAppUrl_() {
  return LOGIN_URL.replace(/\?.*$/, '');
}

/** Shown when someone opens the staff link without a sign-in: one button to Google's sign-in. */
function signInPage_() {
  if (WEBSITE_CLIENT_ID) {
    return messagePage_('Staff sign-in',
      'Sign in with the Google account that is registered with DIET Chamba. Google will only tell the website your email address.',
      PUBLIC_SITE_URL + 'staff.html', 'Sign in with Google');
  }
  const url = signinUrl_();
  if (!url) {
    return messagePage_('Staff sign-in is being set up',
      'The users’ area will open again shortly. Please try later or contact the website administrator.');
  }
  return messagePage_('Staff sign-in',
    'Sign in with the Google account that is registered with DIET Chamba. Google will only tell the website your email address.',
    url, 'Sign in with Google');
}

/**
 * The sign-in page (POST with id_token) and the staff pages (POST with session) come here.
 * Runs as the website owner.
 */
function doPost(e) {
  // The staff pages on the website (admin.html, staff-area.html) send JSON here (see websiteApi_).
  const api = websiteApiRequest_(e);
  if (api) return websiteApi_(api);
  try {
    const p = (e && e.parameter) || {};
    let email, session;
    if (p.id_token) {
      email = verifyIdToken_(p.id_token, p.signin_url);
      session = startSession_(email);
    } else if (p.session && String(p.signout || '') === '1') {
      endSession_(p.session);
      return messagePage_('Signed out', 'You have left the users’ area.');
    } else if (p.session) {
      session = String(p.session);
      try { email = sessionEmail_(session); } catch (err) { return signInPage_(); }
    } else {
      return signInPage_();
    }
    return staffPageFor_(email, session, String(p.page || '').toLowerCase());
  } catch (err) {
    const message = String(err && err.message ? err.message : err);
    console.error('Staff sign-in failed: ' + message);
    return messagePage_('Could not sign you in', message);
  }
}

/* ---------------- the website's staff pages ---------------- */

/*
 * The staff pages also live on the website (GitHub Pages), so that they open full screen in the
 * installed app instead of on script.google.com with Chrome's address bar. Those pages send
 * JSON as text/plain (no CORS preflight; Google answers with Access-Control-Allow-Origin: *):
 *   { api: 'signin',  id_token, first } -> { session, page, email, first: [{ fn, result }] }
 *     (first: true also sends the data the opened page asks for first, which saves two more trips)
 *   { api: 'call',    session, fn, args } -> { result }   (same door as staffCall())
 *   { api: 'signout', session }         -> {}
 * Every answer is { ok: true, ... } or { ok: false, error }.
 */

/** The request when it is one of the website's JSON calls, else null. */
function websiteApiRequest_(e) {
  const body = e && e.postData && typeof e.postData.contents === 'string' ? e.postData.contents : '';
  if (!body || body.charAt(0) !== '{') return null;
  try {
    const req = JSON.parse(body);
    return req && typeof req.api === 'string' ? req : null;
  } catch (err) {
    return null;
  }
}

function websiteApi_(req) {
  let out;
  try {
    if (req.api === 'signin') {
      const email = verifyIdToken_(req.id_token, '');
      const page = staffPageName_(email);
      if (!page) {
        throw new Error('Your Google account (' + email + ') is not registered for the users’ area. ' +
          'If you think it should be, please contact the website administrator.');
      }
      out = { session: startSession_(email), page: page, email: email };
      if (req.first === true) out.first = firstAnswers_(out.session, page);
    } else if (req.api === 'call') {
      out = { result: staffCall(req.session, req.fn, req.args) };
    } else if (req.api === 'signout') {
      endSession_(req.session);
      out = {};
    } else {
      throw new Error('Unknown request.');
    }
    out.ok = true;
  } catch (err) {
    out = { ok: false, error: friendlyError_(String(err && err.message ? err.message : err)) };
  }
  let text;
  try {
    text = JSON.stringify(out);
  } catch (err) {
    text = JSON.stringify({ ok: false, error: 'The answer could not be sent: ' + err.message });
  }
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}

/**
 * What the staff page asks for as it opens: its documents and the person's letters. Read together, so each
 * sheet is read once for both (Snapshot.gs). If one fails the sign-in still counts: the page then
 * asks for it itself and shows the problem.
 */
function firstAnswers_(session, page) {
  const answers = [];
  withSnapshot_(function() {
    [page === 'admin' ? 'getAdminPage' : 'getMembersPageData', 'getMyLetters'].forEach(function(fn) {
      try {
        answers.push({ fn: fn, result: staffCall(session, fn, []) });
      } catch (err) {
        console.warn('Not sent with the sign-in: ' + fn + ': ' + err.message);
      }
    });
  });
  return answers;
}

/** 'admin' for staff with a role, 'members' for the Staff area, '' for no access (as staffPageFor_). */
function staffPageName_(email) {
  const access = accessFor_(email);
  if (access.role) return 'admin';
  if (access.groups.length || access.letters) return 'members';
  return '';
}

/** Administration for staff with a role; the Staff area for group members (or when asked for). */
function staffPageFor_(email, session, page) {
  const access = accessFor_(email);
  if (access.role && page !== 'members') return staffTemplate_('Admin', 'DIET Chamba | Administration', session);
  // People with a letter to act on (Letters.gs) may open the Staff area to act on it.
  if (access.role || access.groups.length || access.letters) return staffTemplate_('Members', 'DIET Chamba | Users’ area', session);
  return messagePage_('Access restricted',
    'Your Google account (' + email + ') is not registered for the users’ area. If you think it should be, please contact the website administrator.');
}

function staffTemplate_(file, title, session) {
  const t = HtmlService.createTemplateFromFile(file);
  t.session = session;
  t.staffUrl = staffAppUrl_();
  const url = signinUrl_();
  t.switchUrl = WEBSITE_CLIENT_ID ? PUBLIC_SITE_URL + 'staff.html?switch=1' : url ? 'https://accounts.google.com/AccountChooser?continue=' + encodeURIComponent(url) : PUBLIC_SITE_URL;
  return t.evaluate()
    .setTitle(title)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * { ready, role, groups, block } for an email, building the access list first if it was never
 * built. The script runs as the owner, so this list (not Google Drive) decides what each person sees.
 */
function accessFor_(email) {
  let access = getAccess_(email);
  if (!access.ready) {
    refreshAccessList_();
    access = getAccess_(email);
  }
  return access;
}
