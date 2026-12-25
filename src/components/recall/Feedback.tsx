'use client';

import { CheckCircle2, AlertCircle, BookOpen, RotateCcw, ArrowRight, Award } from 'lucide-react';
import type { RecallFeedback, VerificationMode } from '@/lib/contracts/entities';
import { Button } from '@/components/ui/Button';

export function FeedbackPanel({
  feedback,
  verification,
  xpPreview,
  onRetry,
  onReviewSource,
  onContinue,
}: {
  feedback: RecallFeedback;
  verification: VerificationMode;
  xpPreview: number;
  onRetry: () => void;
  onReviewSource: () => void;
  onContinue: () => void;
}) {
  const isPerfect = feedback.accuracyPercent >= 90;
  const isFollowUp = feedback.status === 'needs_follow_up';

  return (
    <div className="rounded-[14px] bg-[#0F1011] border border-[#23252A] p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {isPerfect ? (
            <CheckCircle2 className="w-7 h-7 text-[#27A644]" />
          ) : (
            <AlertCircle className="w-7 h-7 text-[#F0B45C]" />
          )}
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-heading text-xl font-semibold text-[#F7F8F8]">
                Recall Score: {feedback.totalEarned}/{feedback.totalMax} ({feedback.accuracyPercent}%)
              </h2>
              {verification === 'self_reported' && (
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#D29922]/15 border border-[#D29922]/40 text-[#F0B45C]">
                  Self-reported
                </span>
              )}
              {verification === 'assisted' && (
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#5E6AD2]/15 border border-[#5E6AD2]/40 text-[#D0D6E0]">
                  Assisted
                </span>
              )}
            </div>
            <p className="text-xs text-[#8A8F98] mt-0.5">
              {isPerfect
                ? 'Verified mastery! Evidence matched source passage.'
                : isFollowUp
                  ? 'Good start — one clarifying detail will lock full points.'
                  : 'Supportive check: strengthen the missing idea below before advancing.'}
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#E3B341]/15 border border-[#E3B341]/35 text-[#E3B341] font-timer text-sm font-semibold">
          <Award className="w-4 h-4" />
          +{xpPreview} XP eligible
        </div>
      </div>

      {/* Follow-up prompt */}
      {feedback.followUp && (
        <div className="rounded-[10px] bg-[#141516] border border-[#5E6AD2]/40 p-4 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#D0D6E0]">
            MIKO Follow-Up Question
          </p>
          <p className="text-base font-medium text-[#F7F8F8]">{feedback.followUp}</p>
        </div>
      )}

      {/* What was right & missing idea */}
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="rounded-[10px] bg-[#0F1011] border border-[#23252A] p-4 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#27A644]">
            What You Got Right
          </p>
          {feedback.whatWasRight.length === 0 ? (
            <p className="text-sm text-[#8A8F98]">No rubric criterion matched yet — try again using the passage cue.</p>
          ) : (
            <ul className="space-y-1.5 text-sm text-[#F7F8F8]">
              {feedback.whatWasRight.map((item, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="text-[#27A644] mt-0.5">✓</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-[10px] bg-[#0F1011] border border-[#23252A] p-4 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#F0B45C]">
            Missing Idea / Next Step
          </p>
          <p className="text-sm text-[#F7F8F8]">
            {feedback.missingIdea ?? 'Everything in the target rubric is covered clearly!'}
          </p>
          {feedback.correctionExercise && (
            <p className="text-xs text-[#8A8F98] pt-1 border-t border-[#18191A]">
              Quick drill: {feedback.correctionExercise}
            </p>
          )}
        </div>
      </div>

      {/* Linked Source Evidence */}
      {feedback.citedExcerpts.length > 0 && (
        <div className="rounded-[10px] bg-[#08090A] border border-[#23252A] p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#D0D6E0]">
            <BookOpen className="w-3.5 h-3.5" />
            <span>Linked Source Evidence</span>
          </div>
          {feedback.citedExcerpts.map((c, idx) => (
            <div key={idx} className="text-xs text-[#8A8F98] leading-relaxed">
              <span className="font-semibold text-[#27A644] mr-2">
                [{c.sourceId} p.{c.page}]
              </span>
              {c.excerpt}
            </div>
          ))}
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <div className="flex flex-wrap gap-2">
          <Button variant="violet" onClick={onRetry}>
            <RotateCcw className="w-4 h-4" />
            {isFollowUp ? 'Answer Follow-Up' : 'Retry missed point'}
          </Button>
          <Button variant="secondary" onClick={onReviewSource}>
            <BookOpen className="w-4 h-4" />
            Review source
          </Button>
        </div>

        <Button variant="mint" size="lg" onClick={onContinue}>
          Continue
          <ArrowRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}
