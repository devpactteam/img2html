<script setup>
import StatusBadge from "./StatusBadge.vue";

defineProps({ jobs: { type: Array, default: () => [] }, selectedId: { type: String, default: "" } });
const emit = defineEmits(["select"]);
const STAGES = ["spec", "assets", "codegen", "verify"];

function reached(job, stage) {
  const order = ["created", ...STAGES, "done"];
  return order.indexOf(job.status) >= order.indexOf(stage);
}
</script>

<template>
  <ul data-testid="job-list" class="space-y-2">
    <li
      v-for="job in jobs"
      :key="job.id"
      :data-job-id="job.id"
      :class="[
        'cursor-pointer rounded-lg border p-3',
        selectedId === job.id ? 'border-blue-500 bg-slate-800' : 'border-slate-700 bg-slate-900 hover:bg-slate-800'
      ]"
      @click="emit('select', job.id)"
    >
      <div class="mb-2 flex items-center justify-between">
        <span class="font-mono text-xs text-slate-400">{{ job.id.slice(0, 8) }}</span>
        <StatusBadge :status="job.status" />
      </div>
      <div class="flex gap-1">
        <span
          v-for="stage in STAGES"
          :key="stage"
          :data-stage="stage"
          :class="[
            'h-1.5 flex-1 rounded-full',
            reached(job, stage) ? 'bg-emerald-500' : 'bg-slate-700'
          ]"
        />
      </div>
    </li>
  </ul>
</template>
