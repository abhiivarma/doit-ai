import type {
  Course,
  MaterialChunk,
  StudyMaterial,
  StudyQuestion,
  StudyTask,
  Topic,
} from '@/lib/contracts/entities';

export const PYTHON_COURSE_ID = 'course-python-functions-demo';

export const PYTHON_COURSE_TEMPLATE: Omit<Course, 'ownerId' | 'createdAt' | 'updatedAt'> = {
  id: PYTHON_COURSE_ID,
  title: 'Python Functions & Scope practice',
  goal: 'Predict return values, trace pure vs mutable defaults, and explain function behavior',
  category: 'skill',
  deadline: null,
  availability: {
    mon: 45,
    tue: 45,
    wed: 45,
    thu: 45,
    fri: 45,
    sat: 60,
    sun: 60,
  },
  isDemoFixture: true,
};

export const PYTHON_MATERIALS: Array<Omit<StudyMaterial, 'ownerId' | 'createdAt'>> = [
  {
    id: 'mat-py-01',
    courseId: PYTHON_COURSE_ID,
    sourceCode: 'PY-01',
    filename: 'Python_Functions_Return_Values.txt',
    mimeType: 'text/plain',
    extractionState: 'local_text',
    pageCount: 1,
  },
];

export const PYTHON_CHUNKS: Array<Omit<MaterialChunk, 'ownerId' | 'createdAt'>> = [
  {
    id: 'chunk-py-01-p1',
    materialId: 'mat-py-01',
    courseId: PYTHON_COURSE_ID,
    sourceCode: 'PY-01',
    page: 1,
    title: 'Functions, Return vs Print & Default Arguments',
    excerpt:
      'A Python function returns None if execution reaches the end without an explicit return statement. Default argument expressions are evaluated once when def executes, not on each function call; therefore mutable defaults like [] persist across calls unless copied or initialized inside the body using None.',
  },
];

export const PYTHON_TOPICS: Array<Omit<Topic, 'ownerId' | 'createdAt'>> = [
  {
    id: 'topic-py-return',
    courseId: PYTHON_COURSE_ID,
    parentId: null,
    chapterTitle: 'Python Functions',
    title: 'Predict return value & mutable defaults',
    confidence: 3,
    orderIndex: 1,
  },
];

export const PYTHON_TASKS: Array<Omit<StudyTask, 'ownerId' | 'createdAt' | 'updatedAt'>> = [
  {
    id: 'task-py-01',
    courseId: PYTHON_COURSE_ID,
    topicId: 'topic-py-return',
    chapterTitle: 'Python Functions',
    questionGroup: 'Code tracing (non-executed)',
    title: 'Python Functions • predict return value and explain',
    objective: 'Trace return output for a two-call snippet with a default list parameter without executing code.',
    completionEvidence: 'Predict exact return value and explain why default arguments persist',
    marks: 2,
    plannedMinutes: 15,
    orderIndex: 1,
    dueAt: null,
    status: 'pending',
    lockedByUser: false,
    sourceRefs: ['chunk-py-01-p1'],
  },
];

export const PYTHON_QUESTIONS: Record<string, StudyQuestion> = {
  'task-py-01': {
    id: 'PY-01-Q1',
    taskId: 'task-py-01',
    kind: 'code_predict',
    prompt:
      'Consider:\n```python\ndef append_item(val, items=[]):\n    items.append(val)\n    return items\n\nappend_item("a")\nresult = append_item("b")\n```\nWhat is the return value assigned to `result`, and why?',
    rubric: [
      {
        id: 'value',
        description: 'Predicts ["a", "b"] (a two-element list containing "a" and "b")',
        keywords: ["['a', 'b']", '["a", "b"]', '["a","b"]', "['a','b']", 'a, b', 'both a and b'],
        maxPoints: 1,
        sourceId: 'PY-01',
      },
      {
        id: 'explanation',
        description: 'Explains that default arguments are evaluated once at def time so the same list is reused across calls',
        keywords: ['once', 'def', 'mutable', 'same list', 'shared', 'persist', 'reused', 'definition'],
        maxPoints: 1,
        sourceId: 'PY-01',
      },
    ],
    followUpHint: 'Think about when Python evaluates the default argument `items=[]` — at `def` time or on every call?',
    sampleAnswer:
      'It returns ["a", "b"] because Python evaluates default argument values once when def executes, so the mutable list [] is shared across both calls.',
    sourceReferences: ['PY-01'],
  },
};
