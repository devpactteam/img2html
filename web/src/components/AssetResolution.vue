<script setup>
import { ref, watch } from "vue";

const props = defineProps({ jobId: { type: String, required: true } });
const emit = defineEmits(["resolved"]);

const assets = ref([]);
const choosing = ref(false);
const error = ref("");

async function load() {
  const res = await fetch(`/api/jobs/${props.jobId}/assets`);
  if (res.ok) assets.value = await res.json();
}

async function choose(asset, iconifyId) {
  choosing.value = true;
  error.value = "";
  try {
    const shortId = asset.id.startsWith(props.jobId + ":") ? asset.id.slice(props.jobId.length + 1) : asset.id;
    const res = await fetch(`/api/jobs/${props.jobId}/assets/${encodeURIComponent(shortId)}/choose`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ iconifyId })
    });
    if (!res.ok) throw new Error((await res.json()).error || "choose failed");
    await load();
    emit("resolved");
  } catch (err) {
    error.value = err.message;
  } finally {
    choosing.value = false;
  }
}

watch(() => props.jobId, load, { immediate: true });
</script>

<template>
  <div data-testid="asset-resolution" class="space-y-3">
    <h3 class="text-sm font-semibold text-slate-300">Ambiguous assets</h3>
    <p v-if="error" class="text-xs text-red-400">{{ error }}</p>
    <div
      v-for="asset in assets.filter((a) => a.status === 'ambiguous')"
      :key="asset.id"
      :data-asset-id="asset.id"
      class="rounded-lg border border-slate-700 bg-slate-800 p-3"
    >
      <p class="mb-2 text-sm">{{ asset.name }}</p>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="candidate in asset.candidates.slice(0, 6)"
          :key="candidate.id"
          :data-candidate="candidate.id"
          :disabled="choosing"
          class="rounded bg-slate-700 px-3 py-1 text-xs text-slate-100 hover:bg-blue-600 disabled:opacity-50"
          @click="choose(asset, candidate.id)"
        >
          {{ candidate.id }}
        </button>
      </div>
    </div>
    <p v-if="!assets.some((a) => a.status === 'ambiguous')" class="text-xs text-slate-500">
      No ambiguous assets
    </p>
  </div>
</template>
