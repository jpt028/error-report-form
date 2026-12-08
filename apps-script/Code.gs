/**
 * Google Apps Script backend for the Error Report Form site.
 *
 * 1. Create a blank Google Sheet.
 * 2. Extensions > Apps Script, paste this file and Destinations.gs.
 *
 * Destination adapters (S3, webhook, Azure, ...) are in Destinations.gs.
 * Their credentials are Script properties, never sent to the browser.
 * 3. Set the admin password:
 *    Project Settings > Script properties > Add script property
 *      ADMIN_PASSWORD = your password
 *    Use the same password as the other Staff Forms applications.
 * 3b. If this project is standalone (not opened from the Sheet), also set:
 *      SPREADSHEET_ID = the id from the Sheet URL /d/<id>/edit
 * 4. Deploy > New deployment > Web app.
 *      Execute as: Me
 *      Who has access: Anyone
 * 5. Copy the /exec URL into config.js in the GitHub Pages repo.
 *
 * The script creates these sheets automatically:
 *   Submissions - every error report
 *   Roster      - Staff No., Name, Shift, Link ID
 *   Lists       - Location and Error Description dropdown values
 *
 * Photos are saved in the Google Drive folder "Error Report Images".
 */

var SHEET_NAME = 'Submissions';
var ROSTER_SHEET = 'Roster';
var LISTS_SHEET = 'Lists';
var ADMIN_PASSWORD = 'CHANGE_THIS_PASSWORD';
var ADMIN_PASSWORD_PLACEHOLDER = 'CHANGE_THIS_PASSWORD';
var ADMIN_PASSWORD_PROPERTY = 'ADMIN_PASSWORD';
var CHECKER_CODE_PROPERTY = 'CHECKER_ACCESS_CODE';
var CHECKER_CODE_MIN = 6;
var IMAGE_FOLDER_NAME = 'Error Report Images';
var MAX_IMAGE_BASE64 = 16 * 1024 * 1024;
var MAX_IMAGES = 8;

var SUBMISSION_HEADERS = [
  'Timestamp', 'Receipt Date', 'Staff No.', 'Staff Name', 'Shift',
  'Location', 'Receipt Ref. No.', 'UIN No.', 'Error Description', 'Remarks',
  'Photo URL', 'Photo Name', 'ID', 'Link ID',
  'Destination', 'Destination Status', 'Destination Ref', 'Destination Error',
  'Checker Staff No.', 'Checker Name'
];

var ROSTER_HEADERS = [
  'Staff No.', 'Name', 'Shift', 'Link ID', 'Uploaded At'
];

var LIST_HEADERS = ['Type', 'Value', 'Added At'];

