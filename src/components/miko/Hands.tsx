'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { MikoAnimationState } from '@/lib/contracts/entities';

export function MikoHands({
  state,
  reducedMotion,
}: {
  state: MikoAnimationState;
  reducedMotion?: boolean;
}) {
  const leftHandRef = useRef<THREE.Group>(null);
  const rightHandRef = useRef<THREE.Group>(null);
  const tRef = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    tRef.current += dt;
    const t = tRef.current;

    let lx = -0.68;
    let ly = -0.36;
    let lz = 0.14;
    let rx = 0.68;
    let ry = -0.36;
    let rz = 0.14;

    if (state === 'greeting') {
      rx = 0.8;
      ry = 0.34 + (reducedMotion ? 0 : Math.sin(t * 9) * 0.14);
      rz = 0.25;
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
    } else if (state === 'taking_a_break' || state === 'sleeping') {
      lx = -0.52;
      ly = -0.56;
      rx = 0.52;
      ry = -0.56;
    } else if (!reducedMotion) {
      ly += Math.sin(t * 2.2) * 0.045;
      ry += Math.cos(t * 2.2) * 0.045;
    }

    if (leftHandRef.current) {
      leftHandRef.current.position.lerp(new THREE.Vector3(lx, ly, lz), dt * 9);
    }
    if (rightHandRef.current) {
      rightHandRef.current.position.lerp(new THREE.Vector3(rx, ry, rz), dt * 9);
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
