export type ListStatus = 'active' | 'archived';
export type ItemState = 'open' | 'done' | 'issue';

export interface DayItem {
  id: string;
  text: string;
  /** False when the item left the list after it was filled in that day. */
  listed: boolean;
  state: ItemState;
  note: string;
  /** 0 while nobody has touched the item that day. */
  version: number;
  byName: string;
  /** The signed-in person filled it in. */
  mine: boolean;
  at: string | null;
  /** Who marked the problem as solved, and when; the report itself stays as it was. */
  solvedBy: string;
  solvedAt: string | null;
  /** The colleague who checked the work, and when. */
  checkedBy: string;
  checkedAt: string | null;
  checkedByMe: boolean;
  /** Who asked to do the work again, when and why; only while the item is open. */
  redoBy: string;
  redoAt: string | null;
  redoNote: string;
}

/** What a colleague says about done work, or takes back. */
export type CheckAction = 'checked' | 'unchecked' | 'redo';
export const historyActions = [
  'done',
  'undone',
  'issue',
  'issue_removed',
  'redo',
  'checked',
  'unchecked',
  'solved',
  'reopened',
] as const;
export interface HistoryEntry {
  id: number;
  action: (typeof historyActions)[number];
  note: string;
  byName: string;
  at: string;
}

/** A problem of an earlier day that nobody has solved. */
export interface OpenProblem {
  /** The item; the same item can have a problem on more than one day. */
  id: string;
  listId: string;
  listName: string;
  departmentId: string;
  departmentName: string;
  day: string;
  text: string;
  note: string;
  version: number;
  byName: string;
  at: string;
}

/** A list as it stands on one hotel day. */
export interface DayList {
  id: string;
  hotelId: string;
  departmentId: string;
  departmentName: string;
  name: string;
  status: ListStatus;
  version: number;
  /** Someone filled in an item that day. An older day without that has no items to show. */
  started: boolean;
  items: DayItem[];
}

export interface ChecklistDay {
  /** The current day at the hotel, from the server. */
  today: string;
  day: string;
  archivedCount: number;
  lists: DayList[];
  /** Only with today: the oldest open problems of earlier days, and how many there are in all. */
  problems: OpenProblem[];
  problemCount: number;
}

export interface DayQuery {
  hotelId: string;
  /** null means today. */
  day: string | null;
  includeArchived: boolean;
}

export interface ListInput {
  departmentId: string;
  name: string;
  /** An item that stays in the list keeps its id; a new one has none. */
  items: { id?: string; text: string }[];
}

export interface ProblemChange extends ItemPlace {
  solved: boolean;
  version: number;
}

export interface ItemPlace {
  listId: string;
  day: string;
  itemId: string;
}

export interface CheckChange extends ItemPlace {
  action: CheckAction;
  note: string;
  version: number;
}

export interface ItemChange extends ItemPlace {
  state: ItemState;
  note: string;
  version: number;
}
