import type {
  CheckChange,
  ChecklistDay,
  DayItem,
  DayList,
  DayQuery,
  HistoryEntry,
  ItemChange,
  ItemPlace,
  ListInput,
  ProblemChange,
} from './types';

/** Daily Checklist service contract. The server derives the actor from the session and checks
 * checklist:read, checklist:write and checklist:manage per hotel department on every call. */
export interface ChecklistApi {
  getDay(query: DayQuery, signal?: AbortSignal): Promise<ChecklistDay>;
  saveList(
    hotelId: string,
    input: ListInput,
    existing?: Pick<DayList, 'id' | 'version'>,
  ): Promise<void>;
  setArchived(hotelId: string, list: DayList, archived: boolean): Promise<void>;
  setItem(hotelId: string, change: ItemChange): Promise<DayItem>;
  /** A colleague says that done work was checked, or has to be done again. */
  checkItem(hotelId: string, change: CheckChange): Promise<DayItem>;
  /** What happened to an item that day, newest first. */
  itemHistory(hotelId: string, place: ItemPlace, signal?: AbortSignal): Promise<HistoryEntry[]>;
  /** Marks a problem of any day as solved, or opens it again. */
  solveProblem(hotelId: string, change: ProblemChange): Promise<DayItem>;
}
