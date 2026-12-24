import type {
  Course,
  MaterialChunk,
  StudyMaterial,
  StudyQuestion,
  StudyTask,
  Topic,
} from '@/lib/contracts/entities';

export const CHEMISTRY_COURSE_ID = 'course-ap-chem-demo';

export const CHEMISTRY_COURSE_TEMPLATE: Omit<Course, 'ownerId' | 'createdAt' | 'updatedAt'> = {
  id: CHEMISTRY_COURSE_ID,
  title: 'AP Intermediate Chemistry practice',
  goal: 'Master Chemical Kinetics & Coordination Compounds with verified recall (Practice Demo)',
  category: 'exam',
  deadline: null,
  availability: {
    mon: 60,
    tue: 60,
    wed: 60,
    thu: 60,
    fri: 60,
    sat: 90,
    sun: 90,
  },
  isDemoFixture: true,
};

export const CHEMISTRY_MATERIALS: Array<Omit<StudyMaterial, 'ownerId' | 'createdAt'>> = [
  {
    id: 'mat-ck-01',
    courseId: CHEMISTRY_COURSE_ID,
    sourceCode: 'CK-01',
    filename: 'Chemical_Kinetics_First_Order_Notes.txt',
    mimeType: 'text/plain',
    extractionState: 'local_text',
    pageCount: 1,
  },
  {
    id: 'mat-cc-01',
    courseId: CHEMISTRY_COURSE_ID,
    sourceCode: 'CC-01',
    filename: 'Coordination_Compounds_Ligands_Notes.txt',
    mimeType: 'text/plain',
    extractionState: 'local_text',
    pageCount: 1,
  },
];

export const CHEMISTRY_CHUNKS: Array<Omit<MaterialChunk, 'ownerId' | 'createdAt'>> = [
  {
    id: 'chunk-ck-01-p1',
    materialId: 'mat-ck-01',
    courseId: CHEMISTRY_COURSE_ID,
    sourceCode: 'CK-01',
    page: 1,
    title: 'First-Order Decay & Half-Life',
    excerpt:
      'For first-order decay, −d[A]/dt = k[A]. Integrating from [A]₀ to [A]ₜ gives ln([A]₀/[A]ₜ) = kt. At half the initial concentration, t½ = ln(2)/k. The units of k are inverse time.',
  },
  {
    id: 'chunk-cc-01-p1',
    materialId: 'mat-cc-01',
    courseId: CHEMISTRY_COURSE_ID,
    sourceCode: 'CC-01',
    page: 1,
    title: 'Ligands & Classification',
    excerpt:
      'A ligand is an ion or neutral molecule bound to a central metal atom or ion by donating one or more electron pairs through coordinate covalent bonds. Monodentate ligands (e.g., NH₃, Cl⁻, H₂O) bind through one donor atom; bidentate ligands (e.g., ethylenediamine, en; oxalate, C₂O₄²⁻) bind through two donor atoms; polydentate ligands (e.g., EDTA⁴⁻) form chelate rings.',
  },
];

export const CHEMISTRY_TOPICS: Array<Omit<Topic, 'ownerId' | 'createdAt'>> = [
  {
    id: 'topic-ck-first-order',
    courseId: CHEMISTRY_COURSE_ID,
    parentId: null,
    chapterTitle: 'Chemical Kinetics',
    title: 'First-order derivation',
    confidence: 3,
    orderIndex: 1,
  },
  {
    id: 'topic-ck-half-life',
    courseId: CHEMISTRY_COURSE_ID,
    parentId: null,
    chapterTitle: 'Chemical Kinetics',
    title: 'Half-life of first-order decay',
    confidence: 3,
    orderIndex: 2,
  },
  {
    id: 'topic-ck-units',
    courseId: CHEMISTRY_COURSE_ID,
    parentId: null,
    chapterTitle: 'Chemical Kinetics',
    title: 'Units and definitions',
    confidence: 4,
    orderIndex: 3,
  },
  {
    id: 'topic-cc-ligands',
    courseId: CHEMISTRY_COURSE_ID,
    parentId: null,
    chapterTitle: 'Coordination Compounds',
    title: 'Ligands and classification',
    confidence: 2,
    orderIndex: 4,
  },
];

