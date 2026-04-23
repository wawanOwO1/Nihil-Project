import { hideOverlay, showOverlay } from './animator.js';
import { killMenuTitleIntro, playMenuTitleIntro } from './menuTitleIntro.js';

export class MenuController {
  constructor() {
    this.menu = document.getElementById('menu');
    this.pause = document.getElementById('pause');
    this.gameOver = document.getElementById('game-over');
    this.victory = document.getElementById('victory');
    this.goStats = document.getElementById('go-stats');
    this.loadingStatus = document.getElementById('menu-loading-status');
    this.loadingStatusText = this.loadingStatus?.querySelector('.menu-loading-text') || null;
  }

  showMenu() {
    this._show(this.menu);
    playMenuTitleIntro(this.menu);
  }
  hideMenu() {
    killMenuTitleIntro(this.menu);
    this._hide(this.menu);
  }

  // Text == null/empty -> hide the badge. Otherwise show it with the message.
  // Purely informational: never blocks input.
  setLoadingState(text) {
    if (!this.loadingStatus) return;
    if (!text) {
      this.loadingStatus.hidden = true;
      if (this.loadingStatusText) this.loadingStatusText.textContent = '';
      return;
    }
    this.loadingStatus.hidden = false;
    if (this.loadingStatusText) this.loadingStatusText.textContent = text;
  }
  showPause() { this._show(this.pause); }
  hidePause() { this._hide(this.pause); }
  showGameOver(room) {
    if (this.goStats) this.goStats.textContent = `Reached Room ${room} / 10`;
    this._show(this.gameOver);
  }
  hideGameOver() { this._hide(this.gameOver); }
  showVictory() { this._show(this.victory); }
  hideVictory() { this._hide(this.victory); }

  _show(el) {
    showOverlay(el);
  }
  _hide(el) {
    hideOverlay(el);
  }
}
