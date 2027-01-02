import { ModuleRequestError, moduleRpc, uuidPattern } from '../../core/module-rpc';
import type { ChecklistApi } from './api';
import type { ChecklistDay, DayItem, DayList } from './types';

type Rpc = typeof moduleRpc;
const invalid = () => new ModuleRequestError('INVALID_RESPONSE');
const isText = (value: unknown): value is string => typeof value === 'string';
const isId = (value: unknown) => isText(value) && uuidPattern.test(value);
const isDay = (value: unknown): value is string =>
  isText(value) && /^\d{4}-\d{2}-\d{2}$/.test(value);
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
    !(raw.at === null || (isText(raw.at) && !Number.isNaN(Date.parse(raw.at))))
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
    at: raw.at as string | null,
  };
}

export function parseDay(
  data: unknown,
  meta: Record<string, unknown> | undefined,
  hotelId: string,
): ChecklistDay {
  if (!Array.isArray(data) || data.length > 200) throw invalid();
  if (!meta || !isDay(meta.today) || !isDay(meta.day) || !isCount(meta.archived)) throw invalid();
  return {
    today: meta.today,
    day: meta.day,
    archivedCount: Number(meta.archived),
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
  };
}
