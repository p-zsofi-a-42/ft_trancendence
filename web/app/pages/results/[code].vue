<template>
  <UContainer class="flex flex-col w-full gap-4">
  <div class="flex flex-col w-full gap-4">
    <h1>Game Results</h1>
    <p v-if="pending">Loading results…</p>
    <p v-else-if="error?.statusCode === 409">The game is not finished yet.</p>
    <p v-else-if="error">Could not load the results.</p>
    <template v-else-if="results">
      <UCard title="Formula-based chart" class="w-full">
        <!-- Add formula-based chart here (ARR) -->
        <p>Coming soon: this chart will be calculated by a formula.</p>
      </UCard>
      <ResultsLineChart
        :title="`${selectedMetricLabel} per round`"
        :labels="labels"
        :series="seriesFor(selectedMetric)"
        :y-formatter="selectedMetric === 'capital' ? formatCapital : undefined"
      >
        <template #actions>
          <USelect v-model="selectedMetric" :items="metricItems" class="w-48" />
        </template>
      </ResultsLineChart>
    </template>
  </div>
  </UContainer>
</template>

<script setup lang="ts">
import type { GameResults, RoundHistoryPoint } from "#shared/types/game";

definePageMeta({ middleware: "auth" });

const route = useRoute();
const { data: results, error, pending } = useFetch<GameResults>(
  () => `/api/game/${route.params.code}/results`,
);

const labels = computed(() =>
  (results.value?.companies[0]?.history ?? []).map((point) =>
    point.roundIndex === 0 ? "Start" : `R${point.roundIndex}`,
  ),
);

type Metric = "capital" | "customers" | "quality" | "nDevelopers" | "nSalespeople" | "price" | "ownership";

const metricItems: { label: string; value: Metric }[] = [
  { label: "Capital", value: "capital" },
  { label: "Customers", value: "customers" },
  { label: "Quality", value: "quality" },
  { label: "Developers", value: "nDevelopers" },
  { label: "Salespeople", value: "nSalespeople" },
  { label: "Price", value: "price" },
  { label: "Ownership", value: "ownership" },
];

const selectedMetric = ref<Metric>("capital");
const selectedMetricLabel = computed(
  () => metricItems.find((item) => item.value === selectedMetric.value)?.label ?? "",
);

const seriesFor = (metric: Metric) =>
  (results.value?.companies ?? []).map((company) => ({
    name: company.name ? `${company.player.name} · ${company.name}` : company.player.name,
    color: company.color,
    values: company.history.map((point: RoundHistoryPoint) => point[metric]),
  }));

const formatCapital = (value: number) => `${value.toLocaleString()}€`;
</script>

