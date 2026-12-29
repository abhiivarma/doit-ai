'use client';

import { useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { MikoAnimationState } from '@/lib/contracts/entities';
import type { MikoLiveRef } from './Face';

export function MikoHands({
  state,
  liveRef,
  reducedMotion,
}: {
  state: MikoAnimationState;
  liveRef?: MutableRefObject<MikoLiveRef>;
  reducedMotion?: boolean;
}) {
  const leftHandRef = useRef<THREE.Group>(null);
  const rightHandRef = useRef<THREE.Group>(null);
  const leftVelRef = useRef({ x: 0, y: 0, z: 0 });
  const rightVelRef = useRef({ x: 0, y: 0, z: 0 });
  const tRef = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    tRef.current += dt;
    const t = tRef.current;
    const live = liveRef?.current;

    let lx = -0.68;
    let ly = -0.36;
    let lz = 0.14;
    let rx = 0.68;
    let ry = -0.36;
    let rz = 0.14;

    if (state === 'greeting' || (live && live.poke > 0.25)) {
      rx = 0.78;
      ry = 0.32 + (reducedMotion ? 0 : Math.sin(t * 11) * 0.15);
      rz = 0.22;
    } else if (state === 'reading') {
      lx = -0.38;
      ly = -0.44;
      lz = 0.52;
      rx = 0.38;
      ry = -0.44;
      rz = 0.52;
    } else if (state === 'writing') {
      lx = -0.44;
      ly = -0.46;
      lz = 0.48;
      rx = 0.38 + (reducedMotion ? 0 : Math.sin(t * 10) * 0.07);
      ry = -0.46 + (reducedMotion ? 0 : Math.cos(t * 10) * 0.04);
      rz = 0.55;
    } else if (state === 'thinking') {
      rx = 0.34;
      ry = -0.14;
      rz = 0.52;
    } else if (state === 'celebrating' || state === 'victory_dance') {
      ly = 0.32 + (reducedMotion ? 0 : Math.sin(t * 10) * 0.16);
      ry = 0.32 + (reducedMotion ? 0 : Math.cos(t * 10) * 0.16);
    } else if (state === 'encouraging') {
      lx = -0.58;
      ly = -0.08 + (reducedMotion ? 0 : Math.sin(t * 6) * 0.09);
      lz = 0.34;
      rx = 0.58;
      ry = -0.08 + (reducedMotion ? 0 : Math.sin(t * 6) * 0.09);
      rz = 0.34;
    } else if (state === 'floating') {
      lx = -0.78;
      ly = -0.22 + (reducedMotion ? 0 : Math.sin(t * 1.8) * 0.08);
      rx = 0.78;
      ry = -0.22 + (reducedMotion ? 0 : Math.cos(t * 1.8) * 0.08);
    } else if (state === 'taking_a_break' || state === 'sleeping' || (live && live.sleepy > 0.5)) {
      lx = -0.52;
      ly = -0.56;
      rx = 0.52;
      ry = -0.56;
    } else if (!reducedMotion) {
      ly += Math.sin(t * 2.15) * 0.055;
      ry += Math.cos(t * 2.15) * 0.055;
    }

    // Spring lag behind body movement & dragging velocity
    if (live && !reducedMotion) {
      const lagX = THREE.MathUtils.clamp(-live.dragVx * 0.0085 - live.gazeX * 0.06, -0.22, 0.22);
      const lagY = THREE.MathUtils.clamp(live.dragVy * 0.0085 + live.gazeY * 0.04, -0.18, 0.18);
      const startledLift = live.startled > 0.2 ? 0.24 * live.startled : 0;
      lx += lagX;
      ly += lagY + startledLift;
      rx += lagX * 0.92;
      ry += lagY + startledLift;
    }

    const stiffness = 120;
    const damping = 12;

    if (leftHandRef.current) {
      const pos = leftHandRef.current.position;
      const v = leftVelRef.current;
      v.x += ((lx - pos.x) * stiffness - v.x * damping) * dt;
      v.y += ((ly - pos.y) * stiffness - v.y * damping) * dt;
      v.z += ((lz - pos.z) * stiffness - v.z * damping) * dt;
      pos.x += v.x * dt;
      pos.y += v.y * dt;
      pos.z += v.z * dt;
    }
    if (rightHandRef.current) {
      const pos = rightHandRef.current.position;
      const v = rightVelRef.current;
      v.x += ((rx - pos.x) * stiffness - v.x * damping) * dt;
      v.y += ((ry - pos.y) * stiffness - v.y * damping) * dt;
      v.z += ((rz - pos.z) * stiffness - v.z * damping) * dt;
      pos.x += v.x * dt;
      pos.y += v.y * dt;
      pos.z += v.z * dt;
    }
  });

  return (
    <group>
      <group ref={leftHandRef} position={[-0.68, -0.36, 0.14]} rotation={[0.2, 0, -0.25]}>
        <mesh>
          <capsuleGeometry args={[0.105, 0.11, 8, 14]} />
          <meshStandardMaterial color="#FAFBFD" roughness={0.18} metalness={0.1} />
        </mesh>
      </group>
      <group ref={rightHandRef} position={[0.68, -0.36, 0.14]} rotation={[0.2, 0, 0.25]}>
        <mesh>
          <capsuleGeometry args={[0.105, 0.11, 8, 14]} />
          <meshStandardMaterial color="#FAFBFD" roughness={0.18} metalness={0.1} />
        </mesh>
      </group>
    </group>
  );
}
