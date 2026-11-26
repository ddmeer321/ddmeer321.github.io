/* Bewegung fuer die Startseite.

   Laeuft nur, wenn das Inline-Skript im <head> motion-on gesetzt hat - also
   nicht bei "Bewegung reduzieren". Die Startpositionen stehen in motion.css;
   dieses Skript entscheidet nur, wann etwas losgeht, und kuemmert sich um
   die Teile, die dem Mauszeiger folgen.

   Alles, was dem Zeiger folgt, wird pro Bild weich nachgezogen statt per
   CSS-Uebergang - das bleibt auch bei schnellen Mausbewegungen fluessig.
   Die Schleifen laufen nur, solange sich noch etwas bewegt. */
(() => {
  const root = document.documentElement;
  if (!root.classList.contains('motion-on')) return;

  const raf = requestAnimationFrame;
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const hero = document.querySelector('.hero');
  const heroArt = document.querySelector('.hero-art');
  const heroTitle = document.querySelector('#hero-title');
  const intro = document.querySelector('.boot-dialog');

  /* ------------------------------------------------- Ueberschriften teilen
     An jedem <br> entsteht eine neue Zeile. Kinder wie der Farbverlauf in
     "Offenes Ende." wandern unveraendert mit. */
  function split(heading) {
    if (!heading) return;
    const lines = [[]];
    [...heading.childNodes].forEach((node) => {
      if (node.nodeName === 'BR') lines.push([]);
      else lines[lines.length - 1].push(node);
    });
    heading.textContent = '';
    lines
      .filter((nodes) => nodes.some((n) => n.nodeType === 1 || n.textContent.trim()))
      .forEach((nodes, i) => {
        const outer = document.createElement('span');
        const inner = document.createElement('span');
        outer.className = 'ml';
        inner.className = 'ml-i';
        inner.style.setProperty('--i', i);
        nodes.forEach((n) => inner.appendChild(n));
        outer.appendChild(inner);
        heading.appendChild(outer);
      });
    heading.setAttribute('data-reveal-lines', '');
    heading.classList.add('is-split');
  }

  const headings = [...document.querySelectorAll('.section-heading h2, .about-intro h2, .closing h2')];
  split(heroTitle);
  heroTitle.style.setProperty('--d', '.12s');
  headings.forEach(split);

  /* --------------------------------------------- Einblenden beim Scrollen */
  const watched = [...headings];
  function mark(selector, step = 0, base = 0) {
    document.querySelectorAll(selector).forEach((el, i) => {
      el.setAttribute('data-reveal', '');
      el.style.setProperty('--d', `${(base + i * step).toFixed(2)}s`);
      watched.push(el);
    });
  }
  mark('.facts');
  mark('.facts-intro, .facts > a', .08, .1);
  mark('.section-heading .eyebrow');
  mark('.section-heading > p', 0, .15);
  mark('.project-filters', 0, .1);
  mark('.project-card', .11);
  mark('.about-intro .eyebrow');
  mark('.about-intro > p, .about-intro .text-link', .08, .15);
  mark('.principles article', .1);
  mark('.closing');
  mark('footer.footer');

  // Zahlen in der Leiste zaehlen hoch, sobald sie im Bild sind.
  const counters = new Map();
  document.querySelectorAll('.facts > a > strong').forEach((el) => {
    const text = el.textContent.trim();
    const target = parseInt(text, 10);
    if (!target) return;
    counters.set(el, { target, width: text.length });
    el.textContent = '0'.padStart(text.length, '0');
  });
  function countUp(el, delayMs) {
    const c = counters.get(el);
    if (!c) return;
    setTimeout(() => {
      const t0 = performance.now();
      const step = (now) => {
        const p = Math.min(1, (now - t0) / 1000);
        const eased = 1 - Math.pow(1 - p, 3);
        el.textContent = String(Math.round(eased * c.target)).padStart(c.width, '0');
        if (p < 1) raf(step);
      };
      raf(step);
    }, delayMs);
  }

  // Nach dem Einblenden faellt bei Karten die Verzoegerung weg (motion.css).
  function settleLater(card) {
    clearTimeout(card._settle);
    const d = parseFloat(card.style.getPropertyValue('--d')) || 0;
    card._settle = setTimeout(() => card.classList.add('settled'), (d + 1.6) * 1000);
  }

  let heroStart = 0;
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const el = entry.target;
      io.unobserve(el);
      // Was beim Start schon im Bild ist (etwa die Zahlenleiste), wartet,
      // bis der Hero sich aufgebaut hat - sonst kommt alles auf einmal.
      if (performance.now() - heroStart < 300) {
        const d = parseFloat(el.style.getPropertyValue('--d')) || 0;
        el.style.setProperty('--d', `${(d + .8).toFixed(2)}s`);
      }
      el.classList.add('is-in');
      if (el.classList.contains('project-card')) settleLater(el);
      const num = el.matches('.facts > a') && el.querySelector('strong');
      if (num) countUp(num, (parseFloat(el.style.getPropertyValue('--d')) || 0) * 1000 + 150);
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });

  /* -------------------------------------------------------------- Hero
     Erst nach dem Terminal-Intro - vorher waere alles hinter dem schwarzen
     Hintergrund des Dialogs passiert. Nach jeder Wiederholung des Intros
     baut sich der Hero erneut auf. */
  let heroPlayed = false;
  function playHero() {
    if (heroPlayed) {
      hero.classList.add('no-t');
      root.classList.remove('hero-in');
      heroTitle.classList.remove('is-in');
      void hero.offsetWidth;
      hero.classList.remove('no-t');
    }
    heroPlayed = true;
    // Zwei Bilder warten: erst den Ausgangszustand malen, dann starten.
    raf(() => raf(() => {
      root.classList.add('hero-in');
      heroTitle.classList.add('is-in');
      if (!heroStart) {
        heroStart = performance.now();
        watched.forEach((el) => io.observe(el));
      }
    }));
  }
  if (intro) intro.addEventListener('close', () => setTimeout(playHero, 60));
  if (!intro || !intro.open) playHero();

  // Dauerbewegungen im Hero anhalten, wenn er nicht zu sehen ist.
  new IntersectionObserver(([entry]) => {
    root.classList.toggle('hero-away', !entry.isIntersecting);
  }).observe(hero);

  // Statuspunkte nicht im Gleichtakt pulsieren lassen.
  document.querySelectorAll('.status-dot').forEach((dot, i) => {
    dot.style.animationDelay = `${(-i * .7).toFixed(1)}s`;
  });

  /* ------------------------------------------------------------- Kopfzeile */
  const header = document.querySelector('.site-header');
  const bar = document.createElement('span');
  bar.className = 'scroll-bar';
  bar.setAttribute('aria-hidden', 'true');
  header.appendChild(bar);
  let scrolled = null;
  function onScroll() {
    const now = scrollY > 8;
    if (now === scrolled) return;
    scrolled = now;
    root.classList.toggle('is-scrolled', now);
  }
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------------------------------------------- Filter: Karten neu mischen
     home.js blendet die Karten ein und aus; danach kommen die sichtbaren
     noch einmal kurz nacheinander herein. */
  const filters = document.querySelector('.project-filters');
  if (filters) {
    filters.addEventListener('click', (event) => {
      if (!event.target.closest('button[data-filter]')) return;
      const visible = [...document.querySelectorAll('.project-card')].filter((c) => !c.hidden);
      visible.forEach((card, i) => {
        card.classList.add('no-t');
        card.classList.remove('is-in', 'settled');
        card.style.setProperty('--d', `${(i * .07).toFixed(2)}s`);
      });
      void document.body.offsetWidth;
      visible.forEach((card) => card.classList.remove('no-t'));
      raf(() => visible.forEach((card) => {
        card.classList.add('is-in');
        settleLater(card);
      }));
    });
  }

  /* ---------------------------------------------------- Nur mit echter Maus */
  if (finePointer) {
    // Weiches Nachziehen: Wert rueckt pro Bild um einen Anteil zum Ziel.
    const follower = (apply, ease) => {
      const cur = {};
      const tgt = {};
      let running = false;
      function tick() {
        let moving = false;
        for (const k in tgt) {
          cur[k] = (cur[k] ?? 0) + (tgt[k] - (cur[k] ?? 0)) * ease;
          if (Math.abs(tgt[k] - cur[k]) > 0.004) moving = true;
          else cur[k] = tgt[k];
        }
        apply(cur);
        running = moving;
        if (moving) raf(tick);
      }
      return (values) => {
        Object.assign(tgt, values);
        if (!running) {
          running = true;
          raf(tick);
        }
      };
    };

    // Hero: Ebenen folgen dem Zeiger unterschiedlich weit.
    const moveArt = follower((v) => {
      heroArt.style.setProperty('--px', v.x.toFixed(4));
      heroArt.style.setProperty('--py', v.y.toFixed(4));
    }, .07);
    hero.addEventListener('pointermove', (event) => {
      const r = heroArt.getBoundingClientRect();
      const clamp = (n) => Math.max(-1, Math.min(1, n));
      moveArt({
        x: clamp((event.clientX - (r.left + r.width / 2)) / (r.width / 2)),
        y: clamp((event.clientY - (r.top + r.height / 2)) / (r.height / 2)),
      });
    });
    hero.addEventListener('pointerleave', () => moveArt({ x: 0, y: 0 }));

    // Karten: neigen sich zum Zeiger, Lichtfleck und Kante folgen.
    document.querySelectorAll('.project-card').forEach((card) => {
      const glare = document.createElement('span');
      glare.className = 'card-glare';
      glare.setAttribute('aria-hidden', 'true');
      card.appendChild(glare);
      const tilt = follower((v) => {
        card.style.setProperty('--rx', `${v.rx.toFixed(3)}deg`);
        card.style.setProperty('--ry', `${v.ry.toFixed(3)}deg`);
        card.style.setProperty('--lift', `${v.lift.toFixed(2)}px`);
      }, .12);
      // Masse beim Betreten merken: waehrend der Neigung ist das Rechteck
      // verzerrt und wuerde die Rechnung verfaelschen.
      let rect = null;
      card.addEventListener('pointerenter', () => { rect = card.getBoundingClientRect(); });
      card.addEventListener('pointermove', (event) => {
        if (!rect) rect = card.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width;
        const y = (event.clientY - rect.top) / rect.height;
        card.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
        card.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
        tilt({ rx: (.5 - y) * 7, ry: (x - .5) * 9, lift: -6 });
      });
      card.addEventListener('pointerleave', () => {
        rect = null;
        tilt({ rx: 0, ry: 0, lift: 0 });
      });
    });

    // Knoepfe: ziehen sich ein Stueck zum Zeiger hin.
    document.querySelectorAll('.button').forEach((button) => {
      const pull = follower((v) => {
        button.style.translate = (v.x || v.y) ? `${v.x.toFixed(2)}px ${v.y.toFixed(2)}px` : '';
      }, .18);
      let rect = null;
      button.addEventListener('pointerenter', () => { rect = button.getBoundingClientRect(); });
      button.addEventListener('pointermove', (event) => {
        if (!rect) rect = button.getBoundingClientRect();
        pull({
          x: (event.clientX - rect.left - rect.width / 2) * .14,
          y: (event.clientY - rect.top - rect.height / 2) * .28,
        });
      });
      button.addEventListener('pointerleave', () => {
        rect = null;
        pull({ x: 0, y: 0 });
      });
    });
  }

  // Erst ganz am Ende: sagt dem Sicherheitsnetz im <head>, dass alles lief.
  // Bricht das Skript vorher ab, wird die Seite nach 4 Sekunden normal
  // sichtbar statt leer zu bleiben.
  window.__motion = true;
})();
