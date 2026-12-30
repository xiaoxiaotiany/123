import * as THREE from 'three';

/**
 * Composite sculpted 3D pinching fingers rig that approaches the stretched stocking
 * apex from a graceful 3/4 side-profile angle so both thumb and index finger read
 * unmistakably against the leg without clipping into the thigh or obscuring the rip.
 */
export class PinchHandRig {
  public readonly group: THREE.Group;
  private readonly fingerRig: THREE.Group;
  private readonly thumbPivot: THREE.Group;
  private readonly indexPivot: THREE.Group;
  private readonly middlePivot: THREE.Group;
  private readonly tensionRing: THREE.Mesh;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly handMat: THREE.MeshPhysicalMaterial;
  private readonly nailMat: THREE.MeshPhysicalMaterial;
  private readonly quatTarget = new THREE.Quaternion();
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly lookMat = new THREE.Matrix4();
  private readonly zAxis = new THREE.Vector3();
  private readonly xAxis = new THREE.Vector3();
  private readonly yAxis = new THREE.Vector3();

  private visibleOpacity = 0;
  private wasActive = false;
  private shimmerPhase = 0;

  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'pinch_hand_rig';
    this.group.visible = false;
    this.group.renderOrder = 12;

    // Warm porcelain-skin finish matching the editorial studio figure
    this.handMat = new THREE.MeshPhysicalMaterial({
      color: 0xefd0be,
      roughness: 0.42,
      metalness: 0.01,
      clearcoat: 0.18,
      clearcoatRoughness: 0.4,
      transparent: true,
      opacity: 0.94,
      depthWrite: true,
    });

    this.nailMat = new THREE.MeshPhysicalMaterial({
      color: 0xe7aba2,
      roughness: 0.16,
      metalness: 0.04,
      clearcoat: 0.88,
      transparent: true,
      opacity: 0.98,
    });

