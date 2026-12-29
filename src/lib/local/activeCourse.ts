import type { Course } from '@/lib/contracts/entities';

export const ACTIVE_COURSE_STORAGE_KEY = 'doit-ai:active-course';

export function getSavedActiveCourseId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACTIVE_COURSE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setSavedActiveCourseId(courseId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACTIVE_COURSE_STORAGE_KEY, courseId);
  } catch {
    // ignore storage restriction
  }
}

/**
 * Resolves the user's currently active course cleanly:
 * 1) Explicit saved selection (`doit-ai:active-course`) if still present in IndexedDB
 * 2) Most recently created custom (user-uploaded/planned) course
 * 3) First available starter course fallback (sorted deterministically)
 */
export function resolveActiveCourse(courses: Course[]): Course | null {
  if (courses.length === 0) return null;
  const savedId = getSavedActiveCourseId();
  if (savedId) {
    const match = courses.find((c) => c.id === savedId);
    if (match) return match;
  }
  const latestCustom = courses
    .filter((c) => !c.isDemoFixture)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (latestCustom) return latestCustom;
  const sortedFallback = [...courses].sort((a, b) => a.id.localeCompare(b.id));
  return sortedFallback[0] ?? null;
}
