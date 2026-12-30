'use strict';

// 在教务课表页里执行的提取函数：只读表格，展开合并单元格。
// 不读取输入框、不读取密码、不发送任何网络请求。
function extractTables() {
  // 仅访问课表字段文本。跳过表单、嵌套表、隐藏块和资源元素，不复制网页节点。
  function cellText(cell) {
    const pieces = [];
    function walk(el) {
      if (el.nodeType === 3) {
        pieces.push(el.nodeValue);
        return;
      }
      if (
        el.nodeType !== 1 ||
        el.matches(
          'input,textarea,select,button,script,style,template,table,iframe,img,video,audio,object,[hidden],[aria-hidden=true],[contenteditable]',
        )
      )
        return;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      if (el.matches('hr,br')) {
        pieces.push(el.matches('br') ? '\n' : '\n---\n');
        return;
      }
      if (el.matches('.kbcontent,.kbcontent1,.course-item,[data-course]') && el.previousElementSibling)
        pieces.push('\n---\n');
      const block = el !== cell && ['block', 'flex', 'grid'].includes(style.display);
      if (
        el.hasAttribute('title') ||
        block ||
        (!el.children.length && /[*@#&]$/.test(el.textContent.trim()) && el.textContent.length <= 40)
      )
        pieces.push('\n');
      el.childNodes.forEach(walk);
      if (block) pieces.push('\n');
    }
    walk(cell);
    return pieces
      .join('')
      .replace(/[ \t]*\n[ \t]*/g, '\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
  }

  function tablesIn(doc) {
    var result = [];
    doc.querySelectorAll('table').forEach(function (table) {
      if (table.closest('[hidden],[aria-hidden=true]') || !table.getClientRects().length) return;
      const header = Array.from(table.rows)
        .slice(0, 10)
        .map((r) =>
          Array.from(r.cells).map((c) => {
            if (c.querySelector('table,input,textarea,select')) return '';
            return c.innerText.trim();
          }),
        );
      const candidate = header.some(
        (r) =>
          r.filter((t) => /^(?:(?:星期|周)[一二三四五六日天]|[一二三四五六日天]$)/.test(t)).length >=
            3 ||
          (r.some((t) => /课程名|科目名/.test(t)) && r.some((t) => /周次|节次|上课时间|星期/.test(t))) ||
          (r.length >= 5 && r.some((t) => /\d\s*(周)?\s*\[\d/.test(t))),
      );
      if (!candidate) return;
      const privateCols = new Set();
      header.forEach((r) =>
        r.forEach((v, c) => {
          if (/^(学号|姓名|学生姓名|身份证号?|手机号码?|账号|密码)$/.test(v)) privateCols.add(c);
        }),
      );
      var grid = [];
      var carry = {}; // col -> { text, rowsLeft }
      Array.from(table.rows).forEach(function (tr) {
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
        Array.from(tr.cells).forEach(function (cell) {
          fillCarry();
          var text = !privateCols.has(col) && cell.getClientRects().length ? cellText(cell) : '';
          if (/学号|身份证|账号|密码|学生姓名|手机号/.test(text)) text = '';
          var colspan = cell.colSpan || 1;
          var rowspan = cell.rowSpan || 1;
          for (var i = 0; i < colspan; i++) {
            row[col] = text;
            if (rowspan > 1) carry[col] = { text: text, rowsLeft: rowspan - 1 };
            col++;
          }
        });
        fillCarry();
        if (row.some((c) => c && c.trim()) && !/^备注/.test(row[0])) grid.push(row);
      });
      if (grid.length >= 1) result.push({ rows: grid });
    });
    return result;
  }

  return { tables: tablesIn(document) };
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
      func: extractTables,
    });
    var tables = [];
    results.forEach(function (r) {
      if (r.result && r.result.tables) tables = tables.concat(r.result.tables);
    });
    if (!tables.length) {
      setStatus(
        '当前页没有找到表格。请确认你已经打开个人课表页（不是登录页或菜单页），再试一次。',
        true,
      );
      return;
    }
    const session = chrome.storage.session;
    const old = await session.get(null);
    await session.remove(
      Object.keys(old).filter(
        (k) =>
          k === 'rawTables' ||
          k === 'extractedAt' ||
          (k.startsWith('read-') && Date.now() - old[k].at > 120000),
      ),
    );
    const key = 'read-' + crypto.randomUUID();
    const payload = { tables, at: Date.now() };
    await chrome.storage.session.set({ [key]: payload });
    await chrome.tabs.create({ url: chrome.runtime.getURL('app.html#' + key) });
    window.close();
  } catch (e) {
    setStatus(
      '读取失败：' + e.message + '。教务系统页面如果禁止插件运行，可以先用示例演示看看流程。',
      true,
    );
  }
});

document.getElementById('manual').onclick = () =>
  chrome.tabs.create({ url: chrome.runtime.getURL('app.html') });
