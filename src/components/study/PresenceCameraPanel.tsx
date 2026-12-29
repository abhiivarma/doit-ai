'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Eye, EyeOff, ShieldCheck, RefreshCw, Smartphone } from 'lucide-react';
import type { VisionObservationState } from '@/lib/contracts/entities';
import { requestLocalWebcamStream, stopMediaStream } from '@/features/vision/camera';
import { CALIBRATION_STEPS } from '@/features/vision/calibration';
import { createLocalVisionRuntime, type VisionRuntimeHandles } from '@/features/vision/signals';
import { TemporalVisionClassifier } from '@/features/vision/classifier';
import { Button } from '@/components/ui/Button';

export function PresenceCameraPanel({
  enabled,
  isBreak,
  compact = false,
  onToggleCamera,
  onSignal,
  phoneSuspected,
  onStillStudying,
  onAllowPhone,
}: {
  enabled: boolean;
  isBreak: boolean;
  compact?: boolean;
  onToggleCamera: (next: boolean) => void;
  onSignal: (sig: {
    observation: VisionObservationState;
    absenceDurationSec: number;
    gazeX: number;
    gazeY: number;
  }) => void;
  phoneSuspected: boolean;
  onStillStudying: () => void;
  onAllowPhone: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const runtimeRef = useRef<VisionRuntimeHandles | null>(null);
  const classifierRef = useRef<TemporalVisionClassifier>(new TemporalVisionClassifier());
  const errorHoldRef = useRef<string | null>(null);

  // Keep latest callbacks in refs so toggling/signal identity changes never kill the camera stream
  const onSignalRef = useRef(onSignal);
  const onToggleRef = useRef(onToggleCamera);
  useEffect(() => {
    onSignalRef.current = onSignal;
    onToggleRef.current = onToggleCamera;
  }, [onSignal, onToggleCamera]);

  const [showPreview, setShowPreview] = useState(true);
  const [statusNote, setStatusNote] = useState<string>('100% on-device MediaPipe check. Off by default.');
  const [calibratingStep, setCalibratingStep] = useState<number | null>(null);
  const [currentObs, setCurrentObs] = useState<VisionObservationState>('camera_off');

  const bindVideoElement = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      el.play().catch(() => undefined);
    }
  }, []);

  // Manage webcam lifecycle cleanly without parent callback dependency churn
  useEffect(() => {
    let cancelled = false;

    if (!enabled || isBreak) {
      stopMediaStream(streamRef.current);
      streamRef.current = null;
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      runtimeRef.current?.dispose();
      runtimeRef.current = null;
      const heldError = errorHoldRef.current;
      queueMicrotask(() => {
        if (cancelled) return;
        setCurrentObs('camera_off');
        onSignalRef.current({ observation: 'camera_off', absenceDurationSec: 0, gazeX: 0, gazeY: 0 });
        setStatusNote(
          heldError ??
            (isBreak ? 'Camera paused automatically for your break.' : 'Local presence check is off.')
        );
      });
      return () => {
        cancelled = true;
      };
    }

    errorHoldRef.current = null;
    const abortCtrl = new AbortController();
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let localStream: MediaStream | null = null;
    let tickCount = 0;

    function scheduleNextTick() {
      if (cancelled) return;
      timerId = setTimeout(() => {
        if (cancelled) return;
        const video = videoRef.current;
        const runtime = runtimeRef.current;
        if (
          video &&
          runtime &&
          video.readyState >= 2 &&
          video.videoWidth > 0 &&
          video.videoHeight > 0 &&
          !document.hidden
        ) {
          tickCount += 1;
          const runObj = tickCount % 5 === 0;
          const raw = runtime.detectFrame(video, performance.now(), runObj);
          const decision = classifierRef.current.push(raw);
          setCurrentObs(decision.observation);
          onSignalRef.current({
            observation: decision.observation,
            absenceDurationSec: decision.absenceDurationSec,
            gazeX: decision.clampedGazeX,
            gazeY: decision.clampedGazeY,
          });
        }
        scheduleNextTick();
      }, 220);
    }

    async function boot() {
      setStatusNote('Starting local camera preview...');
      const cam = await requestLocalWebcamStream();
      if (cancelled) {
        stopMediaStream(cam.stream);
        return;
      }
      if (!cam.ok || !cam.stream) {
        const msg = cam.errorMessage ?? 'Camera unavailable — timer continues normally.';
        errorHoldRef.current = msg;
        setStatusNote(msg);
        onToggleRef.current(false);
        return;
      }

      localStream = cam.stream;
      streamRef.current = cam.stream;
      if (videoRef.current) {
        videoRef.current.srcObject = cam.stream;
        videoRef.current.play().catch(() => undefined);
      }
      setCurrentObs('screen_likely');
      setStatusNote('Live local camera active. Loading on-device MediaPipe face/book check...');

      classifierRef.current.reset(performance.now());
      const runtime = await createLocalVisionRuntime({ signal: abortCtrl.signal });
      if (cancelled) {
        runtime.dispose();
        return;
      }
      runtimeRef.current = runtime;

      if (!runtime.modelReady) {
        setStatusNote(runtime.errorReason ?? 'Live preview active (MediaPipe offline — timer stays reliable).');
        return;
      }

      setStatusNote(
        runtime.objectDetectorReady
          ? 'On-device MediaPipe Face + Book/Phone check active (frames stay in memory).'
          : 'On-device Face presence active (object check offline).'
      );

      scheduleNextTick();
    }

    boot();

    return () => {
      cancelled = true;
      abortCtrl.abort();
      if (timerId) clearTimeout(timerId);
      stopMediaStream(localStream);
      if (streamRef.current === localStream) {
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      runtimeRef.current?.dispose();
      runtimeRef.current = null;
    };
  }, [enabled, isBreak]);

  if (compact) {
    if (!enabled) return null;
    return (
      <div className="fixed bottom-20 left-4 z-30 rounded-[12px] bg-[#0F1011]/95 border border-[#23252A] p-2 shadow-xl space-y-2 max-w-[290px]">
        <div className="flex items-center gap-3">
          <div className="relative rounded-[8px] overflow-hidden bg-[#08090A] border border-[#23252A] w-24 h-18 shrink-0">
            <video
              ref={bindVideoElement}
              autoPlay
              muted
              playsInline
              className={`w-full h-full object-cover scale-x-[-1] ${
                showPreview ? 'block' : 'w-0 h-0 opacity-0 pointer-events-none absolute'
              }`}
            />
            {!showPreview && (
              <div className="w-full h-full flex items-center justify-center text-[10px] text-[#8A8F98]">
                Hidden
              </div>
            )}
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 text-[10px] font-medium text-[#27A644]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#27A644] animate-pulse" />
              <span className="truncate">{currentObs.replace(/_/g, ' ')}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowPreview((p) => !p)}
                className="text-[10px] px-2 py-0.5 rounded bg-[#141516] border border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8]"
              >
                {showPreview ? 'Hide' : 'Show'}
              </button>
              <button
                type="button"
                onClick={() => onToggleCamera(false)}
                className="text-[10px] px-2 py-0.5 rounded bg-[#F85149]/15 border border-[#F85149]/35 text-[#FF7B72]"
              >
                Off
              </button>
            </div>
          </div>
        </div>
        {phoneSuspected && (
          <div className="rounded-[8px] bg-[#D29922]/12 border border-[#D29922]/40 px-2 py-1.5 flex items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1 text-[#F0B45C]">
              <Smartphone className="w-3 h-3 shrink-0" />
              Phone visible?
            </span>
            <button
              type="button"
              onClick={onAllowPhone}
              className="px-2 py-0.5 rounded bg-[#141516] border border-[#23252A] text-[#F7F8F8] hover:border-[#27A644]/50 shrink-0"
            >
              Using for study
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#27A644]" />
          <div>
            <h3 className="text-xs font-semibold text-[#F7F8F8] uppercase tracking-wider">
              On-Device Presence Check
            </h3>
            <p className="text-[11px] text-[#8A8F98]">
              Zero video recorded or sent — local MediaPipe face + book detection
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {enabled && (
            <button
              type="button"
              onClick={() => setShowPreview((p) => !p)}
              className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-[8px] bg-[#141516] border border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8]"
            >
              {showPreview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showPreview ? 'Hide preview' : 'Show preview'}
            </button>
          )}
          <Button
            size="sm"
            variant={enabled ? 'danger' : 'mint'}
            onClick={() => onToggleCamera(!enabled)}
            data-testid="toggle-camera-btn"
          >
            {enabled ? <CameraOff className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
            {enabled ? 'Turn Camera Off' : 'Enable Camera'}
          </Button>
        </div>
      </div>

      <p className="text-xs text-[#8A8F98]">{statusNote}</p>

      {enabled && (
        <div className="flex flex-col sm:flex-row gap-3 items-start">
          <div
            className={`relative rounded-[10px] overflow-hidden bg-[#08090A] border border-[#23252A] w-52 h-36 shrink-0 ${
              showPreview ? 'block' : 'sr-only'
            }`}
          >
            <video
              ref={bindVideoElement}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-cover scale-x-[-1]"
            />
            <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded bg-[#08090A]/85 text-[10px] text-[#27A644] border border-[#23252A]">
              {currentObs.replace(/_/g, ' ')}
            </span>
          </div>

          <div className="flex-1 space-y-2">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={onStillStudying}>
                Still studying
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setCalibratingStep((s) => (s === null ? 0 : null))}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {calibratingStep === null ? 'Calibrate desk' : 'Close calibration'}
              </Button>
            </div>

            {phoneSuspected && (
              <div className="rounded-[10px] bg-[#D29922]/12 border border-[#D29922]/40 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-[#F0B45C]">
                  <Smartphone className="w-3.5 h-3.5" />
                  Phone visible — using it for study?
                </span>
                <Button size="sm" variant="secondary" onClick={onAllowPhone}>
                  Using for study
                </Button>
              </div>
            )}

            {calibratingStep !== null && (
              <div className="rounded-[10px] bg-[#141516] border border-[#23252A] p-2.5 text-xs space-y-1.5">
                <p className="font-semibold text-[#27A644]">
                  {CALIBRATION_STEPS[calibratingStep].title}
                </p>
                <p className="text-[#8A8F98]">{CALIBRATION_STEPS[calibratingStep].instruction}</p>
                <div className="flex gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="mint"
                    onClick={() =>
                      setCalibratingStep((s) =>
                        s !== null && s + 1 < CALIBRATION_STEPS.length ? s + 1 : null
                      )
                    }
                  >
                    {calibratingStep + 1 < CALIBRATION_STEPS.length ? 'Next check' : 'Finish calibration'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