function doGet(e) {
  var params = e && e.parameter ? e.parameter : {};
  var callback = params.callback || '';
  var action = params.action || '';
  var result;

  if (action === 'list') {
    if (!isAdmin(params.password)) {
      result = { ok: false, error: adminError() };
    } else {
      result = { ok: true, rows: readRows() };
    }
  } else if (action === 'roster') {
    if (!isAdmin(params.password)) {
      result = { ok: false, error: adminError() };
    } else {
      result = { ok: true, rows: readRoster() };
    }
  } else if (action === 'lists') {
    result = {
      ok: true,
      locations: readListValues('Location'),
      descriptions: readListValues('Error Description')
    };
  } else if (action === 'lookup') {
    result = lookupStaff(params.id || '', params.staff || '');
  } else if (action === 'check') {
    result = checkSubmission(params.id || '');
  } else if (action === 'checkerSettings') {
    result = {
      ok: true,
      required: checkerRequired(),
      minLength: CHECKER_CODE_MIN
    };
  } else if (action === 'checkerLogin') {
    result = validateChecker(params.staff || '', params.code || '');
  } else if (action === 'checkerAdmin') {
    if (!isAdmin(params.password)) {
      result = { ok: false, error: adminError() };
    } else {
      result = { ok: true, required: checkerRequired(), code: checkerCode(), minLength: CHECKER_CODE_MIN };
    }
  } else if (action === 'destinations') {
    result = {
      ok: true,
      destinations: destinationCatalog(),
      defaultDestination: destinationDefault()
    };
  } else if (action === 'settings') {
    result = {
      ok: true,
      app: 'Error Report Form',
      passwordConfigured: adminPasswordConfigured(),
      supportsPhotos: true,
      supportsDestinations: true,
      defaultDestination: destinationDefault()
    };
  } else {
    result = { ok: true, message: 'Error Report Form endpoint is active.' };
  }

  return jsonp(result, callback);
}

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);

    if (payload.action === 'submit') {
      return submitForm(payload);
    }

    if (payload.action === 'uploadRoster') {
      if (!isAdmin(payload.password)) return output({ ok: false, error: adminError() });
      return uploadRoster(payload.rows || []);
    }

    if (payload.action === 'saveCheckerCode') {
      if (!isAdmin(payload.password)) return output({ ok: false, error: adminError() });
      var checkerCodeValue = String(payload.code || '').trim();
      if (checkerCodeValue && checkerCodeValue.length < CHECKER_CODE_MIN) {
        return output({ ok: false, error: 'Use at least ' + CHECKER_CODE_MIN + ' characters for the checker access code.' });
      }
      var props = PropertiesService.getScriptProperties();
      if (checkerCodeValue) props.setProperty(CHECKER_CODE_PROPERTY, checkerCodeValue);
      else props.deleteProperty(CHECKER_CODE_PROPERTY);
      return output({ ok: true, required: !!checkerCodeValue });
    }

    if (payload.action === 'deleteRoster') {
      if (!isAdmin(payload.password)) return output({ ok: false, error: adminError() });
      return deleteRoster(payload.staff || '', payload.linkId || '');
    }

    if (payload.action === 'addListValues') {
      if (!isAdmin(payload.password)) return output({ ok: false, error: adminError() });
      return addListValues(payload.type || '', payload.values || []);
    }

    if (payload.action === 'deleteListValue') {
      if (!isAdmin(payload.password)) return output({ ok: false, error: adminError() });
      return deleteListValue(payload.type || '', payload.value || '');
    }

    if (payload.action === 'delete') {
      if (!isAdmin(payload.password)) return output({ ok: false, error: adminError() });
      var sheet = ensureSheet();
      var rowIndex = findSubmissionRow(sheet, String(payload.id || ''));
      if (rowIndex < 2) return output({ ok: false, error: 'Submission not found.' });
      sheet.deleteRow(rowIndex);
      return output({ ok: true, id: payload.id });
    }

    return output({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    return output({ ok: false, error: String(err) });
  }
}

