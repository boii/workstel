<script setup lang="ts">
import { computed } from 'vue';
import {
  formatTime,
  problemCount,
  useChecklistMessages,
} from '../composables/useChecklistMessages';
import type { DayItem, DayList } from '../types';
import { asksFirst, progress } from '../validation';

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
  untick: [item: DayItem];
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
  ]
    .filter(Boolean)
    .join(' · '),
);
const filledInBy = (item: DayItem) =>
  [item.byName, item.at ? formatTime(item.at, props.day) : ''].filter(Boolean).join(' · ');
const solvedBy = (item: DayItem) =>
  [messages.value.solvedBy.replace('{name}', item.solvedBy), formatTime(item.solvedAt!, props.day)]
    .filter(Boolean)
    .join(' · ');
/** Keeps the box ticked while the page asks; a tap on the words arrives here as well. */
function pressBox(event: Event, item: DayItem) {
  if (!asksFirst(item)) return;
  event.preventDefault();
  if (!props.busy.has(item.id)) emit('untick', item);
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
            <!-- Reading or selecting these must not tick the task. -->
            <span
              class="checklist-details"
              @click.prevent
            >
              <span
                v-if="item.state === 'issue'"
                class="list-row-chip"
                :class="item.solvedAt ? 'checklist-chip--complete' : 'checklist-chip--issue'"
                >{{ item.solvedAt ? messages.solved : messages.attention }}</span
              >
              <span
                v-if="item.note"
                class="checklist-note"
                >{{ item.note }}</span
              >
              <small v-if="filledInBy(item)">{{ filledInBy(item) }}</small>
              <small v-if="item.solvedAt">{{ solvedBy(item) }}</small>
              <small v-if="!item.listed && !past">{{ messages.noLongerListed }}</small>
            </span>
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
      </li>
    </ul>
  </li>
</template>
