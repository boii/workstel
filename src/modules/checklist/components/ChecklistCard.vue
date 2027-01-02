<script setup lang="ts">
import { computed } from 'vue';
import { factLine, problemCount, useChecklistMessages } from '../composables/useChecklistMessages';
import type { DayItem, DayList } from '../types';
import { progress, tickStays } from '../validation';

/** One list on one day: a line that opens in place to show its items. */
const props = defineProps<{
  list: DayList;
  day: string;
  /** This person may fill in this list on this day. */
  editable: boolean;
  /** An earlier day, where an untouched list counts as not filled in. */
  past: boolean;
  showDepartment: boolean;
  /** Items that are being saved. */
  busy: ReadonlySet<string>;
}>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{
  toggle: [item: DayItem];
  /** Shows what was recorded for the task, and what can be done with work that stays ticked. */
  details: [item: DayItem];
  report: [item: DayItem];
}>();
const messages = useChecklistMessages();
const count = computed(() => progress(props.list.items));
const complete = computed(() => count.value.total > 0 && count.value.done === count.value.total);
const summary = computed(() =>
  [
    props.showDepartment ? props.list.departmentName : '',
    count.value.total
      ? messages.value.progress
          .replace('{done}', String(count.value.done))
          .replace('{total}', String(count.value.total))
      : '',
    count.value.checked
      ? messages.value.progressChecked.replace('{count}', String(count.value.checked))
      : '',
  ]
    .filter(Boolean)
    .join(' · '),
);
/** Who did what with the task and when, one line for each. */
function facts(item: DayItem) {
  const line = (label: string, name: string, at: string | null) =>
    at ? factLine(label, name, at, props.day) : '';
  return [
    line(item.state === 'done' ? messages.value.done : '', item.byName, item.at),
    line(messages.value.checked, item.checkedBy, item.checkedAt),
    line(messages.value.solved, item.solvedBy, item.solvedAt),
    line('', item.redoBy, item.redoAt),
  ].filter(Boolean);
}
/** Keeps the box ticked while the page shows the choices; a tap on the words arrives here as well. */
function pressBox(event: Event, item: DayItem) {
  if (!tickStays(item)) return;
  event.preventDefault();
  if (!props.busy.has(item.id)) emit('details', item);
}
const shownState = (item: DayItem) => (item.solvedAt ? 'solved' : item.state);
const stateIcon = {
  done: 'mdi-check-circle',
  solved: 'mdi-alert-circle-check-outline',
  issue: 'mdi-alert-circle-outline',
  open: 'mdi-circle-outline',
};
const stateLabel = (item: DayItem) =>
  ({
    done: messages.value.done,
    solved: messages.value.solved,
    issue: messages.value.attention,
    open: messages.value.notDone,
  })[shownState(item)];
</script>
<template>
  <li
    class="checklist-card"
    :class="{ 'checklist-card--archived': list.status === 'archived' }"
  >
    <div class="checklist-head">
      <component
        :is="list.items.length ? 'button' : 'div'"
        class="checklist-summary"
        :type="list.items.length ? 'button' : undefined"
        :aria-expanded="list.items.length ? open : undefined"
        :aria-controls="list.items.length && open ? 'checklist-' + list.id : undefined"
        @click="list.items.length && (open = !open)"
      >
        <v-icon
          class="checklist-chevron"
          :class="{ 'checklist-chevron--open': open && list.items.length }"
          :icon="list.items.length ? 'mdi-chevron-right' : 'mdi-minus'"
          size="var(--workstel-icon-lg)"
        />
        <span class="checklist-title">
          <strong>{{ list.name }}</strong>
          <small v-if="summary">{{ summary }}</small>
        </span>
        <span class="checklist-chips">
          <span
            v-if="list.status === 'archived'"
            class="list-row-chip list-row-chip--archived"
            >{{ messages.archived }}</span
          >
          <span
            v-if="count.issues"
            class="list-row-chip checklist-chip--issue"
            >{{ problemCount(messages, count.issues) }}</span
          >
          <span
            v-if="count.redo"
            class="list-row-chip checklist-chip--issue"
            >{{ messages.redoCount.replace('{count}', String(count.redo)) }}</span
          >
          <span
            v-if="complete"
            class="list-row-chip checklist-chip--complete"
            >{{ messages.complete }}</span
          >
          <span
            v-else-if="past && !list.started"
            class="list-row-chip list-row-chip--archived"
            >{{ messages.notFilledIn }}</span
          >
        </span>
      </component>
      <slot name="menu" />
    </div>
    <div
      v-if="count.total"
      class="checklist-progress"
      aria-hidden="true"
    >
      <span :style="{ width: (100 * count.done) / count.total + '%' }" />
    </div>
    <ul
      v-if="open && list.items.length"
      :id="'checklist-' + list.id"
      class="checklist-items"
      :aria-label="list.name"
    >
      <li
        v-for="item in list.items"
        :key="item.id"
        class="checklist-item"
      >
        <component
          :is="editable ? 'label' : 'div'"
          class="checklist-line"
        >
          <v-checkbox-btn
            v-if="editable"
            class="checklist-box"
            color="primary"
            :model-value="item.state === 'done'"
            :readonly="busy.has(item.id)"
            :aria-label="item.text"
            @click="pressBox($event, item)"
            @update:model-value="emit('toggle', item)"
          />
          <v-icon
            v-else
            class="checklist-state"
            :class="'checklist-state--' + shownState(item)"
            :icon="stateIcon[shownState(item)]"
            size="var(--workstel-icon-lg)"
            role="img"
            aria-hidden="false"
            :aria-label="stateLabel(item)"
          />
          <span class="checklist-text">
            <span class="checklist-task">{{ item.text }}</span>
          </span>
        </component>
        <v-btn
          v-if="editable"
          :icon="item.state === 'issue' ? 'mdi-comment-edit-outline' : 'mdi-alert-circle-outline'"
          variant="text"
          class="checklist-report"
          :disabled="busy.has(item.id)"
          :aria-label="
            (item.state === 'issue' ? messages.editProblem : messages.reportProblem) +
            ' — ' +
            item.text
          "
          :title="item.state === 'issue' ? messages.editProblem : messages.reportProblem"
          @click="emit('report', item)"
        />
        <!-- Outside the label: reading or selecting these must not tick the task. -->
        <div
          v-if="item.version || !item.listed"
          class="checklist-details"
        >
          <span
            v-if="item.redoAt"
            class="list-row-chip checklist-chip--issue"
            >{{ messages.redo }}</span
          >
          <span
            v-if="item.state === 'issue'"
            class="list-row-chip"
            :class="item.solvedAt ? 'checklist-chip--complete' : 'checklist-chip--issue'"
            >{{ item.solvedAt ? messages.solved : messages.attention }}</span
          >
          <span
            v-if="item.redoNote || item.note"
            class="checklist-note"
            >{{ item.redoNote || item.note }}</span
          >
          <button
            v-if="item.version"
            type="button"
            class="checklist-facts"
            :title="messages.history"
            @click="emit('details', item)"
          >
            <span
              v-if="facts(item).length"
              class="checklist-facts-lines"
              ><span
                v-for="fact in facts(item)"
                :key="fact"
                >{{ fact }}</span
              ></span
            >
            <span class="checklist-facts-more">{{ messages.history }}</span>
          </button>
          <small v-if="!item.listed && !past">{{ messages.noLongerListed }}</small>
        </div>
      </li>
    </ul>
  </li>
</template>
