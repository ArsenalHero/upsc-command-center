export type Stage = "Prelims" | "Mains" | "Both" | "Optional" | "CSAT";
export type TopicStatus =
  "Not Started" | "In Progress" | "Completed" | "Revision Due" | "Mastered";
export type RevisionStage =
  | "New topic"
  | "First learning"
  | "Revision 1"
  | "Revision 2"
  | "Revision 3"
  | "PYQ practice"
  | "Test"
  | "Mastered";
export const revisionStages: RevisionStage[] = [
  "New topic",
  "First learning",
  "Revision 1",
  "Revision 2",
  "Revision 3",
  "PYQ practice",
  "Test",
  "Mastered",
];
export const topicStatuses: TopicStatus[] = [
  "Not Started",
  "In Progress",
  "Completed",
  "Revision Due",
  "Mastered",
];
export const studyTypes = [
  "New Learning",
  "Revision",
  "MCQ",
  "PYQ",
  "Answer Writing",
  "Mock Test",
  "Essay",
  "Current Affairs",
  "Notes",
  "Newspaper",
  "Mapping",
  "CSAT",
];
export const errorTypes = [
  "Conceptual",
  "Forgotten Fact",
  "Confused Options",
  "Overthinking",
  "Guessing",
  "Silly Mistake",
  "Misread Question",
  "Current Affairs Gap",
];
export interface Subject {
  id: string;
  name: string;
  stage: Stage;
  paper: string;
  color: string;
  priority: number;
  targetAllocation: number;
}
export interface Topic {
  id: string;
  subjectId: string;
  parentId: string | null;
  name: string;
  status: TopicStatus;
  revisionStage: RevisionStage;
  notes: string;
  importance: number;
  createdAt: string;
  statusHistory: { date: string; status: TopicStatus; demo?: boolean }[];
  demo?: boolean;
}
export interface StudySession {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  stage: Stage;
  paper: string;
  subjectId: string;
  topicId: string;
  subtopicId: string;
  resourceId: string;
  activity: string;
  plannedMinutes: number;
  actualMinutes: number;
  questionsPlanned: number;
  questionsAttempted: number;
  correct: number;
  incorrect: number;
  pyqs: number;
  mainsAnswers: number;
  revisionDone: boolean;
  mockScore: number;
  maximumMarks: number;
  focus: number;
  energy: number;
  difficulty: number;
  distractionMinutes: number;
  notes: string;
  problems: string;
  nextRevisionDate: string;
  demo?: boolean;
}
export interface MCQRecord {
  id: string;
  date: string;
  subjectId: string;
  topicId: string;
  stage: Stage;
  difficulty: number;
  seen: number;
  attempted: number;
  correct: number;
  incorrect: number;
  minutes: number;
  errors: Record<string, number>;
  notes: string;
  revisedErrors: number;
  studySessionId?: string;
  demo?: boolean;
}
export interface TestRecord {
  id: string;
  date: string;
  name: string;
  seriesId: string;
  subjectId: string;
  topicId: string;
  stage: Stage;
  score: number;
  maximum: number;
  rank: number;
  attempted: number;
  correct: number;
  strongTopics: string;
  weakTopics: string;
  errors: Record<string, number>;
  notes: string;
  studySessionId?: string;
  demo?: boolean;
}
export interface AnswerRecord {
  id: string;
  date: string;
  paper: string;
  subjectId: string;
  topicId: string;
  question: string;
  marks: number;
  wordLimit: number;
  minutes: number;
  introduction: number;
  body: number;
  conclusion: number;
  examples: boolean;
  data: boolean;
  diagram: boolean;
  articles: boolean;
  reports: boolean;
  score: number;
  notes: string;
  studySessionId?: string;
  demo?: boolean;
}
export interface EssayRecord {
  id: string;
  date: string;
  topic: string;
  category: string;
  words: number;
  minutes: number;
  introduction: number;
  structure: number;
  arguments: number;
  examples: number;
  multidimensionality: number;
  conclusion: number;
  mentorScore: number;
  selfScore: number;
  maximum: number;
  improvements: string;
  demo?: boolean;
}
export interface EthicsRecord {
  id: string;
  date: string;
  topicId: string;
  caseStudy: string;
  minutes: number;
  stakeholders: string;
  dilemma: string;
  alternatives: string;
  justification: string;
  structure: number;
  score: number;
  maximum: number;
  demo?: boolean;
}
export interface CurrentAffair {
  id: string;
  date: string;
  source: string;
  subjectId: string;
  topicId: string;
  title: string;
  prelims: boolean;
  mains: boolean;
  notes: string;
  revised: boolean;
  staticLink: string;
  demo?: boolean;
}
export interface PYQRecord {
  id: string;
  date: string;
  year: number;
  stage: Stage;
  paper: string;
  subjectId: string;
  topicId: string;
  question: string;
  correct: number;
  incorrect: number;
  difficulty: number;
  conceptGap: string;
  revisionNeeded: boolean;
  attempt?: PYQAttemptDetails;
  demo?: boolean;
}
export type PYQOutcome =
  "correct" | "incorrect" | "skipped" | "ungraded" | "written";
