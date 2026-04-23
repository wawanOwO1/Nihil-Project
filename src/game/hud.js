import { getFragmentById } from '../data/fragments.data.js';
import { fragmentChipEnter, pulseValue, setBarValue, stageIntroInOut, toastInOut } from './ui/animator.js';
import * as THREE from 'three';
import { rarityColor } from '../data/weapons.data.js';

const STAGE_SUBTITLES = {
  1: 'The Lobby',
  2: 'The BreakRoom',
  3: 'The The lounge',
  4: 'The MeetingRoom',
  5: 'The Awaking Supervisor',
  6: 'The Conffrence Room',
  7: 'The HR',
  8: 'The Manager',
  9: 'who can’t be bothered',
  10: 'The Top',
};

export class HUD {
  constructor() {
    this.el = document.getElementById('hud');
    this.hpFill = document.getElementById('hp-fill');
    this.hpText = document.getElementById('hp-text');
    this.roomNum = document.getElementById('room-num');
    this.roomTotal = document.getElementById('room-total');
    this.dashFill = document.getElementById('dash-fill');
    this.leftWeaponName = document.getElementById('weapon-left-name');
    this.leftWeaponAmmo = document.getElementById('weapon-left-ammo');
    this.rightWeaponName = document.getElementById('weapon-right-name');
    this.rightWeaponAmmo = document.getElementById('weapon-right-ammo');
    this.leftWeaponSlot = document.getElementById('weapon-left-slot');
    this.rightWeaponSlot = document.getElementById('weapon-right-slot');
    this.fragsList = document.getElementById('fragments-list');
    this.toastEl = document.getElementById('toast');
    this.stageIntroEl = document.getElementById('stage-intro');
    this.stageIntroMain = document.getElementById('stage-intro-main');
    this.stageIntroSub = document.getElementById('stage-intro-sub');
    this.dropTooltipEl = document.getElementById('drop-tooltip');
    this.dropTooltipName = document.getElementById('drop-tooltip-name');
    this.dropTooltipMeta = document.getElementById('drop-tooltip-meta');
    this.dropTooltipHint = document.getElementById('drop-tooltip-hint');
    this._dropTooltipRarityClass = '';
    this._toastTween = null;
    this._prevRoom = null;
    this._prevHp = null;
    this.exitIndicator = document.createElement('div');
    this.exitIndicator.className = 'exit-indicator hidden';
    this.exitIndicator.innerHTML = '<span class="exit-indicator-arrow"></span><span class="exit-indicator-label">EXIT</span>';
    this.el.appendChild(this.exitIndicator);
    this._indicatorVec = new THREE.Vector3();
  }

  show() { this.el.classList.remove('hidden'); }
  hide() {
    this.el.classList.add('hidden');
    this.exitIndicator?.classList.add('hidden');
    this.hideDropTooltip();
  }

  update(player, roomIndex, totalRooms) {
    const pct = Math.max(0, Math.min(1, player.hp / player.maxHp));
    setBarValue(this.hpFill, pct, { duration: 0.14, ease: 'power2.out' });
    if (this._prevHp !== null && this._prevHp !== player.hp) {
      pulseValue(this.hpText, { scale: 1.08, duration: 0.15 });
    }
    this.hpText.textContent = `${player.hp} / ${player.maxHp}`;
    this.roomNum.textContent = String(roomIndex + 1);
    if (this._prevRoom !== null && this._prevRoom !== roomIndex) {
      pulseValue(this.roomNum, { scale: 1.2, duration: 0.22 });
    }
    if (this.roomTotal) this.roomTotal.textContent = String(totalRooms);
    const staminaPct = Math.max(0, Math.min(1, player.stamina ?? 1));
    setBarValue(this.dashFill, staminaPct, { duration: 0.06, ease: 'none' });
    this._syncHandHud('left', player.getHandHudState?.('left'));
    this._syncHandHud('right', player.getHandHudState?.('right'));
    this._prevRoom = roomIndex;
    this._prevHp = player.hp;
  }

  _syncHandHud(hand, state) {
    if (!state) return;
    const nameEl = hand === 'left' ? this.leftWeaponName : this.rightWeaponName;
    const ammoEl = hand === 'left' ? this.leftWeaponAmmo : this.rightWeaponAmmo;
    const slotEl = hand === 'left' ? this.leftWeaponSlot : this.rightWeaponSlot;
    if (nameEl) nameEl.textContent = state.weaponName.toUpperCase();
    if (ammoEl) {
      if (state.ammoInMag === null) ammoEl.textContent = 'MELEE';
      else if (state.isReloading) ammoEl.textContent = `${state.ammoInMag} / ${state.ammoReserve} RELOADING`;
      else ammoEl.textContent = `${state.ammoInMag} / ${state.ammoReserve}`;
    }
    if (slotEl) slotEl.style.borderColor = rarityColor(state.rarity);
  }

  setFragments(ids) {
    this.fragsList.innerHTML = '';
    for (const id of ids) {
      const f = getFragmentById(id);
      if (!f) continue;
      const el = document.createElement('div');
      el.className = 'frag-chip';
      el.textContent = f.name.toUpperCase();
      el.style.color = '#' + f.color.toString(16).padStart(6, '0');
      el.style.borderColor = '#' + f.color.toString(16).padStart(6, '0');
      this.fragsList.appendChild(el);
      fragmentChipEnter(el, { delay: this.fragsList.children.length * 0.03 });
    }
  }

