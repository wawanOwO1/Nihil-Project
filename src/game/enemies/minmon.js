import * as THREE from 'three';
import { BaseEnemy } from './base.js';
import { ENEMY_STATS } from '../../data/enemies.data.js';
import { circleVsCircle } from '../../engine/collision.js';

export class Minmon extends BaseEnemy {
  constructor(opts) {
    super({ ...opts, stats: ENEMY_STATS.minmon });
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.strafeTimer = 0.3 + Math.random() * 0.6;
  }

  buildMesh() {
    super.buildMesh();
    this.group.scale.setScalar(0.78);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 8, 8),
      new THREE.MeshStandardMaterial({
        color: this.stats.accentColor,
        emissive: this.stats.accentColor,
        emissiveIntensity: 0.95,
        roughness: 0.25,
        metalness: 0.1,
      })
    );
    core.position.set(0, 1.15, 0.36);
    this.group.add(core);
    this._core = core;
  }

  updateAI(dt, game) {
    const player = game.player;
    if (!player.alive) return;

    const aware = this.sensePlayer(game, dt);
    const d = this.distTo(player.x, player.z);
    const pressureAware = aware || d <= this.stats.sightRange * 0.6;

    if (!pressureAware) {
      this.state = 'roam';
      this.roam(dt, game.room.walls);
      return;
    }

    const targetX = this._lastCanSeePlayer ? player.x : this.lastKnownPlayerX;
    const targetZ = this._lastCanSeePlayer ? player.z : this.lastKnownPlayerZ;

    this.aimX = targetX - this.x;
    this.aimZ = targetZ - this.z;
    const aimLen = Math.hypot(this.aimX, this.aimZ) || 1;
    this.aimX /= aimLen;
    this.aimZ /= aimLen;

    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeDir = Math.random() < 0.5 ? 1 : -1;
      this.strafeTimer = 0.2 + Math.random() * 0.7;
    }

    const nearBand = this.stats.attackRange * 2.1;
    if (d > nearBand || !this._lastCanSeePlayer) {
      this.state = 'chase';
      this.moveToward(targetX, targetZ, dt, game.room.walls, 1.2);
    } else {
      // Keep moving during pressure so packs naturally spread around the player.
      const sideX = -this.aimZ * this.strafeDir;
      const sideZ = this.aimX * this.strafeDir;
      const tx = player.x + sideX * 1.7;
      const tz = player.z + sideZ * 1.7;
      this.state = 'swarm';
      this.moveToward(tx, tz, dt, game.room.walls, 1.08);

      // Movement rewrites aim; restore aim toward target for cleaner facing.
      this.aimX = targetX - this.x;
      this.aimZ = targetZ - this.z;
      const restoreLen = Math.hypot(this.aimX, this.aimZ) || 1;
      this.aimX /= restoreLen;
      this.aimZ /= restoreLen;
    }

    if (this._core) {
      this._core.material.emissiveIntensity = this.state === 'swarm' ? 1.5 : 0.95;
    }

    if (
      this.fireCd <= 0 &&
      circleVsCircle(this.x, this.z, this.stats.attackRange, player.x, player.z, player.radius)
    ) {
      player.takeDamage(this.stats.meleeDamage, game);
      this.fireCd = this.stats.fireCooldown;
    }
  }
}
