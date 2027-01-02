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
  at: string | null;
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

export interface ItemChange {
  listId: string;
  day: string;
  itemId: string;
  state: ItemState;
  note: string;
  version: number;
}
