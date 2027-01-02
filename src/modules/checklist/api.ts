import type {
  ChecklistDay,
  DayItem,
  DayList,
  DayQuery,
  ItemChange,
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
  /** Marks a problem of any day as solved, or opens it again. */
  solveProblem(hotelId: string, change: ProblemChange): Promise<DayItem>;
}
