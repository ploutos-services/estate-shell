/* estate-print — the three corners of a printed sheet that a stylesheet cannot know.
 *
 * Contract and reasoning: estate-print.md, beside this file. Published at
 * print/estate-print.js under the CDN's estate/ folder, unversioned. On the browser's beforeprint it reads
 * the page and writes an @page rule whose margin boxes carry, as text: the tenant and the page's title (top
 * left), the page's address (top right), and when and by whom it was printed (bottom left). The bottom
 * right, Page N of M, is estate-print.css's. The rule is removed on afterprint.
 *
 * A table that cannot fit a portrait sheet even at its narrowest (every line that may wrap wrapped) turns
 * the whole printout landscape; every other printout stays portrait.
 */
(function () {
  'use strict'

  var ID = 'estate-print-corners'
  var BOX = 'font-family: system-ui, sans-serif; font-size: 8pt; color: rgb(71 85 105);'

  function text (sel) {
    var el = document.querySelector(sel)
    return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''
  }

  // A CSS string: backslash, double quote and line breaks escaped, so nothing on the page can end it.
  function quoted (s) {
    return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ') + '"'
  }

  function corners () {
    var tenant = text('.estate-bar-context') || text('.estate-bar-app')
    var title = text('h1') || document.title
    var bar = document.querySelector('.estate-bar')
    var who = bar ? (bar.getAttribute('data-estate-print-who') || '').trim() : ''
    var when = new Date().toLocaleString('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    })
    var left = [tenant, title].filter(Boolean).join(' \u00b7 ')
    var printed = 'Printed ' + when + (who ? ' by ' + who : '')
    return '@page {' +
      ' @top-left { content: ' + quoted(left) + '; ' + BOX + ' }' +
      ' @top-right { content: ' + quoted(location.href) + '; ' + BOX + ' }' +
      ' @bottom-left { content: ' + quoted(printed) + '; ' + BOX + ' } }'
  }

  // The sheet's printable width: A4 portrait less estate-print.css's 15mm margins either side.
  var PORTRAIT = '180mm'

  function tooWide () {
    var probe = document.createElement('div')
    probe.style.cssText = 'position:absolute;visibility:hidden;width:' + PORTRAIT
    document.body.appendChild(probe)
    var sheet = probe.getBoundingClientRect().width
    probe.remove()
    var tables = document.querySelectorAll('.estate-table')
    for (var i = 0; i < tables.length; i++) {
      var t = tables[i]
      if (!t.getClientRects().length) continue   // not drawn
      var was = t.style.width
      t.style.width = 'min-content'
      var narrowest = t.getBoundingClientRect().width
      t.style.width = was
      if (narrowest > sheet) return true
    }
    return false
  }

  window.addEventListener('beforeprint', function () {
    var style = document.getElementById(ID)
    if (!style) {
      style = document.createElement('style')
      style.id = ID
      document.head.appendChild(style)
    }
    style.textContent = corners() + (tooWide() ? ' @page { size: landscape; }' : '')
  })

  window.addEventListener('afterprint', function () {
    var style = document.getElementById(ID)
    if (style) style.remove()
  })
})()
