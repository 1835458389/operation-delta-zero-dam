import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';

export interface PlayerMoveInput {
  forward: number; // -1..1
  right: number;   // -1..1
  sprint: boolean;
  crouch: boolean;
  jump: boolean;
  lean: number;    // -1 (Q), 0, +1 (E)
}

export class FirstPersonController {
  public yaw = 0;
  public pitch = 0;
  public position = new THREE.Vector3(0, 2, 0);
  public velocityY = 0;
  public grounded = false;
  public stamina = 100;
  public readonly maxStamina = 100;
  public isCrouching = false;
  public isSprinting = false;
  public leanAmount = 0;

  // Slide state (Direwolf tactical slide)
  private slideTimer = 0;
  private slideDir = new THREE.Vector3();
  private prevCrouch = false;

  // Smooth horizontal inertia & landing knee-compression spring
  private horizVelX = 0;
  private horizVelZ = 0;
  private wasGrounded = true;
  private landDip = 0;
  private landDipVel = 0;
  private headBobPhase = 0;
  private strafeRoll = 0;

  private body: RAPIER_NS.RigidBody;
  private collider: RAPIER_NS.Collider;
  private controller: RAPIER_NS.KinematicCharacterController;
  private currentHalfHeight = 0.52;
  private radius = 0.34;
  private eyeHeight = 1.64;

