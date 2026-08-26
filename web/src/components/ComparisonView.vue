<script setup>
import { computed, ref } from "vue";

const props = defineProps({
  jobId: { type: String, required: true },
  sourceUrl: { type: String, required: true },
  selectedRound: { type: Number, default: 0 }
});

const zoom = ref(1);
const mode = ref("side-by-side");
const opacity = ref(50);
const leftPane = ref(null);

const previewUrl = computed(() => `/api/jobs/${props.jobId}/preview/`);
const roundParam = computed(() =>
  props.selectedRound ? `?round=${props.selectedRound}` : ""
);

function onLeftScroll(event) {
  if (!leftPane.value || mode.value !== "side-by-side") return;
}
</script>

<template>
  <div data-testid="comparison-view" class="space-y-3">
    <div class="flex items-center gap-3">
      <label class="text-sm text-slate-300">Zoom</label>
      <input
        v-model.number="zoom"
        data-testid="zoom-slider"
        type="range"
        min="0.25"
        max="3"
        step="0.25"
      />
      <span class="w-10 text-xs text-slate-400">{{ zoom }}x</span>
      <div class="ml-auto flex gap-1 rounded-lg bg-slate-800 p-1">
        <button
          data-testid="mode-side-by-side"
          :class="mode === 'side-by-side' ? 'bg-blue-600 text-white' : 'text-slate-300'"
          class="rounded px-3 py-1 text-xs"
          @click="mode = 'side-by-side'"
        >
          Side by side
        </button>
        <button
          data-testid="mode-overlay"
          :class="mode === 'overlay' ? 'bg-blue-600 text-white' : 'text-slate-300'"
          class="rounded px-3 py-1 text-xs"
          @click="mode = 'overlay'"
        >
          Overlay
        </button>
      </div>
    </div>

    <div v-if="mode === 'overlay'" class="flex items-center gap-3">
      <label class="text-sm text-slate-300">Opacity</label>
      <input
        v-model.number="opacity"
        data-testid="opacity-slider"
        type="range"
        min="0"
        max="100"
        step="5"
      />
      <span class="w-10 text-xs text-slate-400">{{ opacity }}%</span>
    </div>

    <div
      v-if="mode === 'side-by-side'"
      data-testid="panes"
      class="grid grid-cols-2 gap-4 overflow-auto"
      :style="{ maxHeight: '60vh' }"
    >
      <div ref="leftPane" data-testid="reference-pane" class="overflow-auto border border-slate-700 rounded-lg bg-white">
        <img
          :src="sourceUrl"
          alt="reference"
          class="block w-full origin-top-left"
          :style="{ transform: `scale(${zoom})` }"
        />
      </div>
      <div data-testid="preview-pane" class="overflow-auto border border-slate-700 rounded-lg bg-white">
        <iframe
          :src="previewUrl + roundParam"
          sandbox="allow-scripts"
          class="h-[60vh] w-full border-0 origin-top-left"
          :style="{ transform: `scale(${zoom})` }"
        />
      </div>
    </div>

    <div v-else data-testid="overlay-pane" class="relative overflow-hidden border border-slate-700 rounded-lg bg-white">
      <img :src="sourceUrl" alt="reference" class="block w-full" />
      <iframe
        :src="previewUrl + roundParam"
        sandbox="allow-scripts"
        class="absolute inset-0 h-full w-full border-0"
        :style="{ opacity: opacity / 100 }"
      />
    </div>
  </div>
</template>