export interface PYQAttemptDetails {
  sessionMode?: "practice" | "test";
  questionId: string;
  sessionId: string;
  questionNumber: number;
  booklet: string;
  attemptedAt: string;
  selectedOption: string;
  answerOption: string;
  outcome: PYQOutcome;
  grading: "official" | "provided" | "self" | "none";
  sourceFile?: string;
  examGroup?: string;
  examName?: string;
  examState?: string;
  examStage?: string;
  examLabels?: string;
  seconds: number;
  confidence: number;
  errorType: string;
  notes: string;
  response: string;
  selfScore: number | null;
  maximum: number;
  sourceUrl: string;
}
export interface PYQDraft {
  sessionId: string;
  questionIds: string[];
  index: number;
  seconds: number;
  selectedOption: string;
  confidence: number;
  difficulty: number;
  errorType: string;
  notes: string;
  response: string;
  selfScore: string;
  selfOutcome: "" | "correct" | "incorrect";
  revisionNeeded: boolean;
}
export interface Revision {
  id: string;
  subjectId: string;
  topicId: string;
  dueDate: string;
  completedDate: string;
  stage: RevisionStage;
  notes: string;
  repeatOf?: string;
  repetitionStep?: number;
  cycleStep?: number;
  repair?: string;
  review?: {
    rating?: RecallRating;
    minutes?: number;
    gap: string;
    nextDate?: string;
    nextId?: string;
    nextStep?: number;
  };
  demo?: boolean;
}
export const recallRatings = ["forgot", "partial", "recalled", "fluent"] as const;
export const revisionPracticeKinds = ["pyq", "mixed", "mock"] as const;
export const defaultRevisionPlanMinutes = 45;
export const defaultRevisionPracticeCadence = { pyq: 3, mock: 7 } as const;
export const revisionCompletionItems = [
  ["lectures", "Lectures finished"],
  ["standardBooks", "Standard books finished"],
  ["pyqs", "PYQs completed"],
  ["sectionalTest", "At least 1 sectional test taken"],
  ["revision", "At least 1 revision completed"],
] as const;
export type RevisionSubjectCompletion = Record<(typeof revisionCompletionItems)[number][0], boolean>;
export type RecallRating = (typeof recallRatings)[number];
export type RevisionPracticeKind = (typeof revisionPracticeKinds)[number];
export interface RevisionPlanSubject {
  subjectId: string;
  status: "running" | "completed";
  book: string;
  completion?: RevisionSubjectCompletion;
  paused?: boolean;
}
export interface RevisionPlanTopic {
  topicId: string;
  addedOn: string;
  isChapter?: true;
  chapterId?: string;
  book?: string;
  pages?: string;
  prompt?: string;
  theme?: string;
  paused?: boolean;
}
export interface RevisionRecall {
  topicId: string;
  date: string;
  rating: RecallRating;
  interval: number;
  minutes: number;
  gap: string;
}
export interface RevisionPractice {
  kind: RevisionPracticeKind;
  date: string;
  topicIds: string[];
  minutes: number;
  repairTopicId?: string;
  repairTopicIds?: string[];
  attempted?: number;
  correct?: number;
  gap: string;
}
export interface RevisionPlan {
  version?: 2;
  startedOn: string;
  dailyMinutes: number;
  weekdayMinutes?: number[];
  practiceCadence?: { pyq: number; mock: number };
  phase: "Prelims" | "Mains";
  subjects: RevisionPlanSubject[];
  topics: RevisionPlanTopic[];
  reviews: RevisionRecall[];
  practice: RevisionPractice[];
}
export interface Resource {
  id: string;
  name: string;
  subjectId: string;
  topicId: string;
  type: string;
  url: string;
  notes: string;
  demo?: boolean;
}
export interface CatalogItem {
  id: string;
  name: string;
  type: "Activity" | "Course" | "Coaching module" | "Test series" | "Category";
  subjectId: string;
  notes: string;
  demo?: boolean;
}
export interface Goal {
  id: string;
  name: string;
  metric: GoalMetric;
  target: number;
  period: "Daily" | "Weekly" | "Monthly" | "Quarterly" | "Yearly";
  subjectId: string;
  demo?: boolean;
}
export type GoalMetric =
  | "Hours"
  | "MCQs"
  | "Answers"
  | "Essays"
  | "Tests"
  | "Revision"
  | "Optional hours"
  | "CSAT hours"
  | "PYQs"
  | "Syllabus %";
