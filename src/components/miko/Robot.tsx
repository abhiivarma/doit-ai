'use client';

import { useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { MikoAnimationState } from '@/lib/contracts/entities';
import { MikoFace, type MikoLiveRef } from './Face';
import { MikoHands } from './Hands';
import { MikoProps } from './Props';

export function Robot({
  state,
  visorColor = '#58A6FF',
  visorStyle = 'visor:mint-pulse',
  accessory = 'none',
  shellTheme = 'default',
  gazeX = 0,
  gazeY = 0,
  liveRef,
  reducedMotion = false,
}: {
  state: MikoAnimationState;
  visorColor?: string;
  visorStyle?: string;
  accessory?: string;
  shellTheme?: string;
  gazeX?: number;
  gazeY?: number;
  liveRef?: MutableRefObject<MikoLiveRef>;
  reducedMotion?: boolean;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const headGroupRef = useRef<THREE.Group>(null);
  const haloRingRef = useRef<THREE.Mesh>(null);
  const clockRef = useRef(0);

  const effectiveEyeColor =
    visorStyle === 'visor:violet-prism'
      ? '#9AA5FF'
      : visorStyle === 'visor:solar-amber'
        ? '#E3B341'
        : visorStyle === 'visor:mint-pulse'
          ? '#3FB950'
          : visorColor;

  const isObsidian = shellTheme === 'shell:pearl-obsidian';
  const shellColor = isObsidian ? '#E6EDF3' : '#FAFBFD';
  const trimColor = isObsidian ? '#2D333B' : '#5E6AD2';

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    clockRef.current += dt;
    const t = clockRef.current;
    const live = liveRef?.current;
    const liveGazeX = live ? live.gazeX : gazeX;
    const liveGazeY = live ? live.gazeY : gazeY;

    if (rootRef.current) {
      const sleepy = Boolean(live && live.sleepy > 0.5);
      const floatAmp =
        reducedMotion || state === 'sleeping' || state === 'taking_a_break' || sleepy
          ? 0.015
          : state === 'floating'
            ? 0.115
            : 0.075;
      const baseY =
        state === 'taking_a_break' || state === 'sleeping' || sleepy
          ? -0.14
          : state === 'floating'
            ? 0.14
            : 0.06;
      const celebrateHop =
        !reducedMotion && (state === 'celebrating' || state === 'victory_dance')
          ? Math.abs(Math.sin(t * 6.5)) * 0.2
          : !reducedMotion && state === 'encouraging'
            ? Math.abs(Math.sin(t * 3.8)) * 0.06
            : 0;
      const pokeBounce = !reducedMotion && live ? Math.sin(live.poke * Math.PI) * 0.14 : 0;
      const targetY = baseY + Math.sin(t * (state === 'floating' ? 1.7 : 2.15)) * floatAmp + celebrateHop + pokeBounce;
      rootRef.current.position.y = THREE.MathUtils.lerp(rootRef.current.position.y, targetY, dt * 7);

      if (!reducedMotion && (state === 'celebrating' || state === 'victory_dance')) {
        rootRef.current.rotation.y += dt * 3.8;
      } else {
        const targetYaw =
          state === 'looking_left'
            ? -0.28
            : state === 'looking_right'
              ? 0.28
              : state === 'floating' && !reducedMotion
                ? Math.sin(t * 1.1) * 0.12
                : THREE.MathUtils.clamp(liveGazeX * 0.34, -0.34, 0.34);
        rootRef.current.rotation.y = THREE.MathUtils.lerp(rootRef.current.rotation.y, targetYaw, dt * 9);
      }
    }

    if (headGroupRef.current) {
      const targetPitch =
        state === 'reading' || state === 'looking_down' || state === 'writing'
          ? 0.22
          : state === 'encouraging'
            ? 0.06 + (reducedMotion ? 0 : Math.sin(t * 4.5) * 0.06)
            : state === 'listening'
              ? 0.08 + (reducedMotion ? 0 : Math.sin(t * 4) * 0.03)
              : THREE.MathUtils.clamp(-liveGazeY * 0.2, -0.22, 0.22);

      const shakeRoll = live && live.dizzy > 0.2 && !reducedMotion ? Math.sin(t * 26) * 0.14 * live.dizzy : 0;
      const targetRoll =
        (state === 'curious'
          ? 0.18
          : state === 'thinking'
            ? -0.11
            : state === 'encouraging'
              ? -0.06
              : THREE.MathUtils.clamp(-liveGazeX * 0.08, -0.12, 0.12)) + shakeRoll;

      headGroupRef.current.rotation.x = THREE.MathUtils.lerp(headGroupRef.current.rotation.x, targetPitch, dt * 10);
      headGroupRef.current.rotation.z = THREE.MathUtils.lerp(headGroupRef.current.rotation.z, targetRoll, dt * 10);
    }

    if (haloRingRef.current && !reducedMotion) {
      const pulse = 0.94 + Math.sin(t * 3.2) * 0.06;
      haloRingRef.current.scale.set(pulse, pulse, 1);
    }
  });

  return (
    <group>
      <group ref={rootRef}>
        {/* Contoured seamless teardrop pearl hover torso */}
        <mesh position={[0, -0.44, 0]} scale={[0.76, 0.88, 0.68]}>
          <sphereGeometry args={[0.48, 24, 18]} />
          <meshStandardMaterial
            color={shellColor}
            roughness={0.18}
            metalness={0.1}
          />
        </mesh>

        {/* Satin dark collar recess between head and torso */}
        <mesh position={[0, -0.16, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.25, 0.035, 12, 28]} />
          <meshStandardMaterial color="#18191D" roughness={0.4} metalness={0.5} />
        </mesh>

        {/* Minimal glowing chest energy arc */}
        <mesh position={[0, -0.42, 0.31]}>
          <capsuleGeometry args={[0.022, 0.12, 8, 12]} />
          <meshStandardMaterial
            color={effectiveEyeColor}
            emissive={effectiveEyeColor}
            emissiveIntensity={1.4}
          />
        </mesh>

        {/* Soft bottom thruster rim ring */}
        <mesh ref={haloRingRef} position={[0, -0.84, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.2, 0.018, 10, 28]} />
          <meshStandardMaterial
            color={effectiveEyeColor}
            emissive={effectiveEyeColor}
            emissiveIntensity={1.8}
          />
        </mesh>

        {/* Independently articulated sculpted Pearl Ceramic Dome Head */}
        <group ref={headGroupRef} position={[0, 0.22, 0]}>
          <mesh scale={[1.15, 0.88, 0.96]}>
            <sphereGeometry args={[0.56, 26, 20]} />
            <meshStandardMaterial
              color={shellColor}
              roughness={0.15}
              metalness={0.1}
            />
          </mesh>

          {/* Subtle anodized ear acoustic discs with thin glowing ring */}
          {[-0.64, 0.64].map((xPos, idx) => (
            <group key={idx} position={[xPos, 0.01, 0]} rotation={[0, 0, Math.PI / 2]}>
              <mesh>
                <cylinderGeometry args={[0.14, 0.14, 0.06, 24]} />
                <meshStandardMaterial color="#1F2026" roughness={0.35} metalness={0.5} />
              </mesh>
              <mesh position={[0, xPos < 0 ? 0.032 : -0.032, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.095, 0.012, 8, 24]} />
                <meshStandardMaterial color={trimColor} emissive={trimColor} emissiveIntensity={1.1} />
              </mesh>
            </group>
          ))}

          {/* Top tiny twin antenna / crest accent */}
          <mesh position={[0, 0.51, -0.04]} rotation={[0.15, 0, 0]}>
            <cylinderGeometry args={[0.02, 0.028, 0.11, 12]} />
            <meshStandardMaterial color="#2A2C32" roughness={0.35} metalness={0.45} />
          </mesh>
          <mesh position={[0, 0.58, -0.03]}>
            <sphereGeometry args={[0.042, 16, 16]} />
            <meshStandardMaterial
              color={effectiveEyeColor}
              emissive={effectiveEyeColor}
              emissiveIntensity={1.5}
            />
          </mesh>

          <MikoFace
            state={state}
            eyeColor={effectiveEyeColor}
            gazeX={gazeX}
            gazeY={gazeY}
            liveRef={liveRef}
            reducedMotion={reducedMotion}
          />
        </group>

        <MikoHands state={state} liveRef={liveRef} reducedMotion={reducedMotion} />
        <MikoProps state={state} accessory={accessory} reducedMotion={reducedMotion} />
      </group>
    </group>
  );
}
