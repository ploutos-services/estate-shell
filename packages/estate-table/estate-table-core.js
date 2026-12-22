  /* ==== core: begin — estate-table-core.js holds this block byte for byte; the release refuses a difference ==== */

  // ---- what a cell holds (one type per column, or text) -------------------------------------------------------------

  var CURRENCY  = /[$£€¥₹]/g;
  var ISO_DATE  = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:\s?(Z|[+-]\d{2}:?\d{2}))?)?$/i;
  var DMY_NAMED = /^(\d{1,2})[ -]([A-Za-z]{3,9})\.?,?[ -](\d{4})$/;   // 11 May 2011
  var MDY_NAMED = /^([A-Za-z]{3,9})\.?[ -](\d{1,2}),?[ -]?(\d{4})$/;  // May 11, 2011
  var MONTHS    = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  var MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october',
                     'november', 'december'];
  var TEXT_OPTS = { numeric: true, sensitivity: 'base' };

  // A month is its full name or its three-letter short form (and Sept) — "Mayo" is not May.
  function monthIndex(name) {
    var n = String(name).toLowerCase(), k = n.slice(0, 3);
    if (!Object.prototype.hasOwnProperty.call(MONTHS, k)) return null;
    return n === k || n === MONTH_NAMES[MONTHS[k]] || n === 'sept' ? MONTHS[k] : null;
  }

  // A real calendar day, or null: Date rolls 2011-13-40 over without complaint, so the parts are read back.
  function utcDay(y, mo, d) {
    var t = Date.UTC(y, mo, d), dt = new Date(t);
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo && dt.getUTCDate() === d ? t : null;
  }

  // ISO and month-name dates. 05/11/2011 is deliberately NOT a date: it is May 11 in one country and 5 November in
  // another, and guessing is worse than text order.
  function asDate(s) {
    var m = ISO_DATE.exec(s);
    if (m) {
      var day = utcDay(+m[1], +m[2] - 1, +m[3]);
      // A timestamp keeps its time: 15:00 sorts after 09:00 on the same day. One with a zone (Z, -04:00) is read
      // back to UTC, so 10:00-04:00 sorts after 13:00Z; one without a zone is taken as written.
      if (day === null) return null;
      var zone = 0, z = m[7];
      if (z && z.toUpperCase() !== 'Z') {
        var hm = z.replace(':', '');
        zone = (hm.charAt(0) === '-' ? -1 : 1) * (+hm.slice(1, 3) * 60 + +hm.slice(3, 5));
      }
      return day + ((+m[4] || 0) * 3600 + (+m[5] || 0) * 60 + (+m[6] || 0) - zone * 60) * 1000;
    }
    m = DMY_NAMED.exec(s);
    if (m) { var i = monthIndex(m[2]); if (i !== null) return utcDay(+m[3], i, +m[1]); }
    m = MDY_NAMED.exec(s);
    if (m) { var j = monthIndex(m[1]); if (j !== null) return utcDay(+m[3], j, +m[2]); }
    return null;
  }

  // A phone is an IDENTIFIER, compared as a digit string: 07384 232 395 keeps its leading zero and +1 sorts before
  // +44. It needs a marker (a leading +, parentheses, digit-dash-digit, or a space-grouped leading zero) so a
  // space-grouped "1 000 000" stays a number. Tried before numbers: "+44 7384 232 395" is a valid float once stripped.
  function asPhone(s) {
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return null;   // an ISO date, even an impossible one, is never a phone
    var digits = s.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) return null;
    if (/^\(\d{3}\)\s?\d{3}[-. ]\d{4}$/.test(s)) return digits;   // the US form, (305) 555-1212
    if (/^\d{3}\.\d{3}\.\d{4}$/.test(s)) return digits;            // and its dotted form, 305.555.1212
    if (!/^\+?\d[\d ().-]*$/.test(s)) return null;
    if (s.charAt(0) !== '+' && s.indexOf('(') === -1 && !/\d-\d/.test(s)
        && !(s.charAt(0) === '0' && /\d \d/.test(s))) return null;
    return digits;
  }

  // $150.00, -$1,234.50, (1,234.50) as an accounting negative, 12%, plain numbers with , or space thousands.
  function asNumber(s) {
    var t = s.replace(/[\s ]/g, '').replace(CURRENCY, ''), neg = false;
    if (t.length > 2 && t.charAt(0) === '(' && t.charAt(t.length - 1) === ')') { neg = true; t = t.slice(1, -1); }
    if (t.charAt(0) === '+') t = t.slice(1);
    else if (t.charAt(0) === '-') { neg = true; t = t.slice(1); }
    if (t.charAt(t.length - 1) === '%') t = t.slice(0, -1);
    if (!/^\d+(\.\d+)?$/.test(t) && !/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) return null;
    var n = parseFloat(t.replace(/,/g, ''));
    return isFinite(n) ? (neg ? -n : n) : null;
  }

  // kind: null (read the value), 'text' (estate-as-text: text whatever it looks like), 'id' (estate-id: by size when
  // every value is digits, else text; never a number for formatting or export).
  function classify(raw, kind) {
    var s = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (s === '') return { type: 'blank', key: '', text: '' };
    var lower = s.toLowerCase(), v;
    if (kind === 'text') return { type: 'text', key: lower, text: lower };
    if (kind === 'id') return /^\d+$/.test(s) ? { type: 'id', key: s, text: lower } : { type: 'text', key: lower, text: lower };
    if ((v = asDate(s)) !== null) return { type: 'date', key: v, text: lower };
    if ((v = asPhone(s)) !== null) return { type: 'phone', key: v, text: lower };
    if ((v = asNumber(s)) !== null) return { type: 'num', key: v, text: lower };
    return { type: 'text', key: lower, text: lower };
  }

  // One type for the whole column. One "n/a" in a money column makes it text, rather than this code inventing a
  // number for the cell it could not read. Blanks never vote.
  function columnType(values) {
    var found = null;
    for (var i = 0; i < values.length; i++) {
      var t = values[i].type;
      if (t === 'blank') continue;
      if (found === null) found = t;
      else if (found !== t) return 'text';
    }
    return found === null ? 'text' : found;
  }

  // Blanks sink in BOTH directions: an empty cell is missing data, not the smallest value.
  function comparator(colType, dir, abs) {
    var sign = dir === 'desc' ? -1 : 1;
    return function (a, b) {
      if (a.type === 'blank' || b.type === 'blank') return a.type === b.type ? 0 : a.type === 'blank' ? 1 : -1;
      if (colType === 'num') {
        var x = abs ? Math.abs(a.key) : a.key, y = abs ? Math.abs(b.key) : b.key;
        return sign * (x < y ? -1 : x > y ? 1 : 0);
      }
      if (colType === 'id') {   // digit strings by size: the longer is the larger, then digit by digit — no float, every digit kept
        var p = a.key.replace(/^0+(?=\d)/, ''), q = b.key.replace(/^0+(?=\d)/, '');
        return sign * (p.length !== q.length ? (p.length < q.length ? -1 : 1) : p < q ? -1 : p > q ? 1 : 0);
      }
      if (colType === 'date' || colType === 'phone') return sign * (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
      return sign * String(a.text).localeCompare(String(b.text), undefined, TEXT_OPTS);
    };
  }

  // "3 desc, 1" → [{ i: 2, d: 'desc' }, { i: 0, d: 'asc' }]: columns counted from 1 in the attribute. An item that is
  // not a column of this table, or not a number, is ignored — a bad attribute opens in the author's order.
  function parseSortBy(str, ncols) {
    var out = [];
    String(str || '').split(',').forEach(function (item) {
      var m = /^\s*(\d+)\s*(asc|desc)?\s*$/i.exec(item);
      if (!m) return;
      var i = +m[1] - 1;
      if (i < 0 || i >= ncols || out.some(function (k) { return k.i === i; })) return;
      out.push({ i: i, d: (m[2] || 'asc').toLowerCase() });
    });
    return out;
  }

  // What one column box means: a predicate over the cell's text, or null when the box is empty. On a number column a
  // box also takes >1000, <=50, =50 and 1000..5000; a comparison a column cannot honour is text to look for — a box
  // that silently matches nothing looks exactly like a table with no data.
  function columnTest(query, numeric) {
    var q = query.trim();
    if (!q) return null;
    if (numeric) {
      var range = q.match(/^(\S+)\s*\.\.\s*(\S+)$/);
      if (range) {
        var lo = asNumber(range[1]), hi = asNumber(range[2]);
        if (lo !== null && hi !== null) return function (t) { var v = asNumber(t); return v !== null && v >= lo && v <= hi; };
      }
      var cmp = q.match(/^(>=|<=|>|<|=)\s*(\S+)$/);
      if (cmp) {
        var n = asNumber(cmp[2]), op = cmp[1];
        if (n !== null) return function (t) {
          var v = asNumber(t);
          if (v === null) return false;
          return op === '>' ? v > n : op === '<' ? v < n : op === '>=' ? v >= n : op === '<=' ? v <= n : v === n;
        };
      }
    }
    var needle = q.toLowerCase();
    return function (t) { return t.toLowerCase().indexOf(needle) !== -1; };
  }

  // A number goes to a spreadsheet unformatted: "1,234.50" with a separator may not read as a number at all.
  // "12.5%" and "USD 672.60" stay as written — the sign and the code carry meaning; so does a code with a leading zero
  // (02134 is an identifier), a phone and a date. Unformatted as TEXT, never through a float: 12345678901234567890
  // keeps every digit, 1,234.50 keeps its cents.
  function unformat(text) {
    text = text.replace(/\s+/g, ' ').trim();
    if (/%$/.test(text) || !/\d/.test(text)) return text;
    if (asPhone(text) !== null || asDate(text) !== null || /^0\d/.test(text) || asNumber(text) === null) return text;
    var t = text.replace(/[\s ]/g, '').replace(CURRENCY, ''), neg = false;
    if (t.charAt(0) === '(' && t.charAt(t.length - 1) === ')') { neg = true; t = t.slice(1, -1); }
    if (t.charAt(0) === '+') t = t.slice(1); else if (t.charAt(0) === '-') { neg = true; t = t.slice(1); }
    return (neg ? '-' : '') + t.replace(/,/g, '');
  }

  // The decimals a written number shows: "1,234.50" → 2, "12" → 0, "(0.125)" → 3.
  function decimalsOf(text) {
    var m = /\.(\d+)/.exec(unformat(text));
    return m ? m[1].length : 0;
  }

  // 1234.5 with 2 decimals → "1,234.50": thousands grouped with a comma and a point for the decimals — the one
  // notation the sort reads back (a locale's "1.234,50" would sort as 1.234).
  // Half away from zero on the DECIMAL value: 0.965 -> 0.97, 1.005 -> 1.01, where Number.toFixed rounds
  // the binary float (0.9649999…) down. Shifting by the exponent reads the number's own shortest decimal text; a value
  // JavaScript already writes in exponent form keeps toFixed.
  function fixedHalfUp(abs, decimals) {
    if (/e/i.test(String(abs))) return abs.toFixed(decimals);
    return Number(Math.round(Number(abs + 'e' + decimals)) + 'e-' + decimals).toFixed(decimals);
  }
  function groupNumber(abs, decimals) {
    var fixed = fixedHalfUp(abs, decimals), parts = fixed.split('.');
    return parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (parts.length > 1 ? '.' + parts[1] : '');
  }

  // A cell's text formatted, or null when the whole of it is not a number the sort would read: a currency sign before
  // it and a % after it are kept; an accounting negative becomes a minus; an identifier (a leading zero, a phone, a
  // date) is never a number here.
  function formatNumber(text, decimals) {
    var s = text.replace(/\s+/g, ' ').trim();
    if (s === '' || asPhone(s) !== null || asDate(s) !== null || /^0\d/.test(s)) return null;
    var n = asNumber(s);
    if (n === null) return null;
    var m = /^([$£€¥₹]?)\s*[^%]*?(%?)$/.exec(s), prefix = m ? m[1] : '', suffix = m ? m[2] : '';
    return prefix + (n < 0 ? '-' : '') + groupNumber(Math.abs(n), decimals) + suffix;
  }

  // ---- the readers of a cell: what the reader sees in it (over a DOM node, no page state) ----------------------------

  // A cell's text as the reader sees it: a form control says what it shows — a select its chosen option, a checkbox
  // or radio ✓ or nothing, a field its value — and everything else is its text content.
  var CONTROLS_SEL = 'select, input, textarea';
  function shown(ctl) {
    if (ctl.tagName === 'SELECT') { var o = ctl.options[ctl.selectedIndex]; return o ? o.textContent : ''; }
    if (ctl.type === 'checkbox' || ctl.type === 'radio') return ctl.checked ? '✓' : '';
    if (ctl.type === 'hidden' || ctl.type === 'button' || ctl.type === 'submit' || ctl.type === 'reset') return '';
    return ctl.value;
  }
  function textOf(cell) {
    if (!cell) return '';
    if (!cell.querySelector(CONTROLS_SEL)) return cell.textContent;
    var out = '';
    (function walk(node) {
      for (var n = node.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3) out += n.data;
        else if (n.nodeType === 1) {
          if (n.matches(CONTROLS_SEL)) out += ' ' + shown(n) + ' ';
          else walk(n);
        }
      }
    })(cell);
    return out;
  }

  // Any element in a cell is content: an icon column stays (estate-drop-empty).
  var CONTENT = 'img,i,svg,button,a,input,select,textarea,video,audio,object';

  function filled(cell) { return !!cell && (cell.textContent.trim() !== '' || cell.querySelector(CONTENT) !== null); }

  // ---- the table's parts, and the copy and the export built from them (over DOM nodes; the rows they carry are named) ----

  function kids(parent, tags) {
    var out = [];
    if (!parent) return out;
    for (var i = 0; i < parent.children.length; i++) if (tags.indexOf(parent.children[i].tagName) !== -1) out.push(parent.children[i]);
    return out;
  }
  // The last header row is the one that labels the columns.
  function headerCells(table) {
    var rows = kids(table.tHead, ['TR']).filter(function (tr) { return !tr.classList.contains('estate-table-filter-row'); });
    return rows.length ? kids(rows[rows.length - 1], ['TH', 'TD']) : [];
  }
  function cells(tr) { return kids(tr, ['TD', 'TH']); }
  // The rows of this table alone — thead, the bodies, tfoot — never a nested table's.
  function ownRows(table) {
    return Array.prototype.filter.call(table.rows, function (tr) { return tr.parentNode.parentNode === table; });
  }

  // A group band (estate-row-section, or one cell spanning the row) heads the rows under it. Sorting happens WITHIN
  // each group and never moves the groups: tearing a heading off its rows makes the table assert something false.
  function isGroupRow(tr) {
    if (tr.classList.contains('estate-row-section')) return true;
    var c = cells(tr);
    return c.length === 1 && c[0].colSpan > 1;
  }
  // A totals row in the body stays where the author put it, after the rows it sums.
  function isTotalRow(tr) { return tr.classList.contains('estate-total'); }
  function tidy(s) { return s.replace(/\s+/g, ' ').trim(); }
  // What the author said the column is: 'text' (estate-as-text), 'id' (estate-id), or null (read the values).
  function kindOf(th) { return th.classList.contains('estate-id') ? 'id' : th.classList.contains('estate-as-text') ? 'text' : null; }
  // Where a bar of the table's own goes: inside the estate box between its title band (or toolbar) and the scroller,
  // else just before the table.
  // The estate box that is this table's own — not an outer one a nested table happens to sit in.
  function boxOf(table) {
    var box = table.closest('.estate-table-box');
    return box && box.querySelector('table') === table ? box : null;
  }

  // The table the copy and the export read: data-source names another (usually hidden, with more columns or rows).
  function sourceOf(table) {
    var sel = table.getAttribute('data-source'), src = null;
    if (sel) { try { src = document.querySelector(sel); } catch (e) { src = null; } }
    return src && src.tagName === 'TABLE' ? src : table;
  }

  // The table as the author wrote it: our own parts go; the rows the filters hid go (across every page: a sheet of one
  // page is not what anyone means by export); so do the cells estate-drop-empty hid and (estate-copy-body) the footer.
  // A form control is replaced by what it shows, since a cloned control carries no live value. Answers the clone and
  // the live cells it kept, in the same order, so the html flavour can read each one's alignment. ROWS are the data rows
  // the copy carries, as the renderer that draws the table knows them (the plain script's filter pass, the React
  // renderer's press pass); none named, a data row goes unless it is hidden.
  function bare(table, rows) {
    var src = sourceOf(table), copy = src.cloneNode(true);
    var own = function (t) { return function (c) { return c.closest('table') === t; }; };
    var liveCells = Array.prototype.filter.call(src.querySelectorAll('th, td'), own(src));
    var copyCells = Array.prototype.filter.call(copy.querySelectorAll('th, td'), own(copy));
    liveCells.forEach(function (c, i) { if (c.querySelector(CONTROLS_SEL)) copyCells[i].textContent = tidy(textOf(c)); });
    var keep = null;
    if (rows) { keep = {}; rows.forEach(function (tr) { keep[tr.getAttribute('data-estate-row')] = true; }); }
    var liveRows = ownRows(src), copyRows = ownRows(copy), kept = [];
    liveRows.forEach(function (tr, i) {
      var inBody = tr.parentNode === src.tBodies[0], data = inBody && !isGroupRow(tr) && !isTotalRow(tr);
      var drop = tr.classList.contains('estate-table-filter-row')
              || (data && keep ? !keep[tr.getAttribute('data-estate-row')] : tr.hidden)
              || (table.classList.contains('estate-copy-body') && tr.parentNode === src.tFoot);
      if (drop) copyRows[i].remove(); else kept.push(tr);
    });
    copy.querySelectorAll('.estate-sort-mark, .estate-table-copy, .estate-table-markup, .estate-table-excel, .estate-table-resize-handle').forEach(function (el) { el.remove(); });
    var live = [];
    kept.forEach(function (tr) { cells(tr).forEach(function (c) { if (!c.hidden) live.push(c); }); });
    copy.querySelectorAll('th[hidden], td[hidden]').forEach(function (el) { el.remove(); });
    if (table.classList.contains('estate-copy-body') && copy.tFoot) copy.tFoot.remove();
    return { copy: copy, live: live, kinds: headerCells(src).map(kindOf) };
  }

  // data-raw wins; otherwise a cell that is an amount and nothing else is unformatted — unless its column is text or
  // an identity column, which goes as written.
  function plainCell(cell, kind) {
    var raw = cell.getAttribute('data-raw');
    var text = tidy(raw !== null && raw.trim() !== '' ? raw : cell.textContent);
    if (text === '' && cell.tagName === 'TH') text = tidy(cell.getAttribute('aria-label') || '');   // an icon-only header travels as its label
    return (kind ? text : unformat(text)).replace(/\t/g, ' ');
  }

  // The copy as a grid of plain values: a colspan expands into empty columns so the cells after it stay in their
  // columns, and a rowspan reserves its column in the rows beneath, which get an empty field there. Each value says
  // whether it is a header and which column kind it fell in.
  function gridOf(b) {
    var pending = [];
    return Array.prototype.map.call(b.copy.rows, function (row) {
      var out = [], col = 0;
      var place = function () { while (pending[col] > 0) { out.push({ v: '', head: false, kind: b.kinds[col] }); pending[col]--; col++; } };
      Array.prototype.forEach.call(row.cells, function (c) {
        place();
        var span = c.colSpan || 1, rows = c.rowSpan || 1, head = c.tagName === 'TH' || !!c.closest('tfoot'), th = c.tagName === 'TH';
        out.push({ v: plainCell(c, b.kinds[col]), head: head, th: th, kind: b.kinds[col] });
        for (var i = 1; i < span; i++) out.push({ v: '', head: head, th: th, kind: b.kinds[col + i] });
        if (rows > 1) for (var k = 0; k < span; k++) pending[col + k] = (pending[col + k] || 0) + rows - 1;
        col += span;
      });
      place();
      return out;
    });
  }
  // Tab-separated.
  function tsv(b) {
    return gridOf(b).map(function (row) { return row.map(function (c) { return c.v; }).join('\t'); }).join('\n');
  }

  // Styles INLINED into the html flavour: Gmail keeps inline styles and drops classes, so a classed table pastes as
  // bare text in a grid with no lines. Each cell carries its border, padding and alignment.
  function styledHtml(b) {
    var copy = b.copy;
    // Nothing of ours or of the page's stylesheet travels: classes, our state attributes, focus order.
    [copy].concat(Array.prototype.slice.call(copy.querySelectorAll('*'))).forEach(function (el) {
      ['class', 'id', 'tabindex', 'aria-sort', 'data-estate-on', 'data-estate-row', 'data-estate-dir', 'data-estate-sort', 'data-estate-page',
       'data-estate-span', 'data-estate-title', 'data-sort', 'data-raw', 'data-href', 'data-peek', 'hidden', 'list', 'style']
        .forEach(function (a) { el.removeAttribute(a); });
    });
    copy.setAttribute('style', 'border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px');
    var dst = Array.prototype.filter.call(copy.querySelectorAll('th, td'), function (c) { return c.closest('table') === copy; });
    for (var i = 0; i < dst.length; i++) {
      var cs = window.getComputedStyle(b.live[i]);
      var align = cs.textAlign === 'end' || cs.textAlign === 'right' ? 'right' : cs.textAlign === 'center' ? 'center' : 'left';
      var head = dst[i].tagName === 'TH' || dst[i].closest('tfoot');
      dst[i].removeAttribute('title');
      dst[i].setAttribute('style', 'border:1px solid #c8ced6;padding:4px 8px;text-align:' + align
        + (head ? ';font-weight:bold;background:#f2f4f7' : ''));
    }
    return copy.outerHTML;
  }

  // Both flavours at once; each application takes the richest it understands. navigator.clipboard needs a secure
  // context and some estate pages are served over plain http, so the fallback selects an off-screen copy and lets the
  // browser serialise both flavours itself.
  function toClipboard(html, text) {
    if (window.isSecureContext && navigator.clipboard && window.ClipboardItem) {
      return navigator.clipboard.write([new ClipboardItem({
        'text/html':  new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' })
      })]);
    }
    var holder = document.createElement('div');
    holder.innerHTML = html;
    holder.style.cssText = 'position:fixed;left:-9999px;top:0;';
    document.body.appendChild(holder);
    var range = document.createRange(), sel = window.getSelection();
    range.selectNodeContents(holder);
    sel.removeAllRanges(); sel.addRange(range);
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    sel.removeAllRanges(); holder.remove();
    return ok ? Promise.resolve() : Promise.reject(new Error('copy refused'));
  }

  // THE HTML COPY (estate-copy-markup: an optional button copying the table as plain HTML, its text content only, to
  // paste into a page of one's own): the table the copy carries, written again
  // as bare markup — table, thead/tbody/tfoot, tr, th/td and each cell's text, escaped; a spanning cell keeps its
  // colspan/rowspan, since the rows would not line up without it. Nothing else: no class, no link, no attribute.
  function esc(t) { return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function markupOf(b) {
    var out = ['<table>'];
    [b.copy.tHead].concat(Array.prototype.slice.call(b.copy.tBodies), [b.copy.tFoot]).forEach(function (sec) {
      if (!sec || !sec.rows.length) return;
      var tag = sec.tagName.toLowerCase();
      out.push('  <' + tag + '>');
      Array.prototype.forEach.call(sec.rows, function (tr) {
        out.push('    <tr>' + Array.prototype.map.call(tr.cells, function (c) {
          var t = c.tagName.toLowerCase(), span = '';
          if (c.colSpan > 1) span += ' colspan="' + c.colSpan + '"';
          if (c.rowSpan > 1) span += ' rowspan="' + c.rowSpan + '"';
          return '<' + t + span + '>' + esc(tidy(textOf(c))) + '</' + t + '>';
        }).join('') + '</tr>');
      });
      out.push('  </' + tag + '>');
    });
    out.push('</table>');
    return out.join('\n');
  }

  // Text alone on the clipboard (the HTML copy is source, not a drawn table); off a secure context, an off-screen
  // textarea and the browser's own copy.
  function textToClipboard(text) {
    if (window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
    document.body.appendChild(ta); ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok ? Promise.resolve() : Promise.reject(new Error('copy refused'));
  }

  // The capability: a workbook writer of one shape, found at window.ExcelJS — the standard names no package and looks
  // for the shape: a Workbook whose instances add a worksheet. Nothing is made without it (rule 8).
  function writerOf() {
    var E = window.ExcelJS;
    return E && typeof E.Workbook === 'function' && E.Workbook.prototype && typeof E.Workbook.prototype.addWorksheet === 'function' ? E : null;
  }
  // The table's name: the band's own text (not its buttons' words), else the caption's, else "Table".
  function tableName(table) {
    var box = boxOf(table), band = box && box.querySelector(':scope > .estate-table-title'), t = '';
    if (band) { for (var n = band.firstChild; n; n = n.nextSibling) if (n.nodeType === 3) t += n.data; }
    else if (table.caption) t = table.caption.textContent;
    return tidy(t) || 'Table';
  }
  function sheetName(name) { return name.replace(/[\[\]:*?\/\\]/g, '').slice(0, 31) || 'Table'; }
  function fileName(name) { return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'table'; }
  // A plain value that is a number for the workbook: what the sort reads as one, in a column that is not text or an
  // identity; a header cell is always text, a footer's total is a number.
  function workbookNumber(c) {
    if (c.th || c.kind || c.v === '' || asPhone(c.v) !== null || asDate(c.v) !== null || /^0\d/.test(c.v)) return null;
    return asNumber(c.v);
  }
  function writeWorkbook(table, b, rows) {
    var E = writerOf();
    if (!E) return Promise.reject(new Error('no writer'));
    var name = tableName(table), wb = new E.Workbook(), ws = wb.addWorksheet(sheetName(name));
    var grid = gridOf(bare(table, rows)), cols = grid.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
    // One number format per column: with decimals when any value in it shows some, else none; columns sized to their content.
    var fmt = [], widths = [];
    for (var c = 0; c < cols; c++) {
      var dec = false, w = 0;
      grid.forEach(function (r) { var x = r[c]; if (!x) return; w = Math.max(w, x.v.length); if (workbookNumber(x) !== null && decimalsOf(x.v) > 0) dec = true; });
      fmt[c] = dec ? '#,##0.00' : '#,##0';
      widths[c] = Math.min(Math.max(w + 2, 10), 60);
    }
    ws.columns = widths.map(function (w) { return { width: w }; });
    grid.forEach(function (r) {
      var row = ws.addRow(r.map(function (x) { var n = workbookNumber(x); return n !== null ? n : x.v === '' ? null : x.v; }));
      r.forEach(function (x, i) {
        var cell = row.getCell(i + 1);
        if (workbookNumber(x) !== null) { cell.numFmt = fmt[i]; cell.alignment = { horizontal: 'right' }; }
        if (x.head) cell.font = { bold: true };
      });
    });
    return wb.xlsx.writeBuffer().then(function (buf) {
      var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = fileName(name) + '.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  /* ==== core: end ==== */

  /* ==== core: exports — the tail estate-table.js does not carry; a test imports the functions above without a page ==== */
  if (typeof module === 'object' && module.exports) {
    module.exports = { classify: classify, columnType: columnType, comparator: comparator, parseSortBy: parseSortBy, columnTest: columnTest,
                       unformat: unformat, decimalsOf: decimalsOf, fixedHalfUp: fixedHalfUp, groupNumber: groupNumber, formatNumber: formatNumber,
                       asDate: asDate, asPhone: asPhone, asNumber: asNumber, shown: shown, textOf: textOf, filled: filled };
  }
