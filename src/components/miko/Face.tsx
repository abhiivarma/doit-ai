'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { MutableRefObject } from 'react';
import type { MikoAnimationState } from '@/lib/contracts/entities';

export interface MikoLiveRef {
  gazeX: number;
  gazeY: number;
  dragVx: number;
  dragVy: number;
  dizzy: number;
  startled: number;
  sleepy: number;
  poke: number;
}

interface FaceProps {
  state: MikoAnimationState;
  eyeColor: string;
  gazeX: number;
  gazeY: number;
  liveRef?: MutableRefObject<MikoLiveRef>;
  reducedMotion?: boolean;
}

export function MikoFace({ state, eyeColor, gazeX, gazeY, liveRef, reducedMotion }: FaceProps) {
  const leftEyeGroupRef = useRef<THREE.Group>(null);
  const rightEyeGroupRef = useRef<THREE.Group>(null);
  const eyesContainerRef = useRef<THREE.Group>(null);
  const mouthRef = useRef<THREE.Group>(null);
  const bar1Ref = useRef<THREE.Mesh>(null);
  const bar2Ref = useRef<THREE.Mesh>(null);
  const bar3Ref = useRef<THREE.Mesh>(null);
  const blinkTimerRef = useRef(0);

  const isHappy =
    state === 'smiling' ||
    state === 'greeting' ||
    state === 'celebrating' ||
    state === 'victory_dance' ||
    state === 'encouraging';

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    blinkTimerRef.current += dt;
    const t = blinkTimerRef.current;

    const live = liveRef?.current;
    const rawGazeX = live ? live.gazeX : gazeX;
    const rawGazeY = live ? live.gazeY : gazeY;
    const isStartled = Boolean(live && live.startled > 0.25);
    const isDizzy = Boolean(live && live.dizzy > 0.25);
    const isSleepy = Boolean(live && live.sleepy > 0.5);

    // Clamped natural eye tracking
    if (eyesContainerRef.current) {
      const targetX =
        state === 'looking_left'
          ? -0.095
          : state === 'looking_right'
            ? 0.095
            : isDizzy && !reducedMotion
              ? Math.cos(t * 14) * 0.04
              : THREE.MathUtils.clamp(rawGazeX * 0.11, -0.11, 0.11);
      const targetY =
        state === 'looking_down' || state === 'reading' || state === 'writing'
          ? -0.065
          : isDizzy && !reducedMotion
            ? Math.sin(t * 14) * 0.03
            : THREE.MathUtils.clamp(rawGazeY * 0.075, -0.075, 0.075);
      eyesContainerRef.current.position.x = THREE.MathUtils.lerp(
        eyesContainerRef.current.position.x,
        targetX,
        dt * 12
      );
      eyesContainerRef.current.position.y = THREE.MathUtils.lerp(
        eyesContainerRef.current.position.y,
        0.02 + targetY,
        dt * 12
      );
    }

    // Procedural blinking + emotional eye shape
    const cycle = t % 4.1;
    const proceduralBlink = !reducedMotion && cycle > 3.94;
    const eyesClosed =
      state === 'blinking' ||
      state === 'sleeping' ||
      state === 'taking_a_break' ||
      isSleepy ||
      proceduralBlink;

    const targetScaleY = isStartled
      ? 1.32
      : eyesClosed
        ? 0.1
        : isDizzy
          ? 0.62
          : isHappy
            ? 0.68
            : state === 'curious'
              ? 1.15
              : state === 'concerned'
                ? 0.82
                : 1.0;

    if (leftEyeGroupRef.current && rightEyeGroupRef.current) {
      leftEyeGroupRef.current.scale.y = THREE.MathUtils.lerp(
        leftEyeGroupRef.current.scale.y,
        targetScaleY,
        dt * 18
      );
      rightEyeGroupRef.current.scale.y = THREE.MathUtils.lerp(
        rightEyeGroupRef.current.scale.y,
        state === 'curious' ? 0.92 : isDizzy ? 0.82 : targetScaleY,
        dt * 18
      );
      leftEyeGroupRef.current.rotation.z = isDizzy && !reducedMotion ? t * 10 : 0;
      rightEyeGroupRef.current.rotation.z = isDizzy && !reducedMotion ? -t * 10 : 0;
    }

    // Voice equalizer bars when speaking / listening
    if (bar1Ref.current && bar2Ref.current && bar3Ref.current && mouthRef.current) {
      const activeSpeech = state === 'speaking';
      const s1 = activeSpeech && !reducedMotion ? 0.8 + Math.abs(Math.sin(t * 14)) * 1.4 : 0.45;
      const s2 = activeSpeech && !reducedMotion ? 0.9 + Math.abs(Math.cos(t * 16 + 1)) * 1.8 : 0.55;
      const s3 = activeSpeech && !reducedMotion ? 0.8 + Math.abs(Math.sin(t * 14 + 2)) * 1.4 : 0.45;
      bar1Ref.current.scale.y = THREE.MathUtils.lerp(bar1Ref.current.scale.y, s1, dt * 18);
      bar2Ref.current.scale.y = THREE.MathUtils.lerp(bar2Ref.current.scale.y, s2, dt * 18);
      bar3Ref.current.scale.y = THREE.MathUtils.lerp(bar3Ref.current.scale.y, s3, dt * 18);
      mouthRef.current.visible =
        state === 'speaking' ||
        state === 'listening' ||
        state === 'smiling' ||
        state === 'greeting' ||
        state === 'celebrating' ||
        state === 'victory_dance' ||
        state === 'encouraging';
    }
  });

  const activeGlow =
    state === 'concerned'
      ? '#F0B45C'
      : state === 'celebrating' || state === 'victory_dance'
        ? '#E3B341'
        : eyeColor;

  return (
    <group position={[0, 0.0, 0.36]}>
      {/* Curved recessed dark obsidian glass face shield */}
      <mesh scale={[1.18, 0.72, 0.55]}>
        <sphereGeometry args={[0.42, 24, 18]} />
        <meshStandardMaterial
          color="#050608"
          roughness={0.08}
          metalness={0.32}
        />
      </mesh>

      {/* Luminous expressive OLED eyes */}
      <group ref={eyesContainerRef} position={[0, 0.02, 0.22]}>
        {/* Left Eye + specular highlight glint */}
        <group ref={leftEyeGroupRef} position={[-0.17, 0, 0]}>
          <mesh>
            <capsuleGeometry args={[0.062, 0.075, 10, 16]} />
            <meshStandardMaterial
              color={activeGlow}
              emissive={activeGlow}
              emissiveIntensity={1.9}
              roughness={0.15}
            />
          </mesh>
          <mesh position={[0.022, 0.042, 0.056]}>
            <sphereGeometry args={[0.018, 10, 10]} />
            <meshBasicMaterial color="#FFFFFF" />
          </mesh>
        </group>

        {/* Right Eye + specular highlight glint */}
        <group ref={rightEyeGroupRef} position={[0.17, 0, 0]}>
          <mesh>
            <capsuleGeometry args={[0.062, 0.075, 10, 16]} />
            <meshStandardMaterial
              color={activeGlow}
              emissive={activeGlow}
              emissiveIntensity={1.9}
              roughness={0.15}
            />
          </mesh>
          <mesh position={[0.022, 0.042, 0.056]}>
            <sphereGeometry args={[0.018, 10, 10]} />
            <meshBasicMaterial color="#FFFFFF" />
          </mesh>
        </group>

        {/* Subtle warm cheeks when happy / celebrating / encouraging (toggled via visible to avoid GPU remount) */}
        <group visible={isHappy}>
          <mesh position={[-0.27, -0.09, -0.02]}>
            <sphereGeometry args={[0.036, 12, 12]} />
            <meshBasicMaterial color="#FF7B72" transparent opacity={0.45} />
          </mesh>
          <mesh position={[0.27, -0.09, -0.02]}>
            <sphereGeometry args={[0.036, 12, 12]} />
            <meshBasicMaterial color="#FF7B72" transparent opacity={0.45} />
          </mesh>
        </group>
      </group>

      {/* Expressive animated 3-dot voice waveform / smile */}
      <group ref={mouthRef} position={[0, -0.11, 0.22]}>
        <mesh ref={bar1Ref} position={[-0.055, 0, 0]}>
          <capsuleGeometry args={[0.014, 0.026, 6, 8]} />
          <meshStandardMaterial color={activeGlow} emissive={activeGlow} emissiveIntensity={1.4} />
        </mesh>
        <mesh ref={bar2Ref} position={[0, -0.008, 0]}>
          <capsuleGeometry args={[0.014, 0.034, 6, 8]} />
          <meshStandardMaterial color={activeGlow} emissive={activeGlow} emissiveIntensity={1.4} />
        </mesh>
        <mesh ref={bar3Ref} position={[0.055, 0, 0]}>
          <capsuleGeometry args={[0.014, 0.026, 6, 8]} />
          <meshStandardMaterial color={activeGlow} emissive={activeGlow} emissiveIntensity={1.4} />
        </mesh>
      </group>
    </group>
  );
}