export type WeightKey =
  "target" | "focus" | "accuracy" | "revision" | "questions" | "answers";
export type LandscapeId = "mountains" | "forest" | "coast" | "meadows" | "waterfall" | "dunes";
export interface AppearanceSettings {
  palette: "blue" | "forest" | "violet" | "rose" | "sand";
  wallpaper: "none" | LandscapeId | "daily";
  visibility: number;
  blur: number;
  favourites?: LandscapeId[];
  position?: "left" | "center" | "right";
  paused?: boolean;
}
export interface Settings {
  spacedRepetition?: { enabled: boolean; days: number; mode?: "preset" | "custom" };
  examType?: "UPSC CSE" | "State PSC";
  statePscName?: string;
  statePscDate?: string;
  year: number;
  prelimsDate: string;
  mainsDate: string;
  optional: string;
  dailyHours: number;
  weeklyHours: number;
  monthlyHours: number;
  mcqTarget: number;
  answerTarget: number;
  essayTarget: number;
  revisionTarget: number;
  testTarget: number;
  pyqTarget: number;
  optionalHours: number;
  csatHours: number;
  strengthThreshold: number;
  weaknessThreshold: number;
  minimumSample: number;
  trendThreshold: number;
  allocation: Record<string, number>;
  weights: Record<WeightKey, number>;
  theme: "light" | "dark" | "system";
  appearance?: AppearanceSettings;
  setupCompleted: boolean;
}
export interface AppData {
  demoDates?: { prelims: string; mains: string };
  pyqDraft?: PYQDraft;
  prelims?: PrelimsWorkspace;
  mechanical?: import("../utils/mechanical").MechanicalWorkspace;
  lectures?: LectureWorkspace;
  books?: BookWorkspace;
  revisionPlan?: RevisionPlan;
  schemaVersion: 1;
  settings: Settings;
  subjects: Subject[];
  topics: Topic[];
  sessions: StudySession[];
  mcqs: MCQRecord[];
  tests: TestRecord[];
  answers: AnswerRecord[];
  essays: EssayRecord[];
  ethics: EthicsRecord[];
  currentAffairs: CurrentAffair[];
  pyqs: PYQRecord[];
  revisions: Revision[];
  resources: Resource[];
  catalog: CatalogItem[];
  goals: Goal[];
}
export type Collection = Exclude<
  keyof AppData,
  "schemaVersion" | "settings" | "demoDates" | "pyqDraft" | "prelims" | "lectures" | "books" | "mechanical" | "revisionPlan"
>;
export type Entity = AppData[Collection][number];
export interface PrelimsFilters {
  subtopic?: string;
  year?: string;
  examGroup?: string;
  state?: string;
  exam?: string;
  examStage?: string;
  paper: string; subject: string; topic: string; difficulty: string; status: string; query: string;
}
export interface PrelimsResponse {
  option: string; seconds: number; confidence: number; errorType: string; notes: string;
  submitted: boolean; visited: boolean; review: boolean;
  key?: { answer: string | null; status: "official" | "provided" | "pending" | "dropped"; marks: number; negativeMarks?: number };
}
export interface PrelimsSession {
  id: string; mode: "practice" | "test"; questionIds: string[]; index: number;
  responses: Record<string, PrelimsResponse>; filters: PrelimsFilters;
  startedAt: string; endedAt?: string; deadline?: string;
}
export interface PrelimsWorkspace {
  autoAdvance?: boolean;
  filters: PrelimsFilters; bookmarks: string[]; review: string[];
  session?: PrelimsSession; reports?: PrelimsSession[];
}
export interface LecturePlan {
  id: string;
  subjectId: string;
  course: string;
  target: number;
  dailyTarget: number;
  dueDate: string;
}
export interface LectureLog {
  id: string;
  planId: string;
  date: string;
  completed: number;
  minutes: number;
  notes: string;
}
export interface LectureWorkspace {
  plans: LecturePlan[];
  logs: LectureLog[];
}
export interface BookPlan {
  id: string;
  title: string;
  author: string;
  edition: string;
  subjectId: string;
  totalChapters: number;
  revisionTarget: number;
  dailyTarget?: number;
  dueDate?: string;
}
export interface BookLog {
  id: string;
  bookId: string;
  date: string;
  kind: "reading" | "revision";
  chapters: number[];
  repeats: number;
  notes: string;
}
export interface BookWorkspace {
  plans: BookPlan[];
  logs: BookLog[];
}
export interface Filters {
  from: string;
  to: string;
  subjectId: string;
  stage: string;
  paper: string;
  topicId: string;
  activity: string;
  testType: string;
}
export interface Insight {
  id: string;
  kind: "attention" | "improving" | "balance" | "healthy";
  title: string;
  observation: string;
  evidence: string;
  why: string;
  action: string;
  target: string;
  subjectId?: string;
  score: number;
}
