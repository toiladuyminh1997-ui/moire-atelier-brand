/* Moiré Atelier — guideline page behaviour (nav, copy, overlay demo, tester, lightbox, replay) */
(function () {
  'use strict';
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };
  var live = $('#live');
  var EN = document.documentElement.lang === 'en';
  var T = function (vi, en) { return EN ? en : vi; };
  function say(msg) { live.textContent = ''; setTimeout(function () { live.textContent = msg; }, 30); }

  /* ---------------------------------------------------------------- language switch keeps the place on the page */
  $$('.bar-lang').forEach(function (a) {
    a.addEventListener('click', function () { if (location.hash) a.href = a.href.split('#')[0] + location.hash; });
  });

  /* ---------------------------------------------------------------- launch countdown (locked chapters) */
  $$('[data-launch]').forEach(function (box) {
    var end = new Date(box.getAttribute('data-launch')).getTime(), timer;
    var u = {}; $$('[data-u]', box).forEach(function (b) { u[b.getAttribute('data-u')] = b; });
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    var day = $('.soon-date time');
    if (EN && day) day.textContent = new Date(end).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });
    function tick() {
      var s = Math.floor((end - Date.now()) / 1000);
      if (s <= 0) { clearInterval(timer); box.hidden = true; $('.soon-done').hidden = false; return; }
      u.d.textContent = pad(Math.floor(s / 86400));
      u.h.textContent = pad(Math.floor(s % 86400 / 3600));
      u.m.textContent = pad(Math.floor(s % 3600 / 60));
      u.s.textContent = pad(s % 60);
    }
    timer = setInterval(tick, 1000); tick();
  });

  /* ---------------------------------------------------------------- bar */
  var bar = $('#bar'), hero = $('.hero'), menuBtn = $('.menu-btn');
  function onScroll() {
    var solid = !hero || window.scrollY > hero.offsetHeight - bar.offsetHeight - 8;
    bar.classList.toggle('is-solid', solid);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  function closeMenu() {
    bar.classList.remove('is-open');
    menuBtn.setAttribute('aria-expanded', 'false');
  }
  menuBtn.addEventListener('click', function () {
    var open = !bar.classList.contains('is-open');
    bar.classList.toggle('is-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    if (open) { var a = $('.bar-nav a'); if (a) a.focus(); }
  });
  $$('.bar-nav a').forEach(function (a) { a.addEventListener('click', closeMenu); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && bar.classList.contains('is-open')) { closeMenu(); menuBtn.focus(); }
  });

  /* active chapter + active application group */
  if ('IntersectionObserver' in window) {
    var navLinks = $$('.bar-nav a[data-ch]');
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        navLinks.forEach(function (a) {
          if (a.dataset.ch === e.target.id) a.setAttribute('aria-current', 'true');
          else a.removeAttribute('aria-current');
        });
      });
    }, { rootMargin: '-40% 0px -55% 0px' });
    $$('.chapter').forEach(function (c) { io.observe(c); });
    if (hero) new IntersectionObserver(function (es) {
      if (es[0].isIntersecting) navLinks.forEach(function (a) { a.removeAttribute('aria-current'); });
    }, { rootMargin: '-40% 0px -55% 0px' }).observe(hero);

    var appLinks = $$('.app-index a');
    var io2 = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        appLinks.forEach(function (a) {
          if (a.getAttribute('href') === '#' + e.target.id) a.setAttribute('aria-current', 'true');
          else a.removeAttribute('aria-current');
        });
      });
    }, { rootMargin: '-35% 0px -60% 0px' });
    $$('.reel').forEach(function (s) { io2.observe(s); });
  }

  /* ---------------------------------------------------------------- copy HEX */
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (res, rej) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? res() : rej(); } catch (e) { rej(e); }
      document.body.removeChild(ta);
    });
  }
  $$('.sw[data-hex]').forEach(function (b) {
    var label = $('.sw-copy', b);
    var name = ($('.sw-name', b) || {}).textContent || '';
    b.setAttribute('aria-label', T('Chép mã ', 'Copy ') + b.dataset.hex + ' — ' + name.trim());
    var timer = 0;
    b.addEventListener('click', function () {
      copyText(b.dataset.hex).then(function () {
        b.classList.add('is-copied'); label.textContent = T('Đã chép', 'Copied');
        say(T('Đã chép ', 'Copied ') + b.dataset.hex);
      }, function () {
        label.textContent = T('Không chép được', 'Copy failed'); b.classList.add('is-copied');
        say(T('Không chép được, hãy chọn và chép mã ' + b.dataset.hex + ' thủ công', 'Copy failed — select and copy ' + b.dataset.hex + ' by hand'));
      });
      clearTimeout(timer);
      timer = setTimeout(function () { b.classList.remove('is-copied'); label.textContent = T('Chép', 'Copy'); }, 1800);
    });
  });

  /* ---------------------------------------------------------------- overlay demo */
  var range = $('#ov-range');
  if (range) {
    var out = $('#ov-out'), ov = $('.overlay-demo .ov'), verdict = $('.ov-verdict');
    var update = function () {
      var v = +range.value;
      ov.style.setProperty('--o', v / 100);
      out.textContent = v + '%';
      var ok = v >= 30 && v <= 60;
      verdict.classList.toggle('is-off', !ok);
      verdict.textContent = ok ? T('Trong khoảng khuyến nghị 30–60%.', 'Within the recommended 30–60% range.')
        : v < 30 ? T('Dưới 30%: ảnh vẫn lấn át logo.', 'Below 30%: the photo still overpowers the logo.')
        : T('Trên 60%: ảnh gần như mất — dùng nền trơn sẽ gọn hơn.', 'Above 60%: the photo is almost lost — a plain ground is cleaner.');
    };
    range.addEventListener('input', update);
    update();
  }

  /* ---------------------------------------------------------------- type tester */
  var tt = $('#tt-in');
  if (tt) {
    var outs = $$('[data-tt]');
    tt.addEventListener('input', function () {
      var v = tt.value.trim() || T('Hai tần số, một điểm cộng hưởng', 'Two frequencies, one point of resonance');
      outs.forEach(function (o) { o.textContent = v; });
    });
  }

  /* ---------------------------------------------------------------- lightbox */
  var lb = $('.lb');
  if (lb && lb.showModal) {
    var fig = $('.lb-fig', lb), cap = $('figcaption', fig);
    var img = document.createElement('img');
    img.alt = '';
    fig.insertBefore(img, cap);
    var set = [], idx = 0, opener = null;
    var show = function (i) {
      idx = (i + set.length) % set.length;
      var a = set[idx], im = $('img', a);
      img.src = a.getAttribute('href');
      img.alt = im ? im.alt : '';
      var fc = a.closest('figure') && $('figcaption', a.closest('figure'));
      cap.textContent = (fc ? fc.textContent : img.alt) + (set.length > 1 ? '  ·  ' + (idx + 1) + ' / ' + set.length : '');
      $('.lb-prev', lb).hidden = $('.lb-next', lb).hidden = set.length < 2;
    };
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[data-lightbox]');
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      set = $$('a[data-lightbox="' + a.dataset.lightbox + '"]');
      opener = a;
      show(set.indexOf(a));
      lb.showModal();
    });
    $('.lb-prev', lb).addEventListener('click', function () { show(idx - 1); });
    $('.lb-next', lb).addEventListener('click', function () { show(idx + 1); });
    $('.lb-close', lb).addEventListener('click', function () { lb.close(); });
    lb.addEventListener('click', function (e) { if (e.target === lb || e.target === fig) lb.close(); });
    lb.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') show(idx - 1);
      if (e.key === 'ArrowRight') show(idx + 1);
    });
    lb.addEventListener('close', function () { img.removeAttribute('src'); if (opener) opener.focus(); });
  }

  /* ---------------------------------------------------------------- replay intro */
  var rp = $('.replay');
  if (rp) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) rp.hidden = true;
    rp.addEventListener('click', function () { if (window.moireReplayIntro) window.moireReplayIntro(); });
  }
})();
