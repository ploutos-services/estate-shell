'use client';
/* THE ESTATE TABLE'S REACT RENDERER — the contract's markup, owned by React.
 *
 * Spec: estate-table.md beside this file, §Renderers (the React row). Design: estate-table-estate.md §The React
 * implementation. One ES module, no JSX, no build; React and its DOM renderer are the page's, imported as
 * `react` and `react-dom` (a page without a bundler maps both in an import map).
 *
 *   import { Estate } from './estate-table-react.js';
 *   <Estate>{ the contract's markup: a box with its band, toolbar, scroller and footer; or a plain table }</Estate>
 *
 * Estate takes no prop but its children and adds no name of its own to the markup. Every row and every cell must be an
 * ELEMENT in the tree it is given — a component may draw what is inside a cell, never a row or a cell itself; a table
 * whose rows a component draws is rendered as given, undecorated, with one warning in the console. The text a rule
 * reads is what the browser shows: Estate renders every row in the author's order (the reading pass), reads the cells
 * from the document in a layout effect with the core's readers, and renders again before the browser paints.
 *
 * Built so far: estate-sort (shift-click, the cycle, Enter/Space), data-sort-by, estate-no-sort, estate-sort-abs,
 * data-sort, estate-as-text, estate-id, groups and totals kept in place, a box holding two tables, estate-drop-empty,
 * estate-keep, Estate.tooltip (R1); estate-filter, estate-filter-columns and its f key, data-filter-row,
 * estate-text-filter, data-total, the bar and its count, estate:filtered (R2). Later parts add the rest of the
 * specification's names; until then a name not built here draws nothing under this renderer.
 */
import * as React from 'react';
import { flushSync } from 'react-dom';

// The press pass (the copy and the export) renders every filtered row synchronously; nothing else of react-dom is used.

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

// ---- the markup it is given ------------------------------------------------------------------------------------------

var h = React.createElement;

function isEl(x) { return React.isValidElement(x); }
function isHost(x, tags) { return isEl(x) && typeof x.type === 'string' && (!tags || tags.indexOf(x.type) !== -1); }
function propsOf(x) { return (isEl(x) && x.props) || {}; }
function classesOf(x) { return String(propsOf(x).className || '').split(/\s+/).filter(Boolean); }
function hasClass(x, c) { return classesOf(x).indexOf(c) !== -1; }
function spanOf(cell) { return +propsOf(cell).colSpan || 1; }
function refOf(x) { var p = propsOf(x); return Object.prototype.hasOwnProperty.call(p, 'ref') ? p.ref : undefined; }

// The children as a flat list of what renders, arrays and fragments opened, each element keeping a key unique among
// its siblings (React.Children.toArray's keys, a fragment's key prefixed to what it holds).
function flat(children, prefix) {
  var out = [];
  React.Children.toArray(children).forEach(function (c) {
    if (isEl(c) && c.type === React.Fragment) { flat(c.props.children, (prefix || '') + c.key + '/').forEach(function (x) { out.push(x); }); return; }
    out.push(prefix && isEl(c) ? React.cloneElement(c, { key: prefix + c.key }) : c);
  });
  return out;
}
function blank(x) { return x == null || typeof x === 'boolean' || (typeof x === 'string' && x.trim() === ''); }

// A ref the author gave and one of Estate's, both called with the node.
function compose(theirs, mine) {
  return function (node) {
    mine(node);
    if (typeof theirs === 'function') theirs(node);
    else if (theirs && typeof theirs === 'object') theirs.current = node;
  };
}
// The author's handler first, then Estate's.
function both(theirs, mine) {
  return function (e) { if (typeof theirs === 'function') theirs(e); mine(e); };
}

// One table's parts as the author wrote them, or bad: the reason the markup condition is not met.
function parse(table) {
  var parts = flat(table.props.children), m = { parts: parts, head: [], body: [], foot: [], thead: -1, tbody: -1, tfoot: -1, bad: null };
  parts.forEach(function (p, i) {
    if (isHost(p, ['thead']) && m.thead < 0) m.thead = i;
    else if (isHost(p, ['tbody']) && m.tbody < 0) m.tbody = i;
    else if (isHost(p, ['tfoot']) && m.tfoot < 0) m.tfoot = i;
  });
  function rowsOf(idx, into) {
    if (idx < 0) return;
    flat(parts[idx].props.children).forEach(function (r) {
      if (blank(r)) return;
      if (!isHost(r, ['tr'])) { m.bad = m.bad || 'a row drawn by a component'; return; }
      var cells = [];
      flat(r.props.children).forEach(function (c) {
        if (blank(c)) return;
        if (!isHost(c, ['td', 'th'])) { m.bad = m.bad || 'a cell drawn by a component'; return; }
        cells.push(c);
      });
      into.push({ el: r, key: r.key, cells: cells });
    });
  }
  rowsOf(m.thead, m.head); rowsOf(m.tbody, m.body); rowsOf(m.tfoot, m.foot);
  return m;
}

// ---- when a pass runs: the rows compared by value, not by reference -----------------------------------------------------

// A value as its parts, so a style object or an element made anew on each render compares equal when it says the same.
function valSig(v, depth) {
  if (v === null || v === undefined || typeof v !== 'object') return typeof v === 'function' ? 'ƒ' : v;   // a handler made anew is not a new row
  if (depth > 3) return '…';
  if (isEl(v)) return ['e', v.type, v.key, propsSig(v.props || {}, depth + 1), childrenSig(v.props && v.props.children, depth + 1)];
  if (Array.isArray(v)) return ['a'].concat(v.map(function (x) { return valSig(x, depth + 1); }));
  if (Object.getPrototypeOf(v) === Object.prototype) return ['o'].concat(propsSig(v, depth + 1));
  return ['x', String(v)];
}
function propsSig(p, depth) {
  var out = [];
  Object.keys(p).sort().forEach(function (k) {
    if (k === 'children' || k === 'ref') return;
    out.push(k, valSig(p[k], depth || 0));
  });
  return out;
}
// A cell's children by value when they are text, and an element by its type and its props one level down.
function childrenSig(children, depth) {
  var out = [];
  React.Children.toArray(children).forEach(function (c) {
    if (typeof c === 'string' || typeof c === 'number') out.push(['s', String(c)]);
    else if (isEl(c)) out.push(['e', c.type, c.key, propsSig(c.props || {}, depth + 1), depth < 1 ? childrenSig(c.props && c.props.children, depth + 1) : null]);
  });
  return out;
}
function rowSig(r) {
  return [r.key, r.el.type, propsSig(r.el.props, 0), r.cells.map(function (c) { return [c.key, c.type, propsSig(c.props, 0), childrenSig(c.props.children, 0)]; })];
}
function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false;
    return true;
  }
  return Object.is(a, b);
}

// ---- the table's parts, as the plain script names them ------------------------------------------------------------------

function cellNodes(tr) { return kids(tr, ['TD', 'TH']); }
function labelOf(th) { return tidy(th.textContent) || tidy(th.getAttribute('aria-label') || ''); }
function kindOfEl(th) { return hasClass(th, 'estate-id') ? 'id' : hasClass(th, 'estate-as-text') ? 'text' : null; }

function groupRow(r) { return hasClass(r.el, 'estate-row-section') || (r.cells.length === 1 && spanOf(r.cells[0]) > 1); }
function totalRow(r) { return hasClass(r.el, 'estate-total'); }

function segments(rows) {
  var segs = [], cur = { head: null, rows: [], tail: [] };
  rows.forEach(function (r) {
    if (groupRow(r)) {
      if (cur.head || cur.rows.length || cur.tail.length) segs.push(cur);
      cur = { head: r, rows: [], tail: [] };
    } else if (totalRow(r)) cur.tail.push(r);
    else cur.rows.push(r);
  });
  if (cur.head || cur.rows.length || cur.tail.length) segs.push(cur);
  return segs;
}

