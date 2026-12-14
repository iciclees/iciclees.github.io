// @ts-check
/**
 * The "You won!" overlay: prize picture and name, confetti and the fanfare.
 * Resolves when "Next player" is tapped (or after the auto-dismiss delay).
 */
import { h, prizeVisual } from '../ui/dom.js';
import { fireConfetti } from './confetti.js';

/**
 * @param {object} o
 * @param {string} o.prizeName
 * @param {string | null} o.imageUrl
 * @param {string | null} o.emoji
 * @param {string} o.playerName
 * @param {boolean} o.practice
 * @param {string[]} o.confettiColors
 * @param {number} o.autoDismissSec  0 = wait for the button
 * @returns {Promise<void>}
 */
export function showResult(o) {
  return new Promise((resolve) => {
    const canvas = h('canvas', { class: 'confetti-canvas' });
    const nextBtn = h('button', { class: 'next-btn', type: 'button' }, 'Next player');
    const countdown = h('div', { class: 'auto-dismiss' });
    const heading = o.practice ? 'Practice spin' : o.playerName ? `Congratulations, ${o.playerName}!` : 'Congratulations!';
    const overlay = h('div', { class: 'result-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': heading },
      canvas,
      h('div', { class: 'result-card' },
        h('div', { class: 'result-heading' }, heading),
        h('div', { class: 'result-sub' }, o.practice ? 'This would have won:' : 'You won'),
        prizeVisual(o.imageUrl, o.emoji, 'result-visual'),
        h('div', { class: 'result-prize' }, o.prizeName),
        o.practice ? h('div', { class: 'result-practice' }, 'Practice mode: nothing was awarded') : null,
        nextBtn,
        countdown,
      ),
    );
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('show'));
    const stopConfetti = fireConfetti(canvas, o.confettiColors);

    /** @type {number | undefined} */
    let timer;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearInterval(timer);
      document.removeEventListener('keydown', onKey);
      overlay.classList.remove('show');
      setTimeout(() => {
        stopConfetti();
        overlay.remove();
      }, 250);
      resolve();
    };
    /** @param {KeyboardEvent} e */
    const onKey = (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
        e.preventDefault();
        finish();
      }
    };
    nextBtn.addEventListener('click', finish);
    // Keyboard: wait a moment so the Enter that started the spin can't dismiss it.
    setTimeout(() => !done && document.addEventListener('keydown', onKey), 800);
    setTimeout(() => !done && nextBtn.focus(), 800);

    if (o.autoDismissSec > 0 && o.autoDismissSec < 1) {
      setTimeout(finish, o.autoDismissSec * 1000); // debug auto-spin: no countdown
    } else if (o.autoDismissSec > 0) {
      let left = o.autoDismissSec;
      const show = () => (countdown.textContent = `Next player in ${left}s`);
      show();
      timer = window.setInterval(() => {
        left -= 1;
        if (left <= 0) finish();
        else show();
      }, 1000);
    }
  });
}
