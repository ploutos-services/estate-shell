/* SPDX-License-Identifier: Apache-2.0
 * Copyright 2026 Ploutos Services LLC */
/* estate-save — every drawing on a page can be saved as a PNG or an SVG file.
 *
 * A drawing is an <svg role="img"> at least 200 by 100 pixels, not inside a link or a button, and not marked
 * data-estate-save="no". The copy is made in the reader's browser and sent nowhere: a look that comes from the page
 * is written into it, scripts and event handlers are left out, pictures are written in, and the colour behind the
 * drawing is painted under it. The name is data-estate-save-name, else the nearest title above, else the page's
 * title, with the day.
 */
(function () {
  'use strict'

  var NS = 'http://www.w3.org/2000/svg'
  var XLINK = 'http://www.w3.org/1999/xlink'
  // What a page's styles may decide about a part of a drawing. The two others are measured in come first.
  var LOOK = ['color', 'font-size', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray',
    'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'opacity', 'display',
    'visibility', 'font-family', 'font-style', 'font-weight', 'font-variant', 'letter-spacing',
    'word-spacing', 'text-anchor', 'text-decoration', 'text-transform', 'dominant-baseline', 'alignment-baseline',
    'baseline-shift', 'white-space', 'paint-order', 'clip-path', 'clip-rule', 'mask', 'filter', 'marker-start',
    'marker-mid', 'marker-end', 'stop-color', 'stop-opacity', 'mix-blend-mode', 'vector-effect', 'writing-mode',
    'transform', 'transform-origin', 'transform-box', 'x', 'y', 'cx', 'cy', 'r', 'rx', 'ry', 'd']
  var MOST = 8192            // pixels a side, and MOST * MOST / 4 in all: what every current browser still draws

  function numbers (s) { return (s || '').trim().split(/[\s,]+/).map(Number) }

  // The drawing's own size: its viewBox where it has one, else the size it is drawn at.
  function size (svg) {
    var v = numbers(svg.getAttribute('viewBox'))
    if (v.length === 4 && v[2] > 0 && v[3] > 0) return { x: v[0], y: v[1], w: v[2], h: v[3], own: true }
    var b = svg.getBoundingClientRect()
    return { x: 0, y: 0, w: b.width, h: b.height, own: false }
  }

  function clear (c) { return !c || c === 'transparent' || /^rgba\(.*,\s*0\)$/.test(c) || /\/\s*0%?\)$/.test(c) }

  // The colour a reader sees behind the drawing.
  function ground (el) {
    for (; el && el.nodeType === 1; el = el.parentElement) {
      var c = getComputedStyle(el).backgroundColor
      if (!clear(c)) return c
    }
    return '#fff'
  }

  function asData (url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('it answered ' + r.status)
      return r.blob()
    }).then(function (b) {
      return new Promise(function (resolve, reject) {
        var f = new FileReader()
        f.onload = function () { resolve(f.result) }
        f.onerror = function () { reject(f.error) }
        f.readAsDataURL(b)
      })
    }).catch(function (e) { throw new Error('a picture inside the drawing could not be read (' + url + ': ' + e.message + ')') })
  }

  // An empty page, where the copy shows what it is without our styles.
  function bare () {
    var f = document.createElement('iframe')
    f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1
    f.style.cssText = 'position:fixed;left:-10000px;top:0;width:1000px;height:1000px;border:0;visibility:hidden'
    document.body.appendChild(f)
    return f
  }

  function copy (svg) {
    var room = bare(); var there = room.contentDocument
    try {
      var out = there.importNode(svg, true)
      ;[].slice.call(out.querySelectorAll('script')).forEach(function (s) { s.remove() })
      out.removeAttribute('class')
      there.body.appendChild(out)
      var from = [svg].concat([].slice.call(svg.querySelectorAll('*')).filter(function (e) { return e.localName !== 'script' }))
      var to = [out].concat([].slice.call(out.querySelectorAll('*')))
      var waits = []
      // From the outside in: a value is written only where the copy would show another one. So what a part inherits,
      // or a letter takes from the <use> that places it, is left to do so.
      from.forEach(function (el, i) {
        var c = to[i]
        if (el.namespaceURI === NS && !/^(style|title|desc|metadata)$/.test(el.localName)) {
          var seen = getComputedStyle(el); var shown = room.contentWindow.getComputedStyle(c)
          LOOK.forEach(function (p) {
            var v = seen.getPropertyValue(p)
            if (v && v !== shown.getPropertyValue(p)) c.style.setProperty(p, v)
          })
        }
        [].slice.call(c.attributes).forEach(function (a) { if (/^on/i.test(a.name)) c.removeAttribute(a.name) })
        if (el.localName === 'image') {
          var at = el.getAttribute('href') || el.getAttributeNS(XLINK, 'href') || ''
          if (at && !/^data:/i.test(at)) {
            waits.push(asData(new URL(at, document.baseURI).href).then(function (d) {
              c.removeAttributeNS(XLINK, 'href'); c.setAttribute('href', d)
            }))
          }
        }
      })
      var s = size(svg)
      if (!s.own) out.setAttribute('viewBox', '0 0 ' + s.w + ' ' + s.h)
      ;['x', 'y', 'transform', 'display', 'width', 'height', 'min-width', 'max-width'].forEach(function (p) { out.style.removeProperty(p) })
      out.setAttribute('width', s.w); out.setAttribute('height', s.h)
      var r = there.createElementNS(NS, 'rect')
      ;[['x', s.x], ['y', s.y], ['width', s.w], ['height', s.h], ['style', 'stroke:none;fill:' + ground(svg)]]
        .forEach(function (a) { r.setAttribute(a[0], a[1]) })
      out.insertBefore(r, out.firstChild)
      out.remove()
    } finally { room.remove() }
    return Promise.all(waits).then(function () { return { text: new XMLSerializer().serializeToString(out), w: s.w, h: s.h } })
  }

  function png (made) {
    return new Promise(function (resolve, reject) {
      var by = Math.min(2, MOST / made.w, MOST / made.h, Math.sqrt(MOST * MOST / 4 / (made.w * made.h)))
      var i = new Image()
      i.onload = function () {
        var c = document.createElement('canvas')
        c.width = Math.round(made.w * by); c.height = Math.round(made.h * by)
        c.getContext('2d').drawImage(i, 0, 0, c.width, c.height)
        try {
          c.toBlob(function (b) { b ? resolve(b) : reject(new Error('the browser made no picture of it')) }, 'image/png')
        } catch (e) { reject(e) }
      }
      i.onerror = function () { reject(new Error('the browser could not draw the copy')) }
      i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(made.text)
    })
  }

  // Every title a drawing may stand under: a heading, a section that names itself, the band above a box.
  var TITLES = 'h1,h2,h3,h4,h5,h6,[data-nav],.estate-table-title'
  var names = {}
  function name (svg) {
    var said = svg.getAttribute('data-estate-save-name')
    if (!said) {
      [].slice.call(document.querySelectorAll(TITLES)).forEach(function (h) {
        var t = h.getAttribute('data-nav') || h.textContent
        if (!svg.contains(h) && !h.contains(svg) && h.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING && t.trim()) said = t
      })
    }
    var words = (said || document.title || '').toLowerCase().replace(/['\u2019]/g, '')
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
    if (words.length > 80) words = words.slice(0, 80).replace(/-[^-]*$/, '')
    words = words || 'drawing'
    names[words] = (names[words] || 0) + 1
    return names[words] > 1 ? words + '-' + names[words] : words
  }

  function today () {
    var d = new Date(); var two = function (n) { return (n < 10 ? '0' : '') + n }
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate())
  }

  function give (blob, file) {
    var a = document.createElement('a'); var u = URL.createObjectURL(blob)
    a.href = u; a.download = file; a.style.display = 'none'
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(function () { URL.revokeObjectURL(u) }, 60000)
  }

  function button (text, says, svg, bar, called, end) {
    var b = document.createElement('button')
    b.type = 'button'; b.textContent = text; b.setAttribute('aria-label', says)
    b.addEventListener('click', function () {
      var told = bar.querySelector('[role=status]')
      told.textContent = ''; b.disabled = true
      Promise.resolve(svg).then(copy).then(function (made) {
        return end === 'svg' ? new Blob([made.text], { type: 'image/svg+xml' }) : png(made)
      }).then(function (blob) { give(blob, called + '-' + today() + '.' + end) })
        .catch(function (e) { told.textContent = 'Not saved: ' + e.message })
        .then(function () { b.disabled = false })
    })
    return b
  }

  function wear (svg) {
    if (svg.getAttribute('data-estate-save') === 'no' || svg.closest('a,button') || svg.parentElement.closest('svg')) return
    var s = size(svg); var b = svg.getBoundingClientRect()
    var w = b.width || s.w; var h = b.height || s.h      // a folded section has no size yet: its drawing's own is used
    if (w < 200 || h < 100) return
    var bar = document.createElement('div'); bar.className = 'estate-save'; bar.setAttribute('data-estate-print', 'hide')
    var called = name(svg); var told = document.createElement('span'); told.setAttribute('role', 'status')
    bar.appendChild(told)
    bar.appendChild(button('Save as image', 'Save this drawing as an image (PNG)', svg, bar, called, 'png'))
    bar.appendChild(button('SVG', 'Save this drawing as an SVG file, sharp at any size', svg, bar, called, 'svg'))
    var at = svg; var up = svg.parentElement
    if (up !== document.body && up.childElementCount === 1 && /auto|scroll/.test(getComputedStyle(up).overflowX)) at = up
    at.parentElement.insertBefore(bar, at)
  }

  function start () { [].slice.call(document.querySelectorAll('svg[role="img"]')).forEach(wear) }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
  else start()
})()
