// Contract
export type Category = "Gifts" | "Food" | "Decorations" | "Cards" | "Travel";
export type Priority = "high" | "medium" | "low";
export type TaskStatus = "todo" | "in_progress" | "done";
export type Task = {
  id: string;
  title: string;
  category: Category;
  priority: Priority;
  dueDate: string; // ISO date, e.g. "2024-12-10"
  status: TaskStatus;
  estimateMinutes: number;
  subtasksDone: number;
  subtasksTotal: number;
};
export type Subtask = { id: string; taskId: string; title: string; done: boolean };
export type SuggestionKind = "schedule" | "split" | "reminder" | "budget" | "idea";
export type ElfSuggestion = {
  id: string;
  kind: SuggestionKind;
  message: string;
  actionLabel: string;
};
export type ChangeField = "title" | "dueDate" | "priority" | "category" | "estimateMinutes";
export type ProposedChange = {
  id: string;
  taskId: string;
  taskTitle: string;
  field: ChangeField;
  from: string;
  to: string;
};
export type CategoryProgress = { category: Category; done: number; total: number };
export type ProposalSummary = {
  prompt: string;
  duplicatesSkipped: number;
  duplicateNote: string;
};
export type LastChange = { description: string; at: string };

// export const TODAY: string
// export const CHRISTMAS_DATE: string
// export const categories: Category[]
// export const priorities: Priority[]
// export const priorityLabels: Record<Priority, string>
// export const statusLabels: Record<TaskStatus, string>
// export const fieldLabels: Record<ChangeField, string>
// export const examplePrompts: string[]
// export const tasks: Task[]
// export const subtasks: Subtask[]
// export const elfSuggestions: ElfSuggestion[]
// export const proposedChanges: ProposedChange[]
// export const proposalSummary: ProposalSummary
// export const lastChange: LastChange
// export const categoryProgress: CategoryProgress[]
// export const daysUntilChristmas: number
// @end-contract

export const TODAY = "2024-12-06";
export const CHRISTMAS_DATE = "2024-12-25";

export const categories: Category[] = ["Gifts", "Food", "Decorations", "Cards", "Travel"];

export const priorities: Priority[] = ["high", "medium", "low"];

export const priorityLabels: Record<Priority, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

export const statusLabels: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
};

export const fieldLabels: Record<ChangeField, string> = {
  title: "Title",
  dueDate: "Due date",
  priority: "Priority",
  category: "Category",
  estimateMinutes: "Estimate",
};

export const examplePrompts: string[] = [
  "Plan Christmas dinner for 8",
  "Move gift wrapping to the weekend",
  "I have 2 hours today — what first?",
];

export const tasks: Task[] = [
  {
    id: "t1",
    title: "Buy gifts for the kids",
    category: "Gifts",
    priority: "high",
    dueDate: "2024-12-10",
    status: "in_progress",
    estimateMinutes: 90,
    subtasksDone: 1,
    subtasksTotal: 3,
  },
  {
    id: "t2",
    title: "Order Grandma's photo book",
    category: "Gifts",
    priority: "medium",
    dueDate: "2024-12-12",
    status: "todo",
    estimateMinutes: 45,
    subtasksDone: 0,
    subtasksTotal: 2,
  },
  {
    id: "t3",
    title: "Plan Christmas dinner menu",
    category: "Food",
    priority: "high",
    dueDate: "2024-12-08",
    status: "todo",
    estimateMinutes: 60,
    subtasksDone: 1,
    subtasksTotal: 3,
  },
  {
    id: "t4",
    title: "Bake gingerbread cookies",
    category: "Food",
    priority: "low",
    dueDate: "2024-12-20",
    status: "todo",
    estimateMinutes: 120,
    subtasksDone: 0,
    subtasksTotal: 0,
  },
  {
    id: "t5",
    title: "Put up the tree and lights",
    category: "Decorations",
    priority: "medium",
    dueDate: "2024-12-07",
    status: "done",
    estimateMinutes: 150,
    subtasksDone: 2,
    subtasksTotal: 2,
  },
  {
    id: "t6",
    title: "Send holiday cards",
    category: "Cards",
    priority: "medium",
    dueDate: "2024-12-13",
    status: "in_progress",
    estimateMinutes: 75,
    subtasksDone: 1,
    subtasksTotal: 2,
  },
  {
    id: "t7",
    title: "Book train tickets to Edinburgh",
    category: "Travel",
    priority: "high",
    dueDate: "2024-12-09",
    status: "done",
    estimateMinutes: 30,
    subtasksDone: 0,
    subtasksTotal: 0,
  },
  {
    id: "t8",
    title: "Wrap the presents",
    category: "Gifts",
    priority: "medium",
    dueDate: "2024-12-11",
    status: "todo",
    estimateMinutes: 90,
    subtasksDone: 0,
    subtasksTotal: 0,
  },
];