function submitForm(payload) {
  var receiptDate = String(payload.receiptDate || '').trim();
  var staffNo = String(payload.staffNo || '').trim();
  var name = String(payload.name || '').trim();
  var shift = String(payload.shift || '').trim();
  var location = String(payload.location || '').trim();
  var receiptRef = String(payload.receiptRef || '').trim();
  var errorDescription = String(payload.errorDescription || '').trim();

  if (!receiptDate) return output({ ok: false, error: 'Receipt date is required.' });
  if (!staffNo) return output({ ok: false, error: 'Staff number is required.' });
  if (!name) return output({ ok: false, error: 'Staff name is required.' });
  if (!shift) return output({ ok: false, error: 'Shift is required.' });
  if (!location) return output({ ok: false, error: 'Location is required.' });
  if (!receiptRef) return output({ ok: false, error: 'Receipt reference number is required.' });
  if (!errorDescription) return output({ ok: false, error: 'Error description is required.' });

  var checkerStaffNo = String(payload.checkerStaffNo || '').trim();
  var checkerName = '';
  if (checkerRequired() || checkerStaffNo) {
    var checkerCheck = validateChecker(payload.checkerStaffNo || '', payload.checkerCode || '');
    if (!checkerCheck.ok) {
      return output({ ok: false, error: checkerCheck.error, checkerRequired: checkerRequired() });
    }
    checkerStaffNo = checkerCheck.checker.staffNo;
    checkerName = checkerCheck.checker.name;
  }

  var id = String(payload.clientId || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 64) || Utilities.getUuid();
  var sheet = ensureSheet();
  var existing = findSubmissionRow(sheet, id);
  if (existing >= 2) {
    return output({ ok: true, id: id, duplicate: true });
  }

  var report = {
    id: id,
    timestamp: new Date().toISOString(),
    receiptDate: receiptDate,
    staffNo: staffNo,
    name: name,
    shift: shift,
    location: location,
    receiptRef: receiptRef,
    uin: String(payload.uin || '').trim(),
    errorDescription: errorDescription,
    remarks: String(payload.remarks || ''),
    linkId: String(payload.linkId || ''),
    checkerStaffNo: checkerStaffNo,
    checkerName: checkerName
  };

  // Archive in Drive, then deliver to the selected destination. The router
  // never throws, so a broken destination cannot lose the report.
  var photos = destinationPhotos(payload);
  var publication = destinationPublishReport(report, photos, payload.destination);
  var drivePhotos = publication.archive.photos || [];
  var photoUrls = [];
  var photoNames = [];
  for (var p = 0; p < drivePhotos.length; p++) {
    photoUrls.push(drivePhotos[p].url);
    photoNames.push(drivePhotos[p].name);
  }

  sheet.appendRow([
    new Date(),
    receiptDate,
    staffNo,
    name,
    shift,
    location,
    receiptRef,
    report.uin,
    errorDescription,
    report.remarks,
    photoUrls.join('\n'),
    photoNames.join('\n'),
    id,
    report.linkId,
    publication.destination,
    publication.status,
    publication.ref,
    String(publication.error || '').slice(0, 400),
    checkerStaffNo,
    checkerName
  ]);

  return output({
    ok: true,
    id: id,
    imageSaved: drivePhotos.length > 0,
    imagesSaved: drivePhotos.length,
    imagesFailed: photos.length - drivePhotos.length,
    destination: publication.destination,
    destinationStatus: publication.status,
    destinationRef: publication.ref,
    destinationError: publication.error,
    checkerStaffNo: checkerStaffNo,
    checkerName: checkerName
  });
}

function checkSubmission(id) {
  var key = String(id || '');
  if (!key) return { ok: true, found: false, image: false, images: 0, destination: '', destinationStatus: '', destinationRef: '', destinationError: '' };
  var sheet = ensureSheet();
  var last = sheet.getLastRow();
  if (last < 2) return { ok: true, found: false, image: false, images: 0, destination: '', destinationStatus: '', destinationRef: '', destinationError: '' };
  var values = sheet.getRange(2, 11, last - 1, 8).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][2]) === key) {
      var count = countLines(String(values[i][0] || ''));
      return {
        ok: true,
        found: true,
        image: count > 0,
        images: count,
        destination: String(values[i][4] || ''),
        destinationStatus: String(values[i][5] || ''),
        destinationRef: String(values[i][6] || ''),
        destinationError: String(values[i][7] || '')
      };
    }
  }
  return { ok: true, found: false, image: false, images: 0, destination: '', destinationStatus: '', destinationRef: '', destinationError: '' };
}

function countLines(text) {
  var parts = String(text || '').split(/\r?\n/);
  var count = 0;
  for (var i = 0; i < parts.length; i++) {
    if (String(parts[i]).trim()) count++;
  }
  return count;
}

function findSubmissionRow(sheet, id) {
  if (!id) return -1;
  var last = sheet.getLastRow();
  if (last < 2) return -1;
  var values = sheet.getRange(2, 13, last - 1, 1).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]) === id) return i + 2;
  }
  return -1;
}

