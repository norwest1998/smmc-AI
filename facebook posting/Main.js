/* Main.js */

function processNextFacebookPost() {
  try { enqueueSocialResults_(); } catch (e) { console.warn('Social results enqueue failed', e); }
  const cfg = getConfig();
  const ss = SpreadsheetApp.openById(cfg.fbPostingSheetID);
  const sheet = ss.getSheetByName('Queue');
  const rows = sheet.getDataRange().getValues();

  for (let r = 1; r < rows.length; r++) {
    if (rows[r][0] !== 'PENDING') continue;

    // Mark processing
    // Col 1 = Status, Col 15 = Started
    sheet.getRange(r + 1, 1).setValue('PROCESSING');
    sheet.getRange(r + 1, 15).setValue(new Date());

    try {
      processFacebookQueueRow(rows[r], r + 1, sheet);
    } catch (e) {
      // Col 1 = Status, Col 18 = Error
      sheet.getRange(r + 1, 1).setValue('FAILED');
      sheet.getRange(r + 1, 18).setValue(e.message);
    }
    return; // process one per run
  }
}

function processFacebookQueueRow(row, rowIndex, queueSheet) {
  const [
    status,           // 0  (Col 1)
    postTypeRaw,      // 1  (Col 2)
    calendarHexKey,   // 2  (Col 3)
    spreadsheetID,    // 3  (Col 4)
    roundSheetId,     // 4  (Col 5)
    spreadsheetName,  // 5  (Col 6)
    sheetName,        // 6  (Col 7)
    regattaName,      // 7  (Col 8)
    raceDate,         // 8  (Col 9)
    bgImageId,        // 9  (Col 10)
    weatherSnippet,   // 10 (Col 11)
    tagline,          // 11 (Col 12)
    raceReport        // 12 (Col 13)
  ] = row;

  const postType = postTypeRaw || 'RESULTS';
  let pngBlob;
  let caption = raceReport;

  if (postType === 'EVENT_NOTICE') {
    // Generate notice graphic using Google Slides compositor
    pngBlob = renderEventNoticePNG(regattaName, raceDate, weatherSnippet, tagline, bgImageId);
    if (!caption) {
      caption = `Upcoming Event: ${regattaName} on ${raceDate}`;
    }
  } else if (postType === 'SOCIAL_RESULTS') {
    // Social event: Col 4 holds the Drive file id of the captured results JSON
    const data = readJsonFile_(spreadsheetID);
    pngBlob = renderSocialResultsPNG(data);
    if (!caption) caption = socialCaption_(data);
  } else {
    // Standard race results processor
    pngBlob = renderRoundSheetToPNG(spreadsheetID, roundSheetId);
    if (!caption) {
      caption = `${regattaName}\n results from races held on ${raceDate}`;
    }
  }

  // Upload to Facebook Graph API
  const postId = postPNGToFacebook(pngBlob, caption);

  // Mark completion: Col 1 = POSTED, Col 16 = PostID, Col 17 = Completed
  queueSheet.getRange(rowIndex, 1).setValue('POSTED');
  queueSheet.getRange(rowIndex, 16).setValue(postId);
  queueSheet.getRange(rowIndex, 17).setValue(new Date());

  if (postType !== 'EVENT_NOTICE' && spreadsheetID) {
    annotateRoundSheet(spreadsheetID, postId);
  }
}

/**
 * Annotates the source results spreadsheet in Google Drive
 * with the Facebook Post ID and publication timestamp.
 *
 * @param {string} spreadsheetID - Google Drive file ID of the results spreadsheet.
 * @param {string} postId - Facebook Post ID returned by the Graph API.
 */
function annotateRoundSheet(spreadsheetID, postId) {
  if (!spreadsheetID || !postId) return;
  
  try {
    const file = DriveApp.getFileById(spreadsheetID);
    const currentDesc = file.getDescription() || "";
    const stamp = `Facebook posted\nPost ID: ${postId}\n${new Date().toISOString()}`;
    const newDesc = currentDesc ? `${currentDesc}\n\n${stamp}` : stamp;
    
    file.setDescription(newDesc);
  } catch (e) {
    // Non-fatal: log warning so metadata failure does not crash the posting queue
    console.warn(`Could not annotate file ${spreadsheetID}: ${e.message}`);
  }
}