export const CHEMISTRY_TASKS: Array<Omit<StudyTask, 'ownerId' | 'createdAt' | 'updatedAt'>> = [
  {
    id: 'task-ck-01',
    courseId: CHEMISTRY_COURSE_ID,
    topicId: 'topic-ck-first-order',
    chapterTitle: 'Chemical Kinetics',
    questionGroup: '8-mark practice',
    title: 'Chemical Kinetics • first-order derivation • 8-mark practice',
    objective: 'Explain the differential rate law, integration step, and final integrated expression for first-order decay.',
    completionEvidence: 'Explain the rate law, integration and final expression',
    marks: 8,
    plannedMinutes: 30,
    orderIndex: 1,
    dueAt: null,
    status: 'pending',
    lockedByUser: false,
    sourceRefs: ['chunk-ck-01-p1'],
  },
  {
    id: 'task-ck-02',
    courseId: CHEMISTRY_COURSE_ID,
    topicId: 'topic-ck-half-life',
    chapterTitle: 'Chemical Kinetics',
    questionGroup: 'Short answer',
    title: 'Chemical Kinetics • half-life • short answer',
    objective: 'Derive half-life t½ = ln(2)/k and explain why it does not depend on initial concentration [A]₀.',
    completionEvidence: 'Derive half-life and explain its independence from initial concentration',
    marks: 2,
    plannedMinutes: 15,
    orderIndex: 2,
    dueAt: null,
    status: 'pending',
    lockedByUser: false,
    sourceRefs: ['chunk-ck-01-p1'],
  },
  {
    id: 'task-ck-03',
    courseId: CHEMISTRY_COURSE_ID,
    topicId: 'topic-ck-units',
    chapterTitle: 'Chemical Kinetics',
    questionGroup: 'Definitions & units',
    title: 'Chemical Kinetics • units and definitions',
    objective: 'State the units of first-order rate constant k and define rate of decay.',
    completionEvidence: 'Two short recall prompts',
    marks: 2,
    plannedMinutes: 10,
    orderIndex: 3,
    dueAt: null,
    status: 'pending',
    lockedByUser: false,
    sourceRefs: ['chunk-ck-01-p1'],
  },
  {
    id: 'task-cc-04',
    courseId: CHEMISTRY_COURSE_ID,
    topicId: 'topic-cc-ligands',
    chapterTitle: 'Coordination Compounds',
    questionGroup: 'Concept mastery & Boss check',
    title: 'Coordination Compounds • ligands',
    objective: 'Define a ligand and classify monodentate, bidentate, and polydentate examples.',
    completionEvidence: 'Define a ligand and classify examples',
    marks: 4,
    plannedMinutes: 20,
    orderIndex: 4,
    dueAt: null,
    status: 'pending',
    lockedByUser: false,
    isBossChallenge: true,
    sourceRefs: ['chunk-cc-01-p1'],
  },
];

