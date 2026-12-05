function doGet(e) {
  try {
    return handleGet_(e);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function handleGet_(e) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Web doGet Datasheet');
  const sheetData = sheet.getDataRange().getValues();

  const type = e.parameter.type;
  const load = e.parameter.load;
  const action = e.parameter.action;
  const sheetName = e.parameter.sheet;
  const date = e.parameter.date;
console.log("doGet action: " + action + ", type: " + type + ", sheet: " + sheetName + ", date: " + date);
  if (action === "listConflicts") {
    try {
      const events = getConflictingEventsList(date);
      return json({ events: events });
    } catch(err) {
      return json({ error: err.message, stack: err.stack });
    }
  }

  if (action === "fetch") {
    const fetchSheet = ss.getSheetByName(sheetName);
    if (!fetchSheet) {
      return json({ error: `Sheet not found: ${sheetName}` });
    }

    const values = fetchSheet.getDataRange().getValues();
    return json({ values: values });
  }

  const title = sheet.getRange('A1').getDisplayValue() || 'Race Day';
  const raceInfo = sheet.getRange('B2').getValue();

  let cardsHtml = '';

  function respondWithPage_(pageTitle, html) {
    if (load === "next") {
      return ContentService
        .createTextOutput(JSON.stringify({ html: html }))  
        .setMimeType(ContentService.MimeType.JSON);
    }
    return HtmlService.createHtmlOutput(injectStyle(renderPage(pageTitle, html)))
      .setTitle(pageTitle)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }

  // MOVED: handle the trivial "no events" case immediately, still fine to keep here
  if (type === "display" && raceInfo === "No Events scheduled for the weekend") {
    cardsHtml = `
      <div class="race-card no-events">
        <img class="race-bg" src="${DEFAULT_BG_IMAGE}" alt="">
        <div class="card-content"><div class="heading"><h2>${raceInfo}</h2></div></div>
      </div>`;
    return respondWithPage_(title, cardsHtml);
  }

  if (e.parameter.type === "calendar") {
    const calSheet = ss.getSheetByName('Event Data');
    if (!calSheet) {
      return ContentService
        .createTextOutput(JSON.stringify({ error: 'Event Data sheet not found' }))
        .setMimeType(ContentService.MimeType.JSON);
    }
  
    const calData = calSheet.getDataRange().getValues();
    const allData = calData;
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    const target = new Date(yesterday.getFullYear(), yesterday.getMonth() + 2, 1);
    const threeMonthsOut = new Date(target.getFullYear(), target.getMonth() + 1, 0);
  
    // Load class images from Club Management spreadsheet (keyed by ClassName)
    const classImageMap = getClassImageMap_();
  
    // Build round-number lookup first (needs full dataset)
    const roundMap = buildRoundNumberMap_(calData);
  
    // Bucket events by "YYYY-MM" for the next 3 months
    const monthBuckets = {};
  
    for (let r = 1; r < calData.length; r++) {
      const row = calData[r];
  
      const eventDate = row[2] instanceof Date ? row[2] : new Date(row[2]);
      if (isNaN(eventDate)) continue;
      if (eventDate < yesterday || eventDate > threeMonthsOut) continue;
  
      const hexKey      = row[0];   // Col A
      const boatClass   = row[6];   // Col G
      const regattaType = row[7];   // Col H
      const competition = row[8];   // Col I
      const season      = row[10] || deriveSeason_(eventDate);  // Col K
      const roundNum    = roundMap[hexKey] || '';
      const results     = row[15] || 'Not Started';             // Col P
  
      const startStr  = formatTime_(row[3]);   // Col D
      const finishStr = formatTime_(row[4]);   // Col E
  
      const dayAbbr   = ['SUN','MON','TUE','WED','THU','FRI','SAT'][eventDate.getDay()];
      const dateLabel = dayAbbr + ' ' + formatShortDate_(eventDate);
  
      const roundSuffix = roundNum ? ' Rd ' + roundNum : '';
      const eventName   = (boatClass + ' ' + regattaType + roundSuffix).trim();
  
      // Look up the Drive thumbnail URL for this class; fall back to General
      const classImageUrl = classImageMap[boatClass] || classImageMap['General'] || '';
  
      const bucketKey = Utilities.formatDate(eventDate, Session.getScriptTimeZone(), 'yyyy-MM');
      if (!monthBuckets[bucketKey]) {
        monthBuckets[bucketKey] = {
          monthLabel: Utilities.formatDate(eventDate, Session.getScriptTimeZone(), 'MMMM yyyy'),
          events: []
        };
      }
  
      monthBuckets[bucketKey].events.push({
        hexKey:      hexKey,
        classImage:  classImageUrl,   // usable https:// Drive thumbnail URL
        dateLabel:   dateLabel,
        startTime:   startStr,
        finishTime:  finishStr,
        boatClass:   boatClass,
        regattaType: regattaType,
        competition: competition,
        eventName:   eventName,
        season:      season,
        roundNum:    roundNum,
        results:     results
      });
    }
  
    const sortedMonths = Object.keys(monthBuckets)
      .sort()
      .map(key => monthBuckets[key]);
  
    return ContentService
      .createTextOutput(JSON.stringify({ months: sortedMonths },{ allEvents: allData}))
      .setMimeType(ContentService.MimeType.JSON);
  }

  // =========================
  // LOAD RACE DATA
  // =========================
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return respondWithPage_(title, '<p>No race data found</p>');
  }

  const raceData = sheet.getRange(2, 1, lastRow - 1, 5).getValues();

  // =========================
  // WEATHER DATA (HOURLY)
  // =========================
  const props = PropertiesService.getScriptProperties();
  const weatherSSId = props.getProperty('WZHourlyID');
  if (!weatherSSId) {
    return HtmlService.createHtmlOutput(injectStyle(renderPage(title, '<p>Weather spreadsheet ID not set</p>')));
  }

  const weatherSS = SpreadsheetApp.openById(weatherSSId);
  const weatherSheet = weatherSS.getSheetByName('WZ Hourly Data');
  if (!weatherSheet) {
    return HtmlService.createHtmlOutput(injectStyle(renderPage(title, '<p>Weather sheet not found</p>')));
  }

  const weatherData = weatherSheet.getDataRange().getValues();

  // =========================
  // WEATHER DATA (DAILY FORECAST) — used as fallback
  // =========================
  const dailySheet = weatherSS.getSheetByName('WZ Daily Forecast');
  const dailyData = dailySheet ? dailySheet.getDataRange().getValues() : [];

  if (e.parameter.type === "data") {
        const date = sheetData[0][0];
        const events = [];
        for (let i = 1; i < data.length; i++) {
          var event = sheetData[i];
          events.push({
            date: date, 
            name: event[0],
            start: event[1],
            end: event[2],
            eventClass: event[3],
            eventFormat: event[5]
          });
        }
        const payload = { events: events, weatherData: weatherData };
        return ContentService.createTextOutput(JSON.stringify(payload))
          .setMimeType(ContentService.MimeType.JSON);
  } else {

    // =========================
    // BUILD RACE CARDS (LOOP)
    // =========================

    raceData.forEach(row => {
      
      const regattaName = String(row[0] || '').trim();
      if (!regattaName || /^no event/i.test(regattaName)) return;


      const raceDate = new Date(title);
      if (isNaN(raceDate)) return;
      const startTime = toDate_(row[1], raceDate);
      const endTime = toDate_(row[2], raceDate);
      if (isNaN(startTime) || isNaN(endTime)) 
      ;
      const startDisplay = Utilities.formatDate(startTime, Session.getScriptTimeZone(), 'HH:mm');
      const endDisplay   = Utilities.formatDate(endTime, Session.getScriptTimeZone(), 'HH:mm');

      const bgImage = getWeatherPic(raceDate);

      let weatherRow = '';

      // --- HOURLY WEATHER LOOP (unchanged logic) ---
      let hourlyHtml = '';
      for (let i = 1; i < weatherData.length; i++) {
        const w = weatherData[i];
        if (!(w[0] instanceof Date)) continue;

        const weatherTime = w[0];
        const startHr = new Date(startTime); startHr.setMinutes(0, 0, 0);
        if (weatherTime < startHr || weatherTime > endTime) continue;
        var wind = w[2] + getWindArrow(w[1]);
        var temp = Math.round(w[3]);
        var uvIdx = Math.round(w[9]);
        var uvColor = getUVColor(uvIdx);
        var tempColor = getTempColor(temp);

        const time = Utilities.formatDate(w[0], Session.getScriptTimeZone(), 'HH:mm');
        hourlyHtml += `
          <div class="weather-mini-card">
            <div class="time">${time}</div>
            <div class="temp">
              <span class="temp" style="color: ${tempColor};">
                ${temp}°c
              </span>
            </div>
            <div class="wind">${wind} kts</div>
            <div class="rain">${(w[6] || 0)} mm</div>
            <div class="uvRow">
              <span class="uvVal" style="color: ${uvColor};">
                UV ${uvIdx}
              </span>
            </div>
          </div>
        `;
      }

      if (hourlyHtml) {
        weatherRow = `<div class="weather-panel weather-panel--hourly">${hourlyHtml}</div>`;
      } else {
        const dailySummary = buildDailySummaryHtml(dailyData, raceDate);
        weatherRow = dailySummary ||
          '<div class="no-data">No weather data available</div>';
      }

      // --- CARD HTML ---
      cardsHtml += `
        <div class="race-card">
          <img class="race-bg" src="${bgImage}" alt="">
          <div class="card-content">
            <div class="heading">
              <h2>${regattaName}</h2>
            </div>
            <div class="race-time">${startDisplay} – ${endDisplay}</div>
            ${weatherRow}
          </div>
        </div>
      `;

    });

    // =========================
    // FINAL RENDER
    // =========================
    return respondWithPage_(title, cardsHtml);
  }
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(body.sheet);

    const p = verifyToken(body.token);
    if (!p) return json({ success: false, code: "AUTH", error: "Unauthorized" });
    if (body.action && p.role === "viewer" && !viewerMaySocial_(body))
      return json({ success: false, code: "FORBIDDEN", error: "Forbidden" });

    console.log("action: " + body.action);
 
    if (body.action === "runRegionalConflicts") {
      const result = checkRegionalConflicts(); // Ensure this function does not contain SpreadsheetApp.getUi()
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (body.action === "exportToCalendar") {
      const result = syncEventToGoogleCalendar(body.hexKey);
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (!sheet) {
      return json({ error: `Sheet not found: ${body.sheet}` });
    }

    if (body.action === "update") {
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
      const hexCol = headers.indexOf("HexKey") + 1;
      const data = sheet.getDataRange().getValues();
      const rowIndex = data.findIndex(r => r[hexCol - 1] === body.hexKey);
      
      if (rowIndex === -1) return json({ error: "HexKey not found" });

      Object.entries(body.updates).forEach(([field, value]) => {
        const col = headers.indexOf(field) + 1;
        if (col > 0) sheet.getRange(rowIndex + 1, col).setValue(value);
      });
      return json({ success: true });
    }

    if (body.action === "append") {
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
      const row = headers.map(h => body.rowData[h] ?? "");
      sheet.appendRow(row);
      return json({ success: true });
    }

    return json({ error: "Unknown action" });

  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function _sig(b) {
  const secret = PropertiesService.getScriptProperties().getProperty("TOKEN_SECRET");
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(b, secret));
}

function verifyToken(t) {
  if (!t || String(t).indexOf(".") < 0) return null;
  const [b, s] = String(t).split("."), e = _sig(b);
  let d = s.length ^ e.length;
  for (let i = 0; i < e.length; i++) d |= (s.charCodeAt(i) || 0) ^ e.charCodeAt(i);
  if (d) return null;
  const p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(b)).getDataAsString());
  return p.exp > Date.now() ? p : null;
}

// Viewers (members) may capture Social events only: draft sync, status changes and event lookup
const VIEWER_SOCIAL_ACTIONS = ["loadCapture", "saveCapture", "getEvent", "setResults"];
const VIEWER_SOCIAL_STATUSES = ["In Progress", "No Score", "Processed"];

function viewerMaySocial_(b) {
  if (!VIEWER_SOCIAL_ACTIONS.includes(b.action)) return false;
  if (b.action === "setResults" && !VIEWER_SOCIAL_STATUSES.includes(b.results)) return false;
  return isSocialEvent_(b.hexKey || b.event);
}

function isSocialEvent_(hexKey) {
  if (!hexKey) return false;
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Event Data");
  if (!sh) return false;
  const v = sh.getDataRange().getValues(), h = v[0].map(x => String(x).trim());
  const iKey = h.indexOf("HexKey"), iCls = h.indexOf("Class"), iType = h.indexOf("Event Type");
  const row = v.find((r, i) => i > 0 && String(r[iKey]).trim() === String(hexKey).trim());
  return !!row && (String(row[iCls]).trim() === "Social" || String(row[iType]).trim() === "Social");
}