/*
 * paste-enhance.js v2 - 让编辑器直接读懂「网页全选复制」的图文内容
 *
 * 上游 doocs/md 的 paste 处理只读取剪贴板里的图片文件，否则只读 text/plain，
 * 完全不读 text/html，所以网页里的 <img> 会整段丢失，只留下图片的 alt / 图注文字。
 *
 * 本文件在 capture 阶段截获富文本粘贴，把 text/html 转成 Markdown，再交回编辑器。
 * 不修改任何上游构建产物；只在 index.html 末尾加了一行引用。
 *
 * v2 变更：
 *  - 合成 paste 事件后用 ev.defaultPrevented 判断上游是否真的接住；没接住则
 *    回退到 document.execCommand('insertText')，不再静默失败。
 *  - 重复的 <figcaption> 只保留第一次（新闻站常把同一句标题贴在每张图下）。
 *  - 图片地址提取失败时不再静默丢弃，结尾给一条可见提示。
 *  - 接管条件放宽：text/html 含常见块级标签即可，不强制要求 <img>。
 *  - 控制台打印版本与插入方式，便于确认脚本是否加载。
 *
 * 临时关闭：地址后加 ?noPasteEnhance=1
 * 永久关闭：localStorage.setItem('md:paste-enhance', 'off')
 * 自检：控制台执行 window.__pasteEnhance（应返回含 version:2 的对象）
 */