function saveImage(payload) {
  var data = String(payload.imageData || '');
  if (!data) return { url: '', name: '' };
  if (data.length > MAX_IMAGE_BASE64) {
    throw new Error('The photo is too large.');
  }

  var mime = String(payload.imageType || 'image/jpeg').split(';')[0].trim();
  if (mime.indexOf('image/') !== 0) mime = 'image/jpeg';

  var originalName = String(payload.imageName || 'photo.jpg').replace(/[\\/:*?"<>|]/g, '').replace(/^\s+|\s+$/g, '');
  if (!originalName) originalName = 'photo.jpg';
  var staff = String(payload.staffNo || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '_');
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
  var index = Number(payload.index || 0);
  var finalName = (staff ? staff + '_' : '') + stamp + (index ? '_' + index : '') + '_' + originalName;

  var bytes = Utilities.base64Decode(data);
  var blob = Utilities.newBlob(bytes, mime, finalName);
  var folder = getImageFolder();
  var file = folder.createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    // The file is still saved if sharing is blocked by domain policy.
  }
  return { url: file.getUrl(), name: file.getName() };
}

function getImageFolder() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('ERROR_IMAGE_FOLDER_ID');
  if (id) {
    try {
      return DriveApp.getFolderById(id);
    } catch (err) {
      // Fall through and find or create the folder again.
    }
  }
  var folders = DriveApp.getFoldersByName(IMAGE_FOLDER_NAME);
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(IMAGE_FOLDER_NAME);
  props.setProperty('ERROR_IMAGE_FOLDER_ID', folder.getId());
  return folder;
}

function adminPassword() {
  var stored = '';
  try {
    stored = PropertiesService.getScriptProperties().getProperty(ADMIN_PASSWORD_PROPERTY) || '';
  } catch (err) {
    stored = '';
  }
  // Trim so a password pasted with a trailing newline or space still works.
  return String(stored || ADMIN_PASSWORD).trim();
}

function adminPasswordConfigured() {
  return adminPassword() !== ADMIN_PASSWORD_PLACEHOLDER;
}

function adminError() {
  if (!adminPasswordConfigured()) {
    return 'Admin password is not configured. Set the script property ADMIN_PASSWORD, then deploy a new version.';
  }
  return 'Incorrect password.';
}

function isAdmin(password) {
  if (!adminPasswordConfigured()) return false;
  return String(password || '').trim() === adminPassword();
}

/* ------------------------------------------------------------------ */
/* Checker access                                                      */
/* ------------------------------------------------------------------ */

function checkerCode() {
  try {
    return String(PropertiesService.getScriptProperties()
      .getProperty(CHECKER_CODE_PROPERTY) || '').trim();
  } catch (err) {
    return '';
  }
}

function checkerRequired() {
  return checkerCode() !== '';
}

function findRosterEntry(staffNo) {
  var sheet = ensureRosterSheet();
  var last = sheet.getLastRow();
  if (last < 2) return null;
  var wanted = String(staffNo || '').trim().toLowerCase();
  if (!wanted) return null;
  var values = sheet.getRange(2, 1, last - 1, ROSTER_HEADERS.length).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0] || '').trim().toLowerCase() === wanted) {
      return {
        staffNo: String(values[i][0] || '').trim(),
        name: String(values[i][1] || '').trim(),
        shift: String(values[i][2] || '').trim()
      };
    }
  }
  return null;
}

/** Validates a checker staff number, and the shared code when it is enabled. */
function validateChecker(staffNo, code) {
  var staff = String(staffNo || '').trim();
  if (!staff) {
    return { ok: false, error: 'Enter your staff number to unlock the form.' };
  }
  if (checkerRequired() && String(code || '').trim() !== checkerCode()) {
    return { ok: false, error: 'The checker access code is incorrect.' };
  }
  var entry = findRosterEntry(staff);
  if (!entry) {
    return { ok: false, error: 'That staff number is not in the staff roster. Ask the admin to add it.' };
  }
  return { ok: true, checker: entry };
}

/**
 * The sheet can be bound to the script, or named explicitly with the
 * SPREADSHEET_ID script property. The explicit id also makes a standalone
 * project work after the Sheet has been shared with the script owner.
 */
function spreadsheet() {
  var id = '';
  try {
    id = String(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || '').trim();
  } catch (err) {
    id = '';
  }
  if (id) return SpreadsheetApp.openById(id);
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error('No spreadsheet is bound to this script. Set SPREADSHEET_ID in Script properties to the Google Sheet ID.');
  }
  return active;
}

function ensureSheet() {
  var ss = spreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  for (var c = 1; c <= SUBMISSION_HEADERS.length; c++) {
    if (sheet.getRange(1, c).getValue() === '') {
      sheet.getRange(1, c).setValue(SUBMISSION_HEADERS[c - 1]);
    }
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, SUBMISSION_HEADERS.length).setValues([SUBMISSION_HEADERS]);
  }
  return sheet;
}

