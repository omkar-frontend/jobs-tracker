/**
 * Suggestions for the Role field.
 *
 * Two sources: the roles this person has already used (so the board stays
 * consistent - "Frontend Engineer", not "frontend dev" one week and "FE" the
 * next), then a list of common job titles so it helps from the first entry.
 */

export const COMMON_ROLES = [
  // Software engineering
  'Software Engineer', 'Senior Software Engineer', 'Staff Software Engineer', 'Principal Software Engineer',
  'Junior Software Engineer', 'Software Engineer Intern', 'Software Developer', 'Engineering Manager',
  'Frontend Engineer', 'Senior Frontend Engineer', 'Frontend Developer', 'React Developer', 'Angular Developer',
  'Vue.js Developer', 'JavaScript Developer', 'TypeScript Developer', 'UI Engineer', 'Web Developer',
  'Backend Engineer', 'Senior Backend Engineer', 'Backend Developer', 'Node.js Developer', 'Java Developer',
  'Python Developer', 'Go Developer', 'Ruby on Rails Developer', 'PHP Developer', '.NET Developer',
  'Full Stack Engineer', 'Full Stack Developer', 'Senior Full Stack Engineer', 'MERN Stack Developer',
  'Mobile Engineer', 'iOS Engineer', 'Android Engineer', 'React Native Developer', 'Flutter Developer',
  'DevOps Engineer', 'Site Reliability Engineer', 'Platform Engineer', 'Cloud Engineer', 'Infrastructure Engineer',
  'Security Engineer', 'QA Engineer', 'Test Automation Engineer', 'SDET', 'Embedded Software Engineer',
  'Game Developer', 'Blockchain Developer', 'Solutions Architect', 'Software Architect', 'Technical Lead',
  'SDE I', 'SDE II', 'SDE III', 'Member of Technical Staff',
  // Data and AI
  'Data Scientist', 'Senior Data Scientist', 'Data Analyst', 'Data Engineer', 'Analytics Engineer',
  'Machine Learning Engineer', 'AI Engineer', 'Research Scientist', 'Business Intelligence Analyst',
  // Design
  'Product Designer', 'Senior Product Designer', 'UX Designer', 'UI Designer', 'UI/UX Designer',
  'UX Researcher', 'Visual Designer', 'Graphic Designer', 'Interaction Designer', 'Design Engineer',
  // Product and project
  'Product Manager', 'Senior Product Manager', 'Associate Product Manager', 'Technical Product Manager',
  'Product Owner', 'Project Manager', 'Program Manager', 'Technical Program Manager', 'Scrum Master',
  // Business
  'Business Analyst', 'Operations Manager', 'Customer Success Manager', 'Account Manager',
  'Sales Development Representative', 'Account Executive', 'Marketing Manager', 'Digital Marketing Specialist',
  'Content Writer', 'Technical Writer', 'Recruiter', 'Technical Recruiter', 'HR Business Partner',
  'Financial Analyst', 'Consultant', 'Support Engineer', 'Developer Advocate',
];

export type RoleSuggestion = {
  value: string;
  /** True when it comes from the person's own applications. */
  recent: boolean;
  /** Where the typed text matched, for highlighting. */
  match: { start: number; end: number };
};

/**
 * Rank suggestions for what has been typed.
 *
 * Order: own roles before common ones, then where the text matched - the start
 * of the title, then the start of any word, then anywhere - then shorter titles
 * first (closer to what was typed). An exact match is left out: there is
 * nothing to suggest when the field already says it.
 */
export function suggestRoles(query: string, recentRoles: string[], limit = 8): RoleSuggestion[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const seen = new Set<string>();
  const candidates: { value: string; recent: boolean }[] = [];
  for (const [list, recent] of [[recentRoles, true], [COMMON_ROLES, false]] as const) {
    for (const raw of list) {
      const value = raw.trim();
      const key = value.toLowerCase();
      if (!value || seen.has(key)) continue;
      seen.add(key);
      candidates.push({ value, recent });
    }
  }

  const scored: (RoleSuggestion & { score: number })[] = [];
  for (const c of candidates) {
    const lower = c.value.toLowerCase();
    if (lower === q) continue;
    const at = lower.indexOf(q);
    if (at < 0) continue;
    const wordStart = at === 0 ? 0 : /[\s/(.-]/.test(lower[at - 1]!) ? 1 : 2;
    scored.push({
      ...c,
      match: { start: at, end: at + q.length },
      score: (c.recent ? 0 : 10) + wordStart * 3 + c.value.length / 100,
    });
  }

  return scored
    .sort((a, b) => a.score - b.score || a.value.localeCompare(b.value))
    .slice(0, limit)
    .map(({ score: _score, ...s }) => s);
}
