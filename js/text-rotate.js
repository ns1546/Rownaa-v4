/* ==========================================================================
   ROWNAA TEXT ROTATE HOOK (js/text-rotate.js)
   Grapheme-safe character & word staggered spring text rotation
   Usage: <span class="rn-text-rotate" data-text-rotate="A|B|C" data-rotate-interval="2600" data-rotate-stagger="22">A</span>
   ========================================================================== */
(() => {
  const splitIntoCharacters = (text) => {
    if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
      const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
      return Array.from(segmenter.segment(text), ({ segment }) => segment);
    }
    return Array.from(text);
  };

  class TextRotateInstance {
    constructor(el) {
      this.el = el;
      const raw = el.getAttribute('data-text-rotate') || '';
      this.texts = raw.split('|').map((s) => s.trim()).filter(Boolean);
      if (this.texts.length < 2) return;

      this.intervalMs = Math.max(1200, parseInt(el.getAttribute('data-rotate-interval') || '2600', 10));
      this.staggerMs = Math.max(0, parseInt(el.getAttribute('data-rotate-stagger') || '22', 10));
      this.splitBy = el.getAttribute('data-rotate-split') || 'characters';
      this.index = 0;
      this.timer = null;
      this.exitTimer = null;

      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.setupDOM();
      this.render(0, false);

      if (!this.reducedMotion) {
        this.start();
        this.onVisibility = () => (document.hidden ? this.stop() : this.start());
        document.addEventListener('visibilitychange', this.onVisibility);
      }
    }

    setupDOM() {
      this.el.textContent = '';
      this.srEl = document.createElement('span');
      this.srEl.className = 'rn-sr-only';
      this.stageEl = document.createElement('span');
      this.stageEl.className = 'rn-tr-stage';
      this.stageEl.setAttribute('aria-hidden', 'true');
      this.el.appendChild(this.srEl);
      this.el.appendChild(this.stageEl);
    }

    buildLine(text, animateIn) {
      const line = document.createElement('span');
      line.className = 'rn-tr-line';

      const words = text.split(' ');
      let charCounter = 0;

      words.forEach((word, wIdx) => {
        const wordWrap = document.createElement('span');
        wordWrap.className = 'rn-tr-word';

        const tokens = this.splitBy === 'words' ? [word] : splitIntoCharacters(word);
        tokens.forEach((tok) => {
          const ch = document.createElement('span');
          ch.className = animateIn ? 'rn-tr-char is-entering' : 'rn-tr-char is-active';
          ch.textContent = tok;
          ch.style.transitionDelay = `${charCounter * this.staggerMs}ms`;
          wordWrap.appendChild(ch);
          charCounter++;
        });

        line.appendChild(wordWrap);
        if (wIdx < words.length - 1) {
          const space = document.createElement('span');
          space.className = 'rn-tr-space';
          space.textContent = ' ';
          line.appendChild(space);
        }
      });

      return line;
    }

    render(nextIndex, animate = true) {
      const text = this.texts[nextIndex];
      this.srEl.textContent = text;

      const prevLine = this.stageEl.querySelector('.rn-tr-line');
      if (prevLine && animate) {
        const chars = prevLine.querySelectorAll('.rn-tr-char');
        chars.forEach((ch, idx) => {
          ch.style.transitionDelay = `${idx * Math.min(this.staggerMs, 14)}ms`;
          ch.classList.remove('is-active');
          ch.classList.add('is-exiting');
        });
        const exitWait = Math.min(120, 60 + chars.length * Math.min(this.staggerMs, 6));
        clearTimeout(this.exitTimer);
        this.exitTimer = setTimeout(() => {
          this.mountNext(text, true);
        }, exitWait);
      } else {
        this.mountNext(text, animate);
      }
    }

    mountNext(text, animate) {
      this.stageEl.innerHTML = '';
      const nextLine = this.buildLine(text, animate);
      this.stageEl.appendChild(nextLine);
      if (animate) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            nextLine.querySelectorAll('.rn-tr-char').forEach((ch) => {
              ch.classList.remove('is-entering');
              ch.classList.add('is-active');
            });
          });
        });
      }
    }

    next() {
      this.index = (this.index + 1) % this.texts.length;
      this.render(this.index, true);
    }

    previous() {
      this.index = (this.index - 1 + this.texts.length) % this.texts.length;
      this.render(this.index, true);
    }

    jumpTo(idx) {
      const valid = Math.max(0, Math.min(idx, this.texts.length - 1));
      if (valid !== this.index) {
        this.index = valid;
        this.render(this.index, true);
      }
    }

    reset() {
      this.jumpTo(0);
    }

    start() {
      this.stop();
      this.timer = setInterval(() => this.next(), this.intervalMs);
    }

    stop() {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
    }

    destroy() {
      this.stop();
      clearTimeout(this.exitTimer);
      if (this.onVisibility) document.removeEventListener('visibilitychange', this.onVisibility);
    }
  }

  const instances = [];
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-text-rotate]').forEach((el) => {
      instances.push(new TextRotateInstance(el));
    });
  });

  window.RownaaTextRotate = {
    instances,
    destroyAll: () => instances.forEach((inst) => inst.destroy())
  };
})();
