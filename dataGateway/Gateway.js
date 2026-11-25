function putCachedData(key, string) {
  const cache = CacheService.getScriptCache();
  const chunkSize = 30000;
  const chunks = Math.ceil(string.length / chunkSize);
  if (chunks > 30) return;
  const data = {};
  data[key + '_chunks'] = String(chunks);
  for (let i = 0; i < chunks; i++) {
    data[key + '_' + i] = string.substring(i * chunkSize, (i + 1) * chunkSize);
  }
  try { cache.putAll(data, 21600); } catch (e) { console.warn("Cache put failed:", e.message); }; // 6 hours
}

function getCachedData(key) {
  const cache = CacheService.getScriptCache();
  const chunksStr = cache.get(key + '_chunks');
  if (!chunksStr) return null;
  const chunks = parseInt(chunksStr, 10);
  const keys = [];
  for (let i = 0; i < chunks; i++) keys.push(key + '_' + i);
  const data = cache.getAll(keys);
  let string = '';
  for (let i = 0; i < chunks; i++) {
    if (typeof data[key + '_' + i] === 'undefined') return null;
    string += data[key + '_' + i];
  }
  return string;
}

function clearSheetCache(domain, sheetName, silent) {
  const cache = CacheService.getScriptCache();
  const key = 'SHEET_' + domain + '_' + sheetName;
  const chunksStr = cache.get(key + '_chunks');
  if (chunksStr) {
    const chunks = parseInt(chunksStr, 10);
    const keys = [key + '_chunks'];
    for (let i = 0; i < chunks; i++) keys.push(key + '_' + i);
    cache.removeAll(keys);
  }
  
  // Also force bust the Frontend's cache so changes appear instantly!
  if (!silent) notifyFrontendCache();
}

function getSheetDataCached(domain, sheetName) {
  const cacheKey = 'SHEET_' + domain + '_' + sheetName;
  const cachedStr = getCachedData(cacheKey);
  if (cachedStr) {
    try { return JSON.parse(cachedStr); } catch(e) { console.warn("Cache parse failed."); }
  }
  
  const sheet = getSheet(domain, sheetName);
  const allValues = sheet.getDataRange().getValues();
  const config = getSheetConfig(domain, sheetName);
  const headerRow = (config?.headerRow ?? 1) - 1;
  const headers = config?.headers ?? allValues[headerRow].map(h => String(h).trim());
  const dataRows = allValues.slice(headerRow + 1);
  const objects = rowsToObjects(headers, dataRows, false);
  
  putCachedData(cacheKey, JSON.stringify(objects));
  return objects;
}

function notifyFrontendCache() {
  try {
    // Calling the API endpoint mapped to index.html (Code.js)
    const HOME_DATA_API = "https://script.google.com/macros/s/AKfycbzGgNMh8KNWYquGuOoGvmrasDR5npiPoNXTouuzVeY9sRwrhDo29BVDbWGrh_FfgoieXQ/exec";
    UrlFetchApp.fetch(HOME_DATA_API + "?action=clearCache&key=" + encodeURIComponent(
    PropertiesService.getScriptProperties().getProperty("CLEAR_KEY")), { muteHttpExceptions: true });
  } catch (e) {
    console.warn("Failed to notify frontend API cache", e);
  }
}

// --- SCHEDULED TRIGGER ---
function setupAdminCacheTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'refreshAdminCache') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger('refreshAdminCache')
           .timeBased()
           .everyHours(5)
           .create();
  
  refreshAdminCache();
}

function refreshAdminCache() {
  const registry = getSystemRegistry();
  registry.forEach(entry => {
    const domain = Object.keys(entry)[0];
    const sheets = entry[domain].sheets;
    if (sheets) {
      Object.keys(sheets).forEach(sheetName => {
        // Clear and aggressively fetch to keep perfectly warm
        clearSheetCache(domain, sheetName, true);
        getSheetDataCached(domain, sheetName);
      });
    }
  });
}

function MANUAL_ResetSystemCache() {
  const cache = CacheService.getScriptCache();
  
  // 1. Clear the main System Registry (Schema) Cache
  cache.remove("SYSTEM_REGISTRY_CACHE");
  
  // 2. Bump the schema version so the frontend knows to fetch fresh data
  const newVersion = Date.now().toString();
  PropertiesService.getScriptProperties().setProperty("SCHEMA_VERSION", newVersion);
  
  // 3. Flush all individual sheet data caches
  try { 
    flushAllSheetCache(); 
  } catch(e) {
    Logger.log("Note: Minor error flushing sheet data, but schema was reset.");
  }
  
  // 4. Force rebuild the Variable Registry
  try { 
    generateVariableRegistry(); 
  } catch (e) {
    Logger.log("Note: Minor error generating variable registry.");
  }
  
  Logger.log("✅ SUCCESS: All caches cleared! The schema has been reset to version: " + newVersion);
}

