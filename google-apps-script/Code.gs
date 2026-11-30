// Google Apps Script for GMS - Goal & Marking System (MR ENGINEERS)
// Deploy as Web App: Execute as "Me", Who has access: "Anyone"

function doPost(e) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var data = JSON.parse(e.postData.contents);
    var sheetName = data.sheet || 'Master_Entries';
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
      if (sheetName === 'Master_Entries') {
        sheet.appendRow([
          'Entry ID', 'Timestamp', 'Employee Name', 'Email', 'Task Date',
          'Completion Date', 'Task Type', 'Task Name', 'Received', 'Done',
          'Max Points', 'Base Earned', 'Allowed Mins', 'Actual Mins',
          'Time Penalty', 'Net Points', 'Status', 'Remarks'
        ]);
      } else if (sheetName === 'Mistake_Audits') {
        sheet.appendRow([
          'Audit ID', 'Timestamp', 'Audit Date', 'Employee Email',
          'Audit Cycle', 'Mistake Description', 'Penalty Points', 'Logged By'
        ]);
      }
    }
    sheet.appendRow(data.row);
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'success' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'error', message: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doGet(e) {
  return ContentService
    .createTextOutput(JSON.stringify({ status: 'ok', app: 'GMS - MR ENGINEERS' }))
    .setMimeType(ContentService.MimeType.JSON);
}
