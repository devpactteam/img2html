<script setup>
const props = defineProps({ rounds: { type: Array, default: () => [] } });

const points = () => {
  if (!props.rounds.length) return null;
  const width = 300;
  const height = 100;
  const step = props.rounds.length > 1 ? width / (props.rounds.length - 1) : width;
  return props.rounds
    .map((round, index) => `${index * step},${height - round.ssim_score * height}`)
    .join(" ");
};
</script>

<template>
  <div data-testid="ssim-chart" class="rounded-lg border border-slate-700 bg-slate-900 p-3">
    <h3 class="mb-2 text-sm font-semibold text-slate-200">SSIM progression</h3>
    <svg viewBox="0 0 300 100" class="w-full">
      <line x1="0" y1="100" x2="300" y2="100" stroke="#334155" />
      <line x1="0" y1="0" x2="300" y2="0" stroke="#334155" />
      <polyline
        v-if="points()"
        :points="points()"
        fill="none"
        stroke="#34d399"
        stroke-width="2"
      />
      <text v-else x="150" y="50" text-anchor="middle" fill="#64748b" font-size="12">
        no rounds yet
      </text>
    </svg>
  </div>
</template>
