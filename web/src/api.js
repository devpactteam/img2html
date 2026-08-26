export async function fetchJobs() {
  const res = await fetch("/api/jobs");
  if (!res.ok) throw new Error(`Failed to list jobs: ${res.status}`);
  return res.json();
}

export async function fetchJob(id) {
  const res = await fetch(`/api/jobs/${id}`);
  if (!res.ok) throw new Error(`Failed to get job: ${res.status}`);
  return res.json();
}

export async function fetchRounds(jobId) {
  const res = await fetch(`/api/jobs/${jobId}/rounds`);
  if (!res.ok) throw new Error(`Failed to list rounds: ${res.status}`);
  return res.json();
}

export function subscribeEvents(jobId, onEvent) {
  const source = new EventSource(`/api/jobs/${jobId}/events`);
  source.onmessage = onEvent;
  return () => source.close();
}
