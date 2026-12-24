export interface CalibrationStepSpec {
  id: 'face_forward' | 'look_at_book' | 'write_line' | 'desk_framing';
  title: string;
  instruction: string;
}

export const CALIBRATION_STEPS: CalibrationStepSpec[] = [
  {
    id: 'face_forward',
    title: '1. Face Forward',
    instruction: 'Sit naturally looking at your screen so MIKO learns your centered posture.',
  },
  {
    id: 'look_at_book',
    title: '2. Look at Your Book',
    instruction: 'Look down toward your notebook or textbook—looking down counts as active studying.',
  },
  {
    id: 'write_line',
    title: '3. Write a Line',
    instruction: 'Try writing one formula or line in your notebook so posture changes do not trigger false alerts.',
  },
  {
    id: 'desk_framing',
    title: '4. Desk Framing Check',
    instruction: 'Check the small preview to make sure your desk/book stays comfortably inside the frame.',
  },
];
