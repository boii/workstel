import { ModuleRequestError, moduleRpc, uuidPattern } from '../../core/module-rpc';
import type { ChecklistApi } from './api';
import { historyActions } from './types';
import type { ChecklistDay, DayItem, DayList, HistoryEntry, OpenProblem } from './types';

type Rpc = typeof moduleRpc;
const invalid = () => new ModuleRequestError('INVALID_RESPONSE');
const isText = (value: unknown): value is string => typeof value === 'string';
const isId = (value: unknown) => isText(value) && uuidPattern.test(value);
const isDay = (value: unknown): value is string =>
  isText(value) && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isTime = (value: unknown): value is string =>
  isText(value) && !Number.isNaN(Date.parse(value));
const isCount = (value: unknown) => Number.isInteger(value) && Number(value) >= 0;

export function parseItem(data: unknown): DayItem {
  const raw = data as Record<string, unknown> | null;
  if (
    !raw ||
    !isId(raw.id) ||
    !isText(raw.text) ||
    typeof raw.listed !== 'boolean' ||
    !['open', 'done', 'issue'].includes(String(raw.state)) ||
    !isText(raw.note) ||
    !isCount(raw.version) ||
    !isText(raw.by_name) ||
    typeof raw.mine !== 'boolean' ||
    !(raw.at === null || isTime(raw.at)) ||
    !isText(raw.solved_by_name) ||
    !(raw.solved_at === null || isTime(raw.solved_at)) ||
    !isText(raw.checked_by_name) ||
    !(raw.checked_at === null || isTime(raw.checked_at)) ||
    typeof raw.checked_by_me !== 'boolean' ||
    !isText(raw.redo_by_name) ||
    !(raw.redo_at === null || isTime(raw.redo_at)) ||
    !isText(raw.redo_note)
  )
    throw invalid();
  return {
    id: String(raw.id),
    text: raw.text,
    listed: raw.listed,
    state: raw.state as DayItem['state'],
    note: raw.note,
    version: Number(raw.version),
    byName: raw.by_name,
    mine: raw.mine,
    at: raw.at as string | null,
    solvedBy: raw.solved_by_name,
    solvedAt: raw.solved_at as string | null,
    checkedBy: raw.checked_by_name,
    checkedAt: raw.checked_at as string | null,
    checkedByMe: raw.checked_by_me,
    redoBy: raw.redo_by_name,
    redoAt: raw.redo_at as string | null,
    redoNote: raw.redo_note,
  };
}

export function parseHistory(data: unknown): HistoryEntry[] {
  if (!Array.isArray(data)) throw invalid();
  return data.map((raw: Record<string, unknown> | null) => {
    const action = historyActions.find((entry) => entry === raw?.action);
    if (
      !raw ||
      !action ||
      !isCount(raw.id) ||
      !isText(raw.note) ||
      !isText(raw.by_name) ||
      !isTime(raw.at)
    )
      throw invalid();
    return { id: Number(raw.id), action, note: raw.note, byName: raw.by_name, at: raw.at };
  });
}

function parseProblem(data: unknown): OpenProblem {
  const raw = data as Record<string, unknown> | null;
  if (
    !raw ||
    !['id', 'list_id', 'department_id'].every((key) => isId(raw[key])) ||
    !['list_name', 'department_name', 'text', 'note', 'by_name'].every((key) => isText(raw[key])) ||
    !isDay(raw.day) ||
    !isCount(raw.version) ||
    !isTime(raw.at)
  )
    throw invalid();
  return {
    id: String(raw.id),
    listId: String(raw.list_id),
    listName: String(raw.list_name),
    departmentId: String(raw.department_id),
    departmentName: String(raw.department_name),
    day: raw.day,
    text: String(raw.text),
    note: String(raw.note),
    version: Number(raw.version),
    byName: String(raw.by_name),
    at: raw.at,
  };
}

export function parseDay(
  data: unknown,
  meta: Record<string, unknown> | undefined,
  hotelId: string,
): ChecklistDay {
  if (!Array.isArray(data) || data.length > 200) throw invalid();
  if (!meta || !isDay(meta.today) || !isDay(meta.day) || !isCount(meta.archived)) throw invalid();
  if (!Array.isArray(meta.problems) || !isCount(meta.problem_count)) throw invalid();
  return {
    today: meta.today,
    day: meta.day,
    archivedCount: Number(meta.archived),
    problems: meta.problems.map(parseProblem),
    problemCount: Number(meta.problem_count),
    lists: data.map((raw: Record<string, unknown>): DayList => {
      if (
        !raw ||
        !isId(raw.id) ||
        raw.hotel_id !== hotelId ||
        !['department_id', 'department_name', 'name'].every((key) => isText(raw[key])) ||
        !['active', 'archived'].includes(String(raw.status)) ||
        !isCount(raw.version) ||
        typeof raw.started !== 'boolean' ||
        !Array.isArray(raw.items)
      )
        throw invalid();
      return {
        id: String(raw.id),
        hotelId,
        departmentId: String(raw.department_id),
        departmentName: String(raw.department_name),
        name: String(raw.name),
        status: raw.status as DayList['status'],
        version: Number(raw.version),
        started: raw.started,
        items: raw.items.map(parseItem),
      };
    }),
  };
}

export function createLiveChecklistApi(rpc: Rpc = moduleRpc): ChecklistApi {
  return {
    async getDay(query, signal) {
      const result = await rpc(
        'checklist_get_day',
        {
          p_hotel_id: query.hotelId,
          p_department_id: null,
          p_day: query.day,
          p_include_archived: query.includeArchived,
        },
        signal,
      );
      return parseDay(result.data, result.meta, query.hotelId);
    },
    async saveList(hotelId, input, existing) {
      await rpc('checklist_save_list', {
        p_hotel_id: hotelId,
        p_department_id: input.departmentId,
        p_input: { name: input.name.trim(), items: input.items },
        p_list_id: existing?.id ?? null,
        p_expected_version: existing?.version ?? null,
        p_action: 'save',
      });
    },
    async setArchived(hotelId, list, archived) {
      await rpc('checklist_save_list', {
        p_hotel_id: hotelId,
        p_department_id: list.departmentId,
        p_input: null,
        p_list_id: list.id,
        p_expected_version: list.version,
        p_action: archived ? 'archive' : 'restore',
      });
    },
    async setItem(hotelId, change) {
      const result = await rpc('checklist_set_item', {
        p_hotel_id: hotelId,
        p_list_id: change.listId,
        p_day: change.day,
        p_item_id: change.itemId,
        p_state: change.state,
        p_note: change.note.trim(),
        p_expected_version: change.version,
      });
      return parseItem(result.data);
    },
    async checkItem(hotelId, change) {
      const result = await rpc('checklist_check_item', {
        p_hotel_id: hotelId,
        p_list_id: change.listId,
        p_day: change.day,
        p_item_id: change.itemId,
        p_action: change.action,
        p_note: change.note.trim(),
        p_expected_version: change.version,
      });
      return parseItem(result.data);
    },
    async itemHistory(hotelId, { listId, day, itemId }, signal) {
      const result = await rpc(
        'checklist_item_history',
        { p_hotel_id: hotelId, p_list_id: listId, p_day: day, p_item_id: itemId },
        signal,
      );
      return parseHistory(result.data);
    },
    async solveProblem(hotelId, change) {
      const result = await rpc('checklist_solve_problem', {
        p_hotel_id: hotelId,
        p_list_id: change.listId,
        p_day: change.day,
        p_item_id: change.itemId,
        p_solved: change.solved,
        p_expected_version: change.version,
      });
      return parseItem(result.data);
    },
  };
}