  toast(msg, ms = 1400) {
    this.toastEl.textContent = msg;
    this._toastTween?.kill();
    this._toastTween = toastInOut(this.toastEl, ms);
  }

  showStageIntro(stageNum) {
    if (!this.stageIntroEl || !this.stageIntroMain || !this.stageIntroSub) return;
    const parsed = Number(stageNum);
    const safeStage = Number.isFinite(parsed) ? Math.max(1, Math.floor(parsed)) : 1;
    this.stageIntroMain.textContent = STAGE_SUBTITLES[safeStage] || 'The Depth';
    this.stageIntroSub.textContent = `DEPTH LEVEL .${String(safeStage).padStart(2, '0')}`;
    stageIntroInOut(this.stageIntroEl, this.stageIntroMain, this.stageIntroSub, { holdMs: 1150 });
  }

  showDropTooltip({ name = '', meta = '', hint = '', rarity = '' } = {}) {
    if (!this.dropTooltipEl) return;
    if (this._dropTooltipRarityClass) {
      this.dropTooltipEl.classList.remove(this._dropTooltipRarityClass);
      this._dropTooltipRarityClass = '';
    }
    const rarityClass = rarity ? `rarity-${rarity}` : '';
    if (rarityClass) {
      this.dropTooltipEl.classList.add(rarityClass);
      this._dropTooltipRarityClass = rarityClass;
    }
    if (this.dropTooltipName) this.dropTooltipName.textContent = name;
    if (this.dropTooltipMeta) this.dropTooltipMeta.textContent = meta;
    if (this.dropTooltipHint) this.dropTooltipHint.textContent = hint;
    this.dropTooltipEl.classList.remove('hidden');
    this.dropTooltipEl.classList.add('visible');
    this.dropTooltipEl.setAttribute('aria-hidden', 'false');
  }

  moveDropTooltip(screenX, screenY, viewportWidth = window.innerWidth, viewportHeight = window.innerHeight) {
    if (!this.dropTooltipEl || this.dropTooltipEl.classList.contains('hidden')) return;
    const margin = 14;
    const cursorOffsetX = 18;
    const cursorOffsetY = 16;
    const tooltipRect = this.dropTooltipEl.getBoundingClientRect();
    let x = screenX + cursorOffsetX;
    let y = screenY + cursorOffsetY;
    if (x + tooltipRect.width > viewportWidth - margin) {
      x = Math.max(margin, screenX - tooltipRect.width - 12);
    }
    if (y + tooltipRect.height > viewportHeight - margin) {
      y = Math.max(margin, viewportHeight - tooltipRect.height - margin);
    }
    this.dropTooltipEl.style.left = `${x}px`;
    this.dropTooltipEl.style.top = `${y}px`;
  }

  hideDropTooltip() {
    if (!this.dropTooltipEl) return;
    this.dropTooltipEl.classList.remove('visible');
    this.dropTooltipEl.classList.add('hidden');
    this.dropTooltipEl.setAttribute('aria-hidden', 'true');
    if (this._dropTooltipRarityClass) {
      this.dropTooltipEl.classList.remove(this._dropTooltipRarityClass);
      this._dropTooltipRarityClass = '';
    }
  }

  updateExitIndicator(room, camera) {
    if (!this.exitIndicator || !room?.doorOpen || !room?.door || !camera) {
      this.exitIndicator?.classList.add('hidden');
      return;
    }

    const doorY = room.door.mesh?.position?.y ?? 1.2;
    this._indicatorVec.set(room.door.x, doorY, room.door.z).project(camera);
    const zInFront = this._indicatorVec.z >= -1 && this._indicatorVec.z <= 1;
    const onScreen = zInFront
      && this._indicatorVec.x >= -1 && this._indicatorVec.x <= 1
      && this._indicatorVec.y >= -1 && this._indicatorVec.y <= 1;

    if (onScreen) {
      this.exitIndicator.classList.add('hidden');
      return;
    }

    let ndcX = this._indicatorVec.x;
    let ndcY = this._indicatorVec.y;
    if (this._indicatorVec.z > 1) {
      // Behind-camera projections can flip direction; invert for intuitive pointer direction.
      ndcX *= -1;
      ndcY *= -1;
    }

    const width = window.innerWidth;
    const height = window.innerHeight;
    const rawScreenX = (ndcX * 0.5 + 0.5) * width;
    const rawScreenY = (-ndcY * 0.5 + 0.5) * height;
    const margin = 36;
    const clampedX = Math.max(margin, Math.min(width - margin, rawScreenX));
    const clampedY = Math.max(margin, Math.min(height - margin, rawScreenY));
    const angle = Math.atan2(rawScreenY - height * 0.5, rawScreenX - width * 0.5);

    this.exitIndicator.style.left = `${clampedX}px`;
    this.exitIndicator.style.top = `${clampedY}px`;
    this.exitIndicator.style.transform = 'translate(-50%, -50%)';
    const arrow = this.exitIndicator.querySelector('.exit-indicator-arrow');
    if (arrow) arrow.style.transform = `rotate(${angle}rad)`;
    this.exitIndicator.classList.remove('hidden');
  }
}