var SORT_TIP = { none: 'Sort — shift-click to add this column after the ones in force', asc: 'Sorted ascending — click for descending', desc: 'Sorted descending — click for the opening order' };
function headTip(own, d) { return (own ? own + ' — ' : '') + SORT_TIP[d]; }
function serialize(list) { return list.map(function (k) { return k.i + ':' + k.d; }).join(','); }

// The cycle, as the plain script turns it: a plain click replaces the list with one column — ascending, descending,
// the opening order (on the column the opening order names first: the other direction, then the opening order); a
// shift-click adds the column after the ones in force, turns it, then removes it.
function nextPlain(opening, list, idx) {
  var first = opening.length && opening[0].i === idx ? opening[0].d : null;
  if (first) return list.length === 1 && list[0].i === idx ? [] : [{ i: idx, d: first === 'asc' ? 'desc' : 'asc' }];
  if (list.length === 1 && list[0].i === idx) return list[0].d === 'asc' ? [{ i: idx, d: 'desc' }] : [];
  return [{ i: idx, d: 'asc' }];
}
function nextShift(list, idx) {
  var out = [], found = false;
  list.forEach(function (k) {
    if (k.i !== idx) { out.push(k); return; }
    found = true;
    if (k.d === 'asc') out.push({ i: idx, d: 'desc' });
  });
  if (!found) out.push({ i: idx, d: 'asc' });
  return out;
}

// What the table is called in the warning: its id, else its caption, else its box's band, else its place.
function nameOf(table, box, place) {
  var id = propsOf(table).id;
  if (id) return '#' + id;
  var cap = flat(table.props.children).filter(function (p) { return isHost(p, ['caption']); })[0];
  var text = function (x) { return flat(propsOf(x).children).map(function (c) { return typeof c === 'string' || typeof c === 'number' ? String(c) : isHost(c) ? text(c) : ''; }).join(''); };
  if (cap && tidy(text(cap))) return '"' + tidy(text(cap)) + '"';
  if (box) {
    var band = flat(propsOf(box).children).filter(function (p) { return hasClass(p, 'estate-table-title'); })[0];
    if (band && tidy(text(band))) return 'the box "' + tidy(text(band)) + '"';
  }
  return 'table ' + (place + 1) + ' of this Estate';
}

// The declarations that make a table this renderer's (the plain script's selector, read off the element).
var OWNED = ['estate-sort', 'estate-filter', 'estate-filter-columns', 'estate-drop-empty', 'estate-copy', 'estate-copy-markup', 'estate-excel', 'estate-page', 'estate-format', 'estate-resize'];
function owned(table) { return OWNED.some(function (c) { return hasClass(table, c); }) || propsOf(table)['data-total'] != null; }
// data-peek anywhere under an element — a cell, or a span or a div inside one.
function peekDeep(n) {
  if (!React.isValidElement(n)) return Array.isArray(n) ? n.some(peekDeep) : false;
  return n.props['data-peek'] != null || React.Children.toArray(n.props.children).some(peekDeep);
}
// Declarations on a header, a cell or the box ask for the renderer too (the plain script's :has() selector).
function ownedByParts(m, box) {
  var any = function (rows, test) { return rows.some(function (r) { return r.cells.some(test); }); };
  return any(m.head, function (c) { return hasClass(c, 'estate-format') || hasClass(c, 'estate-pin'); })
      || any(m.body.concat(m.foot), function (c) { return hasClass(c, 'estate-sum') || propsOf(c)['data-href'] != null || hasClass(c, 'estate-pin'); })
      || any(m.head.concat(m.body, m.foot), peekDeep)
      || (!!box && hasClass(box, 'estate-sticky') && (propsOf(box)['data-rows'] != null || propsOf(box)['data-height'] != null));
}

// ---- what the reader chose, remembered (data-store, and the column boxes' one browser-wide key) ------------------------

// A table that names data-store reads and writes its own record there; any other reads the browser-wide key. A stored
// value that is not a record (a bare number another table code left under the same key) is read as no record.
function readStore(key) {
  try { var v = localStorage.getItem(key), r = v ? JSON.parse(v) : null; return r && typeof r === 'object' && !Array.isArray(r) ? r : {}; } catch (e) { return {}; }
}
function writeStore(key, rec) { try { localStorage.setItem(key, JSON.stringify(rec)); } catch (e) { /* refused: the choice still holds on the page */ } }

var COLS_PREF = 'estate-table.filter-columns', colsMemory = null, colsListeners = new Set();
function globalCols() {
  if (colsMemory !== null) return colsMemory;
  try { var v = localStorage.getItem(COLS_PREF); return v === null ? null : v !== 'hidden'; } catch (e) { return null; }
}
function setGlobalCols(show) {
  colsMemory = show;
  try { localStorage.setItem(COLS_PREF, show ? 'shown' : 'hidden'); } catch (e) { /* the toggle still works */ }
  colsListeners.forEach(function (fn) { fn(); });
}

// ---- once per page, module-level, as the plain script holds them ------------------------------------------------------

// The tables Estate draws, by node, for the page-wide listeners below.
var ownedTables = typeof WeakMap === 'function' ? new WeakMap() : null;

// f shows or hides the column boxes — only while the reader is IN such a table (focus inside its box: a sorted header,
// the bar), never as a page-wide key (WCAG 2.1.4), and never while a field has the keystroke.
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || (e.key || '').toLowerCase() !== 'f') return;
    var t = e.target;
    if (!t || !t.closest || t.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].indexOf(t.tagName) !== -1) return;
    var host = t.closest('.estate-table-box, table');
    var table = host && (host.tagName === 'TABLE' ? host : host.querySelector('table'));
    var own = table && ownedTables && ownedTables.get(table);
    if (!own || !table.classList.contains('estate-filter-columns')) return;
    own.toggleColumns();
    e.preventDefault();
  });
}

// A workbook writer put on window.ExcelJS after the tables were drawn is announced with estate:writer on window; every
// Estate looks again (the plain script refreshes its tables on the same event).
var writerListeners = new Set();
if (typeof window !== 'undefined') window.addEventListener('estate:writer', function () { writerListeners.forEach(function (fn) { fn(); }); });

// The peek card (data-peek): one per page, the module's own element outside every React tree, which it writes
// directly as the plain script does; each address fetched once as the page itself would, and kept for the page's life.
var peekCard = null, peekCache = {}, peekShown = null;
function cardOf() {
  if (peekCard) return peekCard;
  peekCard = document.createElement('div');
  peekCard.className = 'estate-table-peek';
  peekCard.hidden = true;
  document.body.appendChild(peekCard);
  return peekCard;
}
function fetchPeek(url) {
  if (!peekCache[url]) {
    peekCache[url] = fetch(url, { credentials: 'same-origin' }).then(function (r) {
      return r.text().then(function (t) { return { status: r.status, ok: r.ok, html: /text\/html/i.test(r.headers.get('content-type') || ''), body: t }; });
    }, function () { return { status: 0 }; });
  }
  return peekCache[url];
}
function placeCard(card, td) {
  var r = td.getBoundingClientRect(), gap = 4, w = card.offsetWidth, ht = card.offsetHeight;
  var left = r.right + gap, top = r.top;
  if (left + w > window.innerWidth) { left = r.left - gap - w; }
  if (left < 0) { left = Math.max(0, r.left); top = r.bottom + gap; }
  if (top + ht > window.innerHeight) top = Math.max(0, window.innerHeight - ht);
  card.style.left = left + 'px'; card.style.top = top + 'px';
}
function showPeek(td) {
  var url = td.getAttribute('data-peek');
  peekShown = td;
  fetchPeek(url).then(function (r) {
    if (peekShown !== td) return;
    var card = cardOf();
    if (r.status === 0) card.textContent = 'the door did not answer';
    else if (!r.ok) card.textContent = 'the door answered ' + r.status;
    else if (r.html) card.innerHTML = r.body;
    else card.textContent = r.body;
    card.hidden = false;
    placeCard(card, td);
  });
}
function hidePeek() { peekShown = null; if (peekCard) peekCard.hidden = true; }
if (typeof document !== 'undefined') {
  document.addEventListener('scroll', hidePeek, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hidePeek(); });
}

