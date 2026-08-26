<script setup>
import { ref } from "vue";

const props = defineProps({
  pane: { type: String, default: "reference" },
  imageUrl: { type: String, required: true },
  jobId: { type: String, required: true }
});

const emit = defineEmits(["submitted"]);
const selecting = ref(false);
const start = ref(null);
const region = ref(null);
const body = ref("");
const submitting = ref(false);
const error = ref("");

function pointerPos(event) {
  const rect = event.currentTarget.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) / rect.width,
    y: (event.clientY - rect.top) / rect.height
  };
}

function onDown(event) {
  if (!selecting.value) return;
  start.value = pointerPos(event);
  region.value = null;
}

function onMove(event) {
  if (!selecting.value || !start.value) return;
  const pos = pointerPos(event);
  region.value = {
    x: Math.min(start.value.x, pos.x),
    y: Math.min(start.value.y, pos.y),
    width: Math.abs(pos.x - start.value.x),
    height: Math.abs(pos.y - start.value.y)
  };
}

function onUp() {
  start.value = null;
}

async function submit() {
  if (!region.value || !body.value.trim()) {
    error.value = "Draw a region and write a comment";
    return;
  }
  submitting.value = true;
  try {
    const res = await fetch(`/api/jobs/${props.jobId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ region: region.value, body: body.value })
    });
    if (!res.ok) throw new Error("submit failed");
    body.value = "";
    region.value = null;
    selecting.value = false;
    error.value = "";
    emit("submitted");
  } catch {
    error.value = "Failed to submit comment";
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div data-testid="region-comment-tool" class="space-y-2">
    <label class="flex items-center gap-2 text-sm text-slate-300">
      <input v-model="selecting" data-testid="select-toggle" type="checkbox" />
      Select region
    </label>

    <div
      data-testid="comment-canvas"
      class="relative cursor-crosshair overflow-hidden rounded-lg border border-slate-700 bg-white"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
    >
      <img :src="imageUrl" class="block w-full select-none pointer-events-none" alt="comment target" />
      <div
        v-if="region && selecting"
        data-testid="region-rect"
        class="absolute border-2 border-blue-500 bg-blue-500/20"
        :style="{
          left: region.x * 100 + '%',
          top: region.y * 100 + '%',
          width: region.width * 100 + '%',
          height: region.height * 100 + '%'
        }"
      />
    </div>

    <textarea
      v-model="body"
      data-testid="comment-input"
      rows="2"
      class="w-full rounded border border-slate-700 bg-slate-800 p-2 text-slate-200"
      placeholder="What should change here?"
    />
    <button
      data-testid="comment-submit"
      :disabled="submitting"
      class="rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50"
      @click="submit"
    >
      {{ submitting ? "Submitting..." : "Submit comment" }}
    </button>
    <p v-if="error" class="text-xs text-red-400">{{ error }}</p>
  </div>
</template>