// ── doGet ─────────────────────────────────────────────────────────
const CONFIG_SPREADSHEET_ID = "1nRRzaJ_YBLZKyQbJ0oMQxg5ABRX-ODh3ioh-wVuQJSo"; 
const REGISTRY = [
  {
    members: {
      spreadsheetId: "1nFqeV1U0c_RLaZK4amf7QR1MMwB9q8gZLc4HriUH9iI",
      defaultSheet: "Members",
      sheets: {
        Members:      {key: "MemberID", headerRow: 1, headers: ["MemberID", "FirstName", "LastName", "Email", "Status"]},
        ClassMembers: {key: "BoatID", headerRow: 1, headers: ["BoatID","Active","Member","Class","SailNo","Model","Handicap","HRN","GH","GH HCap","Hull Colour","ClassId"]},
        Committee: {key: "Role", headerRow: 2, headers: ["Role","Member","Email","Phone #","Notify Member Application","Approve Member Application","Start of Term","End of Term","Constitutional Office Bearers","ID"]},
        Classes: {key: "ClassID", headerRow: 1,headers: ["ClassID","ClassName","Coordinator","Restrictions","Handicap","Insignia"]},
        Regattas: {key: "ID",headerRow: 1, headers: ["ID","ChampionshipName","Class","RegattaType","WeekofMonth","Time","Hcap Formula","<4","<7","<13","13+","formatId","EntryRequired","RegCloseAfterRace","MinEntries","RegStatus","EligibleStarters"]}
      }
    }
  },
  {
    apps: {
      spreadsheetId: "1N9SFZ65rx7EA6XDBh7FUEmI504r_1aF3NYUVOg8g8Xk",
      defaultSheet: "Membership Applications",
      sheets: {
        'Membership Applications': {key: "Request ID", headerRow: 7, headers: ["Request ID", "ApplicantName", "DateSubmitted", "Status"]},
        Tokens: {key: "Token", headerRow: 1, headers: ["Token","Type","Committee","Row Index","Used","Expiry"]}
      } 
    }
  },
  {
    documents: {
      spreadsheetId: "1gE486zRLghLbnDXvY8duUcYuCyHoi9Jf1XwmrkT3sRs",
      defaultSheet: "Documents",
      sheets: {
        Documents: {key: "DocID", headerRow: 1,headers: ["DocID", "Title", "Category", "Url"]},
        DocumentVersions: {key: "RowID", headerRow: 1,headers: ["RowID","DocID","Version","DriveFileId","DriveLink","ChangedBy","ChangedDate","Notes"]}
      }
    }
  },
  {
    calendar: {
      spreadsheetId: "1AVopdio8GLzwYGQjiX7qiVBXWQVpmArmaGBLWYTHxrM",
      defaultSheet: "Event Data",
      sheets: {
        'Event Data': {key: "HexKey", headerRow: 1,headers: ["HexKey", "Month", "Date", "Start", "Finish", "Emblem", "Class", "Regatta Type", "Event Type", "Regional Conflicts", "Season", "Round no", "Calendar Synced", "Event", "Results", "Rescheduled Date","confRegID","EventName","RegattaID"]}
      }
    }
  },
  {
    notes: {
      spreadsheetId: "1s9zOeaGiWEshpgWYJO_5VaF1OggvnM_b2mRVsotxcbs",
      defaultSheet: "Notes",
      sheets: {
        Notes: {key: "NoteID", headerRow: 1,headers: ["NoteID","Date","Topic","SubTopic","Note","Attachments","CopyIn","CreatedAt","LastUpdated","Status","Type","PublishDate","PublishDays","Links"]},
        Actions: {key: "ActionID", headerRow: 1,headers: ["ActionID","NoteID","Action","ActionBy","DateBy","Member","Status","CreatedAt"]}, 
        Topics: {key: "TopicID", headerRow: 1,headers: ["TopicID","Topic","CreatedAt","NoteCount"]}
      }
    }
  },
  {
    audit: {
      spreadsheetId: "1nRRzaJ_YBLZKyQbJ0oMQxg5ABRX-ODh3ioh-wVuQJSo",
      defaultSheet: "AuditLog",
      sheets: {
        AuditLog: {key: "HexCode", headerRow: 1, headers: ["HexCode", "Timestamp", "User", "Action", "Domain", "Sheet", "Detail", "Old Value", "New Value", "Success"]},
        LoginLog: {key: "LogID", headerRow: 1, headers: ["LogID", "Timestamp", "Email", "Role", "Method", "Status", "Reason", "UserAgent", "SessionID"]},
        PageViews: {key: "ViewID", headerRow: 1, headers: ["ViewID", "Timestamp", "Email", "Role", "Page", "UserAgent", "SessionID"]},
        SchemaRegistry: {key: "Domain", headerRow: 1,headers: ["Domain","Sheet","Columns","Baseline Columns","Row Count","Last Checked","Status"]},
        VariableRegistry: {key: "Field Name", headerRow: 1,headers: ["Field Name", "Domain / SpreadsheetId", "Sheet", "Key Column", "Source Column", "Tag Notation","Last Refreshed"]}
      }
    }
  },
  {
    tracking: {
      spreadsheetId: "1T9Hojn4zW7C-2UXg8O8OYKcq_BRYqCHsgU2n3S1IW8o",
      defaultSheet: "Dashboard",
      sheets: {
        Dashboard: {key: "Key", headerRow: 1,headers: ["Key","Communication Title","Date sent","Requests sent","Responded","Update Responses","Email Responses","% Response","Updates made","Responses with updates","Quickest Response","Average Response","Last Response","Avg Response Days","Emails Opened","% Opened"]},
        Tracking: {key: "Batch Key", headerRow: 1,headers: ["Batch Key","Club","Contact Name","Contact Role","Email Status","Key","Date Sent","Date Updated","Response Days","Response Time","Email Response","Reminder Sent","Comments","Thread ID","Recipient Email","Date Opened","Open Count"]},
        Drafts: {key: "Draft ID", headerRow: 1, headers: ["Draft ID","Key","Subject","To","CC","BCC","Body","Template ID","Signature ID","Scheduled","Saved At","Status"]}
      }
    }
  },
  {
    requests: {
      spreadsheetId: "1FqOMVZnUbTUtruE5QJ_dmscabdMU7BuEHTfjysNuC18",
      defaultSheet: "AvgScrReq",
      sheets: {
        AvgScrReq: {key: "Request ID", headerRow: 1, headers: ["Request ID","Timestamp","Member Name","Member Email","BoatID","EventID","Date","Class","Regatta Type","Event Name","Conflicting Regatta","ConfRegID","Status","Rejected Reason","Decision By","Decision Date","Email Sent"]}
      }
    }
  },
  {
    results: {
      spreadsheetId: "1C7n5b1RZ1YCoQ3HHbZQ-UerJLbSfnZ_VYJnQ_CKr-XQ",
      defaultSheet: "GuestRegistrations",
      sheets: {
        GuestRegistrations: {key: "HexKey", headerRow: 1,headers: ["HexKey", "EventID", "EventTitle", "EventDate", "RaceClass", "Model", "HullColour", "SailNo", "CompetitorName", "HomeClub", "ContactEmail", "RegisteredAt", "Status"]}
      }
    }
  },
  {
    media: {
      spreadsheetId: "1GyjVfQpgQbxL8TF87Eaa-mFyLdqW_C8oxdl9OZfxYls",
      defaultSheet: "Queue",
      sheets: {
        Queue: {key: "HexKey", headerRow: 1, headers: ["Status","PostType","HexKey","SpreadsheetId","SheetId","SpreadsheetName","SheetName","RegattaName","RaceDate","BackgroundImgID","WeatherSnippet","TagLine","RaceReport","Created","Started","PostID","Completed","Error"]}
      }
    }
  },
  {
    racing: {
      spreadsheetId: "1zoB6C-54EGanjw1FTI1lGtxSia-BAvcBySbAtI1-qr0",
      defaultSheet: "RacingFormats",
      sheets: {
        RacingFormats: {key: "formatID", headerRow: 1,headers: ["formatId","name","description","scoringSystem","discardsRule","allowedClassIds","active","WeightingFormat"]},
        RaceSpecs: {key: "specID", headerRow: 1,headers: ["specId","formatId","sequence","raceType","count","weight","configJson","active"]},
        Series:    {key:"ID",       headerRow:1, headers:["ID","SeriesName","AllowedClasses","WeekofMonth","Time","Coordinator","FormatID","EntryRequired","EntryType","HandicapTracking","Insignia","MinEntries","RegCloseAfterRace","SpreadsheetID","RegStatus","EligibleStarters","SeriesWinner","RunnerUp","WinnerPoints"]},
        SeriesEntries: {key: "EntryID", headerRow: 1, headers: ["EntryID","SeriesID","MemberID","BoatID","StartingHandicap","CurrentHandicap","SeriesPoints","Status","Season","Timestamp","SeedOverride"]},
        Matches:   {key: "matchId", headerRow: 1, headers: ["matchId","seriesId","season","stage","round","matchNo","memberA","memberB","winner","status","pointsA","pointsB"]}
      }
    }
  }
];

