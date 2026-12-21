// Page behaviour for the homepage and the case-study pages: the reveal, the current nav link, lit cards, copy email, GymLog's screen dialog, and the sound story driving the scene.
(function () {
  'use strict';

  const reveal = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add('is-in');
    reveal.unobserve(e.target);
  }), { rootMargin: '0px 0px -10% 0px' });
  document.querySelectorAll('[data-reveal]').forEach((el) => reveal.observe(el));

  // Mark the nav link whose section holds the middle of the screen.
  // Only links to this page's own sections; on a case-study page the bar links back to the homepage.
  const links = [...document.querySelectorAll('.dock > a[href^="#"]')].filter((a) => document.querySelector(a.getAttribute('href')));
  const targets = links.map((a) => document.querySelector(a.getAttribute('href')));
  const current = new IntersectionObserver((entries) => entries.forEach((e) => {
    const link = links[targets.indexOf(e.target)];
    if (e.isIntersecting) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }), { rootMargin: '-50% 0px -50% 0px' });
  targets.forEach((el) => current.observe(el));

  // In the work section, Work opens into Projects and Creative work, and the half that holds the middle of the screen is marked.
  const dock = document.querySelector('.dock'), subs = dock && dock.querySelector('.dock__subs');
  const work = document.getElementById('work'), creative = document.getElementById('creative-work');
  if (subs && work && creative) {
    const [toProjects, toCreative] = subs.querySelectorAll('a');
    const mark = (link, on) => (on ? link.setAttribute('aria-current', 'true') : link.removeAttribute('aria-current'));
    const workLink = subs.previousElementSibling;
    let queued = false, peekWork = false;
    const update = () => {
      queued = false;
      const middle = innerHeight / 2, box = work.getBoundingClientRect();
      const inWork = box.top <= middle && box.bottom >= middle, inCreative = inWork && creative.getBoundingClientRect().top <= middle;
      dock.classList.toggle('is-work', inWork);
      const open = inWork || peekWork;
      if (!open && subs.contains(document.activeElement)) workLink.focus(); // keep keyboard focus on Work
      subs.inert = !open; // folded away, the two pills are out of the tab order
      mark(toProjects, inWork && !inCreative);
      mark(toCreative, inCreative);
    };
    addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
    addEventListener('resize', update);
    update();

    // Pointing at an item (with a mouse) or tabbing to it opens its name and folds the current one; Work also opens its
    // two halves, and they stay open while the pointer or focus is on them. Leaving the bar puts it back. Touch is unchanged.
    const tops = [...dock.querySelectorAll(':scope > a')];
    // Each name opens exactly as wide as its text, so the whole slide is visible.
    const measure = () => tops.forEach((a) => { const s = a.querySelector('span'); s.style.setProperty('--label-w', `${Math.ceil(s.scrollWidth) + 1}px`); });
    // While open, the bar keeps its left edge where it is and grows to the right, so the item under the pointer stays
    // under it. At rest the bar is centred on that same edge, so letting go after it shrinks back is seamless.
    const peekMs = 450; // matches --peek-dur in home.css
    let held = false, release = 0, closing = 0;
    const hold = () => {
      clearTimeout(release);
      if (held) return;
      held = true;
      dock.style.left = `${dock.getBoundingClientRect().left}px`;
      dock.style.translate = 'none';
    };
    const letGo = (now) => {
      clearTimeout(release);
      const free = () => { if (!dock.classList.contains('is-peeking')) { held = false; dock.style.left = ''; dock.style.translate = ''; } };
      if (now) free(); else release = setTimeout(free, peekMs + 50);
    };
    const peek = (link) => {
      clearTimeout(closing);
      if (link) hold();
      tops.forEach((a) => a.classList.toggle('is-peek', a === link));
      dock.classList.toggle('is-peeking', !!link);
      peekWork = link === workLink;
      dock.classList.toggle('is-peek-work', peekWork);
      update();
      if (!link) letGo();
    };
    const owner = (el) => (subs.contains(el) ? workLink : tops.includes(el) ? el : null);
    measure();
    if (document.fonts) document.fonts.ready.then(measure);
    dock.classList.add('has-peek');
    dock.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse') return;
      const link = owner(e.target.closest('a'));
      if (link) peek(link);
      else clearTimeout(closing); // in the gap between items: keep what is open
    });
    dock.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      const focused = document.activeElement;
      const keep = dock.contains(focused) && focused.matches(':focus-visible') ? owner(focused) : null;
      clearTimeout(closing);
      closing = setTimeout(() => peek(keep), 200); // a short grace, so slipping off the edge does not snap it shut
    });
    dock.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) peek(owner(e.target)); });
    dock.addEventListener('focusout', (e) => { if (!dock.contains(e.relatedTarget) && !dock.matches(':hover')) peek(null); });
    addEventListener('resize', () => { if (held) { peek(null); letGo(true); } measure(); });
  }

  // Cards lean toward the pointer and light up under it.
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  // On a case study the Work item turns into this project: its icon bobs, then becomes the project's mark and name.
  // It still leads back to the work section.
  const here = document.querySelector('.dock a[data-project]');
  if (here) {
    const icon = here.querySelector('.icon'), label = here.querySelector('span'), name = here.dataset.project;
    // A project's own image mark is loaded first, so it is there the moment it swaps in.
    const img = here.dataset.projectImg ? Object.assign(new Image(), { src: here.dataset.projectImg, alt: '', className: 'icon' }) : null;
    const ready = img ? img.decode().catch(() => {}) : Promise.resolve();
    const become = () => {
      label.textContent = name;
      here.setAttribute('aria-label', `${name}, back to all work`);
      if (here.dataset.projectIcon) icon.querySelector('use').setAttribute('href', `#${here.dataset.projectIcon}`);
      else if (img) icon.replaceWith(img);
      else icon.hidden = true; // no mark of its own: the name alone
    };
    if (calm.matches) ready.then(become);
    else setTimeout(() => {
      icon.classList.add('is-arriving');
      Promise.all([ready, new Promise((r) => setTimeout(r, 200))])
        .then(() => (document.startViewTransition ? document.startViewTransition(become) : become()));
    }, 500);
  }
  const TILT_DEGREES = 5;
  document.querySelectorAll('.card').forEach((card) => {
    const tilts = card.hasAttribute('data-tilt');
    card.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const box = card.getBoundingClientRect(), x = (e.clientX - box.left) / box.width, y = (e.clientY - box.top) / box.height;
      card.classList.add('is-lit');
      card.style.setProperty('--mx', `${x * 100}%`);
      card.style.setProperty('--my', `${y * 100}%`);
      if (calm.matches) return;
      card.style.setProperty('--px', (x - 0.5).toFixed(3)); // media layers drift against the pointer
      card.style.setProperty('--py', (y - 0.5).toFixed(3));
      if (!tilts) return;
      // Large cards lean less, so their far edge does not swing.
      const lean = TILT_DEGREES * Math.min(1, 420 / box.width);
      card.style.setProperty('--rx', `${(0.5 - y) * lean}deg`);
      card.style.setProperty('--ry', `${(x - 0.5) * lean}deg`);
    });
    card.addEventListener('pointerleave', () => {
      card.classList.remove('is-lit');
      ['--rx', '--ry', '--px', '--py'].forEach((name) => card.style.removeProperty(name));
    });
  });

  const copy = document.querySelector('.copy-email'), status = document.querySelector('.copy-status');
  if (copy && status) copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText('Harvey@Rayhanson.tech');
      status.textContent = 'Email copied.';
    } catch {
      status.textContent = 'Select the email above to copy it, or choose Say hello.';
    }
  });

  // Every command block gets a copy button: just the icon, which grows left to show "Copy" on hover or focus and says "Copied" after a click.
  // It is added here, so without script there is no dead button.
  const COPIED_FOR_MS = 2000;
  document.querySelectorAll('pre').forEach((pre) => {
    const frame = document.createElement('div'), button = document.createElement('button');
    frame.className = 'code';
    pre.tabIndex = 0; // a long command scrolls sideways; this lets the keyboard reach it
    pre.setAttribute('aria-label', 'Command');
    button.type = 'button';
    button.className = 'copy-code';
    button.setAttribute('aria-label', 'Copy command');
    button.innerHTML = '<span class="copy-code__label" aria-hidden="true"><span>Copy</span></span><svg class="icon" aria-hidden="true"><use href="#i-copy"/></svg><span class="visually-hidden" aria-live="polite"></span>';
    const tip = button.querySelector('.copy-code__label > span'), said = button.querySelector('[aria-live]');
    let timer;
    button.addEventListener('click', async () => {
      let text = 'Copied';
      try {
        await navigator.clipboard.writeText(pre.textContent);
      } catch {
        text = 'Select to copy';
      }
      tip.textContent = said.textContent = text;
      button.classList.remove('is-copied');
      void button.offsetWidth; // restart the bounce on a second click
      button.classList.add('is-copied');
      clearTimeout(timer);
      timer = setTimeout(() => { button.classList.remove('is-copied'); tip.textContent = 'Copy'; said.textContent = ''; }, COPIED_FOR_MS);
    });
    pre.replaceWith(frame);
    frame.append(pre, button);
  });

  // GymLog's screens open larger in a dialog.
  const dialog = document.querySelector('#screen-dialog');
  if (dialog) {
    const image = dialog.querySelector('#dialog-image'), caption = dialog.querySelector('#dialog-caption');
    document.querySelectorAll('[data-screen]').forEach((button) => button.addEventListener('click', () => {
      image.src = button.dataset.screen;
      image.alt = button.querySelector('img').alt;
      caption.textContent = button.dataset.caption;
      dialog.showModal();
    }));
    dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
    // A click on the backdrop lands on the dialog element but outside its box; a click on its padding is inside.
    dialog.addEventListener('click', (e) => {
      const box = dialog.getBoundingClientRect();
      if (e.target === dialog && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)) dialog.close();
    });
  }

  // A film's small play button opens it in a window over the page. Closing the window, by its X, Escape or a click
  // on the dimmed page, stops the film. The button stays hidden where the browser has no such window.
  document.querySelectorAll('[data-film]').forEach((button) => {
    const film = document.querySelector(button.dataset.film);
    const video = film && film.querySelector('video'), frame = film && film.querySelector('iframe[data-src]');
    if ((!video && !frame) || !film.showModal) return;
    button.hidden = false;
    button.addEventListener('click', () => {
      film.showModal();
      if (frame) {
        frame.src = frame.dataset.src; // an embedded player loads, and starts, only when opened
        // The player grabs the keyboard as it starts; hand it back for its first seconds so Escape still closes the window.
        const closer = film.querySelector('[data-film-close]'), opened = Date.now();
        const reclaim = () => { if (film.open && Date.now() - opened < 4000) setTimeout(() => closer?.focus(), 0); };
        addEventListener('blur', reclaim);
        film.addEventListener('close', () => removeEventListener('blur', reclaim), { once: true });
      } else video.play().catch(() => {}); // a browser may refuse to start it; the controls are right there
    });
    const stop = () => {
      if (frame) frame.removeAttribute('src'); // unloading the player is what stops it
      else video.pause();
    };
    const shut = () => { film.close(); stop(); };
    film.addEventListener('close', stop); // a backstop: every way out below also stops the film directly
    film.addEventListener('cancel', (e) => { e.preventDefault(); shut(); }); // Escape
    // A click on the dimmed page closes it, but not a drag that began on the film, such as its seek bar.
    let pressedOutside = false;
    film.addEventListener('pointerdown', (e) => { pressedOutside = e.target === film; });
    film.addEventListener('click', (e) => { if ((e.target === film && pressedOutside) || e.target.closest('[data-film-close]')) shut(); });
  });

  // A page of films fetches each poster as it comes near, not every poster with the page.
  const posters = 'IntersectionObserver' in window && new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
    if (!isIntersecting) return;
    target.poster = target.dataset.poster;
    posters.unobserve(target);
  }), { rootMargin: '600px 0px' });
  document.querySelectorAll('video[data-poster]').forEach((video) => (posters ? posters.observe(video) : (video.poster = video.dataset.poster)));

  // A looping film plays by itself while it is on screen, like a moving picture, and stops when it scrolls away.
  // With reduced motion it keeps its ordinary controls; if the browser refuses to start it, the controls come back.
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches && 'IntersectionObserver' in window) {
    const loops = new Map(); // each looping film: whether the visitor paused it, and whether it is on screen
    const watch = new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
      const loop = loops.get(target);
      loop.seen = isIntersecting;
      if (!isIntersecting) target.pause();
      else if (!loop.held) { target.preload = 'auto'; loop.start(); }
    }), { threshold: 0.25 });
    document.querySelectorAll('video[data-loop]').forEach((video) => {
      const toggle = video.parentElement.querySelector('[data-loop-toggle]');
      const show = (playing) => {
        if (!toggle) return;
        toggle.dataset.state = playing ? 'playing' : 'paused';
        toggle.setAttribute('aria-label', playing ? 'Pause animation' : 'Play animation');
      };
      const sound = video.parentElement.querySelector('[data-loop-sound]');
      // A film without the muted attribute is meant to be heard; the visitor can still mute it, and then it stays muted.
      const wantsSound = Boolean(sound) && !video.defaultMuted;
      const loop = { held: false, seen: false, muted: false }; // held: paused by the visitor; muted: muted by the visitor
      const mark = () => {
        if (!sound) return;
        sound.dataset.state = video.muted ? 'muted' : 'loud';
        sound.setAttribute('aria-label', video.muted ? 'Turn sound on' : 'Turn sound off');
      };
      const giveUp = () => {
        video.controls = true; // the browser's own controls take over, sound included
        if (toggle) toggle.hidden = true;
        if (sound) sound.hidden = true;
      };
      loop.start = () => {
        if (wantsSound && !loop.muted) video.muted = false;
        return video.play().then(() => { show(true); mark(); }, (error) => {
          // Most browsers allow sound only after a click on the site; until then the film plays muted.
          if (!video.muted && error && error.name === 'NotAllowedError') {
            video.muted = true;
            mark();
            return video.play().then(() => show(true), giveUp);
          }
          giveUp();
        });
      };
      if (sound) {
        sound.hidden = false;
        mark();
        sound.addEventListener('click', () => {
          video.muted = !video.muted;
          loop.muted = video.muted;
          mark();
        });
      }
      // A film that had to start muted gets its sound at the visitor's first click or key press anywhere on the page.
      if (wantsSound) {
        const done = new AbortController();
        const unmute = (event) => {
          if (sound && sound.contains(event.target)) { done.abort(); return; } // the speaker's own click decides
          done.abort();
          if (!loop.muted && video.muted) { video.muted = false; mark(); }
        };
        ['pointerdown', 'keydown'].forEach((type) => addEventListener(type, unmute, { capture: true, signal: done.signal }));
      }
      loop.hold = (pause) => {
        loop.held = pause;
        if (pause) { video.pause(); show(false); } else if (loop.seen) loop.start(); else show(true);
      };
      loops.set(video, loop);
      video.controls = false;
      if (toggle) { toggle.hidden = false; toggle.addEventListener('click', () => loop.hold(!video.paused)); }
      watch.observe(video);
    });
    // One button pauses or plays every looping film in its section, so a page of clips is never motion you can't stop.
    document.querySelectorAll('[data-loop-all]').forEach((button) => {
      const scope = button.closest('section') || document;
      const label = button.querySelector('[data-label]');
      button.hidden = false;
      button.addEventListener('click', () => {
        const pause = button.dataset.state !== 'paused';
        button.dataset.state = pause ? 'paused' : 'playing';
        if (label) label.textContent = pause ? 'Play the animations' : 'Pause the animations';
        scope.querySelectorAll('video[data-loop]').forEach((video) => loops.get(video)?.hold(pause));
      });
    });
  }

  // While the sound story plays, its loudness swells the waveform in the scene.
  const audio = document.querySelector('.sound__player');
  if (audio && (window.AudioContext || window.webkitAudioContext)) {
    let analyser, bins, raf;
    const listen = () => {
      const scene = window.RayScene;
      if (!scene) return;
      analyser.getByteFrequencyData(bins);
      scene.level = bins.reduce((sum, v) => sum + v, 0) / bins.length / 255;
      raf = requestAnimationFrame(listen);
    };
    const stop = () => { cancelAnimationFrame(raf); if (window.RayScene) window.RayScene.level = 0; };
    audio.addEventListener('play', () => {
      if (!analyser) {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        bins = new Uint8Array(analyser.frequencyBinCount);
        ctx.createMediaElementSource(audio).connect(analyser);
        analyser.connect(ctx.destination);
        // Safari can hand back a suspended context, which would play the story silently.
        if (ctx.state === 'suspended') ctx.resume();
      }
      listen();
    });
    ['pause', 'ended', 'emptied', 'error'].forEach((type) => audio.addEventListener(type, stop));
  }

  // The dock darkens while it sits over a light picture (marked data-light), so its labels stay readable.
  const dockBar = document.querySelector('.dock'), lights = document.querySelectorAll('[data-light]');
  if (dockBar && lights.length && 'IntersectionObserver' in window) {
    const over = new Set();
    let io;
    const watch = () => {
      if (io) io.disconnect();
      over.clear();
      const r = dockBar.getBoundingClientRect(), h = window.innerHeight;
      io = new IntersectionObserver((entries) => {
        entries.forEach((e) => (e.isIntersecting ? over.add(e.target) : over.delete(e.target)));
        dockBar.classList.toggle('is-on-light', over.size > 0);
      }, { rootMargin: `${-Math.round(r.top)}px 0px ${-Math.round(h - r.bottom)}px 0px` }); // only the band the dock sits in
      lights.forEach((el) => io.observe(el));
    };
    watch();
    window.addEventListener('resize', watch);
  }

  // Contribution pills step aside for the one that opens: any neighbour its card would cover glides out of the way.
  const pills = [...document.querySelectorAll('.contrib')];
  if (pills.length > 1) {
    const GAP = 12, list = pills[0].parentElement;
    const settle = () => {
      pills.forEach((p) => { p.style.removeProperty('--push-x'); p.style.removeProperty('--push-y'); });
      list.style.removeProperty('--push-room');
    };
    const push = (p, x, y) => { p.style.setProperty('--push-x', `${x}px`); p.style.setProperty('--push-y', `${y}px`); };
    const open = (pill) => {
      const card = pill.querySelector('.contrib__card').getBoundingClientRect(); // the clip leaves its layout box at full size
      pill.style.setProperty('--card-w', `${card.width}px`);
      pill.style.setProperty('--card-h', `${card.height}px`);
      // Where each neighbour rests, without the push it may already have
      const others = pills.filter((o) => o !== pill).map((o) => {
        const r = o.getBoundingClientRect(), px = parseFloat(o.style.getPropertyValue('--push-x')) || 0, py = parseFloat(o.style.getPropertyValue('--push-y')) || 0;
        return { o, left: r.left - px, right: r.right - px, top: r.top - py, bottom: r.bottom - py };
      });
      let from = Infinity;
      others.forEach((r) => {
        const covered = r.left < card.right + GAP && r.right > card.left - GAP && r.top < card.bottom + GAP && r.bottom > card.top - GAP;
        if (!covered) return push(r.o, 0, 0);
        const dx = (r.left + r.right) / 2 > (card.left + card.right) / 2 ? card.right + GAP - r.left : card.left - GAP - r.right;
        const dy = card.bottom + GAP - r.top; // pills above the card's top are never covered: it opens downward
        if (Math.abs(dx) <= dy && r.left + dx >= 0 && r.right + dx <= document.documentElement.clientWidth) push(r.o, dx, 0);
        else from = Math.min(from, r.top);
      });
      // Pills pushed down move together with every pill below them, so they keep their layout and never land on each
      // other; the list grows by what they and the card reach past it, so nothing covers the next section.
      const dy = from < Infinity ? card.bottom + GAP - from : 0;
      let reach = card.bottom;
      others.forEach((r) => { if (dy && r.top >= from - 1) { push(r.o, 0, dy); reach = Math.max(reach, r.bottom + dy); } });
      const room = parseFloat(list.style.getPropertyValue('--push-room')) || 0, end = list.getBoundingClientRect().bottom - room;
      list.style.setProperty('--push-room', `${Math.max(0, reach + GAP - end)}px`);
    };
    pills.forEach((pill) => {
      const held = () => pill.matches(':focus-visible, :has(:focus-visible)');
      pill.addEventListener('pointerenter', () => open(pill));
      pill.addEventListener('focusin', () => { if (held()) open(pill); });
      // Only keyboard focus holds a card open (held, above); a mouse click inside it doesn't, so leaving always folds it
      // back. A touch "leaves" right after its tap while the card stays open, so touch waits for a tap elsewhere.
      pill.addEventListener('pointerleave', (e) => {
        pill.classList.remove('is-shut');
        if (e.pointerType === 'mouse' && !held()) settle();
      });
      pill.addEventListener('focusout', (e) => {
        if (pill.contains(e.relatedTarget)) return;
        pill.classList.remove('is-shut');
        if (!pill.matches(':hover')) settle();
      });
      // Escape folds an open card back until the pointer or focus leaves it (WCAG 1.4.13)
      pill.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pill.classList.contains('is-shut')) { pill.classList.add('is-shut'); settle(); } });
    });
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.contrib')) settle(); });
  }
})();
