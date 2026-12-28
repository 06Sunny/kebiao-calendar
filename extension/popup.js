'use strict';

// 在教务课表页里执行的提取函数：只读表格，展开合并单元格。
// 不读取输入框、不读取密码、不发送任何网络请求。
function extractTables() {
  // 正方课表单元格是内联流式排版，innerText 会把字段粘成一串。
  // 每个字段元素带 title 语义属性（节/周、上课地点、教师…），
  // 在克隆节点里给每个字段和课程块分隔线前插入换行，再取文本。
  function cellText(cell) {
    if (!cell.querySelector('[title], hr')) {
      return (cell.innerText || cell.textContent || '').trim();
    }
    var clone = cell.cloneNode(true);
    clone.querySelectorAll('hr').forEach(function (hr) {
      hr.replaceWith(document.createTextNode('\n---\n'));
    });
    clone.querySelectorAll('[title]').forEach(function (el) {
      el.parentNode.insertBefore(document.createTextNode('\n'), el);
    });
    // 课程名元素没有 title，且紧跟上一块的学分内联排版（会粘成「1.5C语言…」），
    // 给以 */@/# /& 结尾的叶子元素前也插入换行
    clone.querySelectorAll('*').forEach(function (el) {
      if (el.children.length === 0 && /[*@#&]$/.test((el.textContent || '').trim()) &&
          (el.textContent || '').trim().length <= 40) {
        el.parentNode.insertBefore(document.createTextNode('\n'), el);
      }
    });
    return (clone.innerText || clone.textContent || '')
      .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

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
          var text = cellText(cell);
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