function doGet(e) {
  const params = e ? e.parameter : {};
  const action = params.action;
  if (action === "getNotices") return json({ success: true, values: getNotices_() });
  return handleAction(action, params);
}

function doPost(e) {
  let payload = {};
  try {
    const queryParams = (e && e.parameter) ? e.parameter : {};
    let bodyParams = {};

    if (e && e.postData && e.postData.contents) {
      try {
        bodyParams = JSON.parse(e.postData.contents);
      } catch (jsonErr) {
        // Fallback if content is form-encoded instead of JSON
      }
    }
      
    // Merge URL query parameters with post body payload (body takes precedence)
    payload = Object.assign({}, queryParams, bodyParams);
    const action = payload.action;

    if (action === "getNotices") return json({ success: true, values: getNotices_() });
    
    // FIX: Call authorize() from Auth.js. 
    // This handles PUBLIC_ACTIONS, verifies the token, AND sets CURRENT_ROLE.
    if (action) {
       const authError = authorize(action, payload);
       if (authError) return authError; // Returns the "Unauthorized" json if it fails
    }
 
    return handleAction(action, payload, e);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function handleAction(action, payload,e) {
  try {

    const updates = payload.updates || payload.update || {};
    const rowData = payload.rowData || {};
    const domain = payload.domain;
    const hexKey = payload.hexKey;
    const sheetName = payload.sheet || payload.sheetName;
    const ok = data => ContentService.createTextOutput(JSON.stringify({ success: true, data }))
      .setMimeType(ContentService.MimeType.JSON);
 
    
    switch (action) {
      case "getMyProfile":    return json({ success: true, ...getMyProfile_(CURRENT_USER) });
      case "updateMyProfile": return mpGuard_("update", "Members", () => updateMyProfile_(CURRENT_USER, payload.fields || {}, payload.boats || []));
      case "addMyBoat":       return mpGuard_("append", "ClassMembers", () => addMyBoat_(CURRENT_USER, payload.boat || {}));

      case "changePassword": {
        const err = changePassword(payload.oldPassword, payload.newPassword);
        if (err) return json({ error: err });
        const u = lookupUser(CURRENT_USER), exp = Date.now() + ttlMs_();
        return json({ success: true, token: signToken({ email: CURRENT_USER, role: u.role, exp }),
                      email: CURRENT_USER, name: u.name, role: u.role, exp });
        }
      case "listUsers": 
      case "createUser": 
      case "updateUser": 
      case "addUser": {
          const denied = requireAdmin_(payload); if (denied) return denied;
          if (action === "listUsers") return json({ success: true, values: listUsers_() });
          if (action === "updateUser") return json({ success: true, ...updateUser_(payload.email, payload) });
          const r = action === "addUser" ? addUser_(payload.email, payload.name)     // fixed defaults
                                        : addUser_(payload.email, payload.name, payload.role, payload.loginType);
          return json({ success: true, ...r });
        }

      case "resetPassword":
        resetPassword(payload.email);
        return json({ success: true });

      case "getRoles": {
        const c = accessConfig_();
        return json({ success: true, roles: c.roles, defaultLogin: c.settings.defaultLogin });
      }

      case "getAccessConfig":
      case "previewAccessConfig":
      case "saveAccessConfig":
      case "listAccessHistory":
      case "getAccessVersion": {
        const denied = requireAdmin_(payload); if (denied) return denied;
        const cfg = typeof payload.config === "string" ? JSON.parse(payload.config) : payload.config;
        if (action === "getAccessConfig")    return json({ success: true, ...getAccessConfig_(payload.fresh) });
        if (action === "listAccessHistory")  return json({ success: true, values: listAccessHistory_() });
        if (action === "getAccessVersion")   return json({ success: true, config: getAccessVersion_(payload.version) });
        if (action === "previewAccessConfig") return json({ success: true, diff: previewAccess_(cfg) });
        return json({ success: true, ...saveAccessConfig_(cfg) });
      }

      case "requestRegister":
              requestRegister(payload.email, payload.next);
              return json({ success: true });

      case "validateSetup": {
        const v = validateSetup(payload.setup);
        return v ? json({ success: true, ...v }) : json({ error: "This link has expired. Request a new one." });
      }

      case "completeRegister": {
        const s = completeRegister(payload.setup, payload.newPassword);
        return s ? json({ success: true, ...s }) : json({ error: "This link has expired. Request a new one." });
      }

      case "getSessionPageViews": {
        const denied = requireAdmin_(payload); if (denied) return denied;
        return json({ success: true, values: getSessionPageViews_(payload.sessionId, payload.email) });
      }

      case "trackPageView":
        return json({ success: true, ...trackPageView_(payload.page, payload.userAgent) });

      case "getLoginLogs": {
        const denied = requireAdmin_(payload); if (denied) return denied;
        return json({ success: true, values: getLoginLogs_(payload.limit || 150) });
      }

      case "getUsageSummary": {
        const denied = requireAdmin_(payload); if (denied) return denied;
        return json({ success: true, ...getUsageSummary_() });
      }

      case "passwordLogin": {
        const s = passwordLogin(payload.userId, payload.password, { userAgent: payload.userAgent });
        return s ? json({ success: true, ...s }) : json({ code: "AUTH", error: "Invalid userid or password" });
      }

      case "requestCode":
        requestLoginCode(payload.email, { userAgent: payload.userAgent });
        return json({ success: true });

      case "verifyCode": {
        const s = verifyLoginCode(payload.email, payload.code, { userAgent: payload.userAgent });
        return s ? json({ success: true, ...s }) : json({ code: "AUTH", error: "Invalid or expired code" });
      }

      case "login": {
        const s = doLogin(payload.idToken, { userAgent: payload.userAgent });
        return s ? json({ success: true, ...s }) : json({ code: "AUTH", error: "Login failed" });
      }
      
      case "previewFacebookImage":
        try {
            // Uses the existing renderRoundSheetToPNG function from your files
            const blob = renderRoundSheetToPNG(payload.spreadsheetId, payload.sheetId);
            const b64 = Utilities.base64Encode(blob.getBytes());
            return json({ success: true, imageBase64: "data:image/png;base64," + b64 });
        } catch(err) {
            return json({ error: "Preview generation failed: " + err.message });
        }

      case "aryaResults":
        return respond(JSON.parse(UrlFetchApp.fetch(
                  "https://mysailingresults.com/api/results/get_results.php?eventid=" + encodeURIComponent(payload.eventId)
                ).getContentText()));

      case "refreshCache": 
        return ok(MANUAL_ResetSystemCache());
      
      case "getRegistry": {
        const forceRefresh = payload.forceRefresh === true || payload.forceRefresh === "true";
        return ok(getSystemRegistry(forceRefresh));
      }
      case "registerSchema":
        return ok(upsertSchemaRegistry(payload));

      case "batchFetch":
        if (!payload.requests) {
          return  json({ error: "Missing 'requests' parameter" });
        }
        const batchReqs = typeof payload.requests === "string" ? JSON.parse(payload.requests) : payload.requests;
        const batchResults = {};
        batchReqs.forEach(req => {
          try {
            checkAccess(req.domain, req.sheet, "r");
            // Highly optimized: pulls completely from Apps Script's cache
            batchResults[req.domain + "|" + req.sheet] = getSheetDataCached(req.domain, req.sheet);
          } catch(err) {
            batchResults[req.domain + "|" + req.sheet] = [];
            return ContentService.createTextOutput(JSON.stringify({ error: err.message }))
               .setMimeType(ContentService.MimeType.JSON);
          }
        });
        return json({ success: true, results: batchResults });

        case "genReport": return json({ report: genRaceReportFromData(payload.data) });
        
        case "appendAvgScrReq": {
            const r = payload.rowData || {};
            r.memberEmail = lookupMemberEmail(r.memberName);

            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.memberEmail)) return json({ error: "No valid email on file for this member" });
            if (Object.values(r).some(v => String(v).length > 200)) return json({ error: "Value too long" });
            const cache = CacheService.getScriptCache();
            const k = "avg_" + r.memberEmail.toLowerCase();
            const n = Number(cache.get(k) || 0), all = Number(cache.get("avg_all") || 0);
            if (n >= 5 || all >= 100) return json({ error: "Too many requests. Please try later." });
            cache.put(k, String(n + 1), 3600);
            cache.put("avg_all", String(all + 1), 3600);
            Object.keys(r).forEach(f => { if (/^[=+\-@]/.test(String(r[f]))) r[f] = "'" + r[f]; });
            // domain/sheet are hardcoded so the client can't target another sheet
            return appendAverageScoreRequest("appendAvgScrReq", "requests", "AvgScrReq", r);
          }

          case "seriesOverview": return json({ success: true, values: seriesOverview_() });
          case "registerSeries": return json({ success: true, ...registerSeries_(payload.regattaId, payload.boatId) });
          case "withdrawSeries": return json({ success: true, ...withdrawSeries_(payload.entryId) });

    }
    
    if (!payload.domain) {
      // 1. Build a detailed diagnostic report
      const diagnosticInfo = {
        timestamp: new Date().toISOString(),
        actionRequested: action || "NONE_PROVIDED",
        receivedPayloadKeys: Object.keys(payload),
        fullPayloadReceived: payload
      };
      console.error("⚠️ Missing 'domain'. Full request details:", {
        action: action,
        queryString: e ? e.queryString : "N/A",
        parameter: e ? e.parameter : {},
        payload: payload
      });

      // 4. Return detailed debug context back to the caller
      return json({ 
        error: 'Missing required "domain" parameter for this action.',
        debugContext: diagnosticInfo
      });
    }

    if (action === "fetch") {
      if (domain === "audit" && sheetName === "AuditLog" && CURRENT_ROLE !== "admin")
        return json({ values: filterAuditForRole_(getSheetDataCached(domain, sheetName)) });
      checkAccess(domain, sheetName, ACTION_CODE[action]);
      return json({ values: getSheetDataCached(domain, sheetName) });
    }
    
    if (action === "search") {
      checkAccess(domain, sheetName, ACTION_CODE[action]);
      return json({ values: findResults(domain, sheetName, payload.filters) });
    }
    
    if (action === "layout") {
      return json({success: true, domain: domain, sheetName: sheetName, layout: getSheetLayout(domain, sheetName)});
    }

    if (action === "svc") {            // server-to-server from the Email Gateway / Election script
      const key = PropertiesService.getScriptProperties().getProperty("INTERNAL_KEY");
      if (!key || !_eq(payload.key || "", key)) return json({ code: "AUTH", error: "Unauthorized" });
      const op = payload.op;
      const SVC_OK = {
        tracking: ["Tracking", "Sent", "Drafts"],
        members:  ["Committee", "Members"]
      };
      const badOp    = !["append", "update", "delete"].includes(op);
      const badSheet = !(SVC_OK[payload.domain] || []).includes(payload.sheet);
      const badField = payload.sheet === "Members" &&
                       Object.keys(payload.updates || {}).some(f => f !== "Committee");
      if (badOp || badSheet || badField) return json({ code: "FORBIDDEN", error: "Forbidden" });
      CURRENT_USER = "SMMC Auto Bot"; CURRENT_ROLE = "editor";
      return handleAction(op, Object.assign({}, payload, { action: op }), e);
    }

    // --- BELOW LOGIC EXCLUSIVELY FIRES FOR WRITE (UPDATE/DELETE/APPEND) OPERATIONS ---
    // (Bypassed entirely by read-only calls to conserve quota/speed)
    
    const sheet       = getSheet(domain, sheetName);
    const allValues   = sheet.getDataRange().getValues();
    const config      = getSheetConfig(domain, sheetName);
    const headerRow   = (config?.headerRow ?? 1) - 1;           
    const regHeaders  = config?.headers ?? null;
    const keyField    = getKeyField(domain, sheetName);
    const sheetHeaders = allValues[headerRow] ? allValues[headerRow].map(h => String(h).trim()) : [];
    const headers      = sheetHeaders.length > 0 ? sheetHeaders : (regHeaders ?? []);
    const dataRows    = allValues.slice(headerRow + 1);         
    const keyCol      = headers.indexOf(keyField);        

    switch (action) {
      case "append":
        checkAccess(domain, sheetName, ACTION_CODE[action]);
        const row = headers.map(h => rowData[h] ?? "");
        if (sheetName === "Event Data") {
          const r = sheet.getLastRow();
          const colOf = n => headers.findIndex(h => String(h).trim() === n) + 1;
          const cl = String.fromCharCode(64 + colOf("Class"));          // G
          sheet.getRange(r, colOf("Emblem")).setFormula(
            `=IF(ISNA(VLOOKUP($${cl}${r},Attributes!$A$2:$B$7,2,FALSE)),Attributes!$C$1,VLOOKUP($${cl}${r},Attributes!$A$2:$B$7,2,FALSE))`);
          const [y, m, d] = String(rowData.Date).split("/").map(Number);
          sheet.getRange(r, colOf("Date")).setValue(new Date(y, m - 1, d)).setNumberFormat("yyyy/mm/dd");
        }
        sheet.appendRow(row);
        if (domain !== "audit") auditLog("append", domain, sheetName, rowData[keyField] ?? "", "", "", rowData, "Success");
        
        // Instant invalidation
        clearSheetCache(domain, sheetName);
        return json({ success: true });

      case "update":
      case "delete":
        checkAccess(domain, sheetName, ACTION_CODE[action]);
        if (!keyField) return json({ error: "No key configured for this sheet" });
        if (keyCol === -1) return json({ error: `Key column "${keyField}" not found in headers` });

        const dataRowIndex = dataRows.findIndex(r => String(r[keyCol]).trim() === String(hexKey).trim());
        if (dataRowIndex === -1) return json({ error: `Record not found for key: ${hexKey}` });
        const sheetRowNumber = dataRowIndex + headerRow + 2;  

        if (action === "delete") {
          const before = Object.fromEntries(headers.map((h, i) => [h, dataRows[dataRowIndex][i]]));
          sheet.deleteRow(sheetRowNumber);
          if (domain !== "audit") auditLog("delete", domain, sheetName, hexKey, "", before, "", "Success");
          clearSheetCache(domain, sheetName);
          return json({ success: true });
        } 

        let updatedCount = 0, matched = 0;
        const norm = s => String(s || "").trim().toLowerCase();

        Object.entries(updates).forEach(([field, value]) => {
          const col = headers.findIndex(h => norm(h) === norm(field));
          if (col === -1) {
            console.warn(`Column "${field}" not found in sheet "${sheetName}". Available headers:`, headers);
            return;
          }
          matched++;
          const before = dataRows[dataRowIndex][col];

          if (isValueChanged(before, value)) {
            sheet.getRange(sheetRowNumber, col + 1).setValue(value);
            if (domain !== "audit") auditLog("update", domain, sheetName, hexKey, field, before, value, "Success");
            updatedCount++;
          }
        });

        if (updatedCount > 0) {
          clearSheetCache(domain, sheetName);
        } else if (Object.keys(updates).length > 0 && matched === 0) {
          return json({ success: false, error: `No matching columns updated for fields: ${Object.keys(updates).join(", ")}` });
        }
        return json({ success: true, updatedCount });

      default:
        throw new Error("Invalid or unsupported action: " + action);
    }

  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({ success: false, error: error.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function filterAuditForRole_(rows) {
  return rows.filter(r => roleCodes_(CURRENT_ROLE, String(r["Domain"] || "").trim().toLowerCase()).includes("r"));
}

// ── Registry Helpers ──────────────────────────────────────────────

function getRegistryEntry(domain) {
  const currentRegistry = getSystemRegistry(); // Call the cached getter
  const entry = currentRegistry.find(r => r && r[domain]);
  if (!entry) throw new Error(`Unknown domain: ${domain}`);
  return entry[domain];
}

function getSheet(domain, sheetName) {
  const entry = getRegistryEntry(domain);
  const targetSheet = sheetName || entry.defaultSheet;
  const sheet = SpreadsheetApp.openById(entry.spreadsheetId).getSheetByName(targetSheet);
  if (!sheet) throw new Error(`Sheet not found: ${targetSheet}`);
  return sheet;
}

function getSheetConfig(domain, sheetName) {
  const entry = getRegistryEntry(domain);
  const targetSheet = sheetName || entry.defaultSheet;
  return entry.sheets?.[targetSheet] ?? null;
}

function getKeyField(domain, sheetName) {
  return getSheetConfig(domain, sheetName)?.key ?? null;
}

function getRegistryHeaders(domain, sheetName) {
  return getSheetConfig(domain, sheetName)?.headers ?? null;
}

// ── Layout Scraper ───────────────────────────────────────────────────
function getSheetLayout(domain, sheetName) {
  const entry = getRegistryEntry(domain);
  const ss = SpreadsheetApp.openById(entry.spreadsheetId);
  const sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    throw new Error(`Sheet "${sheetName}" not found in domain "${domain}".`);
  }

  const lastColumn = sheet.getLastColumn();
  if (lastColumn === 0) {
    return [];
  }

  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0];
  return headers.map(String).map(h => h.trim()).filter(Boolean);
}

// ── Value Diff Checker ────────────────────────────────────────────

function isValueChanged(before, after) {
  if (before === after) return false;

  if (before instanceof Date) {
    const afterDate = new Date(after);
    if (!isNaN(afterDate.getTime())) {
      return before.getTime() !== afterDate.getTime();
    }
  }

  const strBefore = (before === null || before === undefined) ? "" : String(before).trim();
  const strAfter  = (after === null || after === undefined)   ? "" : String(after).trim();

  return strBefore !== strAfter;
}

function flushAllSheetCache() {
  getSystemRegistry().forEach(entry => {
    const d = Object.keys(entry)[0];
    Object.keys(entry[d].sheets || {}).forEach(s => clearSheetCache(d, s, true));
  });
}

// ── Audit Log ─────────────────────────────────────────────────────

function auditLog(action, domain, sheetName, recordId, field, before, after, success) {
  try {
    const sh      = getSheet("audit", "AuditLog");
    const headers = getRegistryHeaders("audit", "AuditLog");
    const u       = CURRENT_USER !== "unknown" && CURRENT_USER !== "public" ? lookupUser(CURRENT_USER) : null;
    let user      = u ? u.name + " <" + CURRENT_USER + ">" : CURRENT_USER;
    if (CURRENT_SID) user += " [" + CURRENT_SID + "]"; // Stamps mutation with Session ID
    const entry   = {
      HexCode:    recordId,
      Timestamp:  new Date().toISOString(),
      User:       user,
      Action:     action,
      Domain:     domain,
      Sheet:      sheetName,
      Detail:     field,
      "Old Value": typeof before === "object" && before !== null ? JSON.stringify(before) : String(before ?? ""),
      "New Value": typeof after  === "object" && after !== null  ? JSON.stringify(after)  : String(after  ?? ""),
      Success:    success
    };
    sh.appendRow(headers.map(h => entry[h] ?? ""));
    clearSheetCache("audit", "AuditLog", true);
  } catch(e) {
    console.error("AuditLog failed:", e.message);
  }
}

function rowsToObjects(headers, values, skipFirst) {
  return (skipFirst ? values.slice(1) : values)
    .filter(r => r && r.some(c => c !== ""))
    .map(r => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ""])));
}