function ensureRosterSheet() {
  var ss = spreadsheet();
  var sheet = ss.getSheetByName(ROSTER_SHEET);
  if (!sheet) sheet = ss.insertSheet(ROSTER_SHEET);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, ROSTER_HEADERS.length).setValues([ROSTER_HEADERS]);
  } else {
    for (var c = 1; c <= ROSTER_HEADERS.length; c++) {
      if (sheet.getRange(1, c).getValue() === '') {
        sheet.getRange(1, c).setValue(ROSTER_HEADERS[c - 1]);
      }
    }
  }
  return sheet;
}

function ensureListsSheet() {
  var ss = spreadsheet();
  var sheet = ss.getSheetByName(LISTS_SHEET);
  if (!sheet) sheet = ss.insertSheet(LISTS_SHEET);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, LIST_HEADERS.length).setValues([LIST_HEADERS]);
  } else {
    for (var c = 1; c <= LIST_HEADERS.length; c++) {
      if (sheet.getRange(1, c).getValue() === '') {
        sheet.getRange(1, c).setValue(LIST_HEADERS[c - 1]);
      }
    }
  }
  return sheet;
}

function uploadRoster(rows) {
  var sheet = ensureRosterSheet();
  var existing = {};
  var oldLast = sheet.getLastRow();
  if (oldLast > 1) {
    var oldValues = sheet.getRange(2, 1, oldLast - 1, ROSTER_HEADERS.length).getValues();
    for (var e = 0; e < oldValues.length; e++) {
      var oldKey = String(oldValues[e][0] || '').trim();
      if (oldKey) {
        existing[oldKey] = {
          id: String(oldValues[e][3] || ''),
          uploadedAt: oldValues[e][4]
        };
      }
    }
    sheet.getRange(2, 1, oldLast - 1, ROSTER_HEADERS.length).clearContent();
  }

  var outputRows = [];
  var seen = {};
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i] || {};
    var staff = String(row.staff || '').trim();
    var name = String(row.name || '').trim();
    var shift = String(row.shift || '').trim();
    if (!staff) continue;
    var key = staff.toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    var previous = existing[staff] || null;
    outputRows.push([
      staff,
      name,
      shift,
      previous && previous.id ? previous.id : String(row.id || Utilities.getUuid()),
      new Date()
    ]);
  }

  if (outputRows.length > 0) {
    sheet.getRange(2, 1, outputRows.length, ROSTER_HEADERS.length).setValues(outputRows);
  }
  return output({ ok: true, count: outputRows.length });
}

function deleteRoster(staff, linkId) {
  var sheet = ensureRosterSheet();
  var last = sheet.getLastRow();
  if (last < 2) return output({ ok: false, error: 'Roster is empty.' });
  var values = sheet.getRange(2, 1, last - 1, ROSTER_HEADERS.length).getValues();
  var staffKey = String(staff || '').trim();
  var linkKey = String(linkId || '').trim();
  for (var i = 0; i < values.length; i++) {
    var rowStaff = String(values[i][0] || '').trim();
    var rowLink = String(values[i][3] || '').trim();
    if ((staffKey && rowStaff === staffKey) || (linkKey && rowLink === linkKey)) {
      sheet.deleteRow(i + 2);
      return output({ ok: true, staff: rowStaff });
    }
  }
  return output({ ok: false, error: 'Staff member not found.' });
}

function normalizeListType(type) {
  var text = String(type || '').trim().toLowerCase();
  if (text === 'location' || text === 'locations') return 'Location';
  if (text === 'error description' || text === 'error descriptions' ||
      text === 'description' || text === 'descriptions') {
    return 'Error Description';
  }
  return '';
}

function readListValues(type) {
  var listType = normalizeListType(type);
  if (!listType) return [];
  var sheet = ensureListsSheet();
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var values = sheet.getRange(2, 1, last - 1, 2).getValues();
  var output = [];
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0] || '') === listType) {
      var value = String(values[i][1] || '').trim();
      if (value) output.push(value);
    }
  }
  return output;
}