(function () {
  'use strict';

  if (/(?:^|[?&])noPasteEnhance=1/.test(location.search)) return;
  try { if (localStorage.getItem('md:paste-enhance') === 'off') return; } catch (e) {}

  var VERSION = 2;
  var LAZY_ATTRS = [
    'data-src', 'data-original', 'data-lazy-src', 'data-lazyload',
    'data-actualsrc', 'data-echo', 'data-url', 'data-original-src'
  ];
  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, IFRAME: 1, SVG: 1, CANVAS: 1, BUTTON: 1 };
  var BLOCK = {
    P: 1, DIV: 1, SECTION: 1, ARTICLE: 1, HEADER: 1, FOOTER: 1, MAIN: 1,
    FIGURE: 1, FIGCAPTION: 1, BLOCKQUOTE: 1, UL: 1, OL: 1, TABLE: 1,
    TBODY: 1, TR: 1, TD: 1, TH: 1, ASIDE: 1, CENTER: 1
  };
  var BLOCK_RE = /<(img|figure|picture|p|div|br|h[1-6]|li|blockquote|table|section|article)\b/i;

  function baseOf(doc) {
    var el = doc.querySelector('base[href]');
    return el ? el.getAttribute('href') : '';
  }

  function absolute(raw, base) {
    if (!raw) return '';
    raw = String(raw).trim();
    if (!raw) return '';
    if (/^(javascript|vbscript|file):/i.test(raw)) return '';
    if (/^https?:\/\//i.test(raw)) return raw;
    if (/^\/\//.test(raw)) return 'https:' + raw;
    if (/^data:/i.test(raw)) return raw;
    if (/^#/.test(raw)) return '';
    if (base) { try { return new URL(raw, base).href; } catch (e) {} }
    return raw;
  }

  function isPlaceholder(u) {
    if (!u) return true;
    if (/^data:/i.test(u)) return u.length < 200;
    return /\/(blank|spacer|placeholder|pixel|1x1)\.(gif|png|jpe?g)/i.test(u);
  }

  function imageUrl(img, base) {
    var i, v;
    for (i = 0; i < LAZY_ATTRS.length; i++) {
      v = absolute(img.getAttribute(LAZY_ATTRS[i]), base);
      if (v && !isPlaceholder(v)) return v;
    }
    var srcset = img.getAttribute('srcset') || '';
    if (!srcset) {
      var pic = img.closest ? img.closest('picture') : null;
      var src = pic && pic.querySelector('source[srcset]');
      if (src) srcset = src.getAttribute('srcset') || '';
    }
    if (srcset) {
      v = absolute(srcset.split(',')[0].trim().split(/\s+/)[0], base);
      if (v && !isPlaceholder(v)) return v;
    }
    v = absolute(img.getAttribute('src'), base);
    return isPlaceholder(v) ? '' : v;
  }

  function altOf(img) {
    return (img.getAttribute('alt') || '')
      .replace(/[\[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
  }

  function inline(node, base) {
    if (node.nodeType === 3) return node.nodeValue.replace(/[\r\n\t]+/g, ' ');
    if (node.nodeType !== 1) return '';
    var tag = node.nodeName;
    if (SKIP[tag]) return '';
    if (tag === 'BR') return '\n';
    if (tag === 'IMG') {
      var u = imageUrl(node, base);
      return u ? '\n\n![' + altOf(node) + '](' + u + ')\n\n' : '';
    }
    var s = '';
    for (var i = 0; i < node.childNodes.length; i++) s += inline(node.childNodes[i], base);
    s = s.trim();
    if ((tag === 'STRONG' || tag === 'B') && s) return '**' + s + '**';
    if ((tag === 'EM' || tag === 'I') && s) return '*' + s + '*';
    if ((tag === 'DEL' || tag === 'S' || tag === 'STRIKE') && s) return '~~' + s + '~~';
    if (tag === 'CODE' && s) return '`' + s + '`';
    if (tag === 'A') {
      var h = absolute(node.getAttribute('href'), base);
      return h && s ? '[' + s + '](' + h + ')' : s;
    }
    return s;
  }

  function toMarkdown(html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var base = baseOf(doc);
    var blocks = [];
    var buf = '';
    var seenCaptions = Object.create(null);
    var missingImg = 0;

    function flush() {
      var t = buf.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
      if (t) blocks.push(t);
      buf = '';
    }

    function walk(node) {
      if (node.nodeType === 3) { buf += node.nodeValue.replace(/[\r\n\t]+/g, ' '); return; }
      if (node.nodeType !== 1) return;
      var tag = node.nodeName;
      if (SKIP[tag]) return;
      if (tag === 'IMG') {
        var u = imageUrl(node, base);
        if (u) { flush(); blocks.push('![' + altOf(node) + '](' + u + ')'); }
        else missingImg++;
        return;
      }
      if (tag === 'FIGCAPTION') {
        var cap = inline(node, base).replace(/\s+/g, ' ').trim();
        if (cap && seenCaptions[cap]) return;
        if (cap) seenCaptions[cap] = 1;
        flush();
        if (cap) blocks.push('*' + cap + '*');
        flush();
        return;
      }
      if (tag === 'PRE') {
        flush();
        blocks.push('```\n' + (node.textContent || '').replace(/\s+$/, '') + '\n```');
        return;
      }
      if (tag === 'HR') { flush(); blocks.push('---'); return; }
      if (/^H[1-6]$/.test(tag)) {
        flush();
        var h = inline(node, base).replace(/\s+/g, ' ').trim();
        if (h) blocks.push(new Array(+tag[1] + 1).join('#') + ' ' + h);
        return;
      }
      if (tag === 'UL' || tag === 'OL') {
        flush();
        var n = 1, items = [];
        for (var i = 0; i < node.children.length; i++) {
          var li = node.children[i];
          if (li.nodeName !== 'LI') continue;
          items.push((tag === 'UL' ? '- ' : (n++ + '. ')) +
            inline(li, base).replace(/\s+/g, ' ').trim());
        }
        if (items.length) blocks.push(items.join('\n'));
        return;
      }
      if (BLOCK[tag]) {
        flush();
        for (var j = 0; j < node.childNodes.length; j++) walk(node.childNodes[j]);
        flush();
        return;
      }
      buf += inline(node, base);
    }

    for (var k = 0; k < doc.body.childNodes.length; k++) walk(doc.body.childNodes[k]);
    flush();
    if (missingImg) blocks.push('> 提示：有 ' + missingImg + ' 张图片未能读取地址，请手动插入');
    return blocks.join('\n\n') + '\n';
  }

  var synthOK = (function () {
    try {
      var dt = new DataTransfer();
      dt.setData('text/plain', '__probe__');
      var ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
      return !!(ev.clipboardData && ev.clipboardData.getData('text/plain') === '__probe__');
    } catch (e) { return false; }
  })();

  window.__pasteEnhance = {
    version: VERSION,
    status: 'ready',
    synthOK: synthOK,
    toMarkdown: toMarkdown
  };
  console.info('[paste-enhance] v' + VERSION + ' ready · synthOK=' + synthOK);

  function editorNode(target) {
    if (target && target.closest) {
      var n = target.closest('.cm-content') || target.closest('[contenteditable="true"]');
      if (n) return n;
    }
    return document.querySelector('.cm-content') || document.querySelector('[contenteditable="true"]');
  }

  function insertMarkdown(target, md) {
    if (synthOK) {
      try {
        var dt = new DataTransfer();
        dt.setData('text/plain', md);
        var ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
        ev.__pasteEnhanced = true;
        target.dispatchEvent(ev);
        if (ev.defaultPrevented) return 'synth-paste';
      } catch (err) {
        console.warn('[paste-enhance] 合成粘贴失败，改用直接插入', err);
      }
    }
    try { target.focus(); } catch (err) {}
    var ok = false;
    try { ok = document.execCommand('insertText', false, md); } catch (err) {}
    if (ok) return 'insertText';
    window.__lastPasteMarkdown = md;
    console.warn('[paste-enhance] 自动插入未生效，结果已存到 window.__lastPasteMarkdown');
    return 'failed';
  }

  document.addEventListener('paste', function (e) {
    if (e.__pasteEnhanced || e.defaultPrevented || e.isComposing) return;
    if (!e.clipboardData) return;
    var target = editorNode(e.target);
    if (!target) return;

    var html = e.clipboardData.getData('text/html') || '';
    if (!html || !BLOCK_RE.test(html)) return;

    var md;
    try { md = toMarkdown(html); } catch (err) {
      console.warn('[paste-enhance] 转换失败，已放行原粘贴', err);
      return;
    }
    if (!md.trim()) return;

    e.preventDefault();
    e.stopPropagation();
    var how = insertMarkdown(target, md);
    console.info('[paste-enhance] 已转换 ' + md.length + ' 字符，插入方式：' + how);
  }, true);
})();