// -- Store Average Score request -----------------------
function appendAverageScoreRequest(action, domain, sheet, rowData) {
  const entry = getRegistryEntry(domain);
  var ss = SpreadsheetApp.openById(entry.spreadsheetId); 
  var avgSheet = ss.getSheetByName("AvgScrReq");

  if (!avgSheet) {
    return ContentService.createTextOutput(JSON.stringify({
      status: "error",
      message: "Sheet tab 'AvgScrReq' not found in spreadsheet."
    })).setMimeType(ContentService.MimeType.JSON);
  }

  var newRow = [
    rowData.requestId || "",
    rowData.timestamp || new Date().toISOString(),
    rowData.memberName || "",
    rowData.memberEmail || "",
    rowData.boatId || "",
    rowData.eventId || "",
    rowData.eventDate || "",
    rowData.boatClass || "",
    rowData.regattaType || "",
    rowData.eventName || "",
    rowData.conflictingRegatta || "",
    rowData.confRegId || "",
    rowData.status || "Received",
    "", // Rejected Reason
    "", // Decision By
    "", // Decision Date
    ""  // Email Sent
  ];

  avgSheet.appendRow(newRow);
  auditLog("append", domain, "AvgScrReq", rowData.requestId, `${action} by ${rowData.memberName}`, "", rowData, "Success");

  // Invalidate Cache 
  clearSheetCache(domain, "AvgScrReq");

  return ContentService.createTextOutput(JSON.stringify({
    status: "success",
    message: "Request successfully created.",
    requestId: rowData.requestId
  })).setMimeType(ContentService.MimeType.JSON);

}

