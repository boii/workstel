<script setup lang="ts">
import {
  formatDay,
  formatTime,
  problemCount,
  useChecklistMessages,
} from '../composables/useChecklistMessages';
import type { OpenProblem } from '../types';

/** The problems of earlier days that nobody has solved: a line that opens in place, like a list. */
defineProps<{
  problems: OpenProblem[];
  /** All open problems, also the ones that are not shown. */
  total: number;
  showDepartment: boolean;
  canSolve: (problem: OpenProblem) => boolean;
}>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ solve: [problem: OpenProblem] }>();
const messages = useChecklistMessages();
const from = (problem: OpenProblem, withDepartment: boolean) =>
  [withDepartment ? problem.departmentName : '', problem.listName, formatDay(problem.day)]
    .filter(Boolean)
    .join(' · ');
</script>
<template>
  <section
    class="list-rows checklist-problems"
    :aria-label="messages.openProblems"
  >
    <button
      type="button"
      class="checklist-summary"
      :aria-expanded="open"
      :aria-controls="open ? 'checklist-open-problems' : undefined"
      @click="open = !open"
    >
      <v-icon
        class="checklist-chevron"
        :class="{ 'checklist-chevron--open': open }"
        icon="mdi-chevron-right"
        size="var(--workstel-icon-lg)"
      />
      <span class="checklist-title">
        <strong>{{ messages.openProblems }}</strong>
        <small>{{ messages.fromEarlierDays }}</small>
      </span>
      <span class="checklist-chips">
        <span class="list-row-chip checklist-chip--issue">{{ problemCount(messages, total) }}</span>
      </span>
    </button>
    <ul
      v-if="open"
      id="checklist-open-problems"
      class="checklist-items"
      :aria-label="messages.openProblems"
    >
      <li
        v-for="problem in problems"
        :key="problem.day + problem.id"
        class="checklist-item checklist-problem"
      >
        <span class="checklist-text">
          <span class="checklist-task">{{ problem.text }}</span>
          <span
            v-if="problem.note"
            class="checklist-note"
            >{{ problem.note }}</span
          >
          <small>{{ from(problem, showDepartment) }}</small>
          <small>{{
            [problem.byName, formatTime(problem.at, problem.day)].filter(Boolean).join(' · ')
          }}</small>
        </span>
        <v-btn
          v-if="canSolve(problem)"
          class="checklist-solve"
          variant="tonal"
          color="primary"
          prepend-icon="mdi-check"
          :aria-label="[messages.solveProblem, problem.text, formatDay(problem.day)].join(' — ')"
          @click="emit('solve', problem)"
          >{{ messages.solveProblem }}</v-btn
        >
      </li>
      <li
        v-if="total > problems.length"
        class="checklist-item checklist-problem"
      >
        <small class="checklist-more">{{
          messages.oldestProblems
            .replace('{shown}', String(problems.length))
            .replace('{count}', String(total))
        }}</small>
      </li>
    </ul>
  </section>
</template>