export const CHEMISTRY_QUESTIONS: Record<string, StudyQuestion> = {
  'task-ck-01': {
    id: 'CK-01-Q0',
    taskId: 'task-ck-01',
    kind: 'short_written',
    prompt:
      'State the differential rate law for first-order decay and write the integrated rate equation connecting [A]₀, [A]ₜ, k, and t.',
    promptTe:
      'మొదటి క్రమ క్షయం (first-order decay) యొక్క రేటు నియమాన్ని మరియు ఇంటిగ్రేట్ చేసిన సమీకరణాన్ని వివరించండి.',
    promptTeLatin:
      'Modati krama kshayam (first-order decay) yokka rate niyamanni mariyu integrate chesina samikarananni vivarinchandi.',
    rubric: [
      {
        id: 'rate-law',
        description: 'States differential rate law −d[A]/dt = k[A]',
        keywords: ['-d[a]/dt', 'd[a]/dt', 'k[a]', 'proportional', 'concentration'],
        maxPoints: 1,
        sourceId: 'CK-01',
      },
      {
        id: 'integration',
        description: 'Integrates from [A]₀ to [A]ₜ to obtain ln([A]₀/[A]ₜ) = kt',
        keywords: ['ln', 'log', 'integrat', '[a]0', '[a]t', 'kt'],
        maxPoints: 1,
        sourceId: 'CK-01',
      },
    ],
    followUpHint: 'Show the integrated logarithmic relationship between [A]₀/[A]ₜ and kt.',
    sampleAnswer:
      'For first-order decay, −d[A]/dt = k[A]. Integrating from [A]₀ at t = 0 to [A]ₜ at time t gives ln([A]₀/[A]ₜ) = kt.',
    sourceReferences: ['CK-01'],
  },
  'task-ck-02': {
    id: 'CK-01-Q1',
    taskId: 'task-ck-02',
    kind: 'oral_viva',
    prompt:
      'If you double the initial concentration, what happens to the half-life for first-order decay? Explain why.',
    promptTe:
      'ప్రారంభ గాఢతను రెట్టింపు చేస్తే, మొదటి క్రమ క్షయం యొక్క అర్ధాయువు (half-life) ఏమవుతుంది? ఎందుకో వివరించండి.',
    promptTeLatin:
      'Prarambha gadhatanu rettimpu cheste, modati krama kshayam yokka ardhayuvu (half-life) emavutundi? Enduko vivarinchandi.',
    rubric: [
      {
        id: 'effect',
        description: 'States that half-life remains unchanged / stays the same',
        keywords: ['same', 'unchanged', 'no change', 'constant', 'does not change', 'independent', 'maradu', 'okate'],
        maxPoints: 1,
        sourceId: 'CK-01',
      },
      {
        id: 'reason',
        description: 'Relates half-life to t½ = ln(2)/k (independent of initial concentration [A]₀)',
        keywords: ['ln(2)/k', 'ln2/k', '0.693/k', 'ln(2)', 't1/2', 't½', 'rate constant', 'k ', 'only k', 'depends on k'],
        maxPoints: 1,
        sourceId: 'CK-01',
      },
    ],
    followUpHint: 'Which equation explains that?',
    sampleAnswer:
      'It stays the same (unchanged) because for first-order decay, t½ = ln(2)/k, which depends only on rate constant k and not on [A]₀.',
    sourceReferences: ['CK-01'],
  },
  'task-ck-03': {
    id: 'CK-01-Q2',
    taskId: 'task-ck-03',
    kind: 'short_written',
    prompt: 'What are the units of the first-order rate constant k, and what does −d[A]/dt represent?',
    promptTe: 'మొదటి క్రమ రేటు స్థిరాంకం k యొక్క యూనిట్లు ఏమిటి? −d[A]/dt దేనిని సూచిస్తుంది?',
    promptTeLatin: 'Modati krama rate sthirankam k yokka unitlu emiti? −d[A]/dt denini suchistundi?',
    rubric: [
      {
        id: 'units',
        description: 'Identifies units of k as inverse time (s⁻¹, min⁻¹, time⁻¹)',
        keywords: ['inverse time', 'time^-1', 's^-1', 's-1', '1/s', 'per second', 'per time', 'min^-1'],
        maxPoints: 1,
        sourceId: 'CK-01',
      },
      {
        id: 'definition',
        description: 'Identifies −d[A]/dt as rate of reactant decay / consumption',
        keywords: ['rate', 'decay', 'decrease', 'disappearance', 'consumption', 'reactant'],
        maxPoints: 1,
        sourceId: 'CK-01',
      },
    ],
    followUpHint: 'Check the units needed so kt in ln([A]₀/[A]ₜ) = kt is dimensionless.',
    sampleAnswer:
      'The units of k are inverse time (e.g., s⁻¹), and −d[A]/dt represents the instantaneous rate of decay (decrease in concentration) of reactant A.',
    sourceReferences: ['CK-01'],
  },
  'task-cc-04': {
    id: 'CC-01-Q1',
    taskId: 'task-cc-04',
    kind: 'short_written',
    prompt:
      'Define a ligand in coordination chemistry and classify examples into monodentate and bidentate/polydentate ligands.',
    promptTe: 'సమన్వయ రసాయన శాస్త్రంలో లిగాండ్ (ligand) అంటే ఏమిటి? ఉదాహరణలతో వర్గీకరించండి.',
    promptTeLatin: 'Samanvaya rasayana shastramlo ligand ante emiti? Udaharanalato vargikarinchandi.',
    rubric: [
      {
        id: 'definition',
        description: 'Defines ligand as an electron-pair donor ion/molecule bound to central metal via coordinate bond',
        keywords: ['electron pair', 'donate', 'donor', 'central metal', 'coordinate', 'ion or neutral'],
        maxPoints: 1,
        sourceId: 'CC-01',
      },
      {
        id: 'classification',
        description: 'Classifies monodentate (e.g., NH₃, Cl⁻, H₂O) and bidentate/polydentate (e.g., en, oxalate, EDTA)',
        keywords: ['monodentate', 'bidentate', 'polydentate', 'nh3', 'h2o', 'cl', 'edta', 'oxalate', 'ethylenediamine'],
        maxPoints: 1,
        sourceId: 'CC-01',
      },
    ],
    followUpHint: 'Give one monodentate example (like NH₃ or Cl⁻) and one bidentate/polydentate example (like en or EDTA⁴⁻).',
    sampleAnswer:
      'A ligand is an ion or neutral molecule that donates one or more electron pairs to a central metal atom/ion via coordinate covalent bonds. Monodentate ligands like NH₃ or Cl⁻ have one donor atom, while bidentate ligands like ethylenediamine (en) or oxalate have two, and EDTA⁴⁻ is polydentate.',
    sourceReferences: ['CC-01'],
  },
};