function lookupMemberEmail(name) {
  const entry = getRegistryEntry("members");                                   // ASSUMED domain name
  const sh = SpreadsheetApp.openById(entry.spreadsheetId).getSheetByName("Members"); // ASSUMED tab name
  if (!sh || !name) return "";
  const [hdr, ...rows] = sh.getDataRange().getValues();
  const norm = h => String(h).trim().toLowerCase();
  const iName  = hdr.findIndex(h => ["membername", "member"].includes(norm(h)));
  const iEmail = hdr.findIndex(h => ["email", "email address", "member email"].includes(norm(h)));
  if (iName < 0 || iEmail < 0) return "";
  const row = rows.find(x => String(x[iName]).trim().toLowerCase() === String(name).trim().toLowerCase());
  return row ? String(row[iEmail]).trim() : "";
}

/**
 * Core System Registry Accessor
 * Preserves existing build logic while preventing stale cache overrides.
 */
function getSystemRegistry(forceRefresh) {
  const isForce = forceRefresh === true || forceRefresh === "true";
  const cache = CacheService.getScriptCache();
  const scriptProps = PropertiesService.getScriptProperties();
  
  const CACHE_KEY = "SYSTEM_REGISTRY_CACHE";
  const VERSION_KEY = "SCHEMA_VERSION";
  
  const currentVersion = scriptProps.getProperty(VERSION_KEY) || "0";

  if (!isForce) {
    const cachedStr = cache.get(CACHE_KEY);
    if (cachedStr) {
      try {
        const cachedPayload = JSON.parse(cachedStr);
        if (String(cachedPayload._version) === String(currentVersion)) {
          return cachedPayload.registry;
        }
      } catch (e) {
        console.warn("Corrupted registry cache encountered; re-compiling.");
      }
    }
  }

  const registry = buildDynamicRegistryFromSheet(); 

  try {
    cache.put(CACHE_KEY, JSON.stringify({
      _version: currentVersion,
      registry: registry
    }), 21600); // 6 hours
  } catch (e) {
    console.warn("System registry size exceeds CacheService limit; bypassing cache storage.");
  }

  return registry;
}

