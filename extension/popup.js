'use strict';

// 在教务课表页里执行的提取函数：只读表格，展开合并单元格。
// 不读取输入框、不读取密码、不发送任何网络请求。
function extractTables() {
  function tablesIn(doc) {
    var result = [];
    doc.querySelectorAll('table').forEach(function (table) {
      var grid = [];
      var carry = {}; // col -> { text, rowsLeft }
      table.querySelectorAll('tr').forEach(function (tr) {
        var row = [];
        var col = 0;
        function fillCarry() {
          while (carry[col] && carry[col].rowsLeft > 0) {
            row[col] = carry[col].text;
            carry[col].rowsLeft--;
            if (carry[col].rowsLeft === 0) delete carry[col];
            col++;
          }
        }
        tr.querySelectorAll('th, td').forEach(function (cell) {
          fillCarry();
          var text = (cell.innerText || cell.textContent || '').trim();
          var colspan = cell.colSpan || 1;
          var rowspan = cell.rowSpan || 1;
          for (var i = 0; i < colspan; i++) {
            row[col] = text;
            if (rowspan > 1) carry[col] = { text: text, rowsLeft: rowspan - 1 };
            col++;
          }
        });
        fillCarry();
        if (row.some(function (c) { return c && c.trim(); })) grid.push(row);
      });
      if (grid.length >= 2) result.push({ rows: grid });
    });
    return result;
  }

  var all = tablesIn(document);
  document.querySelectorAll('iframe').forEach(function (frame) {
    try {
      if (frame.contentDocument) all = all.concat(tablesIn(frame.contentDocument));
    } catch (e) { /* 跨域 iframe 读不到，跳过 */ }
  });
  return { tables: all, title: document.title };
}

var statusEl = document.getElementById('status');

function setStatus(text, isError) {
  statusEl.textContent = text;
  statusEl.className = 'status' + (isError ? ' error' : '');
}

document.getElementById('demo').addEventListener('click', function () {
  chrome.tabs.create({ url: chrome.runtime.getURL('app.html?demo=1') });
});

document.getElementById('read').addEventListener('click', async function () {
  setStatus('正在读取当前页的课表表格…');
  try {
    var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    var tab = tabs[0];
    if (!tab || !tab.id) throw new Error('找不到当前标签页');
    var results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: extractTables
    });
    var tables = [];
    results.forEach(function (r) {
      if (r.result && r.result.tables) tables = tables.concat(r.result.tables);
    });
    if (!tables.length) {
      setStatus('当前页没有找到表格。请确认你已经打开个人课表页（不是登录页或菜单页），再试一次。', true);
      return;
    }
    await chrome.storage.session.set({
      rawTables: tables,
      extractedAt: Date.now()
    });
    await chrome.tabs.create({ url: chrome.runtime.getURL('app.html') });
    window.close();
  } catch (e) {
    setStatus('读取失败：' + e.message + '。教务系统页面如果禁止插件运行，可以先用示例演示看看流程。', true);
  }
});