function addListValues(type, values) {
  var listType = normalizeListType(type);
  if (!listType) return output({ ok: false, error: 'Unknown list type.' });
  var sheet = ensureListsSheet();
  var last = sheet.getLastRow();
  var existing = {};
  var count = 0;
  if (last > 1) {
    var current = sheet.getRange(2, 1, last - 1, 2).getValues();
    for (var i = 0; i < current.length; i++) {
      if (String(current[i][0] || '') === listType) {
        var currentValue = String(current[i][1] || '').trim();
        if (currentValue) {
          existing[currentValue.toLowerCase()] = true;
          count++;
        }
      }
    }
  }

  var newRows = [];
  for (var v = 0; v < values.length; v++) {
    var value = String(values[v] || '').trim();
    if (!value) continue;
    var key = value.toLowerCase();
    if (existing[key]) continue;
    existing[key] = true;
    newRows.push([listType, value, new Date()]);
  }

  if (newRows.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, LIST_HEADERS.length).setValues(newRows);
  }
  return output({ ok: true, added: newRows.length, total: count + newRows.length });
}

function deleteListValue(type, value) {
  var listType = normalizeListType(type);
  if (!listType) return output({ ok: false, error: 'Unknown list type.' });
  var sheet = ensureListsSheet();
  var last = sheet.getLastRow();
  if (last < 2) return output({ ok: false, error: 'List is empty.' });
  var values = sheet.getRange(2, 1, last - 1, 2).getValues();
  var wanted = String(value || '').trim().toLowerCase();
  for (var i = values.length - 1; i >= 0; i--) {
    if (String(values[i][0] || '') === listType &&
        String(values[i][1] || '').trim().toLowerCase() === wanted) {
      sheet.deleteRow(i + 2);
      return output({ ok: true, value: value });
    }
  }
  return output({ ok: false, error: 'Value not found.' });
}

function readRows() {
  var ss = spreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var range = sheet.getRange(2, 1, sheet.getLastRow() - 1, SUBMISSION_HEADERS.length);
  var timezone = Session.getScriptTimeZone();
  return range.getValues().filter(function (row) {
    return String(row[12] || '').trim() !== '';
  }).map(function (row) {
    return row.map(function (cell, index) {
      if (cell instanceof Date) {
        return index === 0
          ? cell.toISOString()
          : Utilities.formatDate(cell, timezone, 'yyyy-MM-dd');
      }
      return cell;
    });
  });
}

function readRoster() {
  var sheet = ensureRosterSheet();
  if (sheet.getLastRow() < 2) return [];
  var range = sheet.getRange(2, 1, sheet.getLastRow() - 1, ROSTER_HEADERS.length);
  return range.getValues().filter(function (row) {
    return String(row[0] || '').trim() !== '';
  }).map(function (row) {
    return row.map(function (cell) {
      return cell instanceof Date ? cell.toISOString() : cell;
    });
  });
}

function lookupStaff(id, staff) {
  var sheet = ensureRosterSheet();
  if (sheet.getLastRow() < 2) {
    return { ok: false, error: 'No roster has been uploaded yet. Please contact the admin.' };
  }
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, ROSTER_HEADERS.length).getValues();
  var linkKey = String(id || '').trim();
  var staffKey = String(staff || '').trim();
  if (!linkKey && !staffKey) {
    return { ok: false, error: 'Enter a staff number or use a personal link.' };
  }
  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    var match = false;
    if (linkKey && String(row[3] || '').trim() === linkKey) match = true;
    if (!match && staffKey && String(row[0] || '').trim() === staffKey) match = true;
    if (match) {
      return {
        ok: true,
        staffNo: String(row[0] || ''),
        name: String(row[1] || ''),
        shift: String(row[2] || ''),
        id: String(row[3] || '')
      };
    }
  }
  if (linkKey && !staffKey) {
    return { ok: false, error: 'This personal link is not valid.' };
  }
  return { ok: false, notFound: true, error: 'Staff number not found in roster.' };
}

function output(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function jsonp(obj, callback) {
  var text = JSON.stringify(obj);
  if (callback && /^[A-Za-z0-9_]+$/.test(callback)) {
    return ContentService.createTextOutput(callback + '(' + text + ')')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(text)
    .setMimeType(ContentService.MimeType.JSON);
}