function invalidateAndBumpRegistry() {
  const cache = CacheService.getScriptCache();
  cache.remove("SYSTEM_REGISTRY_CACHE");
  
  const newVersion = Date.now().toString();
  PropertiesService.getScriptProperties().setProperty("SCHEMA_VERSION", newVersion);
  try { generateVariableRegistry(); } catch (e) { console.warn(e); }
  try { flushAllSheetCache(); } catch (e) { console.warn(e); }
  return newVersion;
}

function buildDynamicRegistryFromSheet() {
  
  const ss = SpreadsheetApp.openById(CONFIG_SPREADSHEET_ID);

  const schemaSheet = ss.getSheetByName("SchemaRegistry");
  if (!schemaSheet) throw new Error("SchemaRegistry sheet not found.");

  const data = schemaSheet.getDataRange().getValues();
  const headers = data[0].map(h => String(h).trim().toLowerCase());
  
  const domainIdx = headers.indexOf("domain");
  const sheetIdx = headers.indexOf("sheet");
  const colsIdx = headers.indexOf("columns");
  const ssIdIdx = headers.indexOf("spreadsheetid"); 
  const keyIdx = headers.indexOf("key field");      
  const headerRowIdx = headers.indexOf("header row"); 

  const registryArray = [];
  const domainMap = {};

  for (let i = 1; i < data.length; i++) {
    const domain = String(data[i][domainIdx] || '').trim().toLowerCase();
    const sheetName = String(data[i][sheetIdx] || '').trim();
    const colsRaw = String(data[i][colsIdx] || '').trim();
    const spreadsheetId = String(data[i][ssIdIdx] || '').trim();
    const keyCol = String(data[i][keyIdx] || '').trim();
    const headerRow = parseInt(data[i][headerRowIdx]) || 1;

    if (!domain || !sheetName || !colsRaw || !spreadsheetId) continue;

    let columns = [];
    try { columns = JSON.parse(colsRaw); } 
    catch (e) { columns = colsRaw.split(',').map(c => c.trim()); }

    if (!domainMap[domain]) {
      domainMap[domain] = {
        spreadsheetId: spreadsheetId,
        defaultSheet: sheetName,
        sheets: {}
      };
    }

    domainMap[domain].sheets[sheetName] = {
      key: keyCol || columns[0], 
      headerRow: headerRow,
      headers: columns
    };
  }
  
  Object.keys(domainMap).forEach(domainKey => {
    registryArray.push({ [domainKey]: domainMap[domainKey] });
  });
 
  return registryArray;
}

