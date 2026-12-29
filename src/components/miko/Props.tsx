'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import type { MikoAnimationState } from '@/lib/contracts/entities';

export function MikoProps({
  state,
  accessory,
  reducedMotion,
}: {
  state: MikoAnimationState;
  accessory?: string;
  reducedMotion?: boolean;
}) {
  const haloRef = useRef<THREE.Mesh>(null);
  const pencilRef = useRef<THREE.Group>(null);
  const tRef = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    tRef.current += dt;
    if (haloRef.current && !reducedMotion && accessory === 'acc:starlight-halo') {
      haloRef.current.rotation.z = tRef.current * 0.7;
    }
    if (pencilRef.current && state === 'writing' && !reducedMotion) {
      pencilRef.current.position.x = 0.42 + Math.sin(tRef.current * 10) * 0.07;
    }
  });

  const showBook = state === 'reading' || state === 'writing';
  const showPencil = state === 'writing';
  const showPillow = state === 'taking_a_break' || state === 'sleeping';

  return (
    <group>
      {/* Miniature open study book when reading/writing (kept mounted, toggled via visible to avoid GPU geometry churn) */}
      <group visible={showBook} position={[0, -0.52, 0.62]} rotation={[0.4, 0, 0]}>
        <RoundedBox args={[0.32, 0.04, 0.4]} radius={0.015} position={[-0.16, 0, 0]} rotation={[0, 0, 0.16]}>
          <meshStandardMaterial color="#6366F1" roughness={0.45} />
        </RoundedBox>
        <RoundedBox args={[0.32, 0.04, 0.4]} radius={0.015} position={[0.16, 0, 0]} rotation={[0, 0, -0.16]}>
          <meshStandardMaterial color="#6366F1" roughness={0.45} />
        </RoundedBox>
        <RoundedBox args={[0.28, 0.03, 0.36]} radius={0.01} position={[-0.15, 0.02, 0]} rotation={[0, 0, 0.16]}>
          <meshStandardMaterial color="#F8FAFC" roughness={0.6} />
        </RoundedBox>
        <RoundedBox args={[0.28, 0.03, 0.36]} radius={0.01} position={[0.15, 0.02, 0]} rotation={[0, 0, -0.16]}>
          <meshStandardMaterial color="#F8FAFC" roughness={0.6} />
        </RoundedBox>
      </group>

      {/* Miniature pencil prop when writing */}
      <group ref={pencilRef} visible={showPencil} position={[0.42, -0.35, 0.66]} rotation={[0.4, 0, -0.5]}>
        <mesh>
          <cylinderGeometry args={[0.028, 0.028, 0.36, 12]} />
          <meshStandardMaterial color="#FBBF24" roughness={0.4} />
        </mesh>
        <mesh position={[0, -0.21, 0]} rotation={[Math.PI, 0, 0]}>
          <coneGeometry args={[0.028, 0.08, 12]} />
          <meshStandardMaterial color="#F8FAFC" />
        </mesh>
      </group>

      {/* Cozy break pillow when resting */}
      <group visible={showPillow}>
        <RoundedBox args={[1.4, 0.24, 0.95]} radius={0.11} position={[0, -0.84, 0]}>
          <meshStandardMaterial color="#8B5CF6" roughness={0.7} />
        </RoundedBox>
      </group>

      {/* Unlocked accessories */}
      <group visible={accessory === 'acc:study-headphones'} position={[0, 0.15, 0]}>
        <mesh rotation={[0, 0, 0]}>
          <torusGeometry args={[0.68, 0.048, 12, 36, Math.PI]} />
          <meshStandardMaterial color="#6366F1" roughness={0.3} metalness={0.3} />
        </mesh>
        <mesh position={[-0.68, -0.08, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.16, 0.16, 0.12, 20]} />
          <meshStandardMaterial color="#4ADEB0" roughness={0.3} />
        </mesh>
        <mesh position={[0.68, -0.08, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.16, 0.16, 0.12, 20]} />
          <meshStandardMaterial color="#4ADEB0" roughness={0.3} />
        </mesh>
      </group>

      <mesh
        ref={haloRef}
        visible={accessory === 'acc:starlight-halo'}
        position={[0, 0.85, 0]}
        rotation={[Math.PI / 2, 0, 0]}
      >
        <torusGeometry args={[0.45, 0.032, 10, 32]} />
        <meshStandardMaterial color="#FBBF24" emissive="#FBBF24" emissiveIntensity={0.8} />
      </mesh>
    </group>
  );
}
