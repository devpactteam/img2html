<script setup>
const props = defineProps({ status: { type: String, required: true } });

const styles = {
  created: "bg-slate-700 text-slate-200",
  spec: "bg-blue-600 text-white",
  assets: "bg-indigo-600 text-white",
  codegen: "bg-purple-600 text-white",
  verify: "bg-amber-600 text-white",
  done: "bg-emerald-600 text-white",
  failed: "bg-red-600 text-white",
  awaiting_human: "bg-orange-600 text-white"
};
</script>

<template>
  <span
    :data-status="status"
    :class="['inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium', styles[status] || 'bg-slate-700 text-slate-200']"
  >
    {{ status.replace("_", " ") }}
  </span>
</template>