function setupSchemaRegistry() {
  const REGISTRY_SHEET = "SchemaRegistry";
  const HEADERS = [
    "Domain", "Sheet", "Columns", "Baseline Columns",
    "Row Count", "Last Checked", "Status", "SpreadsheetId", "Key Field", "Header Row"
  ];

  const entry = getRegistryEntry("audit"); 
  const ss = SpreadsheetApp.openById(entry.spreadsheetId);
  let sheet = ss.getSheetByName(REGISTRY_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(REGISTRY_SHEET);
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function upsertSchemaRegistry(payload) {
  const sheet     = setupSchemaRegistry();
  const domain    = (payload.domain  || "").toLowerCase();
  const sheetName = (payload.sheet   || "");
  const cols      = JSON.stringify(payload.columns  || []);
  const rowCount  = payload.rowCount || 0;
  const now       = new Date().toISOString();

  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === domain && data[i][1] === sheetName) {
      const baseline = data[i][3] || cols;          
      const current  = data[i][2];
      const status   = (current && current !== cols) ? "DRIFT" : "OK";
      
      sheet.getRange(i + 1, 1, 1, 7).setValues([[domain, sheetName, cols, baseline, rowCount, now, status]]);
      
      if (current !== cols) { 
          invalidateAndBumpRegistry(); 
      }
      
      return { ok: true, status };
    }
  }

  sheet.appendRow([domain, sheetName, cols, cols, rowCount, now, "OK"]);
  return { ok: true, status: "OK" };
}


function resetSchemaBaseline(domain, sheetName) {
  const regSheet = setupSchemaRegistry();
  const data = regSheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === domain && data[i][1] === sheetName) {
      const current = data[i][2];
      regSheet.getRange(i + 1, 4).setValue(current); 
      regSheet.getRange(i + 1, 7).setValue("OK");    
      return { ok: true };
    }
  }
  return { ok: false, error: "Entry not found" };
}

function findResults(domain, sheetName, filtersArray) {
  const sheetConfig = getSheetConfig(domain, sheetName);
  if (!sheetConfig) {
    throw new Error(`Configuration not found for domain: ${domain}, sheet: ${sheetName}`);
  }

  const activeSheetName = sheetName || getRegistryEntry(domain)?.defaultSheet;
  const sheet = getSheet(domain, activeSheetName);
  const data = sheet.getDataRange().getValues();

  const headerIndex = (sheetConfig.headerRow || 1) - 1;
  const rawHeaders = data[headerIndex];
  if (!rawHeaders) {
    throw new Error(`Header row at index ${sheetConfig.headerRow} could not be found in the sheet.`);
  }

  const headers = rawHeaders.map(h => String(h).trim().toLowerCase());
  const rows = data.slice(headerIndex + 1);

  const filters = {};
  if (filtersArray) {
    let parsedFilters = filtersArray;
    if (typeof filtersArray === 'string') {
        try { parsedFilters = JSON.parse(filtersArray); } catch(e) {}
    }
    if (Array.isArray(parsedFilters)) {
        parsedFilters.forEach(f => { filters[f.key.toLowerCase()] = f.value; });
    }
  }

  const filteredRows = rows.filter(row => {
      return Object.entries(filters).every(([filterKey, filterValue]) => {
        const columnIndex = headers.indexOf(filterKey);
        if (columnIndex === -1) return false;
        return String(row[columnIndex]) === String(filterValue);
      });
  });

  return rowsToObjects(rawHeaders.map(h => String(h).trim()), filteredRows, false);
}

function getNotices_() {
  const tz = Session.getScriptTimeZone();
  const ymd = v => {
    const s = String(v || "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = new Date(v);
    return s && !isNaN(d) ? Utilities.formatDate(d, tz, "yyyy-MM-dd") : "";
  };
  const addDays = (s, n) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const today = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");

  return getSheetDataCached("notes", "Notes").map(r => {
    if (String(r.Type).trim().toLowerCase() !== "notice") return null;
    if (["complete", "archived"].includes(String(r.Status).trim().toLowerCase())) return null;
    const pub = ymd(r.PublishDate), days = parseInt(r.PublishDays, 10) || 0;
    const end = days > 0 && pub ? addDays(pub, days) : "";   // exclusive
    if (!pub || today < pub || (end && today >= end)) return null;
    const links = String(r.Links || "").split(/\r?\n|;/).map(s => s.trim()).filter(Boolean).map(s => {
      const [a, b] = s.includes("|") ? s.split("|") : ["", s];
      return { label: a.trim(), url: b.trim() };
    });
    return { id: r.NoteID, title: r.SubTopic || String(r.Note).split("\n")[0], text: r.Note,
             published: pub, expires: end ? addDays(end, -1) : "", links };
  }).filter(Boolean).sort((a, b) => b.published.localeCompare(a.published));
}

function generateVariableRegistry() {
  const ss = SpreadsheetApp.openById(CONFIG_SPREADSHEET_ID);
  let sheet = ss.getSheetByName("VariableRegistry");

  const schemaSheet = ss.getSheetByName('SchemaRegistry');
  if (!schemaSheet) throw new Error("Sheet 'SchemaRegistry' not found in active spreadsheet.");
  
  const data = schemaSheet.getDataRange().getValues();
  if (data.length <= 1) return;
  
  const headers = data[0].map(h => String(h).trim());
  const domainIdx = headers.indexOf('Domain');
  const sheetIdx = headers.indexOf('Sheet');
  const colsIdx = headers.indexOf('Columns');
  const statusIdx = headers.indexOf('Status');

  const keyCandidates = ['RowID', 'ID', 'HexKey', 'Key', 'Batch Key', 'ActionID', 'NoteID', 'BoatID', 'TopicID'];
  const registryRows = [];
  const timestamp = new Date();

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const domain = String(row[domainIdx] || '').trim();
    const sheetName = String(row[sheetIdx] || '').trim();
    const colsRaw = String(row[colsIdx] || '').trim();
    const status = statusIdx !== -1 ? String(row[statusIdx] || '').trim() : 'OK';

    if (!domain || !sheetName || !colsRaw || status === 'ERROR') continue;

    let columns = [];
    try {
      columns = JSON.parse(colsRaw);
    } catch (e) {
      columns = colsRaw.split(',').map(c => c.trim());
    }

    if (!Array.isArray(columns) || columns.length === 0) continue;

    let keyColumn = columns.find(col => keyCandidates.includes(col.trim()));
    if (!keyColumn) keyColumn = columns.find(col => /id|key/i.test(col.trim())) || columns[0];

    columns.forEach(colName => {
      const cleanCol = String(colName).trim();
      if (!cleanCol) return;

      const fieldTag = slugifyFieldName(cleanCol);
      registryRows.push([
        fieldTag, domain, sheetName, keyColumn, cleanCol, `${domain}.${fieldTag}`, timestamp
      ]);
    });
  }

  let varSheet = ss.getSheetByName('VariableRegistry');
  if (!varSheet) {
    varSheet = ss.insertSheet('VariableRegistry');
  } else {
    varSheet.clear();
  }

  const outputHeaders = ['Field Name', 'Domain / SpreadsheetId', 'Sheet', 'Key Column', 'Source Column', 'Tag Notation', 'Last Refreshed'];
  const fullData = [outputHeaders, ...registryRows];
  varSheet.getRange(1, 1, fullData.length, outputHeaders.length).setValues(fullData);
  formatVariableRegistrySheet(varSheet, fullData.length, outputHeaders.length);
}