export const subtasks: Subtask[] = [
  { id: "s1", taskId: "t1", title: "LEGO castle for Leo", done: true },
  { id: "s2", taskId: "t1", title: "Art set for Mia", done: false },
  { id: "s3", taskId: "t1", title: "Stocking fillers", done: false },
  { id: "s4", taskId: "t2", title: "Pick 30 photos from this year", done: false },
  { id: "s5", taskId: "t2", title: "Order with express shipping", done: false },
  { id: "s6", taskId: "t3", title: "Confirm guest count and allergies", done: true },
  { id: "s7", taskId: "t3", title: "Choose starter, main and dessert", done: false },
  { id: "s8", taskId: "t3", title: "Write the shopping list", done: false },
  { id: "s9", taskId: "t5", title: "Bring the tree in from the garage", done: true },
  { id: "s10", taskId: "t5", title: "Test and hang the lights", done: true },
  { id: "s11", taskId: "t6", title: "Update the address list", done: true },
  { id: "s12", taskId: "t6", title: "Buy stamps", done: false },
];

export const elfSuggestions: ElfSuggestion[] = [
  {
    id: "e1",
    kind: "schedule",
    message: "The dinner menu is due in 2 days. Plan it tonight so the shopping fits into Saturday.",
    actionLabel: "Move to today",
  },
  {
    id: "e2",
    kind: "split",
    message: "\"Bake gingerbread cookies\" takes 2 hours. Split it into dough, baking and decorating.",
    actionLabel: "Break into subtasks",
  },
  {
    id: "e3",
    kind: "reminder",
    message: "Last day for Grandma's photo book with standard shipping is December 12.",
    actionLabel: "Set a reminder",
  },
  {
    id: "e4",
    kind: "budget",
    message: "You have 3 gift tasks left. Set a gift budget before you shop for the kids.",
    actionLabel: "Add budget task",
  },
  {
    id: "e5",
    kind: "idea",
    message: "Wrap the presents while the cookies bake to save an hour on the weekend.",
    actionLabel: "Pair these tasks",
  },
];

export const proposedChanges: ProposedChange[] = [
  {
    id: "pc1",
    taskId: "t8",
    taskTitle: "Wrap the presents",
    field: "dueDate",
    from: "2024-12-11",
    to: "2024-12-14",
  },
  {
    id: "pc2",
    taskId: "t3",
    taskTitle: "Plan Christmas dinner menu",
    field: "title",
    from: "Plan Christmas dinner menu",
    to: "Plan Christmas dinner for 8",
  },
  {
    id: "pc3",
    taskId: "t4",
    taskTitle: "Bake gingerbread cookies",
    field: "priority",
    from: "low",
    to: "medium",
  },
];

export const proposalSummary: ProposalSummary = {
  prompt: "Move gift wrapping to the weekend and plan Christmas dinner for 8. Cookies matter more this year.",
  duplicatesSkipped: 1,
  duplicateNote: "Skipped 1 duplicate: \"Buy gifts for the kids\" is already on your list.",
};

export const lastChange: LastChange = {
  description: "Marked \"Book train tickets to Edinburgh\" as done",
  at: "2024-12-06T09:42:00",
};

export const categoryProgress: CategoryProgress[] = categories.map((category) => {
  const inCategory = tasks.filter((t) => t.category === category);
  return {
    category,
    done: inCategory.filter((t) => t.status === "done").length,
    total: inCategory.length,
  };
});

export const daysUntilChristmas: number = Math.round(
  (Date.parse(CHRISTMAS_DATE) - Date.parse(TODAY)) / 86400000,
);