  constructor(
    private rapier: typeof RAPIER_NS,
    private world: RAPIER_NS.World,
    spawnPos: { x: number; y: number; z: number }
  ) {
    const bodyDesc = rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(spawnPos.x, spawnPos.y + 0.9, spawnPos.z);
    this.body = world.createRigidBody(bodyDesc);
    const colDesc = rapier.ColliderDesc.capsule(this.currentHalfHeight, this.radius);
    this.collider = world.createCollider(colDesc, this.body);

    this.controller = world.createCharacterController(0.03);
    this.controller.enableAutostep(0.48, 0.22, true);
    this.controller.enableSnapToGround(0.35);
    this.controller.setMaxSlopeClimbAngle((52 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((60 * Math.PI) / 180);

    const t = this.body.translation();
    this.position.set(t.x, t.y, t.z);
  }

  teleport(x: number, y: number, z: number, yaw = 0): void {
    this.body.setTranslation({ x, y: y + 0.92, z }, true);
    this.position.set(x, y + 0.92, z);
    this.velocityY = 0;
    this.horizVelX = 0;
    this.horizVelZ = 0;
    this.landDip = 0;
    this.landDipVel = 0;
    this.yaw = yaw;
    this.pitch = 0;
  }

  setPositionSmooth(x: number, y: number, z: number): void {
    this.body.setNextKinematicTranslation({ x, y: y + 0.92, z });
    this.position.set(x, y + 0.92, z);
    this.velocityY = 0;
    this.horizVelX = 0;
    this.horizVelZ = 0;
  }

  addLookDelta(dx: number, dy: number, sensitivity = 0.0022): void {
    this.yaw -= dx * sensitivity;
    this.pitch = Math.max(-Math.PI * 0.47, Math.min(Math.PI * 0.47, this.pitch - dy * sensitivity));
  }

  update(
    dt: number,
    input: PlayerMoveInput,
    options: {
      canSprint: boolean;
      canSlide: boolean;
      speedMult: number;
      exoActive: boolean;
      camera: THREE.PerspectiveCamera;
    }
  ): { speedRatio: number; movedDist: number; strafeRatio: number; isCrouching: boolean; jumped: boolean; landedImpact: number } {
    const safeDt = Math.min(0.08, Math.max(0.0001, dt));
    const wantsSlide = options.canSlide && this.isSprinting && input.crouch && !this.prevCrouch && this.grounded && this.stamina >= 18;
    if (wantsSlide) {
      this.slideTimer = options.exoActive ? 0.72 : 0.48;
      this.stamina = Math.max(0, this.stamina - 16);
      const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      this.slideDir.copy(fwd).multiplyScalar(input.forward).addScaledVector(right, input.right);
      if (this.slideDir.lengthSq() < 0.01) this.slideDir.copy(fwd);
      this.slideDir.normalize();
    }
    this.prevCrouch = input.crouch;

    this.isCrouching = input.crouch || this.slideTimer > 0;
    const targetHalfH = this.isCrouching ? 0.24 : 0.52;
    if (Math.abs(targetHalfH - this.currentHalfHeight) > 0.01) {
      this.currentHalfHeight = targetHalfH;
      this.collider.setHalfHeight(targetHalfH);
    }

    const moving = Math.abs(input.forward) > 0.05 || Math.abs(input.right) > 0.05;
    this.isSprinting = input.sprint && options.canSprint && !this.isCrouching && moving && this.stamina > 2 && input.forward > 0;

    if (this.isSprinting) {
      this.stamina = Math.max(0, this.stamina - 14 * safeDt);
    } else {
      this.stamina = Math.min(this.maxStamina, this.stamina + 16 * safeDt);
    }

    let horizSpeed = 4.65 * options.speedMult;
    if (this.isCrouching && this.slideTimer <= 0) horizSpeed *= 0.58;
    else if (this.isSprinting) horizSpeed *= 1.48;

    const desired = new THREE.Vector3();
    if (this.slideTimer > 0) {
      this.slideTimer -= safeDt;
      const slideSpeed = (options.exoActive ? 11.4 : 8.6) * options.speedMult;
      this.horizVelX = this.slideDir.x * slideSpeed;
      this.horizVelZ = this.slideDir.z * slideSpeed;
      desired.x = this.horizVelX * safeDt;
      desired.z = this.horizVelZ * safeDt;
    } else {
      const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const wishDir = new THREE.Vector3().addScaledVector(fwd, input.forward).addScaledVector(right, input.right);
      if (wishDir.lengthSq() > 1) wishDir.normalize();
      const targetVx = wishDir.x * horizSpeed;
      const targetVz = wishDir.z * horizSpeed;
      const accelRate = moving ? 20 : 15;
      const kVel = 1 - Math.exp(-safeDt * accelRate);
      this.horizVelX += (targetVx - this.horizVelX) * kVel;
      this.horizVelZ += (targetVz - this.horizVelZ) * kVel;
      desired.x = this.horizVelX * safeDt;
      desired.z = this.horizVelZ * safeDt;
    }

    let jumped = false;
    const prevVelY = this.velocityY;
    if (this.grounded && input.jump && !this.isCrouching && this.stamina >= 10) {
      this.velocityY = 6.4;
      this.grounded = false;
      jumped = true;
      this.landDipVel += 0.45;
      this.stamina = Math.max(0, this.stamina - 10);
    }
    this.velocityY = Math.max(-28, this.velocityY - 19.5 * safeDt);
    desired.y = this.velocityY * safeDt;

    this.controller.computeColliderMovement(this.collider, desired);
    const corrected = this.controller.computedMovement();
    this.grounded = this.controller.computedGrounded();
    let landedImpact = 0;
    if (!this.wasGrounded && this.grounded && prevVelY < -1.2) {
      landedImpact = Math.min(14, Math.max(0, -prevVelY));
      this.landDipVel -= landedImpact * 0.024;
    }
    this.wasGrounded = this.grounded;
    if (this.grounded && this.velocityY < 0) {
      this.velocityY = -0.8;
    }

    const curT = this.body.translation();
    const nx = curT.x + corrected.x;
    const ny = curT.y + corrected.y;
    const nz = curT.z + corrected.z;
    this.body.setNextKinematicTranslation({ x: nx, y: ny, z: nz });
    this.position.set(nx, ny, nz);

    // Critically damped landing knee-compression spring
    const springF = -170 * this.landDip - 21 * this.landDipVel;
    this.landDipVel += springF * safeDt;
    this.landDip = Math.max(-0.18, Math.min(0.06, this.landDip + this.landDipVel * safeDt));

    // Smooth eye height + Q/E Lean with wall-clip guard
    const targetEye = this.isCrouching ? 0.92 : 1.56;
    this.eyeHeight += (targetEye - this.eyeHeight) * (1 - Math.exp(-safeDt * 14));

    this.leanAmount += (input.lean - this.leanAmount) * (1 - Math.exp(-safeDt * 12));
    this.strafeRoll += (-input.right * 0.015 - this.strafeRoll) * (1 - Math.exp(-safeDt * 11));

    const movedDist = Math.hypot(corrected.x, corrected.z);
    const speedRatio = Math.min(1.4, movedDist / Math.max(0.001, 4.65 * safeDt));
    if (speedRatio > 0.08 && this.grounded) {
      this.headBobPhase += safeDt * (this.isSprinting ? 12.2 : 8.2);
    }
    const camBobY = speedRatio > 0.08 && this.grounded ? Math.sin(this.headBobPhase * 2) * 0.014 * Math.min(1, speedRatio) * (this.isCrouching ? 0.45 : 1) : 0;
    const camBobRoll = speedRatio > 0.08 && this.grounded ? Math.cos(this.headBobPhase) * 0.0035 * Math.min(1, speedRatio) : 0;

    const rightVec = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    let safeLeanDist = this.leanAmount * 0.36;
    if (Math.abs(safeLeanDist) > 0.04) {
      const dir = rightVec.clone().multiplyScalar(Math.sign(safeLeanDist));
      const ray = new this.rapier.Ray({ x: nx, y: ny - this.currentHalfHeight + this.eyeHeight * 0.5, z: nz }, dir);
      const hit = this.world.castRay(ray, Math.abs(safeLeanDist) + 0.25, true, undefined, undefined, this.collider);
      if (hit && hit.timeOfImpact < Math.abs(safeLeanDist) + 0.2) {
        safeLeanDist = Math.sign(safeLeanDist) * Math.max(0, hit.timeOfImpact - 0.2);
      }
    }

    const camBaseY = ny - this.currentHalfHeight - this.radius + this.eyeHeight + this.landDip + camBobY;
    options.camera.position.set(
      nx + rightVec.x * safeLeanDist,
      camBaseY - Math.abs(this.leanAmount) * 0.06,
      nz + rightVec.z * safeLeanDist
    );

    const euler = new THREE.Euler(this.pitch + camBobY * 0.15, this.yaw, -this.leanAmount * 0.16 + this.strafeRoll + camBobRoll, 'YXZ');
    options.camera.quaternion.setFromEuler(euler);

    return {
      speedRatio,
      movedDist,
      strafeRatio: input.right,
      isCrouching: this.isCrouching,
      jumped,
      landedImpact,
    };
  }

  getEyePosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(
      this.position.x,
      this.position.y - this.currentHalfHeight - this.radius + this.eyeHeight + this.landDip,
      this.position.z
    );
  }

  getCollider(): RAPIER_NS.Collider {
    return this.collider;
  }

  dispose(): void {
    this.world.removeCharacterController(this.controller);
    this.world.removeCollider(this.collider, true);
    this.world.removeRigidBody(this.body);
  }
}