function slugifyFieldName(name) {
  return name.toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/[\s_]+/g, '-');
}

function formatVariableRegistrySheet(sheet, totalRows, totalCols) {
  const headerRange = sheet.getRange(1, 1, 1, totalCols);
  headerRange.setBackground('#1f2937').setFontColor('#ffffff').setFontWeight('bold');
  sheet.setFrozenRows(1);
  if (totalRows > 1) {
    sheet.getRange(2, 7, totalRows - 1, 1).setNumberFormat('yyyy-mm-dd hh:mm:ss');
  }
  for (let c = 1; c <= totalCols; c++) {
    sheet.autoResizeColumn(c);
  }
}

const mpNorm_ = s => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const mpCol_  = (h, n) => h.findIndex(x => mpNorm_(x) === mpNorm_(n));
const MP_SELF = ['Phone','Address Line','Suburb','PCode','Emergency Contact Name','Emergency Contact Number','WhatsApp'];
const MP_BOAT = ['Class','SailNo','Model','HRN','GH','Active'], MP_BOAT_BOOL = ['GH','Active'];
const mpClean_ = v => safeText_(String(v ?? "").slice(0, 200));
const mpObj_ = (h, r) => Object.fromEntries(h.map((k, i) => [k, r[i] instanceof Date ? r[i].toISOString() : r[i]]));

const mpAudit_ = (action, sheet, id, field, before, after, ok) =>
  auditLog(action, "members", sheet, id, "My Details" + (field ? ": " + field : ""), before, after, ok || "Success");

function mpGuard_(action, sheet, fn) {
  try { return json({ success: true, ...fn() }); }
  catch (err) { mpAudit_(action, sheet, CURRENT_USER, "", "", "ERROR: " + err.message, "Failed"); throw err; }
}

function myMemberRow_(email) {
  const sh = getSheet("members", "Members"), v = sh.getDataRange().getValues();
  const h = v[0].map(x => String(x).trim()), ec = mpCol_(h, "Email");
  const r = v.findIndex((row, i) => i && mpNorm_(row[ec]) === mpNorm_(email));
  if (r < 0) throw new Error("No member record matches " + email);
  const get = k => { const i = mpCol_(h, k); return i < 0 ? "" : v[r][i]; };
  const name = String(get("MemberName") || (get("FirstName") + " " + get("LastName"))).trim();
  return { sh, h, row: v[r], rowNum: r + 1, name, get };
}

function myBoatRows_(name) {
  const sh = getSheet("members", "ClassMembers"), v = sh.getDataRange().getValues();
  const h = v[0].map(x => String(x).trim()), mc = mpCol_(h, "Member");
  const rows = []; v.forEach((r, i) => { if (i && mpNorm_(r[mc]) === mpNorm_(name)) rows.push({ r, rowNum: i + 1 }); });
  return { sh, h, rows };
}

function classTable_() {
  const v = getSheet("members", "Classes").getDataRange().getValues(), h = v[0].map(x => String(x).trim());
  return v.slice(1).map(r => ({ id: r[mpCol_(h, "ClassID")], name: String(r[mpCol_(h, "ClassName")]).trim() })).filter(c => c.name);
}

function getMyProfile_(email) {
  const m = myMemberRow_(email);
  const rid = m.get("MemberID") || email;  
  const member = { MemberName: m.name, email, Membershiptype: m.get("Membershiptype"), "Paid up": m.get("Paid up") };
  MP_SELF.forEach(k => member[k] = m.get(k));
  const b = myBoatRows_(m.name);
  return { member, boats: b.rows.map(x => mpObj_(b.h, x.r)), classes: classTable_().map(c => c.name) };
}

function addMyBoat_(email, b) {
  const m = myMemberRow_(email), cls = mpClean_(b.Class), sail = mpClean_(b.SailNo);
  if (!cls && !sail) throw new Error("Select a Class or provide a Sail Number.");
  const bt = myBoatRows_(m.name), ct = classTable_().find(c => c.name === cls);
  const rec = { BoatID: Utilities.getUuid().replace(/-/g, "").slice(0, 8), Active: true, Member: m.name, Class: cls, SailNo: sail,
    Model: mpClean_(b.Model), HRN: mpClean_(b.HRN), GH: b.GH === true || b.GH === "true", ClassId: ct ? ct.id : "" };
  bt.sh.appendRow(bt.h.map(k => rec[k] ?? ""));
  mpAudit_("append", "ClassMembers", rec.BoatID, "Boat added", "", rec);
  clearSheetCache("members", "ClassMembers");
  const nb = myBoatRows_(m.name);
  return { boats: nb.rows.map(x => mpObj_(nb.h, x.r)) };
}

function updateMyProfile_(email, f, boats) {
  const m = myMemberRow_(email); let n = 0;
  const rid = m.get("MemberID") || email;
  MP_SELF.forEach(k => {
    const c = mpCol_(m.h, k); if (!(k in f) || c < 0) return;
    const val = k === "WhatsApp" ? (f[k] === true || f[k] === "true") : mpClean_(f[k]);
    if (isValueChanged(m.row[c], val)) { m.sh.getRange(m.rowNum, c + 1).setValue(val); mpAudit_("update", "Members", rid, k, m.row[c], val); n++; }
  });
  const b = myBoatRows_(m.name), idc = mpCol_(b.h, "BoatID");
  boats.forEach(u => {
    const t = b.rows.find(x => String(x.r[idc]).trim() === String(u.BoatID).trim());   // only this member's own boats
    if (!t) return;
    MP_BOAT.forEach(k => {
      const c = mpCol_(b.h, k); if (!(k in u) || c < 0) return;
      const val = MP_BOAT_BOOL.includes(k) ? (u[k] === true || u[k] === "true") : mpClean_(u[k]);
      if (isValueChanged(t.r[c], val)) { b.sh.getRange(t.rowNum, c + 1).setValue(val); mpAudit_("update", "ClassMembers", u.BoatID, k, t.r[c], val); n++; }
    });
  });
  if (n) { clearSheetCache("members", "Members"); clearSheetCache("members", "ClassMembers"); }
  return { updated: n };
}