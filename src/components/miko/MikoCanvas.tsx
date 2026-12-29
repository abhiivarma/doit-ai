'use client';

import React, { Component, Suspense, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { Canvas } from '@react-three/fiber';
import type { MikoAnimationState } from '@/lib/contracts/entities';
import type { MikoLiveRef } from './Face';
import { Robot } from './Robot';
import { StaticMiko } from './StaticMiko';

interface ErrorBoundaryState {
  hasError: boolean;
}

class WebGLErrorBoundary extends Component<{ children: React.ReactNode; fallback: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

export interface MikoCanvasProps {
  state: MikoAnimationState;
  visorColor?: string;
  visorStyle?: string;
  accessory?: string;
  shellTheme?: string;
  gazeX?: number;
  gazeY?: number;
  liveRef?: MutableRefObject<MikoLiveRef>;
  lowPowerMode?: boolean;
  reducedMotion?: boolean;
  size?: number;
  className?: string;
}

export function MikoCanvas({
  state,
  visorColor = '#3FB950',
  visorStyle = 'visor:mint-pulse',
  accessory = 'none',
  shellTheme = 'default',
  gazeX = 0,
  gazeY = 0,
  liveRef,
  lowPowerMode = false,
  reducedMotion = false,
  size = 160,
  className = '',
}: MikoCanvasProps) {
  const [webglSupported, setWebglSupported] = useState<boolean>(true);
  const contextLostCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const canvas = document.createElement('canvas');
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
        setWebglSupported(Boolean(gl));
        if (gl) {
          gl.getExtension('WEBGL_lose_context')?.loseContext();
        }
      } catch {
        setWebglSupported(false);
      }
    });
    return () => {
      active = false;
      contextLostCleanupRef.current?.();
      contextLostCleanupRef.current = null;
    };
  }, []);

  const webglAvailable = !lowPowerMode && webglSupported;

  const fallback = (
    <StaticMiko
      state={state}
      visorColor={visorColor}
      visorStyle={visorStyle}
      accessory={accessory}
      shellTheme={shellTheme}
      gazeX={gazeX}
      gazeY={gazeY}
      size={size}
      reducedMotion={reducedMotion}
      className={className}
    />
  );

  if (!webglAvailable) {
    return fallback;
  }

  return (
    <div style={{ width: size, height: size, background: 'transparent' }} className={`relative select-none ${className}`}>
      <WebGLErrorBoundary fallback={fallback}>
        <Suspense fallback={fallback}>
          <Canvas
            dpr={[1, 1.5]}
            frameloop={reducedMotion ? 'demand' : 'always'}
            camera={{ position: [0, 0.08, 3.75], fov: 36 }}
            gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
            style={{ background: 'transparent' }}
            onCreated={({ gl }) => {
              gl.setClearColor(0x000000, 0);
              const handleLost = (e: Event) => {
                e.preventDefault();
                setWebglSupported(false);
              };
              gl.domElement.addEventListener('webglcontextlost', handleLost);
              contextLostCleanupRef.current = () => {
                gl.domElement.removeEventListener('webglcontextlost', handleLost);
              };
            }}
          >
            <hemisphereLight args={['#FFFFFF', '#161B22', 0.95]} />
            <directionalLight position={[2.8, 4.2, 4.5]} intensity={1.45} color="#FFFFFF" />
            <pointLight position={[-3.2, 1.8, 2.2]} intensity={0.85} color="#58A6FF" />
            <pointLight position={[2.2, -1.8, 2.6]} intensity={0.65} color="#3FB950" />
            <Robot
              state={state}
              visorColor={visorColor}
              visorStyle={visorStyle}
              accessory={accessory}
              shellTheme={shellTheme}
              gazeX={gazeX}
              gazeY={gazeY}
              liveRef={liveRef}
              reducedMotion={reducedMotion}
            />
          </Canvas>
        </Suspense>
      </WebGLErrorBoundary>
    </div>
  );
}
