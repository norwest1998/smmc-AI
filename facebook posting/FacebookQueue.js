function enqueueFacebookFromSidebar(sheetName, regattaName, raceDate, raceReport) {
  const ss = SpreadsheetApp.getActive();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('Sheet not found: ' + sheetName);

  const sheetId = ss.getId(); // the spreadsheet ID (round sheet is in the same file)
  
  enqueueFacebookTestRow({
    sheetId: sheetId,
    regattaName: regattaName,
    raceDate: raceDate,
    raceReport: raceReport
  });
}

/* ---- Social event results -> Facebook ----
 * The capture page saves social results to the Processed folder with the description
 * "Social Event results Processed". New files with postFacebook = true are queued here. */
const SOCIAL_RESULTS_DESC = 'Social Event results Processed';
const PROCESSED_FOLDER_ID = '1Ulparqx_-h8v6bUqgMGDyNBo-5tU5duR';

function readJsonFile_(fileId) {
  return JSON.parse(DriveApp.getFileById(fileId).getBlob().getDataAsString('UTF-8'));
}

function enqueueSocialResults_() {
  const cfg = getConfig();
  const sheet = SpreadsheetApp.openById(cfg.fbPostingSheetID).getSheetByName('Queue');
  const queued = new Set(sheet.getDataRange().getValues().slice(1)
    .filter(r => r[1] === 'SOCIAL_RESULTS').map(r => String(r[3])));          // Col 4 = Drive file id

  const since = new Date(Date.now() - 2 * 86400000).toISOString();
  const files = DriveApp.getFolderById(cfg.processedFolderId || PROCESSED_FOLDER_ID)
    .searchFiles("modifiedDate > '" + since + "'");
  while (files.hasNext()) {
    const f = files.next();
    if (!(f.getDescription() || '').startsWith(SOCIAL_RESULTS_DESC) || queued.has(f.getId())) continue;
    const d = readJsonFile_(f.getId());
    if (!d.postFacebook) continue;
    sheet.appendRow([
      'PENDING', 'SOCIAL_RESULTS', d.eventID, f.getId(), '', d.regattaName, 'Social', d.regattaName,
      d.regattaDate, '', '', '', d.raceReport || '', new Date(), '', '', '', ''
    ]);
  }
}

// Low-point standings: finish position = points; DNF / DNS / not placed = entries + 1
function socialStandings_(d) {
  const dnfPts = d.entries.length + 1;
  const rows = d.entries.map(e => ({ id: String(e.boatId), sail: e.sailNo, name: e.member, pts: [] }));
  d.races.forEach(r => {
    const placed = r.positions.map(String);
    rows.forEach(x => { const i = placed.indexOf(x.id); x.pts.push(i >= 0 ? i + 1 : dnfPts); });
  });
  rows.forEach(x => { x.total = x.pts.reduce((a, b) => a + b, 0); });
  rows.sort((a, b) => a.total - b.total);
  rows.forEach((x, i) => { x.pos = (i && x.total === rows[i - 1].total) ? rows[i - 1].pos : i + 1; });
  return rows;
}

function renderSocialResultsPNG(d) {
  const rows = socialStandings_(d), n = d.races.length;
  const dt = Charts.newDataTable();
  ['Pos', 'Sail #', 'Competitor', 'Total'].forEach(h => dt.addColumn(Charts.ColumnType.STRING, h));
  for (let i = 1; i <= n; i++) dt.addColumn(Charts.ColumnType.STRING, 'R' + i);
  rows.forEach(x => dt.addRow([String(x.pos), String(x.sail), x.name, String(x.total)].concat(x.pts.map(String))));
  return Charts.newTableChart()
    .setDataTable(dt.build())
    .setOption('showRowNumber', false)
    .setOption('alternatingRowStyle', true)
    .setDimensions(40 + 60 + 220 + 55 + n * 50, (rows.length + 1) * 32 + 30)
    .build().getAs('image/png').setName('SocialResults.png');
}

function socialCaption_(d) {
  return d.raceReport || (d.regattaName + '\nSocial sailing results from ' + d.regattaDate);
}