    // Crisp tension ring right around the pinched stocking apex
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xf2c59f,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.tensionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.048, 0.068, 32),
      this.ringMat
    );
    this.tensionRing.position.set(0, 0, 0.018);
    this.group.add(this.tensionRing);

    // Side-angled container so fingers enter at a graceful ~48° editorial profile
    this.fingerRig = new THREE.Group();
    this.fingerRig.position.set(0, 0, 0.025);
    this.fingerRig.rotation.y = 0.72;
    this.group.add(this.fingerRig);

    const buildFinger = (
      len1: number,
      len2: number,
      radius: number,
      curlDir: 1 | -1
    ): THREE.Group => {
      const root = new THREE.Group();

      // Distal phalanx touching the pinch point near local origin
      const seg2 = new THREE.Mesh(
        new THREE.CapsuleGeometry(radius * 0.86, len2, 8, 14),
        this.handMat
      );
      seg2.position.set(0, 0, len2 * 0.5 + radius * 0.6);
      seg2.rotation.x = Math.PI / 2;
      root.add(seg2);

      // Almond fingernail on the outer face of the fingertip
      const nail = new THREE.Mesh(
        new THREE.SphereGeometry(radius * 0.76, 10, 8),
        this.nailMat
      );
      nail.scale.set(0.86, 0.24, 1.38);
      nail.position.set(0, curlDir * radius * 0.72, radius * 0.85);
      root.add(nail);

      // Proximal phalanx curving smoothly back toward the hand
      const prox = new THREE.Group();
      prox.position.set(0, 0, len2 + radius * 1.05);
      prox.rotation.x = -curlDir * 0.34;

      const seg1 = new THREE.Mesh(
        new THREE.CapsuleGeometry(radius, len1, 8, 14),
        this.handMat
      );
      seg1.position.set(0, 0, len1 * 0.52);
      seg1.rotation.x = Math.PI / 2;
      prox.add(seg1);

      root.add(prox);
      return root;
    };

    // Lower thumb pinching upward toward fabric apex
    this.thumbPivot = new THREE.Group();
    this.thumbPivot.position.set(0, -0.052, 0.01);
    const thumb = buildFinger(0.15, 0.11, 0.036, -1);
    thumb.rotation.x = -0.32;
    this.thumbPivot.add(thumb);

    // Upper index finger pinching downward onto fabric apex
    this.indexPivot = new THREE.Group();
    this.indexPivot.position.set(0, 0.056, 0.01);
    const indexF = buildFinger(0.18, 0.125, 0.031, 1);
    indexF.rotation.x = 0.28;
    this.indexPivot.add(indexF);

    // Graceful supporting middle finger arched slightly behind index
    this.middlePivot = new THREE.Group();
    this.middlePivot.position.set(0.058, 0.072, 0.04);
    const middleF = buildFinger(0.175, 0.118, 0.029, 1);
    middleF.rotation.x = 0.38;
    middleF.rotation.y = 0.12;
    this.middlePivot.add(middleF);

    // Sculpted back-of-hand & wrist tapering gently away outside the leg
    const palm = new THREE.Mesh(
      new THREE.SphereGeometry(0.105, 16, 14),
      this.handMat
    );
    palm.scale.set(0.95, 0.72, 1.42);
    palm.position.set(0.03, 0.012, 0.36);

    this.fingerRig.add(this.thumbPivot, this.indexPivot, this.middlePivot, palm);
  }

  /**
   * Updates position, side-profile orientation outside the leg, pinch squeeze,
   * and pre-snap micro-tension tremble.
   */
  update(
    active: boolean,
    worldPos: THREE.Vector3,
    outwardNormal: THREE.Vector3,
    pullDir: THREE.Vector3,
    cameraPos: THREE.Vector3,
    tension: number,
    dt: number,
    instantFade = false
  ): void {
    if (!active) {
      if (instantFade) {
        this.visibleOpacity = 0;
        this.wasActive = false;
        this.group.visible = false;
        return;
      }
      const kOut = 1 - Math.exp(-28 * dt);
      this.visibleOpacity += (0 - this.visibleOpacity) * kOut;
      if (this.visibleOpacity < 0.04) {
        this.visibleOpacity = 0;
        this.wasActive = false;
        this.group.visible = false;
        return;
      }
    } else {
      if (instantFade || !this.wasActive) {
        this.visibleOpacity = 1;
      } else {
        const kIn = 1 - Math.exp(-26 * dt);
        this.visibleOpacity += (1 - this.visibleOpacity) * kIn;
      }
    }

    this.group.visible = true;
    this.shimmerPhase += dt * (30 + tension * 44);

    // Guarantee local +Z always faces outward toward the viewer (never inverted inside leg)
    this.zAxis.copy(outwardNormal);
    const toCamX = cameraPos.x - worldPos.x;
    const toCamY = cameraPos.y - worldPos.y;
    const toCamZ = cameraPos.z - worldPos.z;
    if (this.zAxis.x * toCamX + this.zAxis.y * toCamY + this.zAxis.z * toCamZ < 0) {
      this.zAxis.negate();
    }
    if (pullDir.lengthSq() > 1e-5) {
      this.zAxis.addScaledVector(pullDir, 0.35).normalize();
    }

    // Subtle physical finger tremble right before snap threshold (tension > 0.6)
    const shakeAmp = Math.max(0, tension - 0.6) * 0.012;
    const jx = Math.sin(this.shimmerPhase * 1.3) * shakeAmp;
    const jy = Math.cos(this.shimmerPhase * 1.7) * shakeAmp;

    // Offset cleanly outside the pinched stocking peak along verified outward Z-axis
    this.group.position.set(
      worldPos.x + this.zAxis.x * 0.032 + jx,
      worldPos.y + this.zAxis.y * 0.032 + jy,
      worldPos.z + this.zAxis.z * 0.032
    );

    this.xAxis.crossVectors(this.upVec, this.zAxis);
    if (this.xAxis.lengthSq() < 1e-4) {
      this.xAxis.set(1, 0, 0);
    } else {
      this.xAxis.normalize();
    }
    this.yAxis.crossVectors(this.zAxis, this.xAxis).normalize();

    // Flip approach side cleanly depending on left vs right leg so hand approaches from outer side
    this.fingerRig.rotation.y = worldPos.x >= 0 ? 0.78 : -0.78;

    this.lookMat.makeBasis(this.xAxis, this.yAxis, this.zAxis);
    this.quatTarget.setFromRotationMatrix(this.lookMat);
    if (!this.wasActive || instantFade) {
      this.group.quaternion.copy(this.quatTarget);
    } else {
      this.group.quaternion.slerp(this.quatTarget, 1 - Math.exp(-24 * dt));
    }
    this.wasActive = active;

    // Fingers pinch tighter together as elastic tension builds!
    const clampT = THREE.MathUtils.clamp(tension, 0, 1);
    const pinchClose = 0.028 * clampT;
    this.thumbPivot.position.y = -0.052 + pinchClose;
    this.indexPivot.position.y = 0.056 - pinchClose;
    this.middlePivot.position.y = 0.072 - pinchClose * 0.65;

    // Crisp tension halo ring expands & warms toward snap crimson-amber
    const ringScale = 0.85 + clampT * 1.15;
    this.tensionRing.scale.set(ringScale, ringScale, 1);
    this.ringMat.opacity = (0.28 + clampT * 0.58) * this.visibleOpacity;
    this.ringMat.color.setRGB(
      0.96,
      THREE.MathUtils.lerp(0.84, 0.4, clampT * clampT),
      THREE.MathUtils.lerp(0.68, 0.3, clampT * clampT)
    );

    this.handMat.opacity = 0.94 * this.visibleOpacity;
    this.nailMat.opacity = 0.98 * this.visibleOpacity;
  }

  dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    this.handMat.dispose();
    this.nailMat.dispose();
    this.ringMat.dispose();
  }
}
