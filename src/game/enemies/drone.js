import * as THREE from 'three';
import { BaseEnemy } from './base.js';
import { ENEMY_STATS } from '../../data/enemies.data.js';

export class Drone extends BaseEnemy {
  constructor(opts) {
    super({ ...opts, stats: ENEMY_STATS.drone });
  }

  updateAI(dt, game) {
    const player = game.player;
    if (!player.alive) return;
    const d = this.distTo(player.x, player.z);
    const aware = this.sensePlayer(game, dt);

    if (!aware) {
      this.state = 'roam';
      this.roam(dt, game.room.walls);
      return;
    }

    const targetX = this._lastCanSeePlayer ? player.x : this.lastKnownPlayerX;
    const targetZ = this._lastCanSeePlayer ? player.z : this.lastKnownPlayerZ;
    this.aimX = (targetX - this.x);
    this.aimZ = (targetZ - this.z);
    const aimLen = Math.hypot(this.aimX, this.aimZ) || 1;
    this.aimX /= aimLen; this.aimZ /= aimLen;

    if (!this._lastCanSeePlayer || d > this.stats.attackRange * 0.9) {
      this.state = 'chase';
      this.moveToward(targetX, targetZ, dt, game.room.walls, 1);
    } else {
      this.state = 'attack';
      if (this.fireCd <= 0) {
        game.spawnEnemyProjectile(
          this.x + this.aimX * 0.6,
          this.z + this.aimZ * 0.6,
          this.aimX,
          this.aimZ,
          { speed: this.stats.projectileSpeed, damage: this.stats.projectileDamage, life: 1.4 }
        );
        this.playFireRecoilAnim();
        this.fireCd = this.stats.fireCooldown;
      }
    }
  }
}
