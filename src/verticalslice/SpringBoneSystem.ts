import * as THREE from 'three';

interface SpringBoneEntry {
  bone: THREE.Bone;
  baseQuat: THREE.Quaternion;
  stiffness: number;
  damping: number;
  windFactor: number;
  velFactor: number;
  phase: number;
  curX: number;
  curZ: number;
  velX: number;
  velZ: number;
}

/**
 * Real-time Spring-Bone Cloth & Hair Secondary Motion Simulator!
 * Drives Reaper's 6 tattered cloak bones & Witch's 6 flowing hair + 4 skirt hem bones
 * using damped harmonic spring physics responding to movement velocity, angular whip & graveyard wind!
 */
export class SpringBoneController {
  private entries: SpringBoneEntry[] = [];
  private tmpEuler = new THREE.Euler();
  private tmpQuat = new THREE.Quaternion();

  attachByPrefix(
    root: THREE.Object3D,
    prefixes: string[],
    opts: { stiffness?: number; damping?: number; windFactor?: number; velFactor?: number } = {}
  ): number {
    let count = 0;
    root.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) {
        const bone = obj as THREE.Bone;
        if (prefixes.some((p) => bone.name.startsWith(p))) {
          this.entries.push({
            bone,
            baseQuat: bone.quaternion.clone(),
            stiffness: opts.stiffness ?? 32,
            damping: opts.damping ?? 6.5,
            windFactor: opts.windFactor ?? 0.22,
            velFactor: opts.velFactor ?? 0.14,
            phase: count * 1.17 + 0.3,
            curX: 0,
            curZ: 0,
            velX: 0,
            velZ: 0,
          });
          count++;
        }
      }
    });
    return count;
  }

  /**
   * Call AFTER AnimationMixer.update(dt) so spring physics adds organic secondary motion on top of skeletal clips!
   */
  update(dt: number, time: number, forwardSpeed: number, lateralTurnVel: number): void {
    const safeDt = Math.min(0.033, dt);
    const windGust = Math.sin(time * 2.1) * 0.65 + Math.sin(time * 4.7) * 0.35;

    for (const e of this.entries) {
      const targetX =
        Math.min(0.30, forwardSpeed * e.velFactor) +
        (windGust * 0.5 + Math.sin(time * 3.2 + e.phase) * 0.5) * e.windFactor;
      const targetZ =
        Math.max(-0.18, Math.min(0.18, -lateralTurnVel * 0.07)) +
        Math.cos(time * 2.7 + e.phase * 1.3) * (e.windFactor * 0.58);

      // Damped harmonic spring integration
      const accX = (targetX - e.curX) * e.stiffness - e.velX * e.damping;
      const accZ = (targetZ - e.curZ) * e.stiffness - e.velZ * e.damping;
      e.velX += accX * safeDt;
      e.velZ += accZ * safeDt;
      e.curX = Math.max(-0.22, Math.min(0.36, e.curX + e.velX * safeDt));
      e.curZ = Math.max(-0.18, Math.min(0.18, e.curZ + e.velZ * safeDt));

      // CRITICAL: Always compose from rest baseQuat so non-keyframed spring bones NEVER accumulate spin!
      this.tmpEuler.set(e.curX, 0, e.curZ, 'XYZ');
      this.tmpQuat.setFromEuler(this.tmpEuler);
      e.bone.quaternion.copy(e.baseQuat).multiply(this.tmpQuat);
    }
  }
}