// ---- Estate ---------------------------------------------------------------------------------------------------------

var COPY_TIP = 'Copy the table — paste into a spreadsheet or an email';
var EXCEL_TIP = 'Download the table as an Excel workbook';
var MARKUP_TIP = 'Copy as HTML — paste into a page\'s source as tags';

function setTitle(node, text) { node.title = text; }
function hasSum(r) { return r.cells.some(function (c) { return hasClass(c, 'estate-sum'); }); }
function swap(obj, key, val) { var out = Object.assign({}, obj); out[key] = val; return out; }

export function Estate(props) {
  // The reader's choices per table (its place in the tree), and what the last pass read per table.
  var choiceState = React.useState({}), choices = choiceState[0], setChoices = choiceState[1];
  var readState = React.useState({}), reads = readState[0], setReads = readState[1];
  var bump = React.useState(0)[1];
  var pressState = React.useState(null), pressing = pressState[0], setPressing = pressState[1];
  var fbState = React.useState({}), feedback = fbState[0], setFeedback = fbState[1];
  var pinState = React.useState({}), pinned = pinState[0], setPinned = pinState[1];
  var dragging = React.useRef(false);
  var nodes = React.useRef({});          // place -> { rows: Map key -> tr, head: tr, table }
  var tipNodes = React.useRef({});       // a part's name -> its node, for Estate.tooltip
  var shownOrder = React.useRef({});     // place -> the row keys in the order last shown (a sort's ties keep it)
  var tipped = React.useRef(typeof WeakMap === 'function' ? new WeakMap() : null);
  var warned = React.useRef({});
  var announced = React.useRef({});      // place -> what estate:filtered last said
  var idBase = 'estate-filter-' + String(React.useId()).replace(/[^A-Za-z0-9]/g, '');

  // A change of the browser-wide column-box choice, made by any table, reaches every Estate; so do a workbook writer
  // that arrives and a window resized (the pinned offsets are measured again).
  React.useEffect(function () {
    var fn = function () { bump(function (n) { return n + 1; }); };
    colsListeners.add(fn); writerListeners.add(fn);
    window.addEventListener('resize', fn);
    return function () {
      colsListeners.delete(fn); writerListeners.delete(fn); window.removeEventListener('resize', fn);
      Object.keys(nodes.current).forEach(function (k) { var w = nodes.current[k].pinWatch; if (w) w.disconnect(); });
    };
  }, []);

  var pending = [], tips = [], bad = [], order = {}, tellFiltered = [], tableFns = [], pinWatch = [], peekTables = [];
  var place = 0;

  function nodesOf(ti) { return nodes.current[ti] || (nodes.current[ti] = { rows: new Map(), foot: new Map(), head: null, heads: [], table: null }); }
  function tipRef(name, text) {
    tips.push([name, text]);
    return function (node) { if (node) tipNodes.current[name] = node; };
  }
  function choose(ti, fn) {
    setChoices(function (prev) { return swap(prev, ti, fn(prev[ti] || { list: [], words: '', cols: {} })); });
  }

  function own(table, ctx) {
    var ti = place++;
    var classed = owned(table);
    var m = parse(table);
    if (!classed && (m.bad || !ownedByParts(m, ctx.box))) return table;
    if (m.bad) { bad.push([ti, nameOf(table, ctx.box, ti), m.bad]); return table; }
    var sig = [m.head.map(rowSig), m.body.map(rowSig), m.foot.map(rowSig)];
    var read = reads[ti], fresh = !!read && same(read.sig, sig);
    if (!fresh) pending.push({ ti: ti, sig: sig, keys: m.body.map(function (r) { return r.key; }), footKeys: m.foot.map(function (r) { return r.key; }), table: table });
    var known = read || null;   // the last read: the controls keep their shape through a pass
    var nd = nodesOf(ti);
    var choice = choices[ti] || { list: [], words: '', cols: {} };
    var tp = propsOf(table);
    var boxOwn = ctx.box && ctx.ownTi === null;
    if (boxOwn) ctx.ownTi = ti;

    // The header row that labels the columns: the last of thead's.
    var headRow = m.head.length ? m.head[m.head.length - 1] : null, heads = headRow ? headRow.cells : [], ncols = heads.length;
    var dataRows = m.body.filter(function (r) { return !groupRow(r) && !totalRow(r); });
    var spanned = heads.some(function (th) { return spanOf(th) > 1; });
    var hadRows = !!(known && known.hadRows);   // a control waits for rows, and once built stays
    var label = function (i) { return known && known.heads[i] ? known.heads[i].label : ''; };
    var textAt = function (r, i) { var x = read && read.rows[r.key]; return x ? tidy(x.t[i] || '') : ''; };

    // ---- sort
    var sortOn = hasClass(table, 'estate-sort') && ncols > 0 && hadRows;
    var opening = parseSortBy(tp['data-sort-by'], ncols);
    var list = choice.list, effective = list.length ? list : opening;
    var sortable = function (i) { return sortOn && !spanned && !hasClass(heads[i], 'estate-no-sort') && !!label(i); };

    var ordered = m.body;
    if (fresh && sortOn && !spanned && effective.length) {
      var val = function (r, i) { var x = read.rows[r.key]; return x ? x.v[i] : ''; };
      var keys = effective.map(function (k) {
        var th = heads[k.i], kind = th ? kindOfEl(th) : null, all = [];
        dataRows.forEach(function (r) { all.push(classify(val(r, k.i), kind)); });
        var abs = hasClass(table, 'estate-sort-abs') || (th && hasClass(th, 'estate-sort-abs'));
        return { i: k.i, kind: kind, cmp: comparator(columnType(all), k.d, abs) };
      });
      var before = shownOrder.current[ti] || [], at = {}, authorAt = {};
      before.forEach(function (k, n) { at[k] = n; });
      m.body.forEach(function (r, n) { authorAt[r.key] = n; });
      var tie = function (r) { return at[r.key] !== undefined ? at[r.key] : before.length + authorAt[r.key]; };
      ordered = [];
      segments(m.body).forEach(function (s) {
        var pairs = s.rows.map(function (r) { return { r: r, v: keys.map(function (k) { return classify(val(r, k.i), k.kind); }) }; });
        pairs.sort(function (x, y) {
          for (var k = 0; k < keys.length; k++) { var c = keys[k].cmp(x.v[k], y.v[k]); if (c) return c; }
          return tie(x.r) - tie(y.r);   // equal rows keep the order they are in
        });
        if (s.head) ordered.push(s.head);
        pairs.forEach(function (p) { ordered.push(p.r); });
        s.tail.forEach(function (r) { ordered.push(r); });
      });
    }
    order[ti] = ordered.map(function (r) { return r.key; });

    // ---- both filters: a row passes when it holds every word in the bar's box AND passes every column box
    var filterOn = hasClass(table, 'estate-filter') && hadRows;
    var colsOn = hasClass(table, 'estate-filter-columns') && ncols > 0 && hadRows && !spanned;
    var numeric = heads.map(function (th, c) {
      if (kindOfEl(th) || hasClass(th, 'estate-text-filter') || !fresh) return false;
      return columnType(dataRows.map(function (r) { return classify(textAt(r, c)); })) === 'num';
    });
    var words = filterOn ? String(choice.words || '').toLowerCase().split(/\s+/).filter(Boolean) : [];
    var tests = heads.map(function (th, c) { return colsOn && label(c) ? columnTest(String(choice.cols[c] || ''), numeric[c]) : null; });
    var live = words.length > 0 || tests.some(Boolean);
    // ---- the page (estate-page): a slice of the rows the filters leave, in the order shown. The pager is built even
    // with no rows ("0 rows"); the reader's size is remembered under data-store, the stored one applied after the first read.
    var pageOn = hasClass(table, 'estate-page'), size = 0, at = 0, pages = 1, sizes = [];
    if (pageOn) {
      sizes = String(tp['data-page-sizes'] || '5 10 20 50 100').split(/\s+/).map(Number).filter(function (n) { return n > 0; });
      if (!sizes.length) sizes = [20];
      var stored = choice.loaded && choice.store && choice.store.size > 0 ? +choice.store.size : 0;
      size = choice.size || stored || +(tp['data-page-size'] || sizes[0]);
      if (!(size > 0)) size = sizes[0];
      if (sizes.indexOf(size) === -1) { sizes = sizes.concat([size]).sort(function (a, b) { return a - b; }); }
    }
    var shown = {}, pass = [], total = 0, segs = [];
    if (fresh) {
      segs = segments(ordered);
      segs.forEach(function (s) {
        s.hits = [];
        s.rows.forEach(function (r) {
          var x = read.rows[r.key] || { t: [] };
          var text = x.t.join(' ').toLowerCase();
          var hit = words.every(function (w) { return text.indexOf(w) !== -1; })
                 && tests.every(function (t, i) { return !t || t(tidy(x.t[i] || '')); });
          total++;
          if (hit) { pass.push(r); s.hits.push(r); }
        });
      });
      if (pageOn) {
        pages = Math.max(1, Math.ceil(pass.length / size));
        at = choice.at || 0;
        if (at >= pages) at = 0;
      }
      // The press pass (a copy, an export) shows every filtered row across every page, for one task.
      var paging = pageOn && pressing !== ti;
      pass.forEach(function (r, i) { if (!paging || (i >= at * size && i < (at + 1) * size)) shown[r.key] = true; });
      segs.forEach(function (s) {
        var any = s.hits.some(function (r) { return shown[r.key]; });
        // A heading with nothing left under it is a lie; it hides with its rows. A total no longer sums what is shown —
        // unless the script sums it (estate-sum), which is true again — and follows its group onto the page.
        if (s.head && any) shown[s.head.key] = true;
        s.tail.forEach(function (r) { if ((!live || hasSum(r)) && (!paging || any)) shown[r.key] = true; });
      });
    } else ordered.forEach(function (r) { shown[r.key] = true; });   // the pass: every row, nothing hidden
    var colsShown = (function () {
      var dflt = tp['data-filter-row'] !== 'hidden';
      if (!choice.loaded) return dflt;
      if (choice.store) return choice.store.cols ? choice.store.cols !== 'hidden' : dflt;
      var g = globalCols();
      return g !== null ? g : dflt;
    })();
    function toggleColumns() {
      var show = !colsShown;
      if (tp['data-store']) {
        choose(ti, function (c) { var rec = Object.assign({}, c.store, { cols: show ? 'shown' : 'hidden' }); writeStore(tp['data-store'], rec); return Object.assign({}, c, { store: rec }); });
      } else setGlobalCols(show);
    }
    tableFns.push([ti, { toggleColumns: toggleColumns }]);
    if (fresh) tellFiltered.push([ti, { shown: pass.length, total: total }, JSON.stringify([pass.length, total, choice.words || '', choice.cols, list, read.n, at, size]),
                                  pageOn ? { page: at + 1, pages: pages, size: size } : null]);

    // ---- the empty columns (estate-drop-empty): judged on the rows the filters leave, every cell's original span kept
    var drop = hasClass(table, 'estate-drop-empty'), gone = [];
    if (drop && fresh && ncols && !spanned && dataRows.length
        && dataRows.every(function (r) { return r.cells.length === ncols && r.cells.every(function (c) { return spanOf(c) === 1; }); })) {
      var judged = pass.length ? pass : dataRows;   // a filter that matched nothing is no evidence of an empty column
      for (var c = 0; c < ncols; c++) {
        if (hasClass(heads[c], 'estate-keep')) continue;
        if (!judged.some(function (r) { var x = read.rows[r.key]; return x && x.f[c]; })) gone.push(c);
      }
      if (gone.length >= ncols) gone = [];
    }
    // ---- the numbers (estate-format, data-decimals) and the sums (estate-sum). Read from the pass — the author's text —
    // and written as the cell's children only when they are text; a component-drawn cell is read, never rewritten: its
    // value is written as data-raw alone. The plain copy and the export read data-raw.
    var edits = {};   // 'b:'+key or 'f:'+key -> { cell index: { raw, text } }
    // A table with no header row still formats under a table-level estate-format: its columns are counted from the
    // widest body row (estate-table.md, estate-format).
    var fcols = ncols || (hasClass(table, 'estate-format')
      ? m.body.reduce(function (n, r) { return Math.max(n, r.cells.reduce(function (a, c) { return a + spanOf(c); }, 0)); }, 0) : 0);
    if (fresh && fcols) {
      var startsOf = function (r) { var a0 = 0; return r.cells.map(function (c) { var s0 = a0; a0 += spanOf(c); return s0; }); };
      var indexAt = function (r, col) { var st = startsOf(r); for (var i = 0; i < r.cells.length; i++) if (st[i] === col && spanOf(r.cells[i]) === 1) return i; return -1; };
      var readOf = function (r, kind) { return kind === 'f' ? (read.foot && read.foot[r.key]) : read.rows[r.key]; };
      var textIn = function (r, kind, i) { var x = readOf(r, kind); return i >= 0 && x ? (x.t[i] || '') : ''; };
      var isSumCell = function (r, i) { return totalRow(r) && hasClass(r.cells[i], 'estate-sum'); };
      var edit = function (kind, r, i, e) { var k = kind + ':' + r.key; (edits[k] = edits[k] || {})[i] = e; };
      var bodyAndFoot = m.body.map(function (r) { return ['b', r]; }).concat(m.foot.map(function (r) { return ['f', r]; }));
      var fmtAll = hasClass(table, 'estate-format'), fmtCols = [];
      for (var fc = 0; fc < fcols; fc++) {
        var th = heads[fc];
        if (th && kindOfEl(th)) continue;
        if (th && hasClass(th, 'estate-format')) { fmtCols.push(fc); continue; }
        if (!fmtAll) continue;
        var colAt = fc;
        var values = dataRows.map(function (r) { return classify(textIn(r, 'b', indexAt(r, colAt))); });
        if (columnType(values) === 'num') fmtCols.push(fc);
      }
      var decimalsFor = function (c) {
        var d = heads[c] ? propsOf(heads[c])['data-decimals'] : null;
        if (d == null) d = tp['data-decimals'];
        if (d != null && /^\d+$/.test(String(d))) return +d;
        var most = 0;
        bodyAndFoot.forEach(function (x) { var i = indexAt(x[1], c); if (i >= 0 && !isSumCell(x[1], i)) most = Math.max(most, decimalsOf(textIn(x[1], x[0], i))); });
        return most;
      };
      fmtCols.forEach(function (c) {
        var decimals = decimalsFor(c);
        bodyAndFoot.forEach(function (x) {
          var r = x[1], i = indexAt(r, c);
          if (groupRow(r) || i < 0 || isSumCell(r, i)) return;
          var rd = readOf(r, x[0]);
          if (!rd || rd.ctl[i] || propsOf(r.cells[i])['data-raw'] != null) return;   // a form control, or the author's data-raw: never touched
          var raw = tidy(rd.t[i] || ''), formatted = formatNumber(raw, decimals);
          if (formatted !== null) edit(x[0], r, i, { raw: raw, text: formatted });
        });
      });
      bodyAndFoot.forEach(function (x) {
        var r = x[1];
        if (!totalRow(r)) return;
        r.cells.forEach(function (cell, i) {
          if (!hasClass(cell, 'estate-sum')) return;
          var col = startsOf(r)[i], values = [], most = 0;
          pass.forEach(function (row) {
            var j = indexAt(row, col); if (j < 0) return;
            var t = tidy(textIn(row, 'b', j)), n = t === '' || asPhone(t) !== null || asDate(t) !== null || /^0\d/.test(t) ? null : asNumber(t);
            if (n === null) return;
            values.push(n); most = Math.max(most, decimalsOf(t));
          });
          var decimals = fmtCols.indexOf(col) !== -1 ? decimalsFor(col) : most, scale = Math.pow(10, decimals);
          var sum = values.reduce(function (acc, n) { return acc + Math.round(n * scale); }, 0) / scale;
          edit(x[0], r, i, { raw: (sum < 0 ? '-' : '') + fixedHalfUp(Math.abs(sum), decimals), text: (sum < 0 ? '-' : '') + groupNumber(Math.abs(sum), decimals) });
        });
      });
    }
    var textChildren = function (ch) { var k = React.Children.toArray(ch); return k.every(function (x) { return typeof x === 'string' || typeof x === 'number'; }); };

    function cellsOut(r, kind) {
      var ed = edits[(kind || 'b') + ':' + r.key];
      var focusable = kind !== 'h' && r.cells.some(function (c) { var q = propsOf(c); return (q['data-href'] != null || q['data-peek'] != null) && q.tabIndex == null; });
      var pinsHere = pins.length > 1 && r.cells.some(function (c) { return hasClass(c, 'estate-pin'); });
      if (!drop && !ed && !focusable && !pinsHere) return null;
      var starts0 = (function () { var a0 = 0; return r.cells.map(function (c) { var s0 = a0; a0 += spanOf(c); return s0; }); })();
      var straight = r.cells.length === ncols && r.cells.every(function (x) { return spanOf(x) === 1; });
      var width = r.cells.reduce(function (n, x) { return n + spanOf(x); }, 0), atCol = 0;
      return r.cells.map(function (cell, ci) {
        var span = spanOf(cell), add = {};
        if (drop) {
          add['data-estate-span'] = String(span);
          if (gone.length && straight) { if (gone.indexOf(atCol) !== -1) add.hidden = true; }
          else if (gone.length && width === ncols) {
            var lost = 0;
            for (var k = atCol; k < atCol + span; k++) if (gone.indexOf(k) !== -1) lost++;
            if (lost === span) add.hidden = true; else if (lost) add.colSpan = span - lost;
          }
        }
        atCol += span;
        var q = propsOf(cell);
        // Every data-href and data-peek cell is in the focus order, so a keyboard reaches it.
        if (kind !== 'h' && (q['data-href'] != null || q['data-peek'] != null) && q.tabIndex == null) add.tabIndex = 0;
        if (pinsHere && hasClass(cell, 'estate-pin') && span === 1 && pinLeft(starts0[ci])) add.style = Object.assign({}, q.style, { left: pinLeft(starts0[ci]) });
        var e = ed && ed[ci];
        if (e) {
          add['data-raw'] = e.raw;
          if (textChildren(propsOf(cell).children)) return React.cloneElement(cell, add, e.text);
        }
        return React.cloneElement(cell, add);
      });
    }
    function rowOut(r, extra, kind) {
      var cs = cellsOut(r, kind);
      return cs ? React.cloneElement(r.el, extra || null, cs) : (extra ? React.cloneElement(r.el, extra) : r.el);
    }

    // ---- the reader's widths (estate-resize), remembered under data-store; and the pinned columns' offsets (estate-pin),
    // measured after each render and written back as state
    var resizeOn = hasClass(table, 'estate-resize') && ncols > 0;
    var widths = Object.assign({}, choice.loaded && choice.store && choice.store.widths, choice.widths);
    function startDrag(e, i) {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      dragging.current = true;
      var th = nd.heads[i], startX = e.clientX, startW = th.getBoundingClientRect().width, min = parseFloat(getComputedStyle(th).fontSize) * 2 || 16, last = startW;
      var move = function (ev) { last = Math.max(min, startW + ev.clientX - startX); choose(ti, function (x) { return Object.assign({}, x, { widths: swap(x.widths || {}, i, last) }); }); };
      var up = function () {
        document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
        var key = tp['data-store'];
        if (key) choose(ti, function (x) {
          var rec = Object.assign({}, x.store), w = Object.assign({}, rec.widths); w[i] = Math.round(last); rec.widths = w;
          writeStore(key, rec); return Object.assign({}, x, { store: rec });
        });
        setTimeout(function () { dragging.current = false; }, 0);   // the release's click comes first
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    }
    var pins = [];
    heads.forEach(function (th, i) { if (hasClass(th, 'estate-pin')) pins.push(i); });
    var placed = pinned[ti] || {};
    function pinLeft(col) { return pins.length > 1 && pins.indexOf(col) > 0 && placed[col] != null ? placed[col] + 'px' : null; }
    if (pins.length > 1) pinWatch.push([ti, pins]);

    // ---- the header row: each sortable header carries the state the script writes, and the mark
    var headOut = m.head.map(function (r) {
      if (r !== headRow) return rowOut(r, null, 'h');
      var cs = cellsOut(r, 'h') || r.cells;
      var hcells = cs.map(function (cell, i) {
        var p = propsOf(cell), filtering = !!tests[i];
        var cls = function (extra) { var x = (p.className ? p.className + ' ' : '') + extra.filter(Boolean).join(' '); return x.trim(); };
        var headRef = function (node) { if (node) nd.heads[i] = node; };
        // The reader's width (estate-resize) and a later pinned column's offset, merged into the author's style.
        var style = p.style, width = resizeOn && widths[i] > 0 ? widths[i] + 'px' : null, left = pinLeft(i);
        if (width || left) style = Object.assign({}, p.style, width ? { width: width } : null, left ? { left: left } : null);
        var handle = resizeOn && label(i) ? h('span', {
          key: 'estate-table-resize-handle', className: 'estate-table-resize-handle', 'aria-hidden': 'true',
          onPointerDown: function (e) { startDrag(e, i); }, onClick: function (e) { e.stopPropagation(); },
          ref: tipRef('resize:' + ti + ':' + i, 'Drag to make the column wider or narrower')
        }) : null;
        if (!sortable(i)) {
          if (!filtering && !style && !handle) return React.cloneElement(cell, { ref: compose(refOf(cell), headRef) });
          return React.cloneElement(cell, { className: filtering ? cls(['estate-filtered']) : p.className, style: style, ref: compose(refOf(cell), headRef) }, p.children, handle);
        }
        var on = null;
        effective.forEach(function (k) { if (k.i === i) on = k.d; });
        var authorTitle = propsOf(heads[i]).title || '';
        var go = function (shift) {
          choose(ti, function (c) {
            var cur = c.list;
            return Object.assign({}, c, { sorted: true, list: shift ? nextShift(cur.length ? cur : opening, i) : nextPlain(opening, cur, i) });
          });
        };
        return React.cloneElement(cell, {
          className: cls(['estate-sortable', filtering && 'estate-filtered']),
          tabIndex: 0,
          title: undefined,
          'aria-sort': on ? (on === 'asc' ? 'ascending' : 'descending') : 'none',
          'data-estate-dir': on || 'none',
          'data-estate-title': authorTitle,
          style: style,
          // A drag's release lands a click on the header (the pointer left the handle); a drag never sorts.
          onClick: both(p.onClick, function (e) { if ((e.target.closest && e.target.closest('.estate-table-resize-handle')) || dragging.current) return; go(e.shiftKey); }),
          onKeyDown: both(p.onKeyDown, function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e.shiftKey); } }),
          ref: compose(compose(refOf(cell), headRef), tipRef('th:' + ti + ':' + i, headTip(authorTitle, on || 'none')))
        }, p.children, h('span', { key: 'estate-sort-mark', className: 'estate-sort-mark', 'aria-hidden': 'true' }), handle);
      });
      return React.cloneElement(r.el, { ref: compose(refOf(r.el), function (node) { nd.head = node; }) }, hcells);
    });
    // The row of column boxes, under the headers: one box per labelled column; a column with no heading gets none.
    if (colsOn) {
      headOut.push(h('tr', { key: 'estate-table-filter-row', className: 'estate-table-filter-row', hidden: !colsShown }, heads.map(function (th, c) {
        var name = label(c), pinned = hasClass(th, 'estate-pin');
        var pinStyle = pinned && pinLeft(c) ? { left: pinLeft(c) } : undefined;
        if (!name) return h('td', { key: c, className: pinned ? 'estate-pin' : undefined, style: pinStyle });
        var vals = [], listId = idBase + '-' + ti + '-' + c;
        if (!numeric[c] && fresh) {
          vals = dataRows.map(function (r) { return textAt(r, c); }).filter(Boolean)
            .filter(function (v, k, a) { return a.indexOf(v) === k; }).sort();
        }
        var offered = vals.length > 1 && vals.length <= 100;
        return h('td', { key: c, className: pinned ? 'estate-pin' : undefined, style: pinStyle },
          numeric[c] ? null : h('datalist', { id: listId }, offered ? vals.map(function (v) { return h('option', { key: v, value: v }); }) : null),
          h('input', {
            type: 'text', size: 1, className: 'estate-filter-col-box', placeholder: name, 'aria-label': 'Filter by ' + name,
            list: offered ? listId : undefined, value: String(choice.cols[c] || ''),
            onChange: function (e) { var v = e.target.value; choose(ti, function (x) { return Object.assign({}, x, { cols: swap(x.cols, c, v), at: 0 }); }); },
            ref: tipRef('col:' + ti + ':' + c, numeric[c] ? 'Filter — text, or >100, <=50, =50, 100..500' : 'Filter — any part of the value')
          }));
      })));
    }

    // ---- the body: the rows shown, in the order shown; each row numbered by its place in the author's order
    var authorIndex = {};
    m.body.forEach(function (r, n) { authorIndex[r.key] = n; });
    // A table any of whose rows holds a form control keeps every row in the document, the unshown ones hidden, so a
    // field keeps what was typed across pages and filters, and every field submits.
    var keepAll = !!(known && known.controls);
    var bodyOut = ordered.filter(function (r) { return keepAll || shown[r.key]; }).map(function (r) {
      var extra = {
        'data-estate-row': String(authorIndex[r.key]),
        ref: compose(refOf(r.el), function (node) { if (node) nd.rows.set(r.key, node); })
      };
      if (keepAll) extra.hidden = !shown[r.key];
      return rowOut(r, extra);
    });
    // The footer's totals no longer sum what is shown either.
    var footRef = function (r) { return compose(refOf(r.el), function (node) { if (node) nd.foot.set(r.key, node); }); };
    var keepFoot = hasClass(table, 'estate-keep-foot');   // the author keeps the footer under a filter
    var footOut = m.foot.map(function (r) { return rowOut(r, live && !keepFoot && !hasSum(r) ? { hidden: true, ref: footRef(r) } : { ref: footRef(r) }, 'f'); });

    // ---- the copy and the export: built once there are rows; each press renders every filtered row (the press pass),
    // reads them from the document with the core's builders, and returns to the page — one task, no paint between
    var fb = feedback[ti] || {};
    var mark = function (what, state, tipText) {
      setFeedback(function (prev) { return swap(prev, ti, Object.assign({}, prev[ti], swap({}, what, state))); });
      if (state === 'ok' || state === 'fail') setTimeout(function () { setFeedback(function (prev) { return swap(prev, ti, Object.assign({}, prev[ti], swap({}, what, null))); }); }, 1200);
    };
    function press(build) {
      flushSync(function () { setPressing(ti); });
      try {
        var node = nd.table, rows = tp['data-source'] ? null
          : kids(node.tBodies[0], ['TR']).filter(function (tr) { return !tr.hidden && !isGroupRow(tr) && !isTotalRow(tr); });
        return build(node, rows);
      } finally { flushSync(function () { setPressing(null); }); }
    }
    var buttons = [];
    if (hasClass(table, 'estate-copy') && hadRows && fresh) {
      var copyTip = fb.copy === 'ok' ? 'Copied' : fb.copy === 'fail' ? 'Copy failed — the browser refused the clipboard' : COPY_TIP;
      buttons.push(h('button', {
        key: 'estate-table-copy-' + ti, type: 'button', 'aria-label': COPY_TIP,
        className: 'estate-table-copy' + (fb.copy === 'ok' ? ' estate-copied' : fb.copy === 'fail' ? ' estate-copy-failed' : ''),
        onClick: function () {
          var got;
          try { got = press(function (node, rows) { return { html: styledHtml(bare(node, rows)), text: tsv(bare(node, rows)) }; }); }
          catch (e) { mark('copy', 'fail'); return; }
          toClipboard(got.html, got.text).then(function () { mark('copy', 'ok'); }, function () { mark('copy', 'fail'); });
        },
        ref: tipRef('copy:' + ti, copyTip)
      }));
    }
    // estate-copy-markup: the same table as its HTML, as text (the core's markupOf) — after the copy button.
    if (hasClass(table, 'estate-copy-markup') && hadRows && fresh) {
      var markupTip = fb.markup === 'ok' ? 'Copied' : fb.markup === 'fail' ? 'Copy failed — the browser refused the clipboard' : MARKUP_TIP;
      buttons.push(h('button', {
        key: 'estate-table-markup-' + ti, type: 'button', 'aria-label': MARKUP_TIP,
        className: 'estate-table-markup' + (fb.markup === 'ok' ? ' estate-copied' : fb.markup === 'fail' ? ' estate-copy-failed' : ''),
        onClick: function () {
          var text;
          try { text = press(function (node, rows) { return markupOf(bare(node, rows)); }); }
          catch (e) { mark('markup', 'fail'); return; }
          textToClipboard(text).then(function () { mark('markup', 'ok'); }, function () { mark('markup', 'fail'); });
        },
        ref: tipRef('markup:' + ti, markupTip)
      }));
    }
    if (hasClass(table, 'estate-excel') && hadRows && fresh) {
      var href = tp['data-excel-href'];
      if (href) {
        var title = tp['data-excel-title'] || 'Download the workbook';
        buttons.push(h('a', { key: 'estate-table-excel-' + ti, className: 'estate-table-excel', href: href, 'aria-label': title, ref: tipRef('excel:' + ti, title) }));
      } else if (writerOf()) {
        var exTip = fb.excel === 'ok' ? 'Written' : fb.excel === 'fail' ? 'The workbook could not be written' : EXCEL_TIP;
        buttons.push(h('button', {
          key: 'estate-table-excel-' + ti, type: 'button', 'aria-label': EXCEL_TIP,
          className: 'estate-table-excel' + (fb.busy ? ' estate-busy' : '') + (fb.excel === 'ok' ? ' estate-copied' : fb.excel === 'fail' ? ' estate-copy-failed' : ''),
          onClick: function () {
            mark('busy', true);
            var done;
            try { done = press(function (node, rows) { return writeWorkbook(node, null, rows); }); } catch (e) { done = Promise.reject(e); }
            done.then(function () { mark('excel', 'ok'); }, function () { mark('excel', 'fail'); }).then(function () { mark('busy', false); });
          },
          ref: tipRef('excel:' + ti, exTip)
        }));
      }
    }
    // The buttons ride what names the whole table: the box's band (its actions, after a leading estate-new), else the
    // caption, else the table's own bar.
    var capIndex = -1;
    m.parts.forEach(function (p, i) { if (capIndex < 0 && isHost(p, ['caption'])) capIndex = i; });
    var where = !buttons.length ? null : boxOwn && ctx.hasBand ? 'band' : capIndex >= 0 ? 'caption' : 'bar';
    if (where === 'band') ctx.buttons = buttons;

    var parts = m.parts.map(function (p, i) {
      if (i === capIndex && where === 'caption') return React.cloneElement(p, null, propsOf(p).children, buttons);
      if (i === m.thead) return React.cloneElement(p, null, headOut);
      if (i === m.tbody) return React.cloneElement(p, null, bodyOut);
      if (i === m.tfoot) return React.cloneElement(p, null, footOut);
      return p;
    });
    var tableProps = { 'data-estate-on': 'react', ref: compose(refOf(table), function (node) { nd.table = node; }) };
    // A cell that goes somewhere (data-href): a click opens it in place, a Ctrl- or Cmd-click or a middle click a new
    // tab, Enter with focus on the cell; a control inside the cell is its own. A cell that peeks (data-peek): the
    // module's one card, on hover or focus.
    var anyCell = function (name) { return m.body.some(function (r) { return r.cells.some(function (c) { return propsOf(c)[name] != null; }); }); };
    if (anyCell('data-href')) {
      var hrefCell = function (e) {
        var td = e.target.closest && e.target.closest('td[data-href]');
        if (!td || td.closest('table') !== nd.table) return null;
        if (e.target.closest('a, button, input, select, textarea, label')) return null;
        return td;
      };
      // The page is told first: a cancelable estate:open on the cell (detail: href, newTab); a page that cancels it opens
      // the address itself.
      var openHref = function (td, newTab) {
        var href = td.getAttribute('data-href');
        var told = new CustomEvent('estate:open', { bubbles: true, cancelable: true, detail: { href: href, newTab: !!newTab } });
        if (!td.dispatchEvent(told)) return;
        if (newTab) window.open(href, '_blank'); else window.location.assign(href);
      };
      tableProps.onClick = both(tp.onClick, function (e) { var td = hrefCell(e); if (td) { e.preventDefault(); openHref(td, e.ctrlKey || e.metaKey); } });
      tableProps.onAuxClick = both(tp.onAuxClick, function (e) { var td = hrefCell(e); if (td && e.button === 1) { e.preventDefault(); openHref(td, true); } });
      tableProps.onKeyDown = both(tp.onKeyDown, function (e) {
        if (e.key !== 'Enter') return;
        var td = e.target.closest && e.target.closest('td[data-href]');
        if (td && td === e.target && td.closest('table') === nd.table) { e.preventDefault(); openHref(td, false); }
      });
    }
    // data-peek on any element inside the table — a cell, a header, or an element in one; such an
    // element that is not a cell is put in the focus order by its author (tabIndex), as React owns its props.
    if (peekDeep(table)) {
      var peekCell = function (e) { var el = e.target.closest && e.target.closest('[data-peek]'); return el && el.closest('table') === nd.table ? el : null; };
      tableProps.onPointerOver = both(tp.onPointerOver, function (e) { var td = peekCell(e); if (td && td !== peekShown) showPeek(td); });
      tableProps.onPointerOut = both(tp.onPointerOut, function (e) { var td = peekCell(e); if (td && !(e.relatedTarget && td.contains(e.relatedTarget))) hidePeek(); });
      tableProps.onFocus = both(tp.onFocus, function (e) { var td = peekCell(e); if (td) showPeek(td); });
      tableProps.onBlur = both(tp.onBlur, function (e) { if (peekCell(e)) hidePeek(); });
    }
    if (boxOwn) ctx.ownOwned = true;
    if (sortOn && (opening.length || choice.sorted)) tableProps['data-estate-sort'] = serialize(list);   // once a sort has been applied, as the plain script writes it
    if (pageOn && fresh) tableProps['data-estate-page'] = (at + 1) + '/' + pages;
    var out = React.cloneElement(table, tableProps, parts);

    // ---- the pager, in the author's footer (estate-table-footer, or estate-table-note under a plain table) or one made
    var loaded = tp['data-total'];
    if (pageOn) {
      var ofLoadedP = loaded != null ? total + ' loaded of ' + loaded : '';
      var a1 = pass.length ? at * size + 1 : 0, b1 = Math.min(pass.length, (at + 1) * size);
      var pcount = !fresh ? '' : pass.length ? a1 + '–' + b1 + ' of ' + (loaded != null ? ofLoadedP : pass.length) + ' · page ' + (at + 1) + ' of ' + pages : '0 rows';
      var turn = function (n) { choose(ti, function (x) { return Object.assign({}, x, { at: n }); }); };
      var pager = h('span', { key: 'estate-table-pager-' + ti, className: 'estate-table-pager' },
        h('select', {
          key: 'size', className: 'estate-table-page-size', 'aria-label': 'Rows per page', value: String(size),
          onChange: function (e) {
            var n = +e.target.value, key = tp['data-store'];
            choose(ti, function (x) {
              var next = Object.assign({}, x, { size: n, at: 0 });
              if (key) { next.store = Object.assign({}, x.store, { size: n }); writeStore(key, next.store); }
              return next;
            });
          },
          ref: tipRef('size:' + ti, 'Rows per page')
        }, sizes.map(function (n) { return h('option', { key: n, value: String(n) }, String(n)); })),
        h('button', { key: 'prev', type: 'button', className: 'estate-table-page-prev', 'aria-label': 'Previous page', disabled: at === 0,
                      onClick: function () { if (at > 0) turn(at - 1); }, ref: tipRef('prev:' + ti, 'Previous page') }),
        h('span', { key: 'count', className: 'estate-table-page-count' }, pcount),
        h('button', { key: 'next', type: 'button', className: 'estate-table-page-next', 'aria-label': 'Next page', disabled: at >= pages - 1,
                      onClick: function () { turn(at + 1); }, ref: tipRef('next:' + ti, 'Next page') }));
      if (boxOwn) ctx.pager = pager; else ctx.notePager = pager;
    }

    // ---- the table's bar: the bar's box, the column boxes' toggle, "N of M shown" — inside the box between its band
    // (or toolbar) and the scroller, else just before the table
    var barOn = filterOn || colsOn || loaded != null || where === 'bar';
    if (!barOn) return out;
    var ofLoaded = loaded != null ? total + ' loaded of ' + loaded : '';
    var count = fresh ? (live ? pass.length + ' of ' + total + ' shown' + (loaded != null ? ' · ' + ofLoaded : '') : ofLoaded) : '';
    var bar = h('div', { key: 'estate-table-filter-' + ti, className: 'estate-table-filter' },
      filterOn ? h('input', {
        key: 'box', type: 'search', className: 'estate-table-filter-box', placeholder: 'Filter…', 'aria-label': 'Filter the rows of this table',
        value: String(choice.words || ''),
        onChange: function (e) { var v = e.target.value; choose(ti, function (x) { return Object.assign({}, x, { words: v, at: 0 }); }); },
        ref: tipRef('bar:' + ti, 'Every word typed must appear somewhere in the row')
      }) : null,
      colsOn ? h('button', {
        key: 'toggle', type: 'button', className: 'estate-table-cols-toggle', 'aria-label': 'Show or hide the filter box under each column (f while in the table)',
        onClick: toggleColumns, ref: tipRef('tog:' + ti, 'Show or hide the filter box under each column (f while in the table)')
      }) : null,
      filterOn || colsOn || loaded != null ? h('span', { key: 'count', className: 'estate-table-filter-count' }, count) : null,
      where === 'bar' ? buttons : null);
    if (boxOwn && ctx.inScroll) { ctx.bar = bar; return out; }
    return [bar, out];
  }

  // The tree as given, every table in it owned; a component's inside is its own and is left alone. A list of siblings
  // is walked in one place, so a part placed beside a table — the bar before it, the pager in the note after it, the
  // box's footer — lands among the author's elements.
  function walkList(list, ctx, isBox) {
    var out = [], changed = false, kids = flat(list);
    for (var i = 0; i < kids.length; i++) {
      var c = kids[i];
      if (isBox) ctx.inScroll = hasClass(c, 'estate-table-scroll');
      var w = walk(c, ctx);
      if (isBox && ctx.bar) { out.push(ctx.bar); ctx.bar = null; changed = true; }
      if (Array.isArray(w)) { w.forEach(function (x) { out.push(x); }); changed = true; } else { if (w !== c) changed = true; out.push(w); }
      if (ctx.notePager) {   // a plain table's pager: in the author's note right after it, else in one made there
        var p = ctx.notePager, nx = kids[i + 1];
        ctx.notePager = null; changed = true;
        if (nx && hasClass(nx, 'estate-table-note')) { out.push(React.cloneElement(nx, null, propsOf(nx).children, p)); i++; }
        else out.push(h('div', { key: 'estate-table-note-' + p.key, className: 'estate-table-note' }, p));
      }
    }
    if (isBox && ctx.buttons) {   // the copy and Excel buttons in the band's actions, after a leading estate-new
      var bs = ctx.buttons, bi = -1;
      ctx.buttons = null; changed = true;
      out.forEach(function (x, k) { if (bi < 0 && hasClass(x, 'estate-table-title')) bi = k; });
      var band = out[bi], bk = flat(propsOf(band).children), ai = -1;
      bk.forEach(function (x, k) { if (ai < 0 && hasClass(x, 'estate-table-actions')) ai = k; });
      if (ai >= 0) {
        var ak = flat(propsOf(bk[ai]).children), lead = ak.length && hasClass(ak[0], 'estate-new') ? 1 : 0;
        bk[ai] = React.cloneElement(bk[ai], null, ak.slice(0, lead).concat(bs, ak.slice(lead)));
      } else bk.push(h('div', { key: 'estate-table-actions', className: 'estate-table-actions' }, bs));
      out[bi] = React.cloneElement(band, null, bk);
    }
    if (isBox && ctx.pager) {   // the box's pager: in the author's footer, else in one made at the box's end
      var pg = ctx.pager, f = -1;
      ctx.pager = null; changed = true;
      out.forEach(function (x, k) { if (hasClass(x, 'estate-table-footer')) f = k; });
      if (f >= 0) out[f] = React.cloneElement(out[f], null, propsOf(out[f]).children, pg);
      else out.push(h('div', { key: 'estate-table-footer-' + pg.key, className: 'estate-table-footer' }, pg));
    }
    return { out: out, changed: changed };
  }
  function walk(node, ctx) {
    if (!isHost(node)) return node;
    if (node.type === 'table') return own(node, ctx);
    var kidsIn = node.props.children;
    if (kidsIn == null || typeof kidsIn === 'string' || typeof kidsIn === 'number') return node;
    var isBox = hasClass(node, 'estate-table-box') && !ctx.box;
    var hasBand = isBox && flat(kidsIn).some(function (c) { return hasClass(c, 'estate-table-title'); });
    var my = isBox ? { box: node, ownTi: null, inScroll: false, bar: null, pager: null, notePager: null, buttons: null, hasBand: hasBand, ownOwned: false } : ctx;
    var r = walkList(kidsIn, my, isBox);
    // The box's height (estate-sticky with data-rows or data-height), once its own table is this renderer's.
    var bp = propsOf(node), sticky = null;
    if (isBox && my.ownOwned && hasClass(node, 'estate-sticky')) {
      if (bp['data-height']) sticky = String(bp['data-height']);
      else if (bp['data-rows'] != null && /^\d+$/.test(String(bp['data-rows']))) sticky = 'calc((' + bp['data-rows'] + ' + 1) * var(--estate-table-row-h))';
    }
    if (sticky) return React.cloneElement(node, { style: Object.assign({}, bp.style, { '--estate-table-sticky-h': sticky }) }, r.out);
    return r.changed ? React.cloneElement(node, null, r.out) : node;
  }
  var tree = walkList(props.children, { box: null, ownTi: null, inScroll: false, bar: null, pager: null, notePager: null }, false).out;

  // The reading pass: the rows were rendered in the author's order with nothing hidden; read each one's cells from the
  // document with the core's readers and render again — before the browser paints. The first read also applies what
  // the reader chose before (the stored choices), so it is in the first painted frame and after hydration.
  React.useLayoutEffect(function () {
    if (!pending.length) return;
    var next = {}, loads = {};
    pending.forEach(function (p) {
      var nd = nodesOf(p.ti), rows = {};
      p.keys.forEach(function (k) {
        var tr = nd.rows.get(k), cs = tr ? cellNodes(tr) : [];
        rows[k] = { v: cs.map(function (td) { var o = td.getAttribute('data-sort'); return o !== null ? o : textOf(td); }),
                    t: cs.map(textOf), f: cs.map(filled), ctl: cs.map(function (td) { return td.querySelector(CONTROLS_SEL) !== null; }) };
      });
      var heads = nd.head ? cellNodes(nd.head).filter(function (th) { return !th.closest('.estate-table-filter-row'); }).map(function (th) { return { label: labelOf(th) }; }) : [];
      var prev = reads[p.ti];
      var controls = p.keys.some(function (k) { var tr = nd.rows.get(k); return !!tr && tr.querySelector(CONTROLS_SEL) !== null; });
      var foot = {};
      (p.footKeys || []).forEach(function (k) { var tr = nd.foot.get(k), cs = tr ? cellNodes(tr) : []; foot[k] = { t: cs.map(textOf), ctl: cs.map(function (td) { return td.querySelector(CONTROLS_SEL) !== null; }) }; });
      next[p.ti] = { sig: p.sig, rows: rows, foot: foot, heads: heads, hadRows: !!(prev && prev.hadRows) || p.keys.length > 0, n: (prev ? prev.n : 0) + 1, controls: controls };
      var c = choices[p.ti];
      if (!c || !c.loaded) {
        var key = propsOf(p.table)['data-store'];
        loads[p.ti] = { store: key ? readStore(key) : null };
      }
    });
    setReads(function (prev) { return Object.assign({}, prev, next); });
    if (Object.keys(loads).length) {
      setChoices(function (prev) {
        var out = Object.assign({}, prev);
        Object.keys(loads).forEach(function (ti) { out[ti] = Object.assign({ list: [], words: '', cols: {} }, prev[ti], { loaded: true, store: loads[ti].store }); });
        return out;
      });
    }
  });

  // What was shown, for the next sort's ties; the tooltips, each set when its text changed (a header re-tipped on
  // every sort, as the plain script does); the page-wide listeners' map; estate:filtered after a pass that changed
  // what it says; and the one warning this renderer owns.
  React.useLayoutEffect(function () {
    Object.keys(order).forEach(function (ti) { shownOrder.current[ti] = order[ti]; });
    tips.forEach(function (t) {
      var node = tipNodes.current[t[0]];
      if (!node) return;
      if (tipped.current && tipped.current.get(node) === t[1]) return;
      (Estate.tooltip || setTitle)(node, t[1]);
      if (tipped.current) tipped.current.set(node, t[1]);
    });
    tableFns.forEach(function (f) { var node = nodesOf(f[0]).table; if (node && ownedTables) ownedTables.set(node, f[1]); });
    // The pinned columns' offsets: each later pinned column placed after the measured widths of the pinned columns
    // before it; measured after every render (a resize of the table or the window renders again).
    var moved = {}, anyMoved = false;
    pinWatch.forEach(function (w) {
      var nd = nodesOf(w[0]), left = 0, out = {};
      w[1].forEach(function (col, k) {
        if (k > 0) out[col] = Math.round(left * 10) / 10;
        var th = nd.heads[col];
        left += th ? th.getBoundingClientRect().width : 0;
      });
      var was = pinned[w[0]] || {};
      if (Object.keys(out).some(function (c) { return was[c] !== out[c]; })) { moved[w[0]] = out; anyMoved = true; }
      if (nd.table && typeof ResizeObserver === 'function' && !nd.pinWatch) {
        nd.pinWatch = new ResizeObserver(function () { bump(function (n) { return n + 1; }); });
        nd.pinWatch.observe(nd.table);
      }
    });
    if (anyMoved) setPinned(function (prev) { return Object.assign({}, prev, moved); });
    tellFiltered.forEach(function (f) {
      var node = nodesOf(f[0]).table;
      if (!node || announced.current[f[0]] === f[2]) return;
      announced.current[f[0]] = f[2];
      node.dispatchEvent(new CustomEvent('estate:filtered', { bubbles: true, detail: f[1] }));
      if (f[3]) node.dispatchEvent(new CustomEvent('estate:paged', { bubbles: true, detail: f[3] }));
    });
    bad.forEach(function (b) {
      var key = b[0] + ':' + b[1];
      if (warned.current[key]) return;
      warned.current[key] = true;
      if (typeof console !== 'undefined') console.warn('estate-table-react: ' + b[1] + ' is rendered as given, undecorated — ' + b[2] + ' (write its rows and cells as elements, or keep the plain script for it)');
    });
  });

  return h(React.Fragment, null, tree);
}

// Every tooltip the renderer sets goes through here, so a page may draw tooltips its own way: the same signature as
// the plain script's EstateTable.tooltip, called on the same parts. Set it once, before the tables render.
Estate.tooltip = setTitle;
