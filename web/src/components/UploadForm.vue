<script setup>
import { ref } from "vue";

const emit = defineEmits(["created"]);
const image = ref(null);
const targetStack = ref("html");
const uploading = ref(false);
const error = ref("");

async function submit() {
  if (!image.value) {
    error.value = "Select an image first";
    return;
  }
  uploading.value = true;
  error.value = "";
  try {
    const form = new FormData();
    form.append("image", image.value);
    form.append("targetStack", targetStack.value);
    const res = await fetch("/api/jobs", { method: "POST", body: form });
    if (!res.ok) throw new Error((await res.json()).error || "Upload failed");
    emit("created", await res.json());
  } catch (err) {
    error.value = err.message;
  } finally {
    uploading.value = false;
  }
}
</script>

<template>
  <form data-testid="upload-form" class="space-y-3" @submit.prevent="submit">
    <div>
      <label class="mb-1 block text-sm text-slate-300" for="image">Reference image</label>
      <input
        id="image"
        data-testid="image-input"
        type="file"
        accept="image/*"
        class="w-full rounded border border-slate-700 bg-slate-800 p-2 text-slate-200"
        @change="(e) => (image = e.target.files[0])"
      />
    </div>
    <div>
      <label class="mb-1 block text-sm text-slate-300" for="stack">Target stack</label>
      <select
        id="stack"
        v-model="targetStack"
        data-testid="stack-select"
        class="w-full rounded border border-slate-700 bg-slate-800 p-2 text-slate-200"
      >
        <option value="html">Plain HTML + Tailwind</option>
        <option value="vue">Vue 3 SFC</option>
        <option value="nuxt">Nuxt page</option>
        <option value="css">Plain CSS</option>
      </select>
    </div>
    <button
      type="submit"
      data-testid="upload-submit"
      :disabled="uploading"
      class="w-full rounded bg-blue-600 py-2 font-medium text-white hover:bg-blue-500 disabled:opacity-50"
    >
      {{ uploading ? "Uploading..." : "Create job" }}
    </button>
    <p v-if="error" class="text-sm text-red-400">{{ error }}</p>
  </form>
</template>
