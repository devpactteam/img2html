<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { fetchJobs, fetchRounds, subscribeEvents } from "./api.js";
import UploadForm from "./components/UploadForm.vue";
import JobList from "./components/JobList.vue";
import SsimChart from "./components/SsimChart.vue";
import ComparisonView from "./components/ComparisonView.vue";
import RegionCommentTool from "./components/RegionCommentTool.vue";
import AssetResolution from "./components/AssetResolution.vue";
import StatusBadge from "./components/StatusBadge.vue";

const jobs = ref([]);
const selectedId = ref("");
const rounds = ref([]);
const selectedRound = ref(0);
const unsubscribe = ref(null);

const selectedJob = computed(() => jobs.value.find((job) => job.id === selectedId.value));

async function refresh() {
  jobs.value = await fetchJobs();
  if (!selectedId.value && jobs.value.length) select(jobs.value[0].id);
}

async function loadRounds(jobId) {
  try {
    rounds.value = await fetchRounds(jobId);
  } catch {
    rounds.value = [];
  }
}

function select(jobId) {
  selectedId.value = jobId;
  unsubscribe.value?.();
  loadRounds(jobId);
  unsubscribe.value = subscribeEvents(jobId, (event) => {
    refresh();
    if (event.type === "verify_round") loadRounds(jobId);
  });
}

onMounted(refresh);
onBeforeUnmount(() => unsubscribe.value?.());
</script>

<template>
  <div class="min-h-screen bg-slate-950 text-slate-100">
    <header class="border-b border-slate-800 px-6 py-4">
      <h1 class="text-xl font-semibold">img2html</h1>
    </header>
    <div class="grid gap-6 p-6 lg:grid-cols-[320px_1fr]">
      <aside class="space-y-6">
        <section class="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <h2 class="mb-3 text-sm font-semibold text-slate-300">New job</h2>
          <UploadForm @created="refresh" />
        </section>
        <section class="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <h2 class="mb-3 text-sm font-semibold text-slate-300">Jobs</h2>
          <JobList :jobs="jobs" :selected-id="selectedId" @select="select" />
        </section>
      </aside>
      <main class="space-y-6">
        <section v-if="selectedId" class="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div class="mb-4 flex items-center justify-between">
            <h2 class="font-mono text-sm text-slate-400">{{ selectedId }}</h2>
            <StatusBadge v-if="selectedJob" :status="selectedJob.status" />
          </div>
          <SsimChart :rounds="rounds" />
          <ComparisonView
            v-if="selectedJob"
            :job-id="selectedId"
            :source-url="`/api/jobs/${selectedId}/artifacts/source.png`"
            :selected-round="selectedRound"
          />
          <div class="flex items-center gap-2">
            <span class="text-sm text-slate-300">Round</span>
            <select v-model.number="selectedRound" data-testid="round-select" class="rounded bg-slate-800 p-1 text-sm">
              <option :value="0">current</option>
              <option v-for="round in rounds" :key="round.round_number" :value="round.round_number">
                #{{ round.round_number }}
              </option>
            </select>
          </div>
          <AssetResolution :job-id="selectedId" @resolved="refresh" />
          <RegionCommentTool
            :job-id="selectedId"
            :image-url="`/api/jobs/${selectedId}/artifacts/source.png`"
          />
        </section>
        <section v-else class="rounded-xl border border-slate-800 bg-slate-900 p-8 text-center text-slate-500">
          Select or create a job to begin
        </section>
      </main>
    </div>
  </div>
</template>
