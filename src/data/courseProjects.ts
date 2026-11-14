export interface CourseProject {
  courseId: string;
  title: string;
  brief: string;
  deliverables: string[];
}

export const COURSE_PROJECTS: CourseProject[] = [
  {
    courseId: 'python',
    title: 'Command-line inventory tracker',
    brief: 'Build a small inventory tool that stores records in a local JSON file and supports create, update, search, and summary operations.',
    deliverables: ['Runnable CLI with input validation and clear error messages', 'JSON persistence with safe file handling', 'Automated tests for normal and invalid inputs', 'README with setup steps and example runs'],
  },
  {
    courseId: 'nodejs',
    title: 'Documented REST task API',
    brief: 'Create a REST API for task records with predictable validation, persistence, and error responses.',
    deliverables: ['Create, read, update, and delete endpoints', 'Request validation and consistent HTTP errors', 'Automated endpoint tests', 'API usage examples and setup instructions'],
  },
  {
    courseId: 'golang',
    title: 'Concurrent file-processing utility',
    brief: 'Build a Go command-line program that processes a directory of text files with a bounded worker pool and reports useful summary metrics.',
    deliverables: ['Configurable input directory and worker count', 'Concurrent processing with cancellation and safe error handling', 'Tests for parsing and aggregation', 'README describing worker-pool behavior and sample output'],
  },
  {
    courseId: 'java',
    title: 'Spring Boot library service',
    brief: 'Develop a small library service with a clear domain model, validation, persistence, and a documented HTTP interface.',
    deliverables: ['Book and loan operations with layered application structure', 'Validated request models and meaningful error responses', 'Repository or service tests plus endpoint tests', 'Setup guide and sample API requests'],
  },
  {
    courseId: 'rust',
    title: 'Structured log analyzer',
    brief: 'Create a Rust CLI that reads structured log lines, handles malformed records safely, and summarizes counts by level and time window.',
    deliverables: ['CLI options for input file and report filters', 'Explicit parsing errors without panics on bad input', 'Unit tests for parsing and aggregation', 'README with sample input, output, and design notes'],
  },
  {
    courseId: 'javascript',
    title: 'Interactive task board',
    brief: 'Build a browser-based task board with create, complete, filter, and persistence interactions using modern JavaScript.',
    deliverables: ['Semantic interface with keyboard-operable controls', 'Task state updates and local persistence', 'Handling for empty, invalid, and saved states', 'README with feature list and browser test steps'],
  },
  {
    courseId: 'typescript',
    title: 'Typed order-processing library',
    brief: 'Implement a small order-processing module with explicit domain types, validated inputs, and clear handling for supported order states.',
    deliverables: ['Strictly typed order and line-item models', 'Validation that returns actionable errors', 'Tests for valid orders and edge cases', 'README with API examples and type-design decisions'],
  },
  {
    courseId: 'react',
    title: 'Accessible service-status dashboard',
    brief: 'Create a React dashboard that presents service status data with reusable components and clear loading, empty, and error states.',
    deliverables: ['Reusable components with appropriately scoped state', 'Accessible names, focus behavior, and responsive layout', 'Tests for important user interactions and states', 'README with setup steps and a short feature walkthrough'],
  },
  {
    courseId: 'vue',
    title: 'Vue project planner',
    brief: 'Build a small project planner using Vue’s Composition API, shared state, and routed views.',
    deliverables: ['Create and update project tasks across routed views', 'Reusable components and an understandable store boundary', 'Form validation and tests for state changes', 'README with setup steps and navigation examples'],
  },
  {
    courseId: 'html-css',
    title: 'Responsive accessible portfolio',
    brief: 'Design and implement a personal portfolio page using semantic HTML and responsive CSS patterns.',
    deliverables: ['Semantic page structure and keyboard-visible focus', 'Responsive layouts tested at narrow and wide viewports', 'Accessible contrast and descriptive link text', 'README with design choices and viewport test notes'],
  },
];

export const COURSE_PROJECT_RUBRIC = [
  {
    id: 'requirements',
    criterion: 'Requirements and working behavior',
    weight: 40,
    description: 'Core requested features work, and the project handles the described user flows.',
  },
  {
    id: 'quality',
    criterion: 'Technical quality',
    weight: 25,
    description: 'Code is organized and readable, with appropriate validation, accessibility, or runtime practices for the course.',
  },
  {
    id: 'testing',
    criterion: 'Testing and evidence',
    weight: 20,
    description: 'Tests or repeatable checks cover key behavior, including at least one relevant edge or error case.',
  },
  {
    id: 'documentation',
    criterion: 'Documentation and communication',
    weight: 15,
    description: 'A README explains setup, usage, limitations, and includes clear examples or a short demonstration.',
  },
] as const;

export function getCourseProject(courseId: string): CourseProject | undefined {
  return COURSE_PROJECTS.find((project) => project.courseId === courseId);
}
